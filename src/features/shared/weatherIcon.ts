import type { IconName } from '@/ui/Icon';

/** The forecast's weather as an icon, from the WMO code: the same kinds Skydial draws. */
export function weatherIcon(code: number | null): IconName {
  if (code == null) return 'minus';
  if (code <= 1) return 'weather-sunny';
  if (code === 2) return 'weather-partly-cloudy';
  if (code === 45 || code === 48) return 'weather-fog';
  if (code >= 95) return 'weather-lightning-rainy';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'weather-snowy';
  if (code === 65 || code === 67 || code === 82) return 'weather-pouring';
  if (code >= 51 && code <= 82) return 'weather-rainy';
  return 'weather-cloudy';
}
