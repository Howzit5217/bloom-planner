// The forecast's weather in words, from the WMO code: the same ones Skydial uses, so the two apps
// never say different things about one day.
type T = (english: string) => string;

export function weatherWord(code: number | null, t: T): string {
  switch (code) {
    case 0:
      return t('Sunny');
    case 1:
      return t('Mostly Sunny');
    case 2:
      return t('Partly Cloudy');
    case 45:
    case 48:
      return t('Fog');
    case 51:
      return t('Light Drizzle');
    case 53:
      return t('Drizzle');
    case 55:
      return t('Heavy Drizzle');
    case 56:
    case 57:
      return t('Freezing Drizzle');
    case 61:
      return t('Light Rain');
    case 63:
      return t('Rain');
    case 65:
      return t('Heavy Rain');
    case 66:
    case 67:
      return t('Freezing Rain');
    case 71:
      return t('Light Snow');
    case 73:
      return t('Snow');
    case 75:
      return t('Heavy Snow');
    case 77:
      return t('Snow Grains');
    case 80:
      return t('Light Showers');
    case 81:
      return t('Showers');
    case 82:
      return t('Heavy Showers');
    case 85:
      return t('Snow Showers');
    case 86:
      return t('Heavy Snow Showers');
    case 95:
      return t('Thunderstorms');
    case 96:
    case 99:
      return t('Thunderstorms With Hail');
    default:
      return t('Cloudy');
  }
}

/** A day's chance of rain shows from this much (%). */
export const SHOWN_CHANCE = 10;
