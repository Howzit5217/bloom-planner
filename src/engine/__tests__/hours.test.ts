import { PRESETS } from '../climate';
import { dayHours, type HourWeather } from '../hours';
import { fmtTemp, wholeTemp } from '../units';
import { flowerWeight, rideDay, walkVerdict, walkWeight, type ForecastWeatherDay } from '../weatherPlan';

const limits = { hot: 35, cold: 2 };
/** A whole day, light from 8 AM to 6 PM; `wet` says what falls in which hours. */
const hours = (wet: Record<number, Partial<HourWeather>> = {}): HourWeather[] =>
  Array.from({ length: 24 }, (_, hour) => ({ hour, code: 3, chance: 0, mm: 0, light: hour >= 8 && hour < 18, wind: 10, gusts: 20, feels: 18, ...wet[hour] }));
const spell = (from: number, to: number, h: Partial<HourWeather>) => Object.fromEntries(Array.from({ length: to - from }, (_, i) => [from + i, h]));
const rain = { code: 63, chance: 90, mm: 3 };
const day = (wet: Record<number, Partial<HourWeather>> = {}, d: Partial<ForecastWeatherDay> = {}): ForecastWeatherDay => ({
  date: '2027-04-10', feelsMax: 18, tmax: 19, precip: 0, precipChance: 0, snow: 0, wind: 10, gusts: 20, humidity: 50, daylight: 11.5 * 3600, code: 63, hours: dayHours(hours(wet)), ...d,
});
const ride = (d: ForecastWeatherDay, preset: keyof typeof PRESETS = 'normal') => rideDay(d, PRESETS[preset], limits);

describe('weather by the hour', () => {
  it('changes nothing for a shower with dry hours round it, however much falls', () => {
    // 12 mm between 2 and 4 PM: the day's total alone used to cost every flower.
    const shower = day(spell(14, 16, { ...rain, mm: 6 }), { precip: 12, precipChance: 90 });
    expect(ride(shower)).toEqual({ verdict: 'good', share: 1 });
    expect(walkVerdict(shower, limits)).toBe('good');
    expect(walkWeight(shower, limits, false)).toBe(1);
    expect(flowerWeight(shower, limits)).toBe(1);
    expect(shower.hours!.rain).toEqual([14, 16]);
  });

  it('takes a share of the flowers when rain takes a good part of the day', () => {
    // Wet from 11 AM on, at 90%: three dry daylight hours, and three with a small chance of staying dry.
    const d = day(spell(11, 18, rain), { precip: 21, precipChance: 90 });
    expect(ride(d).verdict).toBe('rain');
    expect(ride(d).share).toBeCloseTo((3 + 3 * 0.1) / 6);
    expect(flowerWeight(d, limits)).toBeCloseTo(0.25 + 0.75 * ((3 + 3 * 0.1) / 6));
  });

  it('still counts out a day that is wet all through', () => {
    const d = day(spell(7, 21, { ...rain, chance: 100 }), { precip: 40, precipChance: 100 });
    expect(ride(d)).toEqual({ verdict: 'wet', share: 0 });
    expect(walkVerdict(d, limits)).toBe('wet');
    expect(walkWeight(d, limits, false)).toBe(0.25);
  });

  it('needs two dry hours for a ride at all', () => {
    // Kansas City, January 3, 2027: 51 mm, and under two dry hours of daylight.
    const d = day(spell(8, 17, { code: 82, chance: 92, mm: 5 }), { precip: 51, precipChance: 100 });
    expect(ride(d)).toEqual({ verdict: 'wet', share: 0 });
  });

  it('counts steady light rain in full, and a few drops hardly', () => {
    const light = ride(day(spell(8, 18, { code: 61, chance: 100, mm: 0.8 }), { precip: 8, precipChance: 100 }));
    const drops = ride(day(spell(8, 18, { code: 51, chance: 100, mm: 0.05 }), { precip: 0.5, precipChance: 100 }));
    expect(light.share).toBe(0);
    expect(drops.share).toBeCloseTo(0.81);
  });

  it('counts a thunderstorm for the time around it, not the whole day', () => {
    const d = day(spell(16, 17, { code: 95, chance: 80, mm: 8 }), { code: 95, precip: 8, precipChance: 80 });
    expect(ride(d).share).toBe(1);
    expect(walkVerdict(d, limits)).toBe('good');
    expect(d.hours!.wet.slice(8, 11)).toEqual([0.2, 0.8, 0.2]);
    const stormy = day(spell(8, 18, { code: 95, chance: 90, mm: 8 }), { code: 95, precip: 60, precipChance: 90 });
    expect(ride(stormy)).toEqual({ verdict: 'storm', share: 0 });
    // Likely hail is dangerous all the same; hail that probably won't come isn't planned around.
    expect(ride(day({}, { code: 96, precipChance: 70 })).verdict).toBe('severe');
    expect(ride(day({}, { code: 96, precipChance: 15 })).share).toBe(1);
  });

  it('keeps the cool morning of a hot day, and the evening for steps', () => {
    // Feels like 38 from 11 AM to 6 PM: three good hours of daylight, and seven of the whole day.
    const d = day(spell(11, 18, { feels: 38, code: 1 }), { code: 1, feelsMax: 38, tmax: 35 });
    expect(ride(d)).toEqual({ verdict: 'hot', share: 0.5 });
    expect(walkWeight(d, limits, false)).toBe(1);
    expect(flowerWeight(d, limits)).toBe(0.25 + 0.75 * 0.5);
    // Hot from morning to night still counts out.
    const all = day(spell(7, 21, { feels: 39, code: 1 }), { code: 1, feelsMax: 39 });
    expect(ride(all)).toEqual({ verdict: 'hot', share: 0 });
    expect(walkWeight(all, limits, false)).toBe(0.25);
  });

  it('takes a little for a degree past the limits, not the whole day', () => {
    // One degree too cold all day: two thirds of a day. A degree and a half: half.
    expect(ride(day(spell(7, 21, { feels: 1 }), { feelsMax: 1 })).share).toBeCloseTo(2 / 3);
    expect(ride(day(spell(7, 21, { feels: 0.5 }), { feelsMax: 0.5 })).share).toBeCloseTo(0.5);
    expect(ride(day(spell(7, 21, { feels: -2 }), { feelsMax: -2 }))).toEqual({ verdict: 'cold', share: 0 });
  });

  it('warms up in time: a freezing morning leaves the afternoon', () => {
    const d = day(spell(7, 12, { feels: -6 }), { feelsMax: 8 });
    expect(ride(d)).toEqual({ verdict: 'good', share: 1 });
  });

  it('counts only the windy hours out', () => {
    expect(ride(day(spell(8, 10, { gusts: 85 }), { gusts: 85 })).share).toBe(1);
    expect(ride(day(spell(8, 17, { wind: 72, gusts: 85 }), { gusts: 85 }))).toEqual({ verdict: 'wind', share: 0 });
    // Wind is no trouble on foot.
    expect(walkWeight(day(spell(8, 17, { wind: 60, gusts: 85 }), { gusts: 85 }), limits, false)).toBe(1);
  });

  it('goes by how much snow falls and how likely it is', () => {
    const snow = (cm: number, precipChance: number) => ride(day({}, { code: 73, snow: cm, precip: cm, precipChance }));
    expect(snow(1, 90).share).toBe(1);
    expect(snow(2.5, 100)).toEqual({ verdict: 'snow', share: 0.5 });
    expect(snow(8, 100)).toEqual({ verdict: 'snow', share: 0 });
    // A snowstorm nine days off at 35% isn't a day to give up yet.
    expect(snow(20, 35).share).toBeCloseTo(0.65);
  });

  it('never counts a day out for being a few minutes short of daylight', () => {
    expect(ride(day({}, { daylight: 9.4 * 3600 })).share).toBe(1);
  });

  it('asks more dry hours of a day with Fair weather picked, and fewer with All weather', () => {
    const d = day(spell(11, 16, { ...rain, chance: 100 }), { precip: 15, precipChance: 100 });
    expect([ride(d, 'fair').share, ride(d, 'normal').share, ride(d, 'all').share]).toEqual([5 / 8, 5 / 6, 1]);
  });

  it('finds when rain is likely, as Skydial does: a wet hour at 40% or more', () => {
    expect(dayHours(hours(spell(13, 15, { code: 61, chance: 39, mm: 1 })))!.rain).toBeNull();
    // One dry hour between two wet ones is the same spell; three start another.
    expect(dayHours(hours({ ...spell(9, 11, rain), ...spell(12, 13, rain), ...spell(17, 18, rain) }))!.rain).toEqual([9, 13]);
    expect(dayHours([])).toBeNull();
  });
});

it('rounds temperatures the way Skydial does: an exact half to the even number', () => {
  expect([12.5, 17.5, 22.5, 2.5].map((c) => wholeTemp(c, true))).toEqual([54, 64, 72, 36]);
  expect([0.5, 1.5, -0.5, 21.4, 21.6].map((c) => wholeTemp(c, false))).toEqual([0, 2, 0, 21, 22]);
  expect(fmtTemp(22.5, true)).toBe('72°F');
});
