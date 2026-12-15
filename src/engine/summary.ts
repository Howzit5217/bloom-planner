import { severeOf, type SevereKind } from './severe';
import { addDaysKey, daysBetween, type DayKey } from './dates';
import { makeReq } from './levels';
import {
  buildPlan,
  peakFlowersPerRideDay,
  peakStepsPerDay,
  plannedForDay,
  planLines,
  projectedLevels,
  segmentAt,
  type Plan,
  type ProjectedLevel,
  type DayWeights,
} from './plan';
import { initialState, replayLog, type ReplayResult } from './progress';
import { flowerDays, observedRates, resolveRates, type ObservedRates } from './rates';
import { standing, type Standing } from './standing';
import { recentDays, streak } from './streak';
import { DIFFICULTIES, difficultyOfPlan, planDifficulty, type Difficulty, type PlanDifficulty } from './difficulty';
import { customProgress, type CustomProgress } from './customGoal';
import { questOf, type Quest } from './quest';
import { MAX_STEPS_EVERY_DAY, MAX_STEPS_PER_DAY } from './goalCheck';
import { timeCost, type TimeCost } from './timecost';
import type { DayEntry, LevelState, LevelTable, Overrides, Profile, ReqFn, Requirement, ResolvedRates } from './types';
import type { DayVerdict, ForecastWeights } from './weatherPlan';

/** How many days back Home's recent strip looks, today included. */
const RECENT_DAYS = 14;

/** Above this the Home screen gives an honest heads-up. The same limit blocks such goals at setup. */
export const IMPOSSIBLE_STEPS_PER_DAY = MAX_STEPS_PER_DAY;

export interface DashboardInput {
  table: LevelTable;
  overrides: Overrides;
  profile: Profile;
  entries: DayEntry[];
  /** 12 values, January first, 0..1 */
  seasonRates: number[];
  today: DayKey;
  /** Walking days per month (heat, downpours), 0..1; missing: every day is a walking day. */
  walkRates?: number[];
  /** The same for planting flowers on foot, which is out of doors whatever indoor walking there is. */
  flowerWalkRates?: number[];
  /** The forecast's own weights for the next two weeks. */
  forecast?: ForecastWeights | null;
  /** The week's rhythm (rhythm.ts): easy days ask less, the rest a little more. */
  rhythm?: (d: Date) => number;
}

export interface RingData {
  done: number;
  need: number;
  remaining: number;
  /** 0..1 */
  fraction: number;
}

export type AppPhase = 'active' | 'goalReached' | 'maxed' | 'datePassed';

export interface Dashboard {
  today: DayKey;
  req: ReqFn;
  phase: AppPhase;
  replay: ReplayResult;
  current: LevelState;
  next: Requirement | null;
  todayEntry: DayEntry | null;
  loggedToday: boolean;
  rings: { steps: RingData; flowers: RingData };
  /** The next level's quest (mushrooms, expeditions, ...) and how many are left, when logged. */
  quest: (Quest & { task: string; toGo: number | null }) | null;
  /** At the top level: progress toward the user's own steps-and-flowers goal, when one is set. */
  custom: CustomProgress | null;
  /** The next 7 days: what the plan asks of each, and the forecast for it when there is one. */
  week: Array<{ date: DayKey; steps: number; flowers: number; logged: boolean; walk: DayVerdict | null; ride: DayVerdict | null; feels: number | null; code: number | null; severe: SevereKind[] }>;
  /** What the forecast says about today, and how many of the next 7 days are good (null without a forecast). */
  weather: { today: { walk: DayVerdict; ride: DayVerdict } | null; walkGood: number; rideGood: number; days: number } | null;
  goal: { level: number; date: DayKey; levelsToGo: number; daysLeft: number };
  plan: Plan;
  baseline: Plan;
  standing: Standing;
  /**
   * The next plan day's targets (today, or tomorrow once today is logged). `flowersIfRiding`: the
   * day's flowers, what a ride plants on the bike, what the weather leaves of a day's planting on
   * foot; 0 on a day too bad to plant any.
   */
  target: { date: DayKey; isToday: boolean; steps: number; flowersIfRiding: number; expectedFlowers: number };
  /** Today's targets as they stood before today's log (for "daily goal hit"). */
  todayGoal: { steps: number; flowersIfRiding: number };
  pace: {
    /** Steps per day the plan asks for on the current level. */
    stepsPerDay: number;
    /** Flowers per rideable day the plan asks for on the current level. */
    flowersPerRideDay: number;
    avgStepsPerDay: number;
    avgFlowersPerRideDay: number;
    peakStepsPerDay: number;
    peakFlowersPerRideDay: number;
    /** Overhead from surplus that resets at level-ups (1 = none). */
    scale: number;
    binding: 'steps' | 'flowers' | 'both' | 'none';
  };
  time: TimeCost;
  rates: ResolvedRates;
  observed: ObservedRates;
  streak: number;
  /**
   * The last two weeks, oldest first: whether each day was logged, whether it hit what the plan asked
   * of it that day (null when there was nothing to ask), and how hard the day as logged was.
   */
  recent: Array<{ date: DayKey; logged: boolean; hit: boolean | null; did: Difficulty | null }>;
  projected: ProjectedLevel[];
  nextMilestone: ProjectedLevel | null;
  /** `everyDay`: even the average day is past what's possible (over 120,000 steps), not just the busiest. */
  impossible: { stepsPerDay: number; walkHours: number; everyDay: boolean } | null;
  /** How hard the rest of the plan is, at its busiest (only while there's a plan to follow). */
  difficulty: PlanDifficulty | null;
  /**
   * When it's a different grade from the plan as set (followed from the start): harder from falling
   * behind, or easier from being ahead. Only when the standing says so, not a change of weather.
   */
  difficultyShift: { from: PlanDifficulty; way: 'harder' | 'easier' } | null;
  /**
   * What the plan is built from besides the goal: walking days, the forecast's days and the week's
   * rhythm. A goal being chosen is checked with these too, so it grades the same as once saved.
   */
  goalInputs: { walkRates?: number[]; flowerWalkRates?: number[]; walkDays?: DayWeights; rideDays?: DayWeights; walkFlowerDays?: DayWeights; rhythm?: (d: Date) => number };
}

const ring = (done: number, need: number): RingData => ({
  done,
  need,
  remaining: Math.max(0, need - done),
  fraction: need > 0 ? Math.min(1, Math.max(0, done / need)) : 1,
});

export function computeDashboard({ table, overrides, profile, entries, seasonRates: weather, today, walkRates, flowerWalkRates, forecast, rhythm }: DashboardInput): Dashboard {
  // Riding needs fair weather; without a bike, flowers come from walking out of doors, on the days fit for it.
  const bikes = profile.rates.bikes !== false;
  const seasonRates = bikes ? weather : (flowerWalkRates ?? walkRates ?? flowerDays(weather, false));
  const days = { walkRates, walkDays: forecast?.walk, flowerDays: bikes ? forecast?.ride : (forecast?.flower ?? forecast?.walk), rhythm };
  const req = makeReq(table, overrides);
  const replay = replayLog(profile, entries, req, table.maxLevel);
  const current = replay.state;
  const next = req(current.level + 1);
  const todayEntry = entries.find((e) => e.date === today) ?? null;
  const loggedToday = !!todayEntry;
  const goalLevel = Math.min(table.maxLevel, profile.goalLevel);

  const planStart = loggedToday ? addDaysKey(today, 1) : today;
  // The days themselves, laid out once for every plan here with this weather (today's, the last
  // fortnight's for the recent days' targets, and from tomorrow once today is logged).
  const lines = planLines(addDaysKey(today, -RECENT_DAYS), { seasonRates, ...days });
  const plan = buildPlan({ start: current, startKey: planStart, goalKey: profile.goalDate, goalLevel, seasonRates, req, ...days, lines });
  // The yardstick for ahead/behind: the plan from setup, with the usual weather (not this fortnight's).
  const baseline = buildPlan({
    start: initialState(profile),
    startKey: addDaysKey(profile.startDate, 1),
    goalKey: profile.goalDate,
    goalLevel,
    seasonRates,
    req,
    walkRates,
    rhythm,
  });
  const stand = standing(baseline, current, req, today, loggedToday);

  // A day's flowers: on the bike, what a ride plants (all or nothing: you ride or you don't); on
  // foot, what the day's weather leaves of a full day's planting (little on a bad day, none on a
  // day of severe weather).
  const flowersOn = (d: ReturnType<typeof plannedForDay>) => (bikes ? d.flowersIfRiding : d.expectedFlowers);
  const day0 = plannedForDay(plan, 0);
  let todayGoal = { steps: day0.steps, flowersIfRiding: flowersOn(day0) };
  if (loggedToday) {
    const prior = replayLog(profile, entries.filter((e) => e.date !== today), req, table.maxLevel).state;
    const p0 = buildPlan({ start: prior, startKey: today, goalKey: profile.goalDate, goalLevel, seasonRates, req, ...days, lines });
    const d = plannedForDay(p0, 0);
    todayGoal = { steps: d.steps, flowersIfRiding: flowersOn(d) };
  }
  const seg = segmentAt(plan, 0);
  const rates = resolveRates(profile.rates);
  const time = timeCost(day0.steps, flowersOn(day0), rates);

  const projected = projectedLevels(plan);
  const peakSteps = peakStepsPerDay(plan);

  let phase: AppPhase = 'active';
  if (current.level >= table.maxLevel) phase = 'maxed';
  else if (current.level >= goalLevel) phase = 'goalReached';
  else if (daysBetween(today, profile.goalDate) < 0 || (loggedToday && today === profile.goalDate)) phase = 'datePassed';

  // How hard the days left are, and how hard the plan as set was: falling behind piles the rest onto
  // the days left (a harder grade), being ahead lightens them (an easier one).
  const difficulty = phase === 'active' && plan.status === 'ok' ? difficultyOfPlan(plan, rates) : null;
  const asSet = baseline.status === 'ok' ? difficultyOfPlan(baseline, rates) : null;
  const rank = (d: PlanDifficulty) => DIFFICULTIES.indexOf(d.level);
  const difficultyShift =
    difficulty && asSet && rank(difficulty) !== rank(asSet)
      ? rank(difficulty) > rank(asSet)
        ? stand.verdict === 'behind'
          ? { from: asSet, way: 'harder' as const }
          : null
        : stand.verdict === 'ahead'
          ? { from: asSet, way: 'easier' as const }
          : null
      : null;

  // Past what's realistic on the busiest days; or, worse, past what's possible every day (then the
  // average is what it says).
  const everyDay = plan.status === 'ok' && plan.avgStepsPerDay > MAX_STEPS_EVERY_DAY;
  const shownSteps = everyDay ? plan.avgStepsPerDay : peakSteps;
  const impossible =
    phase === 'active' && plan.status === 'ok' && peakSteps > IMPOSSIBLE_STEPS_PER_DAY
      ? { stepsPerDay: shownSteps, walkHours: shownSteps / rates.walkStepsPerHour, everyDay }
      : null;

  return {
    today,
    req,
    phase,
    replay,
    current,
    next,
    todayEntry,
    loggedToday,
    rings: {
      steps: ring(next ? Math.min(current.steps, next.steps) : 0, next?.steps ?? 0),
      flowers: ring(next ? Math.min(current.flowers, next.flowers) : 0, next?.flowers ?? 0),
    },
    custom: phase === 'maxed' && profile.customGoal ? customProgress(profile.customGoal, entries, today, loggedToday) : null,
    week:
      phase === 'active' && plan.status === 'ok'
        ? Array.from({ length: 7 }, (_, i) => {
            const date = addDaysKey(today, i);
            const f = forecast?.day[date] ?? null;
            const why = forecast?.why[date] ?? null;
            const severe = f ? severeOf(f) : [];
            if (date === today && todayEntry) return { date, steps: todayEntry.steps, flowers: todayEntry.flowers, logged: true, walk: why?.walk ?? null, ride: why?.ride ?? null, feels: f?.feelsMax ?? null, code: f?.code ?? null, severe };
            const p = plannedForDay(plan, daysBetween(planStart, date));
            return { date, steps: p.steps, flowers: p.expectedFlowers, logged: false, walk: why?.walk ?? null, ride: why?.ride ?? null, feels: f?.feelsMax ?? null, code: f?.code ?? null, severe };
          })
        : [],
    weather: (() => {
      if (!forecast) return null;
      const week = Array.from({ length: 7 }, (_, i) => forecast.why[addDaysKey(today, i)]).filter(Boolean);
      if (!week.length) return null;
      return { today: forecast.why[today] ?? null, walkGood: week.filter((d) => d.walk === 'good').length, rideGood: week.filter((d) => d.ride === 'good').length, days: week.length };
    })(),
    quest: (() => {
      const q = next ? questOf(next.task) : null;
      return q && next ? { ...q, task: next.task, toGo: replay.taskToGo } : null;
    })(),
    goal: {
      level: goalLevel,
      date: profile.goalDate,
      levelsToGo: Math.max(0, goalLevel - current.level),
      daysLeft: Math.max(0, daysBetween(today, profile.goalDate) + (loggedToday ? 0 : 1)),
    },
    plan,
    baseline,
    standing: stand,
    target: { date: planStart, isToday: !loggedToday, steps: day0.steps, flowersIfRiding: flowersOn(day0), expectedFlowers: day0.expectedFlowers },
    todayGoal,
    pace: {
      stepsPerDay: seg ? seg.stepRate : 0,
      flowersPerRideDay: seg ? seg.flowerRate : 0,
      avgStepsPerDay: plan.avgStepsPerDay,
      avgFlowersPerRideDay: plan.avgFlowersPerRideDay,
      peakStepsPerDay: peakSteps,
      peakFlowersPerRideDay: peakFlowersPerRideDay(plan),
      scale: plan.scale,
      binding: seg ? seg.binding : 'none',
    },
    time,
    rates,
    observed: observedRates(entries, rates),
    streak: streak(entries, today),
    recent: (() => {
      // Each logged day against its own target: the plan from where that day started.
      const before = new Map(replay.days.map((d) => [d.date, d] as const));
      return recentDays(entries, today, RECENT_DAYS).map(({ date, logged }) => {
        const day = before.get(date);
        if (!logged || !day) return { date, logged, hit: null, did: null };
        const e = day.entry;
        const did = planDifficulty({ steps: e.steps, flowers: e.flowers }, { steps: e.steps, flowers: e.flowers }, rates).level;
        const p = buildPlan({ start: day.before, startKey: date, goalKey: profile.goalDate, goalLevel, seasonRates, req, ...days, lines });
        if (p.status !== 'ok') return { date, logged, hit: null, did };
        const want = plannedForDay(p, 0);
        // A whisker short (the rounding on screen) still counts.
        const hit = e.steps >= want.steps * 0.98 && e.flowers >= want.expectedFlowers * 0.98;
        return { date, logged, hit, did };
      });
    })(),
    projected,
    nextMilestone: projected[0] ?? null,
    impossible,
    difficulty,
    difficultyShift,
    goalInputs: { walkRates, flowerWalkRates, walkDays: forecast?.walk, rideDays: forecast?.ride, walkFlowerDays: forecast?.flower, rhythm },
  };
}
