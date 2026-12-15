// The game's carry-over rules, checked on the real level table around level 100:
//   - flowers never carry over: each level's flowers count from zero;
//   - a level's quest (mushrooms, expeditions, ...) never carries over either;
//   - steps carry over up to level 100 (a lifetime total), and from level 100 on each level counts
//     only its own steps, so steps past a level's need are lost at the level-up.
import bundled from '../../data/bloom-levels.json';
import { doneFromToGo } from '../leftLog';
import { makeReq, parseLevelTable, stepsResetOnTheWay, stepsStartOver } from '../levels';
import { buildPlan, remainingWork } from '../plan';
import { applyActivity, forceLevelUp, replayLog } from '../progress';
import { ALL_RIDEABLE, entry, profile } from './helpers';

const t = parseLevelTable(bundled);
const req = makeReq(t, {});
const need = (level: number) => req(level)!;

describe('steps carry over until level 100', () => {
  it('knows where steps start again from zero', () => {
    expect(stepsStartOver(req, 98)).toBe(false);
    expect(stepsStartOver(req, 99)).toBe(false);
    expect(stepsStartOver(req, 100)).toBe(true);
    expect(stepsStartOver(req, 101)).toBe(true);
    expect(stepsStartOver(req, 110)).toBe(true);
    expect(stepsResetOnTheWay(req, 95, 100)).toBe(false);
    expect(stepsResetOnTheWay(req, 95, 101)).toBe(true);
    expect(stepsResetOnTheWay(req, 110, 111)).toBe(false);
    expect(stepsResetOnTheWay(req, 110, 112)).toBe(true);
  });

  // Steps 4,000 past the level's need while the flowers lag; the flowers finish at the end of the day.
  const waitingOnFlowers = (level: number) => applyActivity({ level, steps: need(level + 1).steps + 4000, flowers: need(level + 1).flowers - 100 }, 0, 100, req, level + 1);

  it('keeps the steps past level 99 for level 100', () => {
    const r = waitingOnFlowers(98);
    expect(r.state).toEqual({ level: 99, steps: 4000, flowers: 0 });
    expect(r.wastedSteps).toBe(0);
  });

  it('loses the steps past level 100: level 101 counts its own', () => {
    const r = waitingOnFlowers(99);
    expect(r.state).toEqual({ level: 100, steps: 0, flowers: 0 });
    expect(r.wastedSteps).toBe(4000);
  });

  it('loses the steps past every level after 100', () => {
    for (const level of [100, 105, 110]) {
      const r = waitingOnFlowers(level);
      expect(r.state).toEqual({ level: level + 1, steps: 0, flowers: 0 });
      expect(r.wastedSteps).toBe(4000);
    }
  });

  it('counts what is walked and planted after a level-up past 100 toward the next level', () => {
    // 3,000 steps over already; the flowers finish halfway through the day. The extra steps up to then
    // (3,000 + 4,000) are lost; the day's second half (4,000 steps, 1,000 flowers) counts for level 112.
    const r = applyActivity({ level: 110, steps: need(111).steps + 3000, flowers: need(111).flowers - 1000 }, 8000, 2000, req, 111);
    expect(r.state.level).toBe(111);
    expect(r.state.steps).toBeCloseTo(4000);
    expect(r.state.flowers).toBeCloseTo(1000);
    expect(r.wastedSteps).toBeCloseTo(7000);
    expect(r.wastedFlowers).toBeCloseTo(0);
  });

  it('a level-up the user reports keeps the banked steps only below 100', () => {
    expect(forceLevelUp({ level: 98, steps: need(99).steps + 3000, flowers: 50 }, req)).toEqual({ level: 99, steps: 3000, flowers: 0 });
    expect(forceLevelUp({ level: 99, steps: need(100).steps + 3000, flowers: 50 }, req)).toEqual({ level: 100, steps: 0, flowers: 0 });
    expect(forceLevelUp({ level: 110, steps: need(111).steps + 3000, flowers: 50 }, req)).toEqual({ level: 111, steps: 0, flowers: 0 });
  });

  it("what's left to the goal banks steps only toward level 100", () => {
    const bank = need(99).steps + need(100).steps + 10_000;
    const w = remainingWork({ level: 98, steps: bank, flowers: 0 }, 102, req);
    expect(w.levels.map((l) => l.steps)).toEqual([0, 0, need(101).steps, need(102).steps]);
    expect(w.flowers).toBe(need(99).flowers + need(100).flowers + need(101).flowers + need(102).flowers);
  });

  it("a day logged from the game's numbers to go counts carried steps only below 100", () => {
    // 1,000 steps past level 99's need, then 2,000 to go toward 100's: the carried 1,000 were already walked.
    expect(doneFromToGo({ level: 98, steps: need(99).steps + 1000, flowers: 0 }, 99, 'steps', 2000, req)).toBe(need(100).steps - 2000 - 1000);
    // The same at level 100: nothing carries into 101, so its count starts from zero.
    expect(doneFromToGo({ level: 99, steps: need(100).steps + 1000, flowers: 0 }, 100, 'steps', 2000, req)).toBe(need(101).steps - 2000);
  });
});

describe('flowers and quests never carry over', () => {
  it('flowers start again from zero at every level-up, below 100 and after it', () => {
    // 500 flowers past the level's need while the steps lag; the steps finish at the end of the day.
    for (const level of [50, 98, 99, 110]) {
      const r = applyActivity({ level, steps: need(level + 1).steps - 100, flowers: need(level + 1).flowers + 500 }, 100, 0, req, level + 1);
      expect(r.state).toEqual({ level: level + 1, steps: 0, flowers: 0 });
      expect(r.wastedFlowers).toBe(500);
    }
  });

  it("a level's quest count starts over at the level-up", () => {
    // Level 100 asks for 50 mushrooms; after reaching it, the old count no longer applies.
    const p = profile({ currentLevel: 99, stepsIntoLevel: 0, flowersIntoLevel: 0, goalLevel: 102, startDate: '2026-11-04' });
    const r = replayLog(p, [entry('2026-11-05', 1000, 100, { gameTaskToGo: 10 }), entry('2026-11-06', 1000, 100, { leveledUp: true, newLevel: 100 })], req, t.maxLevel);
    expect(r.days[0].taskToGo).toBe(10);
    expect(r.state.level).toBe(100);
    expect(r.taskToGo).toBeNull();
  });
});

describe('the plan follows the same rules', () => {
  it('banks steps up to level 100 and lets none carry from 100 on', () => {
    const plan = buildPlan({ start: { level: 97, steps: 0, flowers: 0 }, startKey: '2027-03-01', goalKey: '2027-08-31', goalLevel: 103, seasonRates: ALL_RIDEABLE, req });
    expect(plan.status).toBe('ok');
    const byLevel = Object.fromEntries(plan.segments.map((s) => [s.level, s]));
    for (const level of [100, 101, 102]) expect(byLevel[level].carryOut).toBe(0);
    // Each level from 101 starts from nothing.
    for (const level of [101, 102, 103]) expect(byLevel[level].startSteps).toBe(0);
    // Its steps are paced to finish with its flowers, so none are walked for nothing.
    for (const level of [101, 102, 103]) {
      const s = byLevel[level];
      expect(s.stepRate * (plan.walk.W(s.endT) - plan.walk.W(s.startT))).toBeCloseTo(s.reqSteps, 0);
    }
    for (const s of plan.segments) expect(s.startFlowers).toBe(0);
  });
});

// A real level 110 profile as the game showed it: "Walk 479,200 steps, 80,125 to go" and
// "Plant 294,900 flowers, 39,150 to go".
describe('a level 110 profile from the game', () => {
  const before = { level: 110, steps: 0, flowers: 0 };
  const at110 = {
    level: 110,
    steps: doneFromToGo(before, 110, 'steps', 80_125, req),
    flowers: doneFromToGo(before, 110, 'flowers', 39_150, req),
  };

  it('reads the same need and the same progress as the game', () => {
    expect(need(111)).toMatchObject({ steps: 479_200, flowers: 294_900 });
    expect(at110).toEqual({ level: 110, steps: 399_075, flowers: 255_750 });
    // Home's rings: 83% and 86%.
    expect(Math.floor((at110.steps / 479_200) * 100)).toBe(83);
    expect(Math.floor((at110.flowers / 294_900) * 100)).toBe(86);
    const w = remainingWork(at110, 111, req);
    expect([w.steps, w.flowers]).toEqual([80_125, 39_150]);
  });

  it('steps walked before the level-up are lost; flowers too', () => {
    // 100,000 steps and the last 39,150 flowers, both done at the end of the day: 19,875 steps too many.
    const r = applyActivity(at110, 100_000, 39_150, req, 112);
    expect(r.state).toEqual({ level: 111, steps: 0, flowers: 0 });
    expect(r.wastedSteps).toBe(19_875);
  });

  it('what is done after the level-up counts toward level 112', () => {
    // Day 1: the flowers are done, the steps are not. Extra flowers before the level-up don't count.
    const day1 = applyActivity(at110, 40_000, 40_150, req, 112);
    expect(day1.state).toEqual({ level: 110, steps: 439_075, flowers: 295_900 });
    // Day 2: 50,000 steps. Level 111 comes 40,125 steps in, and the other 9,875 are toward 112.
    const day2 = applyActivity(day1.state, 50_000, 0, req, 112);
    expect(day2.state.level).toBe(111);
    expect(day2.state.steps).toBeCloseTo(9_875);
    expect(day2.wastedSteps).toBeCloseTo(0);
  });

  it("level 112's whole need is still ahead after reaching 111", () => {
    const w = remainingWork(at110, 112, req);
    expect(w.levels.map((l) => [l.steps, l.flowers])).toEqual([
      [80_125, 39_150],
      [need(112).steps, need(112).flowers],
    ]);
  });
});
