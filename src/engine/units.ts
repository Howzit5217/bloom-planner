// Temperatures, in the unit the player reads them in.

/** 'auto' follows the phone: °F where the region uses it (the US and a few others), °C elsewhere. */
export type TempUnit = 'auto' | 'c' | 'f';

/** Regions that read the weather in °F. */
const FAHRENHEIT = /-(US|PR|GU|VI|AS|MP|UM|BS|BZ|KY|PW|FM|MH|LR)$/i;

/** Whether the phone's region reads temperatures in °F. */
export function regionUsesF(locale?: string): boolean {
  try {
    return FAHRENHEIT.test(locale ?? Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return false;
  }
}

/** Whether to show °F, for the player's setting. */
export const usesF = (unit: TempUnit | null | undefined, locale?: string) => unit === 'f' || ((unit ?? 'auto') === 'auto' && regionUsesF(locale));

/** °C to °F. */
export const cToF = (c: number) => (c * 9) / 5 + 32;
/** °F to °C. */
export const fToC = (f: number) => ((f - 32) * 5) / 9;

/** Whole degrees in the chosen unit. An exact half goes to the even number, as in Skydial (72.5 is 72 in both). */
export function wholeTemp(c: number, f: boolean): number {
  const v = f ? cToF(c) : c;
  const down = Math.floor(v);
  // (Adding 0 turns -0 into 0.)
  return (Math.abs(v - down - 0.5) < 1e-9 ? (down % 2 === 0 ? down : down + 1) : Math.round(v)) + 0;
}

/** A whole-degree reading in the chosen unit: "35°C", "95°F". */
export const fmtTemp = (c: number, f: boolean) => `${wholeTemp(c, f)}°${f ? 'F' : 'C'}`;
