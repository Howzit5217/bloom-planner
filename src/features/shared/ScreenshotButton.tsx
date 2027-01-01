import { useEffect, useRef, useState } from 'react';
import { AppState, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { fmt } from '@/engine/format';
import { finishShot, nameOnShot, readProfileShot, sameName, type ProfileShot } from '@/engine/profileShot';
import type { ReqFn } from '@/engine/types';
import { allowPictures, canDeleteScreenshots, canOpenPikmin, deleteScreenshot, forgetPicture, newestPictureSince, openPikmin, type ShotSource } from '@/services/pikmin';
import { pickScreenshotText, readScreenshotText, type ScreenshotText } from '@/services/screenshotText';
import { useTheme } from '@/theme/theme';
import { Icon } from '@/ui/Icon';
import { PillButton } from '@/ui/PillButton';
import { BloomLoader } from '@/ui/skia/BloomLoader';
import { T } from '@/ui/T';
import { useT } from '@/i18n';

interface Props {
  /** The player's Pikmin Bloom name; the screenshot must show the same one. */
  name: string | null;
  /** No name yet: the screenshot's becomes it. */
  onName?: (name: string) => void;
  /** What it shows, and where the screenshot came from (to delete it once the day is logged). */
  onRead: (shot: ProfileShot, source: ShotSource | null) => void;
  /** That screenshot was deleted from here. */
  onDeleted?: () => void;
  req: ReqFn;
  maxLevel: number;
}

type Note = { ok: boolean; text: string } | null;

/** How long after opening the game a screenshot is still looked for on coming back. */
const WAIT_MS = 20 * 60_000;
/** A quick read still shows its flower this long, so it doesn't just flash. */
const LEAST_SHOWN_MS = 1100;
/** The finished flower stays a moment before the result. */
const DONE_HOLD_MS = 450;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * "Read a Screenshot": pick a screenshot of the Pikmin Bloom profile and fill in the level and
 * what's left from it, read on the device. It checks the name on it is the player's. On Android,
 * "Open Pikmin Bloom" opens the game instead; take a screenshot of the profile there, come back, and
 * the screenshot is found and read with no picking.
 */
export function ScreenshotButton({ name, onName, onRead, onDeleted, req, maxLevel }: Props) {
  const { c } = useTheme();
  const { t } = useT();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  // How far the screenshot's reading has got (the flower's petals), or null when nothing is being read.
  const [reading, setReading] = useState<number | null>(null);
  // The screenshot just read, to delete from the phone's pictures if wanted, and how that went.
  const [shot, setShot] = useState<ShotSource | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [gone, setGone] = useState<Note>(null);
  const readFrom = useRef(0);
  // When the game was opened from here: a screenshot saved since then is the one to read.
  const openedAt = useRef<number | null>(null);
  const latest = useRef<(r: ScreenshotText) => void>(() => {});

  const progress = (k: number) => {
    if (k === 0) readFrom.current = Date.now();
    setReading(k);
  };

  /** Read: the full flower a moment (and long enough to be seen at all), then what it found. */
  const finish = async (r: ScreenshotText) => {
    if (readFrom.current && !('error' in r)) {
      setReading(1);
      await wait(Math.max(DONE_HOLD_MS, LEAST_SHOWN_MS - (Date.now() - readFrom.current)));
    }
    readFrom.current = 0;
    setReading(null);
    setBusy(false);
    latest.current(r);
  };

  const apply = (r: ScreenshotText) => {
    // Read (or tried and failed): it can be deleted now. Not picked, or no reader here: nothing to delete.
    setShot(canDeleteScreenshots && r.source && (!('error' in r) || r.error === 'failed') ? r.source : null);
    setGone(null);
    if ('error' in r) {
      if (r.error === 'unsupported') setNote({ ok: false, text: t('Reading screenshots works in the installed app.') });
      else if (r.error === 'failed') setNote({ ok: false, text: t("That screenshot couldn't be read. Try a clearer one.") });
      return;
    }
    // The badge reads poorly at times: the level is trusted only when the bars and what's left fit it.
    const shot = finishShot(readProfileShot(r.lines, maxLevel), req, maxLevel);
    if (shot.level == null && shot.stepsToGo == null && shot.flowersToGo == null) {
      setNote({ ok: false, text: t('That doesn\'t look like your Pikmin Bloom profile. Open the profile, take the screenshot there and try again.') });
      return;
    }
    // Someone else's profile is no use: the name has to match.
    const seen = name ? nameOnShot(name, r.lines) : false;
    if (name && !seen && shot.name && !sameName(name, shot.name)) {
      setNote({ ok: false, text: t('This profile belongs to {seen}, not {name}.', { seen: shot.name, name }) });
      return;
    }
    if (!name && shot.name) onName?.(shot.name);
    onRead(shot, r.source ?? null);
    const parts = [
      shot.level != null ? t('Level {level}', { level: shot.level }) : null,
      shot.stepsToGo == null ? null : shot.stepsToGo === 0 ? t('Steps done') : t('{n} steps to go', { n: fmt(shot.stepsToGo) }),
      shot.flowersToGo == null ? null : shot.flowersToGo === 0 ? t('Flowers done') : t('{n} flowers to go', { n: fmt(shot.flowersToGo) }),
      shot.quest == null ? null : shot.quest.toGo === 0 ? t('Quest done') : t('Quest: {n} to go', { n: fmt(shot.quest.toGo) }),
    ].filter(Boolean);
    const checked = seen ? ` ${t('Name checked.')}` : !name && shot.name ? ` ${t('Name saved: {name}.', { name: shot.name })}` : name ? ` ${t("The name didn't come through, so check it's your profile.")}` : '';
    setNote({ ok: true, text: `${parts.join(' · ')}.${checked}` });
  };

  /** Starting again: the last screenshot's result and its delete button go. */
  const clear = () => {
    setNote(null);
    setShot(null);
    setGone(null);
  };

  const remove = async () => {
    if (!shot || deleting) return;
    setDeleting(true);
    const r = await deleteScreenshot(shot).catch(() => 'failed' as const);
    setDeleting(false);
    // Android asked first, and the answer was no: as it was.
    if (r === 'canceled') return;
    if (r === 'deleted' || r === 'missing') {
      setShot(null);
      onDeleted?.();
    }
    setGone(
      r === 'deleted'
        ? { ok: true, text: t('Screenshot deleted.') }
        : r === 'missing'
          ? { ok: false, text: t('That screenshot is no longer among your pictures.') }
          : r === 'denied'
            ? { ok: false, text: t('To delete it, Bloom Planner needs to see your pictures.') }
            : { ok: false, text: t("The screenshot couldn't be deleted. Delete it in your gallery instead.") },
    );
  };

  const read = async () => {
    if (busy) return;
    clear();
    setBusy(true);
    const r = await pickScreenshotText(progress).catch(() => ({ error: 'failed' as const }));
    await finish(r);
  };

  const openGame = async () => {
    if (busy) return;
    clear();
    // Asked first, so the question doesn't wait on coming back.
    const access = await allowPictures();
    if (access === 'none') {
      setNote({ ok: false, text: t('To find the screenshot, Bloom Planner needs to see your pictures. Pick a Screenshot works without that.') });
      return;
    }
    // Only pictures picked one by one: a new screenshot wouldn't be among them.
    if (access === 'limited') {
      setNote({ ok: false, text: t("Bloom Planner can see only the pictures you chose, so a new screenshot stays hidden from it. Allow all photos for it in your phone's settings, or use Pick a Screenshot.") });
      return;
    }
    const at = Date.now();
    if (!openPikmin()) {
      setNote({ ok: false, text: t("Pikmin Bloom isn't on this phone.") });
      return;
    }
    openedAt.current = at;
    setNote({ ok: true, text: t('Take a screenshot of your profile in Pikmin Bloom, then come back here.') });
  };

  // The latest `apply` (its props as they are now), for a reading that ends after a re-render and for
  // the listener below, set up once.
  useEffect(() => {
    latest.current = apply;
  });

  // Back from the game: the newest screenshot since it was opened, read as if it had been picked.
  useEffect(() => {
    if (!canOpenPikmin) return;
    const sub = AppState.addEventListener('change', (state) => {
      const at = openedAt.current;
      if (state !== 'active' || at == null) return;
      if (Date.now() - at > WAIT_MS) {
        openedAt.current = null;
        return;
      }
      void (async () => {
        const found = await newestPictureSince(at);
        if (!found) {
          setNote({ ok: false, text: t('No new screenshot yet. Take one of your profile in Pikmin Bloom, then come back.') });
          return;
        }
        openedAt.current = null;
        setBusy(true);
        progress(0);
        const r = await readScreenshotText(found.uri, progress).catch(() => ({ error: 'failed' as const }));
        forgetPicture(found.uri);
        await finish({ ...r, source: found.source });
      })();
    });
    return () => sub.remove();
    // Set up once: `latest` and `t` keep it current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={{ gap: 8 }}>
      {canOpenPikmin ? (
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <PillButton label={t('Open Pikmin Bloom')} icon="open-in-new" variant="secondary" size="md" onPress={() => void openGame()} disabled={reading != null} style={{ flexGrow: 1 }} />
          <PillButton label={t('Pick a Screenshot')} icon="image-search-outline" variant="secondary" size="md" onPress={() => void read()} disabled={reading != null} style={{ flexGrow: 1 }} />
        </View>
      ) : (
        <PillButton label={t('Read a Screenshot')} icon="image-search-outline" variant="secondary" size="md" onPress={() => void read()} disabled={reading != null} />
      )}
      {reading != null ? (
        <Animated.View entering={FadeIn.duration(200)} accessibilityRole="progressbar" accessibilityLabel={t('Reading the screenshot…')} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <BloomLoader progress={reading} size={44} />
          <T v="small" soft style={{ flex: 1 }}>
            {t('Reading the screenshot…')}
          </T>
        </Animated.View>
      ) : note ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <Icon name={note.ok ? 'check-circle' : 'alert-circle'} size={18} color={note.ok ? c.leaf : c.alert} />
          <T v="small" soft style={{ flex: 1 }}>
            {note.text}
          </T>
        </View>
      ) : null}
      {shot && reading == null ? (
        <PillButton label={t('Delete Screenshot')} icon="trash-can-outline" variant="ghost" size="sm" onPress={() => void remove()} disabled={deleting} style={{ alignSelf: 'flex-start' }} accessibilityHint={t('Deletes the screenshot just read from your pictures.')} />
      ) : null}
      {gone ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
          <Icon name={gone.ok ? 'check-circle' : 'alert-circle'} size={18} color={gone.ok ? c.leaf : c.alert} />
          <T v="small" soft style={{ flex: 1 }}>
            {gone.text}
          </T>
        </View>
      ) : null}
    </View>
  );
}
