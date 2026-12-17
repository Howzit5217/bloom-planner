import { useEffect, useState, type ReactElement } from 'react';
import { TextInput, View } from 'react-native';
import { fmtDate } from '@/engine/format';
import { useApp } from '@/store/app';
import { useTheme } from '@/theme/theme';
import { font, radius } from '@/theme/tokens';
import { Banner } from '@/ui/Banner';
import { PillButton } from '@/ui/PillButton';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { useT } from '@/i18n';
import { atOldAddress, copyText, hasLog, openNewAddress, readLog, takesLogs, writeLog } from './browser';
import { packLog, unpackLog, type CarriedLog } from './moveCode';

/** This browser's log, packed to carry, and packed again whenever it changes. */
export function usePackedLog(enabled = true): string | null {
  const profile = useApp((s) => s.profile);
  const entriesRev = useApp((s) => s.entriesRev);
  const settings = useApp((s) => s.settings);
  const location = useApp((s) => s.location);
  const climate = useApp((s) => s.climate);
  const seasons = useApp((s) => s.seasonRates);
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (enabled && hasLog()) void packLog(readLog()).then((c) => live && setCode(c));
    return () => {
      live = false;
    };
  }, [enabled, profile, entriesRev, settings, location, climate, seasons]);
  return code;
}

/** Copies the log and opens the new address carrying it (in one tap: browsers allow both only then). */
export function moveLog(code: string | null) {
  if (code) void copyText(code);
  openNewAddress(code);
}

/** Home's banner at the old address: the app has moved, and the log goes with it. */
export function useMoveBanner(): ReactElement | null {
  const { t } = useT();
  const [old] = useState(atOldAddress);
  const code = usePackedLog(old);
  const [sent, setSent] = useState(false);
  if (!old) return null;
  return (
    <Banner
      icon="home-export-outline"
      tone="nectar"
      title={t('Bloom Planner Has Moved')}
      text={sent ? t('Your log is copied. Add Bloom Planner at its new address to your Home Screen, open it from the new icon and tap Bring Your Log.') : `${t('It now lives at howzitstudio.com.')} ${t('Your log comes along: tap below to copy it and open the new address.')}`}
      action={
        code
          ? {
              label: t('Move Your Log'),
              onPress: () => {
                moveLog(code);
                setSent(true);
              },
            }
          : undefined
      }
    />
  );
}

/** A carried log's days and goal, to check before it goes in. */
export function CarriedSummary({ log }: { log: CarriedLog }) {
  const { c } = useTheme();
  const { t, tn } = useT();
  return (
    <View style={{ backgroundColor: c.leafPale, borderRadius: radius.card, padding: 14, gap: 2 }}>
      <T v="bodyBold" color={c.leafDeep}>
        {tn(log.days, '{n} day logged', '{n} days logged')}
      </T>
      {log.goalDate ? <T v="small">{t('Goal by {date}', { date: fmtDate(log.goalDate) })}</T> : null}
    </View>
  );
}

/** Puts a carried log in place and opens the app on it. */
export function bringLog(log: CarriedLog) {
  writeLog(log.items);
  window.location.reload();
}

/** On the welcome page at the new address: paste the log copied at the old one. */
export function BringLogButton() {
  const { t } = useT();
  const [shown] = useState(takesLogs);
  const [open, setOpen] = useState(false);
  if (!shown) return null;
  return (
    <>
      <PillButton label={t('Bring Your Log')} icon="clipboard-arrow-down-outline" variant="ghost" size="md" onPress={() => setOpen(true)} />
      <BringLogSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

function BringLogSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { c } = useTheme();
  const { t } = useT();
  const [text, setText] = useState('');
  const [log, setLog] = useState<CarriedLog | null>(null);
  const [bad, setBad] = useState(false);

  const take = async (pasted: string) => {
    setText(pasted);
    const found = pasted.trim() ? await unpackLog(pasted) : null;
    setLog(found);
    setBad(!!pasted.trim() && !found);
  };
  const paste = async () => {
    try {
      await take(await navigator.clipboard.readText());
    } catch {
      // Not allowed: the box below takes a paste instead.
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('Bring Your Log')}>
      <View style={{ gap: 14 }}>
        <T v="body">{t('Moved from the old address? Paste the log copied there.')}</T>
        <PillButton label={t('Paste')} icon="clipboard-arrow-down-outline" variant="secondary" size="md" onPress={() => void paste()} />
        <TextInput
          accessibilityLabel={t('Or paste it here')}
          value={text}
          onChangeText={(v) => void take(v)}
          placeholder={t('Or paste it here')}
          placeholderTextColor={c.inkSoft + '99'}
          autoCorrect={false}
          autoCapitalize="none"
          style={{ fontFamily: font.body, fontSize: 16, color: c.ink, backgroundColor: c.tile, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14 }}
        />
        {bad ? <T v="small" color={c.alert}>{t("That isn't a log copied from Bloom Planner.")}</T> : null}
        {log ? (
          <>
            <CarriedSummary log={log} />
            {hasLog() ? <T v="small">{t('This replaces the log already here.')}</T> : null}
            <PillButton label={t('Bring It Here')} icon="check" onPress={() => bringLog(log)} />
          </>
        ) : null}
      </View>
    </Sheet>
  );
}
