// A day's weather hour by hour: how much of it is fit to be out in. A day's totals and highs say little
// about that: 10 mm can be one shower or a whole wet day, a hot day has a cool morning, and a gale can be
// over by noon. So whatever the weather, it takes from a day the hours it spoils, and no more.
import { PRESETS, type TempLimits } from './climate';

/** One hour of the forecast, on the place's own clock. */
export interface HourWeather {
  /** 0 to 23. */
  hour: number;
  /** WMO code. */
  code: number | null;
  /** % chance of rain or snow, and how much (mm). */
  chance: number | null;
  mm: number | null;
  /** Between sunrise and sunset. */
  light: boolean;
  /** km/h */
  wind: number | null;
  gusts: number | null;
  /** Feels-like, °C (humidity and wind in it). */
  feels: number | null;
}

/** The hours from 7 AM to 9 PM, one number for each in every list. */
export interface DayHours {
  /** 1 between sunrise and sunset. */
  light: number[];
  /** How much of it rain, snow or a storm is expected to take, 0 to 1. */
  wet: number[];
  /** How much of it is too windy to ride, 0 to 1. */
  windy: number[];
  feels: (number | null)[];
  /** Hours with a thunderstorm expected. */
  thunder: number;
  /** When rain is likely: its first spell, from one hour to another. */
  rain: [number, number] | null;
}

const FROM = 7;
const TO = 21;
/** An hour is wet when its weather is and that's at least this likely (%), the same as Skydial counts it. */
export const WET_CHANCE = 40;
/** Wind this much (km/h) past what's fine to ride in, and an hour is no good at all. */
const WIND_SPAN = 20;
/** The same for a feels-like temperature past the player's limits (°C, about 5°F): a degree past takes a little. */
const TEMP_SPAN = 3;

/** Drizzle, rain, snow or a thunderstorm, from the WMO code. */
export const wetCode = (code: number | null) => code != null && ((code >= 51 && code <= 67) || (code >= 71 && code <= 77) || (code >= 80 && code <= 86) || code >= 95);
const thundery = (code: number | null) => (code ?? 0) >= 95;

export const isWetHour = (h: Pick<HourWeather, 'code' | 'chance'>) => wetCode(h.code) && (h.chance ?? 0) >= WET_CHANCE;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const chanceOf = (h: HourWeather) => clamp01((h.chance ?? 100) / 100);

/** How much of an hour its rain takes, if it comes: a few drops a little of it, half a millimeter or more all of it. */
const takes = (h: HourWeather) => (!wetCode(h.code) ? 0 : thundery(h.code) ? 1 : Math.min(1, 0.1 + 1.8 * (h.mm ?? 0.5)));

/** A day's hours, or null without any (a forecast saved before these were asked for). */
export function dayHours(hours: HourWeather[]): DayHours | null {
  const out = hours.filter((h) => h.hour >= FROM && h.hour < TO);
  if (!out.length) return null;
  const first = out.findIndex(isWetHour);
  let end = first;
  // One dry hour in between doesn't end a spell.
  while (end >= 0 && end + 1 < out.length && (isWetHour(out[end + 1]) || (end + 2 < out.length && isWetHour(out[end + 2])))) end++;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    light: out.map((h) => (h.light ? 1 : 0)),
    // A thunderstorm spoils some of the hour on either side too.
    wet: out.map((h, i) => r2(Math.max(takes(h) * chanceOf(h), ...[out[i - 1], out[i + 1]].map((n) => (n && thundery(n.code) ? 0.25 * chanceOf(n) : 0))))),
    windy: out.map((h) => r2(clamp01((Math.max(h.wind ?? 0, (h.gusts ?? 0) * 0.75) - PRESETS.normal.maxWind) / WIND_SPAN))),
    feels: out.map((h) => h.feels),
    thunder: r2(out.reduce((n, h) => n + (thundery(h.code) ? chanceOf(h) : 0), 0)),
    rain: first < 0 ? null : [out[first].hour, out[end].hour + 1],
  };
}

/** What spoils most of a day. */
export type Spoiler = 'wet' | 'wind' | 'hot' | 'cold';

/**
 * A day by its best hours, the ones you'd go out in: how fit for it the best `needed` of them are (all
 * there are when it's shorter), 0 to 1, and what spoils the most of the day. Enough good hours make a
 * full day whatever the others are like; many poor ones never add up to one. In daylight only for
 * flowers; wind counts for riding.
 */
export function fitShare(h: DayHours, limits: TempLimits, needed: number, { daylight, riding }: { daylight: boolean; riding: boolean }): { share: number; why: Spoiler } {
  const lost: Record<Spoiler, number> = { wet: 0, wind: 0, hot: 0, cold: 0 };
  const fit: number[] = [];
  h.wet.forEach((wet, i) => {
    if (daylight && !h.light[i]) return;
    const f = h.feels[i];
    const hot = f == null ? 0 : clamp01((f - limits.hot) / TEMP_SPAN);
    const cold = f == null ? 0 : clamp01((limits.cold - f) / TEMP_SPAN);
    const wind = riding ? h.windy[i] : 0;
    fit.push((1 - wet) * (1 - wind) * (1 - hot) * (1 - cold));
    lost.wet += wet;
    lost.wind += wind;
    lost.hot += hot;
    lost.cold += cold;
  });
  const why = (Object.keys(lost) as Spoiler[]).reduce((a, b) => (lost[b] > lost[a] ? b : a));
  const best = fit.sort((a, b) => b - a).slice(0, needed);
  return { share: best.length ? best.reduce((n, x) => n + x, 0) / best.length : 0, why };
}
