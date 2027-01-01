import { create } from 'zustand';
import { todayKey } from '@/engine/dates';
import type { ForecastWeatherDay } from '@/engine/weatherPlan';
import { fetchPlanForecast, WEATHER_FRESH, WEATHER_KEPT } from '@/services/climateApi';
import * as db from '@/storage/db';

/** The next 16 days at the play location, kept on the phone so it works offline too. */
export interface SavedForecast {
  /** The one the plan keeps to today, and when it was fetched. */
  days: ForecastWeatherDay[];
  at: number;
  latitude: number;
  longitude: number;
  /** The latest one, for showing (missing from before 1.13). */
  fresh?: ForecastWeatherDay[];
  freshAt?: number;
}

/** An older forecast is no help: the plan goes back to the usual weather for each month. */
const STALE = 2 * 24 * 3600_000;

type Place = { latitude: number; longitude: number };
/** What today's weather means for the plan, in a word or two: a new word, and the plan takes the new forecast. */
type Judge = (days: ForecastWeatherDay[]) => string;

interface ForecastState {
  /** What the plan goes by: the day's first forecast, unless today's weather has turned since. */
  days: ForecastWeatherDay[] | null;
  /** What the week ahead shows: the latest, as Skydial shows it. */
  fresh: ForecastWeatherDay[] | null;
  saved: SavedForecast | null;
  loaded: boolean;
  /** The saved forecast, read at startup with the rest of the app's data, so the first plan shown already follows it. */
  seed: (saved: SavedForecast | null, place: Place | null) => void;
  refresh: (place: Place | null, judge?: Judge, tries?: number) => Promise<void>;
}

/** One that didn't come through is asked for again this soon, a few times, before the next half hour's. */
const RETRY_MS = [10_000, 30_000, 60_000];

/** Counts the forecasts asked for, so only the latest one's answer is kept. */
let asked = 0;

const near = (s: SavedForecast | null, p: Place) => !!s && Math.abs(s.latitude - p.latitude) < 0.05 && Math.abs(s.longitude - p.longitude) < 0.05;
const usable = (s: SavedForecast | null, p: Place | null): s is SavedForecast => !!p && near(s, p) && Date.now() - s!.at < STALE;
/** The latest forecast while it's fresh enough to show as the weather, else the plan's own. */
const shown = (s: SavedForecast) => (s.fresh && Date.now() - (s.freshAt ?? 0) < WEATHER_KEPT ? s.fresh : s.days);

/**
 * The forecast, asked for every half hour while the app is open (and when the play place moves). The
 * week ahead shows each new one. The plan keeps to the day's first until tomorrow, so Today's target
 * holds still all day, with one exception: when today's weather itself turns (rain that was coming
 * isn't any more, or the other way round), it takes the new one, so the plan and the weather shown
 * never contradict each other. Until the day's first is in, the last one saved stands in.
 */
export const useForecast = create<ForecastState>((set, get) => ({
  days: null,
  fresh: null,
  saved: null,
  loaded: false,
  seed: (saved, place) => set({ loaded: true, saved, ...(usable(saved, place) ? { days: saved.days, fresh: shown(saved) } : { days: null, fresh: null }) }),
  refresh: async (place, judge, tries = 0) => {
    if (!get().loaded) {
      const saved = await db.kvGet<SavedForecast>('forecast').catch(() => null);
      set({ loaded: true, saved });
    }
    const ask = ++asked;
    if (!place) {
      set({ days: null, fresh: null });
      return;
    }
    const saved = get().saved;
    const held = usable(saved, place) ? saved : null;
    const now = held ? { days: held.days, fresh: shown(held) } : { days: null, fresh: null };
    if (get().days !== now.days || get().fresh !== now.fresh) set(now);
    if (held && Date.now() - (held.freshAt ?? 0) < WEATHER_FRESH) return;
    try {
      const fetched = await fetchPlanForecast(place.latitude, place.longitude);
      // A newer ask (the place moved meanwhile) wins, even if this answer came back last.
      if (ask !== asked) return;
      const at = Date.now();
      // Today's forecast is in already, and today's weather is as it said: the plan keeps to it.
      const keep = !!held && todayKey(new Date(held.at)) === todayKey() && !!held.days[0]?.hours && (!judge || judge(held.days) === judge(fetched));
      const next: SavedForecast = { days: keep ? held.days : fetched, at: keep ? held.at : at, latitude: place.latitude, longitude: place.longitude, fresh: fetched, freshAt: at };
      set({ days: next.days, fresh: fetched, saved: next });
      await db.kvSet('forecast', next).catch(() => {});
    } catch {
      // Offline or the service is down: the last forecast (or the months' usual weather) stands in.
      if (ask !== asked || tries >= RETRY_MS.length) return;
      setTimeout(() => {
        if (ask === asked) void get().refresh(place, judge, tries + 1);
      }, RETRY_MS[tries]);
    }
  },
}));
