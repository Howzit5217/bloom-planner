import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Keyboard, Modal, Platform, Pressable, TextInput, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/theme';
import { SPRING } from '@/theme/tokens';
import { MAX_APP_WIDTH } from './layout';
import { ScrollRail, useScrollRail } from './ScrollRail';
import { dropSheet, putSheet } from './sheetLayer';
import { T } from './T';
import { t } from '@/i18n';
import { shadow } from './shadow';

interface Props {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** false for content that scrolls itself (the time wheels), so the two never fight. */
  scroll?: boolean;
}

/** Pulled down this far (points), or flicked down this fast (points a second), a sheet closes. */
const CLOSE_PULL = 110;
const CLOSE_SPEED = 900;
/** The sheet's colour carries on this far below it, so no gap shows as it springs up or the keyboard moves. */
const FOOT = 480;
/** How a sheet follows the keyboard. */
const FOLLOW = { duration: 200, easing: Easing.out(Easing.cubic) };
/** The space kept between the box being typed in and the keyboard. */
const KEYBOARD_GAP = 20;

/** Bottom sheet on a soft scrim; springs up, fades away, and swipes down by its handle to close. */
export function Sheet(props: Props) {
  const { visible, onClose } = props;
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  const id = useId();
  // On Android it's drawn in the app's own window (sheetLayer); the web has its own way, a Modal.
  const inApp = Platform.OS === 'android';
  const panel = mounted ? <Panel {...props} onGone={() => setMounted(false)} /> : null;
  useLayoutEffect(() => {
    if (!inApp) return;
    if (panel) putSheet(id, panel);
    else dropSheet(id);
  });
  useEffect(() => () => dropSheet(id), [id]);
  if (inApp || !panel) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      {/* A modal can be a window of its own: its gestures need a root of their own. */}
      <GestureHandlerRootView style={{ flex: 1 }}>{panel}</GestureHandlerRootView>
    </Modal>
  );
}

/** The sheet itself and its scrim, from opening to having slid away (`onGone`). */
function Panel({ visible, onClose, onGone, title, children, scroll = true }: Props & { onGone: () => void }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screen } = useWindowDimensions();
  // Out of sight below the screen until its height is known.
  const y = useSharedValue(screen);
  const fade = useSharedValue(0);
  const tall = useSharedValue(0);

  /** Measured: it comes up from just below the edge, and goes back to there, however tall it is. */
  const onPanel = (e: LayoutChangeEvent) => {
    const first = tall.get() === 0;
    tall.set(e.nativeEvent.layout.height);
    if (!first || !visible) return;
    y.set(e.nativeEvent.layout.height);
    y.set(withSpring(0, SPRING));
  };

  useEffect(() => {
    // A box being typed in on the page, or in the sheet, lets go of the keyboard.
    Keyboard.dismiss();
    if (visible) {
      if (tall.get() > 0) y.set(withSpring(0, SPRING));
      fade.set(withTiming(1, { duration: 180 }));
    } else {
      fade.set(withTiming(0, { duration: 160 }));
      y.set(
        withTiming((tall.get() || screen) + 40, { duration: 220 }, (done) => {
          if (done) scheduleOnRN(onGone);
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Android's back button closes it (with the keyboard up, the first press lowers that).
  useEffect(() => {
    if (Platform.OS !== 'android' || !visible) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [visible, onClose]);

  // Pulled down by its handle (or the title beside it): far enough, or with a flick, and it closes;
  // otherwise it springs back. The scrim lightens as it goes.
  const pull = useSharedValue(0);
  const speed = useSharedValue(0);
  const drag = usePanGesture({
    activeOffsetY: [-8, 8],
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet';
      pull.set(Math.max(0, e.translationY));
      speed.set(e.velocityY);
      y.set(pull.get());
      fade.set(1 - Math.min(0.85, pull.get() / 420));
    },
    onDeactivate: () => {
      'worklet';
      if (pull.get() > CLOSE_PULL || (speed.get() > CLOSE_SPEED && pull.get() > 12)) {
        scheduleOnRN(onClose);
      } else {
        y.set(withSpring(0, SPRING));
        fade.set(withTiming(1, { duration: 140 }));
      }
      pull.set(0);
      speed.set(0);
    },
  });

  const sheet = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const scrim = useAnimatedStyle(() => ({ opacity: fade.value }));
  const rail = useScrollRail();
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const onScroll = useAnimatedScrollHandler((e) => rail.track(e));

  // Typing: the sheet rests on the keyboard while it's up, and comes back down with it. It goes by where
  // the keyboard's top is, less the edge the sheet's own foot already clears. (Not KeyboardAvoidingView:
  // told of a change and of the keyboard going in one go, it left the sheet up in mid-air.)
  const lift = useSharedValue(0);
  const under = useRef({ box: 0, top: null as number | null });
  const rest = () => {
    const { box, top } = under.current;
    lift.set(withTiming(top == null ? 0 : Math.max(0, box - top - insets.bottom), FOLLOW));
  };
  const follow = useRef(rest);
  useEffect(() => {
    follow.current = rest;
  });
  const room = useAnimatedStyle(() => ({ paddingBottom: lift.value }));
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      under.current.top = e.endCoordinates.screenY;
      follow.current();
      // Once it's there, the box being typed in scrolls clear of the keyboard.
      setTimeout(() => {
        const input = TextInput.State.currentlyFocusedInput() as unknown as { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;
        input?.measureInWindow?.((_x, top, _w, h) => {
          const over = top + h + KEYBOARD_GAP - e.endCoordinates.screenY;
          if (over > 0) scrollRef.current?.scrollTo({ y: rail.y.get() + over, animated: true });
        });
      }, FOLLOW.duration + 60);
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      under.current.top = null;
      follow.current();
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [rail, scrollRef]);

  return (
    <Animated.View
      pointerEvents={visible ? 'auto' : 'none'}
      onLayout={(e) => {
        under.current.box = e.nativeEvent.layout.height;
        if (under.current.top != null) rest();
      }}
      style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' }, room]}
    >
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.scrim }, scrim]}>
        <Pressable accessibilityLabel={t('Close')} accessibilityRole="button" style={{ flex: 1 }} onPress={onClose} />
      </Animated.View>
      <Animated.View
        accessibilityViewIsModal
        onLayout={onPanel}
        style={[
          {
            backgroundColor: c.canvas,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingTop: 10,
            paddingBottom: insets.bottom + 16,
            maxHeight: '88%',
            // On a wide screen the sheet keeps the app's width, centred under it.
            width: '100%',
            maxWidth: MAX_APP_WIDTH,
            alignSelf: 'center',
            ...shadow(`0px -6px 28px 0px ${c.shadow}`),
          },
          sheet,
        ]}
      >
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: -FOOT, height: FOOT, backgroundColor: c.canvas }} />
        <GestureDetector gesture={drag}>
          <View style={{ marginTop: -10, paddingTop: 10 }}>
            <View style={{ alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: c.divider, marginBottom: 10 }} />
            <T v="h2" style={{ paddingHorizontal: 22, marginBottom: 8 }} accessibilityRole="header">
              {title}
            </T>
          </View>
        </GestureDetector>
        {scroll ? (
          <View style={{ flexShrink: 1 }}>
            <Animated.ScrollView ref={scrollRef} onScroll={onScroll} onContentSizeChange={rail.onContentSizeChange} onLayout={rail.onLayout} scrollEventThrottle={16} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 8, gap: 16 }}>
              {children}
            </Animated.ScrollView>
            <ScrollRail rail={rail} scrollRef={scrollRef} />
          </View>
        ) : (
          <View style={{ paddingHorizontal: 22, paddingBottom: 8, gap: 16 }}>{children}</View>
        )}
      </Animated.View>
    </Animated.View>
  );
}
