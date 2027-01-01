import { useMemo } from 'react';
import { create } from 'zustand';
import bundledJson from '@/data/bloom-levels.json';
import { PRESETS, seasonRatesFromClimate, walkRatesFromClimate, type ClimateCache } from '@/engine/climate';
import { DEFAULT_WEATHER_ALERTS, type WeatherAlertPrefs } from '@/engine/weatherAlerts';
import { DEFAULT_LIMITS, forecastWeights, walkFallback, type ForecastWeatherDay, type ForecastWeights, type TempLimits } from '@/engine/weatherPlan';
import { useForecast, type SavedForecast } from './forecast';
import { addDaysKey, todayKey, type DayKey } from '@/engine/dates';
import { makeReq, overridesKey, parseLevelTable } from '@/engine/levels';
import { replayLog } from '@/engine/progress';
import { DEFAULT_RHYTHM, easyDaysOf, makeRhythm, type RhythmPrefs } from '@/engine/rhythm';
import { computeDashboard, type Dashboard } from '@/engine/summary';
import { usesF, type TempUnit } from '@/engine/units';
import type { DayEntry, LevelTable, Overrides, PlayLocation, Profile, Rates, SeasonRate, ThresholdPreset } from '@/engine/types';
import * as db from '@/storage/db';
import type { LangPref } from '@/i18n';

export type ThemePref = 'system' | 'light' | 'dark';

export interface NotificationPrefs {
  enabled: boolean;
  hour: number;
  minute: number;
  nudges: boolean;
  behind: boolean;
  milestones: boolean;
  /** When we asked after the first log (so we ask once). */
  askedAt: string | null;
  lastBehindAlert: DayKey | null;
  nudgeDates: DayKey[];
  lastMilestoneLevel: number | null;
}

export interface AppUpdateInfo {
  version: string;
  apkUrl: string | null;
  notes: string;
}

/** How each day is logged: today's steps and flowers, or what the game shows still to go. */
export type LogMode = 'daily' | 'left';

export interface Settings {
  theme: ThemePref;
  logMode: LogMode;
  /** A screenshot a day is logged from is then deleted, with no question (Android 12 on). */
  deleteShots: boolean;
  /** 'system' follows the phone's language. */
  language: LangPref;
  preset: ThresholdPreset;
  notifications: NotificationPrefs;
  /** The weather alerts: the morning forecast, high UV, rain on the way, and hard days ahead. */
  weatherAlerts: WeatherAlertPrefs;
  /** The place follows the phone while the app is open (services/followLocation). */
  followLocation: boolean;
  dismissed: Record<string, boolean>;
  updates: { enabled: boolean; lastCheck: string | null; latest: AppUpdateInfo | null; dismissedVersion: string | null };
  /** Beta builds only: take new test builds (GitHub pre-releases) as well as releases. */
  dev: { betaUpdates: boolean };
  /** Too hot above, too cold below these feels-like highs (°C), for walking far and for riding. */
  limits: TempLimits;
  /** The week's rhythm: easy days, and whether the days vary at all. */
  plan: RhythmPrefs;
  /** How temperatures show: the phone's way, or °C or °F. */
  temp: TempUnit;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  logMode: 'daily',
  deleteShots: false,
  language: 'system',
  preset: 'normal',
  notifications: {
    enabled: false,
    hour: 20,
    minute: 30,
    nudges: true,
    behind: true,
    milestones: true,
    askedAt: null,
    lastBehindAlert: null,
    nudgeDates: [],
    lastMilestoneLevel: null,
  },
  weatherAlerts: DEFAULT_WEATHER_ALERTS,
  followLocation: false,
  dismissed: {},
  updates: { enabled: true, lastCheck: null, latest: null, dismissedVersion: null },
  dev: { betaUpdates: true },
  limits: DEFAULT_LIMITS,
  plan: DEFAULT_RHYTHM,
  temp: 'auto',
};

/**
 * The hot and cold limits from saved settings. Before there was one pair for walking and riding there
 * were two heat limits: the riding one (else the walking one) becomes the hot limit.
 */
function limitsFrom(saved: Partial<Settings> | null | undefined): TempLimits {
  if (saved?.limits) return { ...DEFAULT_LIMITS, ...saved.limits };
  const old = (saved as { heat?: { walk?: number | null; bike?: number | null } } | null | undefined)?.heat;
  return { hot: old?.bike ?? old?.walk ?? DEFAULT_LIMITS.hot, cold: DEFAULT_LIMITS.cold };
}

export const ALL_DAYS_RIDEABLE: SeasonRate[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, rideable: 1, source: 'default' as const }));

export const BUNDLED_TABLE: LevelTable = parseLevelTable(bundledJson);

export interface Celebration {
  level: number;
  goal: boolean;
  maxed: boolean;
}

export interface OnboardingResult {
  profile: Profile;
  seasonRates: SeasonRate[];
  location: PlayLocation | null;
  climate: ClimateCache | null;
}

interface AppState {
  ready: boolean;
  loadError: string | null;
  profile: Profile | null;
  entries: DayEntry[];
  /** Bumped on every log change, for memo keys. */
  entriesRev: number;
  /** Always empty: the app uses the game's own level numbers (level corrections are gone). */
  overrides: Overrides;
  seasonRates: SeasonRate[];
  location: PlayLocation | null;
  climate: ClimateCache | null;
  settings: Settings;
  table: LevelTable;
  today: DayKey;
  celebration: Celebration | null;

  hydrate: () => Promise<void>;
  refreshToday: () => void;
  completeOnboarding: (r: OnboardingResult) => Promise<void>;
  saveEntry: (e: DayEntry) => Promise<void>;
  deleteEntry: (date: DayKey) => Promise<void>;
  updateProfile: (patch: Partial<Profile>) => Promise<void>;
  setRates: (rates: Rates) => Promise<void>;
  setSeasonRates: (rates: SeasonRate[]) => Promise<void>;
  setLocationAndClimate: (location: PlayLocation | null, climate: ClimateCache | null) => Promise<void>;
  /** Following the phone: the place moves (and its forecast with it); its weather history and months stay. */
  moveLocation: (to: { latitude: number; longitude: number; label: string; timezone: string }) => Promise<void>;
  /** Saves how dark the location's night sky is (Bortle 1 to 9). */
  setNightSky: (bortle: number) => Promise<void>;
  setPreset: (preset: ThresholdPreset) => Promise<void>;
  setLimits: (limits: TempLimits) => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  setRemoteTable: (json: unknown) => Promise<boolean>;
  dismissCelebration: () => void;
  resetEverything: () => Promise<void>;
}

function pickTable(remote: unknown): LevelTable {
  if (!remote) return BUNDLED_TABLE;
  try {
    const t = parseLevelTable(remote);
    return t.version > BUNDLED_TABLE.version && t.maxLevel >= BUNDLED_TABLE.maxLevel ? t : BUNDLED_TABLE;
  } catch {
    return BUNDLED_TABLE;
  }
}

const normaliseSeasons = (rates: SeasonRate[]): SeasonRate[] => (rates.length === 12 ? rates : ALL_DAYS_RIDEABLE);

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  loadError: null,
  profile: null,
  entries: [],
  entriesRev: 0,
  overrides: {},
  seasonRates: ALL_DAYS_RIDEABLE,
  location: null,
  climate: null,
  settings: DEFAULT_SETTINGS,
  table: BUNDLED_TABLE,
  today: todayKey(),
  celebration: null,

  hydrate: async () => {
    try {
      const [profile, entries, seasons, location, climate, settings, remote, forecast] = await Promise.all([
        db.kvGet<Profile>('profile'),
        db.getEntries(),
        db.getSeasonRates(),
        db.kvGet<PlayLocation>('location'),
        db.kvGet<ClimateCache>('climate'),
        db.kvGet<Settings>('settings'),
        db.kvGet<unknown>('remoteLevels'),
        db.kvGet<SavedForecast>('forecast').catch(() => null),
      ]);
      // The plan's forecast with the rest: worked out without it first, Today's target changed a
      // moment after the app opened.
      useForecast.getState().seed(forecast, location);
      set({
        ready: true,
        loadError: null,
        profile,
        entries,
        entriesRev: get().entriesRev + 1,
        // Levels are always the game's own numbers: corrections are no longer part of the app, and
        // any saved before are left unused.
        overrides: {},
        seasonRates: normaliseSeasons(seasons),
        location,
        climate,
        settings: {
          ...DEFAULT_SETTINGS,
          ...(settings ?? {}),
          notifications: { ...DEFAULT_SETTINGS.notifications, ...(settings?.notifications ?? {}) },
          weatherAlerts: { ...DEFAULT_SETTINGS.weatherAlerts, ...(settings?.weatherAlerts ?? {}) },
          updates: { ...DEFAULT_SETTINGS.updates, ...(settings?.updates ?? {}) },
          dev: { ...DEFAULT_SETTINGS.dev, ...(settings?.dev ?? {}) },
          limits: limitsFrom(settings),
          plan: (() => {
            // At most two easy days a week (a pick saved before the limit keeps its first two).
            const plan = { ...DEFAULT_SETTINGS.plan, ...(settings?.plan ?? {}) };
            return { ...plan, easyDays: easyDaysOf(plan) };
          })(),
          dismissed: settings?.dismissed ?? {},
        },
        table: pickTable(remote),
        today: todayKey(),
      });
    } catch (e) {
      set({ ready: true, loadError: e instanceof Error ? e.message : String(e) });
    }
  },

  refreshToday: () => {
    const k = todayKey();
    if (k !== get().today) set({ today: k });
  },

  completeOnboarding: async ({ profile, seasonRates, location, climate }) => {
    await db.kvSet('profile', profile);
    await db.setSeasonRates(seasonRates);
    if (location) await db.kvSet('location', location);
    if (climate) await db.kvSet('climate', climate);
    set({ profile, seasonRates: normaliseSeasons(seasonRates), location, climate, today: todayKey() });
  },

  saveEntry: async (e) => {
    const { profile, entries, table, overrides } = get();
    if (!profile) return;
    const req = makeReq(table, overrides);
    const before = replayLog(profile, entries, req, table.maxLevel).state.level;
    await db.upsertEntry(e);
    const next = [...entries.filter((x) => x.date !== e.date), e].sort((a, b) => (a.date < b.date ? -1 : 1));
    const after = replayLog(profile, next, req, table.maxLevel).state.level;
    set({
      entries: next,
      entriesRev: get().entriesRev + 1,
      celebration: after > before ? { level: after, goal: after >= profile.goalLevel && before < profile.goalLevel, maxed: after >= table.maxLevel } : null,
    });
  },

  deleteEntry: async (date) => {
    await db.deleteEntry(date);
    set({ entries: get().entries.filter((e) => e.date !== date), entriesRev: get().entriesRev + 1 });
  },

  updateProfile: async (patch) => {
    const p = get().profile;
    if (!p) return;
    const profile = { ...p, ...patch };
    // The screen changes at once and the save follows: saved first, a ruler being slid was handed
    // the value from before for a moment and slid back to it.
    set({ profile });
    await db.kvSet('profile', profile);
  },

  setRates: async (rates) => get().updateProfile({ rates }),

  setSeasonRates: async (rates) => {
    set({ seasonRates: normaliseSeasons(rates) });
    await db.setSeasonRates(rates);
  },

  setLocationAndClimate: async (location, climate) => {
    if (location) await db.kvSet('location', location);
    else await db.kvDelete('location');
    if (climate) await db.kvSet('climate', climate);
    else await db.kvDelete('climate');
    set({ location, climate });
    // A new place: its forecast now, not at the next start.
    void useForecast.getState().refresh(location, judgeToday);
    if (climate) await get().setSeasonRates(seasonRatesFromClimate(climate, get().settings.preset, get().settings.limits));
  },

  moveLocation: async ({ latitude, longitude, label, timezone }) => {
    const prev = get().location;
    if (!prev) return;
    const location: PlayLocation = { ...prev, latitude, longitude, label, timezone, elevation: null };
    await db.kvSet('location', location);
    set({ location });
    void useForecast.getState().refresh(location, judgeToday);
  },

  setNightSky: async (bortle) => {
    const prev = get().location;
    if (!prev) return;
    const location: PlayLocation = { ...prev, nightSky: { bortle, latitude: prev.latitude, longitude: prev.longitude } };
    await db.kvSet('location', location);
    set({ location });
  },

  setLimits: async (limits) => {
    await get().updateSettings({ limits });
    const climate = get().climate;
    if (climate && get().seasonRates.every((r) => r.source === 'climate')) await get().setSeasonRates(seasonRatesFromClimate(climate, get().settings.preset, limits));
  },

  setPreset: async (preset) => {
    await get().updateSettings({ preset });
    const climate = get().climate;
    // Changing the preset re-derives from the stored histograms; manual edits are replaced only when they came from climate.
    if (climate && get().seasonRates.every((r) => r.source === 'climate')) await get().setSeasonRates(seasonRatesFromClimate(climate, preset, get().settings.limits));
  },

  updateSettings: async (patch) => {
    const settings = { ...get().settings, ...patch };
    // As with the profile: the screen first (and two changes close together both keep), then the save.
    set({ settings });
    await db.kvSet('settings', settings);
  },

  setRemoteTable: async (json) => {
    const t = pickTable(json);
    if (t === BUNDLED_TABLE || t.version <= get().table.version) return false;
    await db.kvSet('remoteLevels', json);
    set({ table: t });
    return true;
  },

  dismissCelebration: () => set({ celebration: null }),

  resetEverything: async () => {
    await db.wipeEverything();
    set({
      profile: null,
      entries: [],
      entriesRev: get().entriesRev + 1,
      overrides: {},
      seasonRates: ALL_DAYS_RIDEABLE,
      location: null,
      climate: null,
      settings: DEFAULT_SETTINGS,
      table: BUNDLED_TABLE,
      celebration: null,
    });
  },
}));

/**
 * The last dashboard worked out, shared by every screen and card that asks (each used to work out
 * its own), and kept for a page that comes back (on the web pages out of sight are put away).
 */
let lastDashboard: { key: string; dash: Dashboard | null } | null = null;

function rememberDashboard(key: string, workOut: () => Dashboard | null): Dashboard | null {
  if (lastDashboard?.key === key) return lastDashboard.dash;
  const dash = workOut();
  lastDashboard = { key, dash };
  return dash;
}

/** What a dashboard is remembered by: everything it's worked out from. */
function dashboardKey(s: DashboardSource, forecast: ForecastWeatherDay[] | null): string {
  const { profile, limits, preset, plan, climate } = s;
  const oKey = overridesKey(s.overrides);
  const sKey = s.seasonRates.map((r) => r.rideable.toFixed(4)).join(',');
  const pKey = profile ? JSON.stringify(profile) : '';
  const wKey = `${limits.hot}|${limits.cold}|${preset}|${plan.vary}|${plan.easyDays.join('')}|${climate?.sampleDays ?? 0}|${climate?.v ?? 1}|${forecast?.map((d) => d.date + (d.feelsMax ?? '') + (d.precip ?? '')).join(',') ?? ''}`;
  return [pKey, s.entriesRev, oKey, sKey, s.table.version, s.today, wKey].join('\u0000');
}

/**
 * The dashboard for the app's state as it is, worked out only if it isn't the one already worked
 * out: the reminders ask for the same one Home shows (opening the app worked it out twice).
 */
export function dashboardFor(s: DashboardSource, forecast: ForecastWeatherDay[] | null): Dashboard | null {
  return rememberDashboard(dashboardKey(s, forecast), () => workOutDashboard(s, forecast));
}

/** The one place the engine runs for the UI. Memoised on (profile, log revision, overrides, seasons, table, day). */
export function useDashboard(): Dashboard | null {
  const profile = useApp((s) => s.profile);
  const entries = useApp((s) => s.entries);
  const entriesRev = useApp((s) => s.entriesRev);
  const overrides = useApp((s) => s.overrides);
  const seasonRates = useApp((s) => s.seasonRates);
  const table = useApp((s) => s.table);
  const today = useApp((s) => s.today);
  const climate = useApp((s) => s.climate);
  const limits = useApp((s) => s.settings.limits);
  const preset = useApp((s) => s.settings.preset);
  const rhythmPrefs = useApp((s) => s.settings.plan);
  const forecast = useForecast((s) => s.days);
  const source: DashboardSource = { profile, entries, entriesRev, overrides, seasonRates, table, today, climate, limits, preset, plan: rhythmPrefs };
  const key = dashboardKey(source, forecast);
  return useMemo(
    () => rememberDashboard(key, () => workOutDashboard(source, forecast)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
}

/** Today's weather as the plan sees it: when this changes, so does the plan (store/forecast). */
export function judgeToday(days: ForecastWeatherDay[]): string {
  const { settings, profile, today } = useApp.getState();
  const { why } = forecastWeights(days, PRESETS[settings.preset], settings.limits, !!profile?.rates.treadmillAvailable, today);
  // And a day of severe weather coming up, or called off: that's in the plan at once too.
  const severe = Object.keys(why).filter((d) => d !== today && d <= addDaysKey(today, 6) && why[d].walk === 'severe');
  return [why[today]?.walk, why[today]?.ride, ...severe].join(' ');
}

/** The latest forecast by date, as it's shown: each day's weather, and what it means for walking and riding. */
export function useShownWeather(): Pick<ForecastWeights, 'day' | 'why'> | null {
  const fresh = useForecast((s) => s.fresh);
  const preset = useApp((s) => s.settings.preset);
  const limits = useApp((s) => s.settings.limits);
  const today = useApp((s) => s.today);
  return useMemo(() => (fresh?.length ? forecastWeights(fresh, PRESETS[preset], limits, false, today) : null), [fresh, preset, limits, today]);
}

type DashboardSource = Pick<AppState, 'profile' | 'entries' | 'entriesRev' | 'overrides' | 'seasonRates' | 'table' | 'today' | 'climate'> & Pick<Settings, 'limits' | 'preset' | 'plan'>;

/**
 * The dashboard from the app's state and the plan's forecast. Home and the notifications both work it
 * out here, so a reminder's target is the one the Today card shows (easy days and the weather included).
 */
export function workOutDashboard(s: DashboardSource, forecast: ForecastWeatherDay[] | null): Dashboard | null {
  const { profile, climate, limits, preset, today } = s;
  if (!profile) return null;
  const indoor = profile.rates.treadmillAvailable;
  // The weather's say: walking days from the history, the next fortnight from the forecast.
  const walkRates = climate ? walkRatesFromClimate(climate, limits, walkFallback(indoor)) : undefined;
  // Flowers on foot are planted out of doors, whatever indoor walking there is.
  const flowerWalkRates = climate ? walkRatesFromClimate(climate, limits, walkFallback(false)) : undefined;
  const weights = forecast?.length ? forecastWeights(forecast, PRESETS[preset], limits, indoor, today) : null;
  return computeDashboard({
    table: s.table,
    overrides: s.overrides,
    profile,
    entries: s.entries,
    seasonRates: s.seasonRates.map((r) => r.rideable),
    today,
    walkRates,
    flowerWalkRates,
    forecast: weights,
    rhythm: makeRhythm(s.plan),
  });
}

/** Whether temperatures show in °F: the player's setting, or the phone's region. */
export function useTempF(): boolean {
  const unit = useApp((s) => s.settings.temp);
  return usesF(unit);
}
