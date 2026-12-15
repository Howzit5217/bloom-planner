import { addDays, differenceInCalendarDays, getMonth, isValid, parse } from 'date-fns';

/** Day keys are local calendar dates, yyyy-MM-dd. All maths goes through date-fns in local time. */
export type DayKey = string;

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

/**
 * A date's day key. By hand rather than date-fns's format, which is slow for something done this
 * often; the same for any real date, and like it an invalid one is an error.
 */
export const toKey = (d: Date): DayKey => {
  const y = d.getFullYear();
  if (Number.isNaN(y)) throw new RangeError('Invalid time value');
  return `${y < 1000 ? String(y).padStart(4, '0') : y}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/**
 * A day key's year, month (1-12) and day, when it's a real date written the usual way; null
 * otherwise (those go through date-fns, as before). Read by hand: date-fns's parse took a good part
 * of working out the plan, which reads dates thousands of times.
 */
const KEY = /^\d{4}-\d{2}-\d{2}$/;

function partsOf(k: DayKey): [number, number, number] | null {
  if (typeof k !== 'string' || !KEY.test(k)) return null;
  const y = +k.slice(0, 4);
  const m = +k.slice(5, 7);
  const d = +k.slice(8, 10);
  if (y < 1000 || m < 1 || m > 12 || d < 1) return null;
  const last = m === 2 ? (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28) : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return d > last ? null : [y, m, d];
}

/** Days since 1970-01-01 of a calendar date (any time zone: no clock in it). */
function dayNumber(y: number, m: number, d: number): number {
  // Howard Hinnant's days_from_civil.
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export const fromKey = (k: DayKey): Date => {
  const p = partsOf(k);
  return p ? new Date(p[0], p[1] - 1, p[2]) : parse(k, 'yyyy-MM-dd', new Date(2000, 0, 1));
};

export const isDayKey = (k: unknown): k is DayKey => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k) && isValid(fromKey(k));

export const addDaysKey = (k: DayKey, n: number): DayKey => toKey(addDays(fromKey(k), n));

/** Whole calendar days from a to b (b - a). */
export const daysBetween = (a: DayKey, b: DayKey): number => {
  const pa = partsOf(a);
  const pb = partsOf(b);
  return pa && pb ? dayNumber(pb[0], pb[1], pb[2]) - dayNumber(pa[0], pa[1], pa[2]) : differenceInCalendarDays(fromKey(b), fromKey(a));
};

/** 0-11 */
export const monthIndex = (k: DayKey): number => {
  const p = partsOf(k);
  return p ? p[1] - 1 : getMonth(fromKey(k));
};

export const todayKey = (now: Date = new Date()): DayKey => toKey(now);

/** Milliseconds until the next local midnight (DST-safe via date-fns). */
export function msUntilMidnight(now: Date = new Date()): number {
  const next = addDays(new Date(now.getFullYear(), now.getMonth(), now.getDate()), 1);
  return Math.max(1000, next.getTime() - now.getTime());
}
