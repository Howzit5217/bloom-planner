import { useEffect, useState, type ReactNode } from 'react';
import { Image, Linking, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/theme';
import { radius } from '@/theme/tokens';
import { Icon, type IconName } from '@/ui/Icon';
import { MAX_APP_WIDTH } from '@/ui/layout';
import { PillButton } from '@/ui/PillButton';
import { T } from '@/ui/T';
import { useT } from '@/i18n';
import { atOldAddress, hasLog, readLog, takeCarried, takesLogs, writeLog } from '@/features/move/browser';
import { bringLog, CarriedSummary, moveLog } from '@/features/move/Move.web';
import { packLog, unpackLog, type CarriedLog } from '@/features/move/moveCode';

/** The browser's install prompt (Chrome, Edge, Android): not in TypeScript's DOM types yet. */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Bloom Planner's page on howzitstudio.com, at its download section. */
const SITE = 'https://howzitstudio.com/apps/bloom-planner/#get';
const ICON = `${process.env.EXPO_BASE_URL ?? ''}/apple-touch-icon.png`;

/** Opened from its own icon (home screen, dock or installed app window), not a browser tab. */
function fromIcon(): boolean {
  try {
    const shows = (mode: string) => window.matchMedia?.(`(display-mode: ${mode})`).matches === true;
    return shows('standalone') || shows('fullscreen') || shows('minimal-ui') || shows('window-controls-overlay') || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

function onIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

const onAndroid = () => /Android/.test(navigator.userAgent);

/** This page in Chrome itself (other apps' built-in browsers have no Add to Home Screen); the browser stays put if Chrome isn't there. */
const inChrome = () => {
  const here = window.location.href;
  return `intent://${here.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(here)};end`;
};

/**
 * The web version runs only from the home screen, where it opens full screen with its own icon
 * and keeps one log. In a browser tab it shows how to add it instead. While developing
 * (`expo start`) the tab gets the whole app.
 */
export function HomeScreenOnly({ children }: { children: ReactNode }) {
  const [open] = useState(() => __DEV__ || fromIcon());
  const [old] = useState(atOldAddress);
  const [carried] = useState(() => (takesLogs() ? takeCarried() : null));
  // The old address sends everyone on: from a tab, or an icon with nothing logged yet. An icon with a
  // log opens as usual, with Home's banner to move it.
  if (old && (!open || !hasLog())) return <MovedPage />;
  if (carried) return <Arriving code={carried} open={open}>{children}</Arriving>;
  return open ? <>{children}</> : <AddToHomeScreen />;
}

/** The old address: the app has moved, and a log here goes along. */
function MovedPage() {
  const { t } = useT();
  const [code, setCode] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    if (hasLog()) void packLog(readLog()).then(setCode);
  }, []);
  const text = sent
    ? t('Your log is copied. Add Bloom Planner at its new address to your Home Screen, open it from the new icon and tap Bring Your Log.')
    : code
      ? `${t('It now lives at howzitstudio.com.')} ${t('Your log comes along: tap below to copy it and open the new address.')}`
      : t('It now lives at howzitstudio.com.');
  return (
    <Page title={t('Bloom Planner Has Moved')} text={text}>
      <PillButton
        label={code ? t('Move Your Log') : t('Go to the New Address')}
        icon="home-export-outline"
        onPress={() => {
          moveLog(code);
          setSent(true);
        }}
      />
    </Page>
  );
}

/**
 * The new address, opened with a log carried in its link. From the app's icon it goes in and the app
 * opens on it. In a tab it's kept for the icon added next (Android and computers share a site's
 * storage between the two); an iPhone's Home Screen app keeps its own, so there it's pasted in the app.
 * A log here already is replaced only when asked.
 */
function Arriving({ code, open, children }: { code: string; open: boolean; children: ReactNode }) {
  const { t } = useT();
  const [log, setLog] = useState<CarriedLog | null | undefined>(undefined);
  const [answer, setAnswer] = useState<'ask' | 'yes' | 'no'>(() => (hasLog() ? 'ask' : 'yes'));
  const iphoneTab = !open && onIos();
  useEffect(() => {
    let live = true;
    void unpackLog(code).then((l) => live && setLog(l));
    return () => {
      live = false;
    };
  }, [code]);
  const put = !!log && !iphoneTab && answer === 'yes';
  useEffect(() => {
    if (!put || !log) return;
    if (open) bringLog(log);
    else writeLog(log.items);
  }, [put, log, open]);

  // Reading it, or opening the app again on it.
  if (log === undefined || (put && open)) return null;
  if (!log || answer === 'no') return open ? <>{children}</> : <AddToHomeScreen />;
  if (iphoneTab) return <AddToHomeScreen note={t('Your log is copied. Add Bloom Planner at its new address to your Home Screen, open it from the new icon and tap Bring Your Log.')} />;
  if (answer === 'ask')
    return (
      <Page title={t('Bring Your Log')} text={t('This replaces the log already here.')}>
        <CarriedSummary log={log} />
        <PillButton label={t('Bring It Here')} icon="check" onPress={() => setAnswer('yes')} />
        <PillButton label={t('Not now')} variant="ghost" size="md" onPress={() => setAnswer('no')} />
      </Page>
    );
  return <AddToHomeScreen note={t('Your log is here. Add Bloom Planner to your Home Screen and open it from the new icon.')} />;
}

/** A full-screen page: the app's icon, a title and a line, then what's asked. */
function Page({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, width: '100%', maxWidth: MAX_APP_WIDTH, backgroundColor: c.canvas, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, paddingHorizontal: 24, justifyContent: 'center', gap: 22 }}>
      <View style={{ alignItems: 'center', gap: 14 }}>
        {/* The icon it gets on the home screen. */}
        <Image source={{ uri: ICON }} accessibilityIgnoresInvertColors style={{ width: 96, height: 96, borderRadius: 24, boxShadow: `0px 8px 24px 0px ${c.shadow}` }} />
        <T v="h1" center accessibilityRole="header">
          {title}
        </T>
        <T v="body" soft center>
          {text}
        </T>
      </View>
      {children}
    </View>
  );
}

type Mode = 'ios' | 'menu' | 'prompt' | 'added';

/** How to add the app to the home screen, under a note when there is one (a log brought along). */
function AddToHomeScreen({ note }: { note?: string }) {
  const { c } = useTheme();
  const { t } = useT();
  const [mode, setMode] = useState<Mode>(() => (onIos() ? 'ios' : 'menu'));
  const [installer, setInstaller] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const offer = (e: Event) => {
      e.preventDefault();
      setInstaller(e as InstallPromptEvent);
      setMode((m) => (m === 'added' ? m : 'prompt'));
    };
    const installed = () => setMode('added');
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  const install = async () => {
    if (!installer) return;
    await installer.prompt();
    const choice = await installer.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') setMode('added');
  };

  const steps: Array<{ icon: IconName; text: string }> =
    mode === 'ios'
      ? [
          { icon: 'apple-safari', text: t('Open this page in Safari') },
          { icon: 'export-variant', text: t('Tap Share') },
          { icon: 'plus-box-outline', text: t('Tap Add to Home Screen') },
          { icon: 'flower', text: t('Open it from the new icon') },
        ]
      : mode === 'menu'
        ? [
            ...(onAndroid() ? [{ icon: 'google-chrome' as IconName, text: t('Open this page in Chrome') }] : []),
            { icon: 'dots-vertical', text: t("Open the browser's menu") },
            { icon: 'plus-box-outline', text: onAndroid() ? t('Tap Add to Home Screen or Install') : t('Choose Install or Add to Dock') },
            { icon: 'flower', text: t('Open it from the new icon') },
          ]
        : [];

  return (
    <Page title={mode === 'prompt' ? t('Install Bloom Planner') : mode === 'added' ? t('Added') : t('Add to Home Screen')} text={mode === 'added' ? t('Open it from the new icon') : t('Bloom Planner runs from its own icon, full screen, like an app.')}>
      {note ? (
        <View style={{ backgroundColor: c.leafPale, borderRadius: radius.card, padding: 14 }}>
          <T v="bodyBold" color={c.leafDeep}>
            {note}
          </T>
        </View>
      ) : null}

      {steps.length ? (
        <View style={{ backgroundColor: c.card, borderRadius: radius.card, padding: 8, boxShadow: `0px 6px 20px 0px ${c.shadow}` }}>
          {steps.map((s, i) => (
            <View key={s.icon} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 12, borderTopWidth: i ? 1 : 0, borderTopColor: c.canvasDeep }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.button, alignItems: 'center', justifyContent: 'center' }}>
                <T v="smallBold" color={c.onButton}>
                  {i + 1}
                </T>
              </View>
              <T v="bodyBold" style={{ flex: 1 }}>
                {s.text}
              </T>
              <Icon name={s.icon} size={24} color={c.leafDeep} />
            </View>
          ))}
        </View>
      ) : null}

      {mode === 'prompt' ? <PillButton label={t('Install')} icon="download" onPress={() => void install()} /> : null}
      {mode === 'menu' && onAndroid() ? <PillButton label={t('Open in Chrome')} icon="google-chrome" onPress={() => void Linking.openURL(inChrome())} /> : null}
      {mode === 'added' ? (
        <View style={{ alignItems: 'center' }}>
          <Icon name="check-circle" size={44} color={c.leafDeep} />
        </View>
      ) : null}
      {onAndroid() ? <PillButton label={t('Get the Android App')} icon="android" variant="ghost" size="md" onPress={() => void Linking.openURL(SITE)} /> : null}
    </Page>
  );
}
