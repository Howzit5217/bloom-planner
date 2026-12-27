import { memo, useEffect, useState } from 'react';
import { View } from 'react-native';
import releases from '@/data/releases.json';
import { fmtDate } from '@/engine/format';
import { ReleaseChanges } from '@/features/shared/ReleaseChanges';
import { Card } from '@/ui/Card';
import { SubScreen } from '@/ui/SubScreen';
import { T } from '@/ui/T';
import { useT } from '@/i18n';

interface Release {
  version: string;
  date: string;
  changes: Array<{ title?: string; text: string }>;
}
const RELEASES: Release[] = releases;

const ReleaseCard = memo(function ReleaseCard({ release }: { release: Release }) {
  // The date follows the language.
  useT();
  return (
    <Card style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: 12 }}>
        <T v="h3" accessibilityRole="header">
          {release.version}
        </T>
        <T v="small" soft>
          {fmtDate(release.date)}
        </T>
      </View>
      <ReleaseChanges changes={release.changes} />
    </Card>
  );
});

/** Cards on the page as it slides in; the rest follow a few at a time, so opening it never stalls. */
const FIRST = 6;

/** Every version so far, newest first, with its date and changes (src/data/releases.json). */
export default function WhatsNew() {
  const { t, lang } = useT();
  const [shown, setShown] = useState(FIRST);
  useEffect(() => {
    if (shown >= RELEASES.length) return;
    const id = setTimeout(() => setShown((n) => n + 5), shown === FIRST ? 350 : 50);
    return () => clearTimeout(id);
  }, [shown]);
  return (
    <SubScreen title={t('What’s New')}>
      {lang === 'en' ? null : (
        <T v="small" soft>
          {t('These notes are in English.')}
        </T>
      )}
      {RELEASES.slice(0, shown).map((r) => (
        <ReleaseCard key={r.version} release={r} />
      ))}
    </SubScreen>
  );
}
