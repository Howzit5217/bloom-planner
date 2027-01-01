import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { allowQuietDelete, quietDeleteAllowed } from '@/services/pikmin';
import { useApp } from '@/store/app';
import { T } from '@/ui/T';
import { Toggle } from '@/ui/Toggle';
import { useT } from '@/i18n';

/**
 * Delete Screenshots After Logging: the screenshot a day is logged from goes, with no question. On
 * only while Android allows that, which can be taken back in the phone's settings at any time.
 */
export function DeleteShotsToggle() {
  const { t } = useT();
  const on = useApp((s) => s.settings.deleteShots);
  const updateSettings = useApp((s) => s.updateSettings);
  const [allowed, setAllowed] = useState(true);
  const [missing, setMissing] = useState<'pictures' | 'media' | null>(null);

  useEffect(() => {
    const check = () => void quietDeleteAllowed().then(setAllowed);
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
  }, []);

  return (
    <View style={{ gap: 6 }}>
      <Toggle
        label={t('Delete Screenshots After Logging')}
        hint={t("When you log a day from a screenshot, the screenshot is deleted from your pictures, with no question from Android. Turning this on opens Android's settings once, to allow it.")}
        value={on && allowed}
        onChange={async (next) => {
          setMissing(null);
          if (next) {
            const r = await allowQuietDelete();
            setAllowed(r === 'allowed');
            if (r !== 'allowed') {
              setMissing(r);
              return;
            }
          }
          await updateSettings({ deleteShots: next });
        }}
      />
      {missing ? (
        <T v="caption" soft>
          {missing === 'pictures'
            ? t("To delete screenshots, Bloom Planner needs to see all your pictures. Allow all photos for it in your phone's settings.")
            : t('Media management is still off for Bloom Planner, so Android would ask each time. Turn this on again to allow it.')}
        </T>
      ) : null}
    </View>
  );
}
