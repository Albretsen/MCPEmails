import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { useIsFocused } from '@react-navigation/native';
import { type ComponentType, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, AppState, Platform, RefreshControl, StyleSheet, Text, useWindowDimensions, View,
  type ScrollViewProps, type ViewProps,
} from 'react-native';
import Animated, {
  type ScrollEvent, type SharedValue, useAnimatedProps, useAnimatedScrollHandler, useAnimatedStyle,
  useDerivedValue, useEvent, useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { t } from '../i18n/index.ts';
import { useReducedMotion } from '../ui/Motion';
import {
  advance, finish, gap, grab, move, pose, READY, release, resting, still, thread, type Pull,
} from './pull.ts';
import { feedback, useAttention } from './theme';

export type Refresh = {
  /** Only for a refresh the person pulled for. See usePullRefresh. */
  refreshing: boolean;
  onRefresh: () => void;
  /** The last check did not get through: no fly-off. */
  failed?: boolean;
};

const AnimatedPath = Animated.createAnimatedComponent(Path);
const ios = Platform.OS === 'ios';
const LAYER = 320;

// iOS reports the pull as a negative offset. Android needs our own parent view,
// which older builds do not have: those keep the system spinner.
type PullEvent = { phase: 'begin' | 'move' | 'end' | 'cancel'; pull: number };
const PullView = Platform.OS === 'android' && requireOptionalNativeModule<{ pullView?: boolean }>('AirPreview')?.pullView
  ? Animated.createAnimatedComponent(requireNativeView('AirPreview') as ComponentType<
    ViewProps & { gap: number; onPull?: (event: PullEvent) => void }>)
  : null;

function useScreenReader() {
  const [on, set] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isScreenReaderEnabled().then(value => { if (live) set(value); }, () => {});
    const listener = AccessibilityInfo.addEventListener('screenReaderChanged', set);
    return () => { live = false; listener.remove(); };
  }, []);
  return on;
}

type Drive = { state: SharedValue<Pull>; loop: SharedValue<{ id: number; on: boolean }>; rested: () => void };

// Frames run only while something is pulled, checking or leaving.
function wake({ state, loop, rested }: Drive) {
  'worklet';
  if (loop.value.on || resting(state.value)) return;
  const id = loop.value.id + 1;
  loop.value = { id, on: true };
  let last = 0;
  const tick = (now: number) => {
    if (loop.value.id !== id || !loop.value.on) return;
    const next = advance(state.value, last ? Math.min(50, now - last) : 0);
    last = now;
    if (next.armed && !state.value.armed) scheduleOnRN(feedback);
    state.value = next;
    if (resting(next)) {
      loop.value = { id, on: false };
      scheduleOnRN(rested);
    } else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function apply(drive: Drive, next: Pull) {
  'worklet';
  const before = drive.state.value;
  if (next === before) return;
  drive.state.value = next;
  if (next.armed && !before.armed) scheduleOnRN(feedback);
  wake(drive);
}

export function usePullToRefresh(refresh: Refresh | undefined, props: Pick<ScrollViewProps,
  'contentInset' | 'contentInsetAdjustmentBehavior'>) {
  const air = useAttention();
  const safe = useSafeAreaInsets();
  const calm = useReducedMotion();
  const reader = useScreenReader();
  const focused = useIsFocused();
  const drawn = !!refresh && !reader && (ios || !!PullView);

  const state = useSharedValue(still);
  const loop = useSharedValue({ id: 0, on: false });
  const latest = useRef({ refresh, reader, focused });
  latest.current = { refresh, reader, focused };
  const mounted = useRef(false);
  const request = useRef<{ seen: boolean } | null>(null);
  const [asked, ask] = useState(0);
  // Android only: lets an upward drag close the open space before the list moves.
  const [open, setOpen] = useState(false);

  const start = useCallback(() => {
    if (!mounted.current) return;
    request.current = { seen: false };
    // A call or a system gesture that ends the touch is not a decision to refresh.
    if (AppState.currentState === 'active') {
      if (latest.current.reader) AccessibilityInfo.announceForAccessibility(t('Checking for updates…'));
      latest.current.refresh?.onRefresh();
    }
    if (PullView) setOpen(true);
    ask(count => count + 1);
  }, []);
  const rested = useCallback(() => {
    if (mounted.current && !request.current) setOpen(false);
  }, []);

  // One render after asking, `refreshing` is true or the refresh never began.
  const refreshing = !!refresh?.refreshing;
  const failed = !!refresh?.failed;
  useEffect(() => {
    if (!request.current) return;
    if (refreshing) {
      request.current.seen = true;
      return;
    }
    const { seen } = request.current;
    request.current = null;
    if (latest.current.reader && latest.current.focused && seen) {
      AccessibilityInfo.announceForAccessibility(failed ? t('Updates paused') : t('Done'));
    }
    const ok = seen && !failed;
    scheduleOnUI(() => {
      'worklet';
      state.value = finish(state.value, ok);
    });
  }, [asked, refreshing, failed, state]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => () => scheduleOnUI(() => {
    'worklet';
    // Stops the frame loop on unmount, or when a screen reader takes over.
    loop.value = { id: loop.value.id + 1, on: false };
    state.value = still;
  }), [drawn, loop, state]);
  useEffect(() => { setOpen(false); }, [drawn]);

  // With automatic insets the page rests at a negative offset. The safe area is
  // the least it can be; a header or a bar adds to it, seen when a drag starts from rest.
  const base = props.contentInset;
  const automatic = ios && props.contentInsetAdjustmentBehavior !== undefined
    && props.contentInsetAdjustmentBehavior !== 'never';
  const least = (base?.top ?? 0) + (automatic ? safe.top : 0);
  const settled = useSharedValue(0);
  const coasting = useSharedValue(false);
  useEffect(() => { settled.value = 0; }, [least, settled]);
  const rest = useDerivedValue(() => Math.max(least, settled.value), [least]);

  const drive = { state, loop, rested };
  const scrolled = useAnimatedScrollHandler({
    onBeginDrag: (event: ScrollEvent) => {
      if (automatic && !coasting.value) settled.value = Math.max(settled.value, -event.contentOffset.y);
      apply(drive, grab(state.value));
    },
    onScroll: (event: ScrollEvent) => { apply(drive, move(state.value, -event.contentOffset.y - rest.value)); },
    onEndDrag: () => {
      const next = release(state.value);
      const go = next.mode === 'load' && state.value.mode !== 'load';
      apply(drive, next);
      if (go) scheduleOnRN(start);
    },
    onMomentumBegin: () => { coasting.value = true; },
    onMomentumEnd: () => { coasting.value = false; },
  }, [automatic]);
  const pulled = useEvent<PullEvent>(event => {
    'worklet';
    if (event.phase === 'begin') return apply(drive, grab(state.value));
    const moved = move(state.value, event.pull);
    if (event.phase === 'move') return apply(drive, moved);
    const next = release(moved, event.phase === 'cancel');
    const go = next.mode === 'load' && moved.mode !== 'load';
    apply(drive, next);
    if (go) scheduleOnRN(start);
  }, ['onPull']);

  // iOS has already moved the page by the pull itself.
  const page = useAnimatedStyle(() => ({
    transform: [{ translateY: ios ? state.value.shift : state.value.shift + state.value.pull }],
  }));
  const { top = 0, left = 0, bottom = 0, right = 0 } = base ?? {};
  const inset = useAnimatedProps(() => ({
    contentInset: { top, left, right, bottom: bottom + (state.value.room ? READY : 0) },
  }), [top, left, right, bottom]);

  return {
    drawn, page, wrap: PullView && refresh ? { View: PullView, gap: open ? READY : 0, onPull: drawn ? pulled : undefined } : null,
    scroll: drawn && ios ? { onScroll: scrolled, scrollEventThrottle: 1, animatedProps: inset, alwaysBounceVertical: true }
      : { nestedScrollEnabled: drawn || undefined },
    control: refresh && !drawn ? <RefreshControl refreshing={refreshing} onRefresh={start}
      progressViewOffset={safe.top} tintColor={air.blue} colors={[air.blue]} /> : undefined,
    drawing: (drawn ? <Plane state={state} rest={rest} top={safe.top} calm={calm} /> : null) as ReactNode,
  };
}

// Behind the page's text and above its sky. The layer cancels the page's own
// movement, so the pose is in screen points and still scrolls away with the page.
function Plane({ state, rest, top, calm }: {
  state: SharedValue<Pull>; rest: SharedValue<number>; top: number; calm: boolean;
}) {
  const air = useAttention();
  const { width } = useWindowDimensions();
  const at = useDerivedValue(() => pose(state.value, width, top, calm), [width, top, calm]);
  const layer = useAnimatedStyle(() => ({ transform: [{ translateY: -gap(state.value) - rest.value }] }));
  const line = useAnimatedProps(() => {
    const { x, y, size, air: wind, thread: opacity } = at.value;
    return { opacity, d: opacity ? thread(state.value.clock, x, y, size, wind) : 'M0 0' };
  });
  const plane = useAnimatedStyle(() => ({
    opacity: at.value.plane,
    transform: [
      { translateX: at.value.x - 12 }, { translateY: at.value.y - 29 },
      { rotate: at.value.tilt + 'deg' }, { scale: at.value.size },
    ],
  }));
  const words = useAnimatedStyle(() => ({
    opacity: at.value.words, transform: [{ translateY: at.value.y + 14 }],
  }));
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[s.layer, layer]}>
      <Svg width={width} height={LAYER} style={StyleSheet.absoluteFill}>
        <AnimatedPath animatedProps={line} stroke={air.dark ? '#b4ccff' : '#2143c8'} strokeOpacity={air.dark ? .7 : .42}
          strokeWidth={1.5} strokeLinecap="round" fill="none" />
      </Svg>
      <Animated.Image accessible={false} style={[s.plane, plane]}
        source={air.dark ? require('../ui/glider-night.png') : require('../ui/glider.png')} />
      {calm && <Animated.View style={[s.words, words]}>
        <Text numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ fontSize: 14, color: air.body }}>{t('Checking for updates…')}</Text>
      </Animated.View>}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  layer: { position: 'absolute', top: 0, left: 0, right: 0, height: LAYER },
  plane: { position: 'absolute', top: 0, left: 0, width: 62, height: 32.13, transformOrigin: [12, 29, 0] },
  words: { position: 'absolute', top: 0, left: 20, right: 20, alignItems: 'center' },
});
