// The weather's say in the plan. The forecast's next two weeks get a weight each for walking and for
// riding, by how many of its hours are fit to be out in (hours.ts); beyond that, each month's share of
// good days from ten years of history. Heat and cold are judged on how it feels, so humidity and wind
// (chill) count as well as the thermometer, and the same two limits hold for walking and for riding.
import { fitShare, type DayHours, type Spoiler } from './hours';
import { severeOf, severeShare, type SevereKind } from './severe';
import type { TempLimits, Thresholds } from './climate';
import type { DayWeights } from './plan';

/** One forecast day (Open-Meteo daily). */
export interface ForecastWeatherDay {
  date: string;
  /** Feels-like high, °C. */
  feelsMax: number | null;
  tmax: number | null;
  /** mm and % chance. */
  precip: number | null;
  precipChance: number | null;
  /** cm */
  snow: number | null;
  /** km/h */
  wind: number | null;
  gusts: number | null;
  /** Average relative humidity, %. */
  humidity: number | null;
  /** Seconds of daylight. */
  daylight: number | null;
  /** WMO code (95+ is a thunderstorm). */
  code: number | null;
  /** The day hour by hour, summed up (missing from a forecast saved before 1.13). */
  hours?: DayHours | null;
}

export type { TempLimits };

/** Too hot above 35°C feels-like, too cold below 2°C, for walking far and for riding. */
export const DEFAULT_LIMITS: TempLimits = { hot: 35, cold: 2 };

/**
 * How much of a full walking day is left when it's too hot or too cold, or pouring: out of doors only
 * a few steps still happen (errands, a short walk), with a treadmill or indoor walking most of them.
 */
export const walkFallback = (indoor: boolean) => (indoor ? 0.75 : 0.25);

/** 'wet': rain most of the day (without hours: a downpour, or more than the preset allows); 'rain': for a part of it. */
export type DayVerdict = 'good' | 'hot' | 'wet' | 'rain' | 'snow' | 'storm' | 'wind' | 'cold' | 'dark' | 'severe';

/** Why a day is weighed as it is, and how much of a full day it is out of doors on foot and riding (0 to 1). */
export interface DayWhy {
  walk: DayVerdict;
  ride: DayVerdict;
  walkShare: number;
  rideShare: number;
}

export interface ForecastWeights {
  walk: DayWeights;
  ride: DayWeights;
  /** Planting flowers on foot (without a bike): out of doors, so indoor walking doesn't help. */
  flower: DayWeights;
  /** The forecast itself, by date, for showing it. */
  day: Record<string, ForecastWeatherDay>;
  /** Why each day is weighed as it is, for walking and for riding. */
  why: Record<string, DayWhy>;
}

const feels = (d: ForecastWeatherDay) => d.feelsMax ?? d.tmax;

/** Less rain than this (mm) in a day doesn't change a walking day. */
export const DRY_MM = 1;
/** Rain this likely (%) or more makes it a rainy day. */
export const LIKELY_RAIN = 40;
/** This many good hours make a full day out on foot, whatever the weather does in the others. */
const FULL_DAY = 6;
/** Riding: how many good hours of daylight make a full day, by the preset (told apart by its rain). */
export const rideHours = (th: Thresholds) => (th.maxPrecip <= 0 ? 8 : th.maxPrecip <= 5 ? FULL_DAY : 4);
/** Less of a day than this left isn't a day to ride (two hours of six), nor one to walk far. */
const RIDE_LEAST = 1 / 3;
const WALK_LEAST = 0.35;
/** More of it than this, and the weather makes no difference worth telling. */
const NEARLY_ALL = 0.9;

/** More than this (mm) is a downpour. */
const DOWNPOUR_MM = 15;

/** The forecast's chance of its rain, 0 to 1 (a forecast without one counts the rain as coming). */
const rainChance = (d: ForecastWeatherDay) => (d.precipChance == null ? 1 : Math.min(1, Math.max(0, d.precipChance / 100)));

/**
 * How much of a normal walking day rain leaves, if it comes: a shower trims it, steady rain takes
 * more, a downpour leaves only what's left on any bad day (errands, or a treadmill).
 */
export function rainShare(mm: number, indoor: boolean): number {
  const floor = walkFallback(indoor);
  if (mm < DRY_MM) return 1;
  if (mm <= 5) return 1 - (1 - floor) * 0.35;
  if (mm <= DOWNPOUR_MM) return 1 - (1 - floor) * 0.7;
  return floor;
}

/** Severe weather the plan goes by: a storm or snowstorm that probably won't come counts by its chance instead. */
const BY_CHANCE: SevereKind[] = ['hail', 'thunderstorm', 'snowstorm'];
export const severeKinds = (d: ForecastWeatherDay): SevereKind[] => severeOf(d).filter((k) => !d.hours || !BY_CHANCE.includes(k) || rainChance(d) * 100 >= LIKELY_RAIN);
const severeNow = (d: ForecastWeatherDay) => severeKinds(d).length > 0;

/**
 * What a day's snow leaves of it, by how likely it is: all of it up to `most` cm, nothing once `span`
 * more has fallen.
 */
const snowShare = (d: ForecastWeatherDay, most: number, span: number) => 1 - rainChance(d) * Math.min(1, Math.max(0, ((d.snow ?? 0) - most) / span));
/** Snow on foot: fine to 3 cm, hard going by 10. Riding: from what the preset allows, 3 cm more and it's off. */
const WALK_SNOW = [3, 7] as const;
const RIDE_SNOW_SPAN = 3;

/** A day out by its hours: how much of a full one it is (0 to 1), and what takes the most of the rest. */
function outdoors(d: ForecastWeatherDay & { hours: DayHours }, limits: TempLimits, needed: number, o: { daylight: boolean; riding: boolean }, snow: number): { share: number; why: Spoiler | 'snow' } {
  const fit = fitShare(d.hours, limits, needed, o);
  return { share: fit.share * snow, why: snow < fit.share ? 'snow' : fit.why };
}

const byHours = (d: ForecastWeatherDay): d is ForecastWeatherDay & { hours: DayHours } => !!d.hours;
const onFoot = (d: ForecastWeatherDay & { hours: DayHours }, limits: TempLimits, daylight: boolean) => outdoors(d, limits, FULL_DAY, { daylight, riding: false }, snowShare(d, ...WALK_SNOW));

/**
 * A day for walking, by its hours: 'good' while enough of them are fit to be out in, or else what spoils
 * the most of it. Without its hours, by the day's totals and highs.
 */
export function walkVerdict(d: ForecastWeatherDay, limits: TempLimits): DayVerdict {
  if (severeNow(d)) return 'severe';
  if (byHours(d)) {
    const { share, why } = onFoot(d, limits, false);
    if (share >= NEARLY_ALL) return 'good';
    if (why !== 'wet') return why;
    return share >= WALK_LEAST ? 'rain' : d.hours.thunder >= 2 ? 'storm' : 'wet';
  }
  if ((d.code ?? 0) >= 95) return 'storm';
  if ((d.snow ?? 0) > WALK_SNOW[0]) return 'snow';
  if ((d.precip ?? 0) > DOWNPOUR_MM) return 'wet';
  const f = feels(d);
  if (f != null && f > limits.hot) return 'hot';
  if (f != null && f < limits.cold) return 'cold';
  if ((d.precip ?? 0) >= DRY_MM && rainChance(d) * 100 >= LIKELY_RAIN) return 'rain';
  return 'good';
}

/** A day on foot: the fallback when no hour is fit to be out in, a full day from FULL_DAY good ones on. */
function footWeight(d: ForecastWeatherDay, limits: TempLimits, indoor: boolean, daylight: boolean): number {
  const v = walkVerdict(d, limits);
  if (v === 'severe') return severeShare(indoor);
  const floor = walkFallback(indoor);
  if (byHours(d)) return floor + (1 - floor) * onFoot(d, limits, daylight).share;
  if (v !== 'good' && v !== 'rain' && v !== 'wet') return floor;
  return 1 - (1 - rainShare(d.precip ?? 0, indoor)) * rainChance(d);
}

/**
 * A walking day's weight: the good hours' share of a full day, over the fallback (by the day's totals
 * when its hours aren't known), and very little on a day of severe weather (severe.ts). The plan gives a
 * lighter day less to do and the others the difference, so the steps still get done by the goal date
 * without asking the impossible of a bad day.
 */
export const walkWeight = (d: ForecastWeatherDay, limits: TempLimits, indoor: boolean): number => footWeight(d, limits, indoor, false);

/**
 * A day's share of planting flowers on foot. Flowers are planted out of doors and by day, so indoor
 * walking doesn't help: a bad day keeps only what a short walk out plants, and a day of severe weather
 * none at all (they move to the other days).
 */
export function flowerWeight(d: ForecastWeatherDay, limits: TempLimits): number {
  return walkVerdict(d, limits) === 'severe' ? 0 : footWeight(d, limits, false, true);
}

/**
 * A day for riding, and how much of a full one: its good hours of daylight (dry, and not too windy, hot
 * or cold) against what the preset takes for a full day; none at all when too few are left.
 */
export function rideDay(d: ForecastWeatherDay, th: Thresholds, limits: TempLimits): { verdict: DayVerdict; share: number } {
  if (severeNow(d)) return { verdict: 'severe', share: 0 };
  if (byHours(d)) {
    const { share, why } = outdoors(d, limits, rideHours(th), { daylight: true, riding: true }, snowShare(d, th.maxSnow, RIDE_SNOW_SPAN));
    if (share >= NEARLY_ALL) return { verdict: 'good', share };
    const off = share < RIDE_LEAST;
    return { verdict: why !== 'wet' ? why : d.hours.thunder >= 2 ? 'storm' : off ? 'wet' : 'rain', share: off ? 0 : share };
  }
  // Without its hours, by the day's totals and highs.
  const none = (verdict: DayVerdict) => ({ verdict, share: 0 });
  if ((d.code ?? 0) >= 95) return none('storm');
  if ((d.snow ?? 0) > th.maxSnow) return none('snow');
  // More rain than the preset allows: half a day when it may well not come.
  if ((d.precip ?? 0) > th.maxPrecip) return { verdict: 'wet', share: (d.precipChance ?? 100) < 50 ? 0.5 : 0 };
  const f = feels(d);
  if (f != null && f > limits.hot) return none('hot');
  if (f != null && f < limits.cold) return none('cold');
  if (Math.max(d.wind ?? 0, (d.gusts ?? 0) * 0.75) > th.maxWind) return none('wind');
  if (d.daylight != null && d.daylight < th.minDaylight) return none('dark');
  return { verdict: 'good', share: 1 };
}

export const rideVerdict = (d: ForecastWeatherDay, th: Thresholds, limits: TempLimits): DayVerdict => rideDay(d, th, limits).verdict;

/**
 * Weights for the forecast's days: riding (rideDay), walking (walkWeight) and flowers on foot
 * (flowerWeight). Days from `from` on only (earlier ones are already logged).
 */
export function forecastWeights(days: ForecastWeatherDay[], th: Thresholds, limits: TempLimits, indoor: boolean, from: string): ForecastWeights {
  const walk: DayWeights = {};
  const ride: DayWeights = {};
  const flower: DayWeights = {};
  const why: ForecastWeights['why'] = {};
  const day: ForecastWeights['day'] = {};
  for (const d of days) {
    if (d.date < from) continue;
    day[d.date] = d;
    const r = rideDay(d, th, limits);
    walk[d.date] = walkWeight(d, limits, indoor);
    flower[d.date] = flowerWeight(d, limits);
    ride[d.date] = r.share;
    const v = walkVerdict(d, limits);
    why[d.date] = { walk: v, ride: r.verdict, walkShare: v === 'severe' ? 0 : byHours(d) ? onFoot(d, limits, false).share : v === 'good' ? 1 : 0, rideShare: r.share };
  }
  return { walk, ride, flower, why, day };
}
