import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { type ComponentType, createContext, type ReactNode, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type AccessibilityActionEvent, AppState, Platform, type PressableProps, StyleSheet, Text, useWindowDimensions, View, type ViewProps } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Easing, type SharedValue, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { panel, useAttention } from '../attention/theme';
import { fill } from './Air';
import { haptic } from './haptics';
import { useReducedMotion } from './Motion';
import { BUTTON, follow, icon, letGo, past, type Side } from './swipe.ts';
import { SymbolView, type SymbolViewProps } from './Symbol';
import { Touch } from './Touch';

export type RowAction = {
  id: string; label: string; icon: SymbolViewProps['name'];
  /** `destructive` is red and comes last in the menu. `main` is what the app suggests. */
  kind?: 'main' | 'destructive';
  /** The row stays in the list and goes back to its place at once: Open, or Edit. */
  stays?: boolean;
  /** False: it didn't happen, and a swiped row comes back. */
  press: () => void | Promise<boolean>;
};

type Item = { id: string; label: string; icon: string; red: boolean;
  /** Takes the row away. The iPhone puts a held row back first. */
  moves: boolean };
// An older build has no menu. The swipes and the page of the row still do everything.
const HoldMenu = requireOptionalNativeModule<{ ready?: boolean }>('HoldMenu')?.ready
  ? requireNativeView('HoldMenu') as ComponentType<ViewProps & { items: Item[]; radius: number; onPick: (event: { nativeEvent: { id: string } }) => void }>
  : null;

/** Which row of the list this is (TabList). A name for a row that outlives it. */
export const RowKey = createContext<string | undefined>(undefined);
const Named = createContext<Pick<PressableProps, 'accessibilityActions' | 'onAccessibilityAction' | 'onLongPress' | 'delayLongPress'>>({});
/** The hold gesture and named screen reader actions go on the same Pressable as the tap. */
export const useRowActions = () => useContext(Named);

type Row = { key?: string; close: () => void };
let standing: Row | undefined;
/** Puts the row that stands open back, unless it is this one. True when there was one. */
export function closeRow(except?: string) {
  if (!standing || (except !== undefined && standing.key === except)) return false;
  standing.close();
  return true;
}
// Where a row went out. Undo brings it back in from there.
const went = new Map<string, Side>();

const OUT = 180;
const out = { duration: OUT, easing: Easing.out(Easing.quad) };
const home = { mass: 1, stiffness: 320, damping: 36, overshootClamping: true };
const { lift } = haptic;
// Android's own back swipe starts at both edges of the screen, the iPhone's at the left one.
const edges = { left: -12, right: Platform.OS === 'android' ? -12 : 0 };

function go(x: SharedValue<number>, to: number, calm: boolean, velocity = 0) {
  'worklet';
  x.value = calm ? to : withSpring(to, { ...home, velocity });
}

const color = (action?: RowAction) => action?.kind === 'destructive' ? fill.danger : fill.solid;

/** What a swipe uncovers. It stays under the row until the row stands open, and only then it can be pressed. */
function Behind({ id, action, side, x, settled, room, stands, press }: {
  id: string; action: RowAction; side: Side; stands: boolean; press: () => void;
  x: SharedValue<number>; settled: SharedValue<number>;
  /** How wide it is. */
  room: SharedValue<number>;
}) {
  const look = useAnimatedStyle(() => {
    const { size, opacity, at } = icon(Math.max(0, x.value * side), settled.value, room.value);
    return { opacity, transform: [{ translateX: side * (at - room.value / 2) }, { scale: size }] };
  });
  return <Animated.View pointerEvents={stands ? 'auto' : 'none'} accessibilityElementsHidden={!stands}
    importantForAccessibility={stands ? 'auto' : 'no-hide-descendants'} onLayout={event => { room.value = event.nativeEvent.layout.width; }}
    style={[s.behind, side > 0 ? { left: 0 } : { right: 0 }, look]}>
    <Touch testID={id + '-' + action.id} accessibilityRole="button" onPress={press} style={s.button}>
      <SymbolView name={action.icon} size={24} tintColor="#fff" />
      <Text numberOfLines={1} maxFontSizeMultiplier={1.5} style={s.label}>{action.label}</Text>
    </Touch>
  </Animated.View>;
}

/** A row that can be swiped both ways and held to select it, or for a menu if there's no selection.
 * A screen reader gets all the actions by name.
 * Give it a `key` that changes with what the row shows: a swipe or a menu then never acts on something newer than what was seen. */
export function RowActions({ id, lead, trail, menu, off = false, children }: {
  /** For tests: the row itself is `id`, its actions `id-<action id>`. */
  id: string;
  /** Swiped to the right. All the way does it at once. */
  lead?: RowAction;
  /** Swiped to the left. All the way does it at once. */
  trail?: RowAction;
  /** Available actions. If present, Select takes over the hold gesture. */
  menu?: RowAction[];
  /** No swipes or menus while selecting. */
  off?: boolean;
  children: ReactNode;
}) {
  const air = useAttention();
  const calm = useReducedMotion();
  const key = useContext(RowKey);
  const window = useWindowDimensions();
  const [from] = useState(() => calm || !key ? undefined : went.get(key));
  const x = useSharedValue(from ? from * window.width : 0);
  const width = useSharedValue(0);
  const leadRoom = useSharedValue(BUTTON);
  const trailRoom = useSharedValue(BUTTON);
  const armed = useSharedValue(false);
  const settled = useSharedValue(0);
  // The swipe under way: where the finger came down, where the row was, and the side it belongs to.
  const swipe = useSharedValue<{ finger: number; at: number; side: Side }>({ finger: 0, at: 0, side: 1 });
  // The icons are drawn once someone touches the row. A long list has many rows nobody swipes.
  const [touched, touch] = useState(false);
  const [open, setOpen] = useState<Side | 0>(0);
  const busy = useRef(false);
  const mounted = useRef(false);
  const latest = useRef({ lead, trail, menu });
  latest.current = { lead, trail, menu };
  const row = useRef<Row>({ close: () => {} });

  const back = useCallback(() => {
    go(x, 0, calm);
    settled.value = 0;
  }, [x, settled, calm]);
  const fold = useCallback(() => {
    if (standing === row.current) standing = undefined;
    setOpen(0);
  }, []);
  useLayoutEffect(() => { row.current.key = key; row.current.close = () => { fold(); back(); }; }, [key, fold, back]);
  useEffect(() => {
    mounted.current = true;
    if (key) went.delete(key);
    if (from) go(x, 0, false);
    const own = row.current;
    return () => { mounted.current = false; if (standing === own) standing = undefined; };
  }, []);
  const over = off || (open > 0 ? !lead : open < 0 && !trail);
  useEffect(() => { if (over) row.current.close(); }, [over]);

  /** `moving`: the finger let go and the row is already on its way. */
  const act = useCallback((action: RowAction | undefined, side?: Side, moving = false) => {
    fold();
    if (busy.current) return;
    if (!action || !side || action.stays) {
      if (side) back();
      void action?.press();
      return;
    }
    busy.current = true;
    touch(true);
    if (calm) back();
    else if (!moving) {
      settled.value = 1;
      x.value = withTiming(side * (width.value || window.width), out);
    }
    const stay = () => {
      busy.current = false;
      if (!mounted.current) return;
      if (key) went.delete(key);
      back();
    };
    // Out of sight first, and a frame to spare. Its place in the list closes after that. Done even when the row is gone by then: it was asked for.
    setTimeout(() => {
      if (key && !calm) went.set(key, side);
      const answer = action.press();
      // The list normally takes the row away. One that is still there after a moment comes back, never an empty place.
      if (answer) void answer.then(done => { if (done) setTimeout(stay, 600); else stay(); }, stay);
      else stay();
    }, calm ? 0 : OUT + 20);
  }, [x, width, settled, calm, key, window.width, back, fold]);
  const sideOf = (action: string) => action === latest.current.lead?.id ? 1 : action === latest.current.trail?.id ? -1 : undefined;
  const chosen = useCallback((name: string) => {
    const { menu, lead, trail } = latest.current;
    act([...menu ?? [], lead, trail].find(action => action?.id === name), sideOf(name));
  }, [act]);

  const alone = useCallback(() => { if (standing !== row.current) closeRow(); }, []);
  const swiped = useCallback((end: 'act' | 'open' | 'close', side: Side) => {
    if (end === 'act') return act(side > 0 ? latest.current.lead : latest.current.trail, side, true);
    if (end === 'close') return fold();
    alone();
    standing = row.current;
    setOpen(side);
  }, [act, fold, alone]);
  const [canLead, canTrail] = [!!lead, !!trail];
  const [leadStays, trailStays] = [!!lead?.stays, !!trail?.stays];
  const pan = usePanGesture(useMemo(() => ({
    enabled: !off && (canLead || canTrail), maxPointers: 1, hitSlop: edges,
    // Down before it is sideways belongs to the list.
    activeOffsetX: [-10, 10] as [number, number], failOffsetY: [-8, 8] as [number, number],
    onBegin: ({ absoluteX }: { absoluteX: number }) => {
      'worklet';
      swipe.value = { ...swipe.value, finger: absoluteX };
      scheduleOnRN(touch, true);
    },
    onActivate: ({ absoluteX }: { absoluteX: number }) => {
      'worklet';
      const at = x.value;
      swipe.value = { ...swipe.value, at, side: Math.abs(at) > 1 ? at > 0 ? 1 : -1 : absoluteX >= swipe.value.finger ? 1 : -1 };
      scheduleOnRN(alone);
    },
    onUpdate: ({ translationX }: { translationX: number }) => {
      'worklet';
      const { at, side } = swipe.value;
      if (side > 0 ? !canLead : !canTrail) return;
      x.value = follow(at + translationX, side, width.value);
      const now = past(x.value, armed.value, width.value, side > 0 ? leadRoom.value : trailRoom.value);
      if (now === armed.value) return;
      armed.value = now;
      settled.value = calm ? Number(now) : withTiming(Number(now), { duration: 160, easing: Easing.out(Easing.quad) });
      scheduleOnRN(lift);
    },
    onDeactivate: ({ velocityX, canceled }: { velocityX: number; canceled: boolean }) => {
      'worklet';
      const { side } = swipe.value;
      const room = side > 0 ? leadRoom.value : trailRoom.value;
      const end = canceled || (side > 0 ? !canLead : !canTrail) ? 'close' : letGo(x.value, velocityX, side, armed.value, room);
      armed.value = false;
      if (end === 'act' && !calm && !(side > 0 ? leadStays : trailStays)) x.value = withTiming(side * width.value, out);
      else {
        go(x, end === 'open' ? side * room : 0, calm, velocityX);
        settled.value = 0;
      }
      scheduleOnRN(swiped, end, side);
    },
  }), [off, canLead, canTrail, leadStays, trailStays, calm, x, width, leadRoom, trailRoom, armed, settled, swipe, alone, swiped]));

  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const [leadColor, trailColor] = [color(lead), color(trail)];
  const uncovered = useAnimatedStyle(() => ({ backgroundColor: x.value > 0 ? leadColor : x.value < 0 ? trailColor : 'transparent' }));
  const selectable = menu?.some(action => action.id === 'select');
  const named = useMemo(() => {
    // Keep this handler mounted through the switch to selection. Pressability
    // checks for it on release to suppress the tap that would uncheck the row.
    const hold = selectable ? { delayLongPress: 390, onLongPress: () => {
      if (open || busy.current || AppState.currentState !== 'active') return;
      haptic.select();
      chosen('select');
    } } : {};
    if (off) return hold;
    const all = [...menu ?? [], lead, trail].filter((action, i, list) => action && list.findIndex(other => other?.id === action.id) === i) as RowAction[];
    return all.length ? { ...hold, accessibilityActions: all.map(({ id, label }) => ({ name: id, label })),
      onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) => chosen(nativeEvent.actionName) } : {};
  }, [off, open, selectable, lead, trail, menu, chosen]);
  const items = selectable || off || open ? [] : [...menu ?? []].sort((a, b) => Number(a.kind === 'destructive') - Number(b.kind === 'destructive'))
    .map(({ id, label, icon, kind, stays }): Item => ({ id, label, icon: typeof icon === 'string' ? icon : icon.ios ?? '', red: kind === 'destructive',
      moves: !stays && (id === lead?.id || id === trail?.id) }));
  const content = <Named.Provider value={named}>{children}</Named.Provider>;
  return <Animated.View onLayout={event => { width.value = event.nativeEvent.layout.width; }} style={[s.box, uncovered]}>
    {touched && lead && <Behind id={id} action={lead} side={1} x={x} settled={settled} room={leadRoom} stands={open === 1} press={() => { haptic.press(); act(lead, 1); }} />}
    {touched && trail && <Behind id={id} action={trail} side={-1} x={x} settled={settled} room={trailRoom} stands={open === -1} press={() => { haptic.press(); act(trail, -1); }} />}
    <GestureDetector gesture={pan}>
      <Animated.View collapsable={false} style={[{ backgroundColor: air.paper }, moved]}>
        {HoldMenu && !selectable ? <HoldMenu items={items} radius={panel.borderRadius} style={{ backgroundColor: air.paper }}
          onPick={({ nativeEvent }) => chosen(nativeEvent.id)}>{content}</HoldMenu> : content}
        {!!open && <Touch accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={() => row.current.close()} />}
      </Animated.View>
    </GestureDetector>
  </Animated.View>;
}

const s = StyleSheet.create({
  box: { overflow: 'hidden' },
  behind: { position: 'absolute', top: 0, bottom: 0, minWidth: BUTTON, maxWidth: '60%' },
  button: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 12 },
  label: { color: '#fff', fontSize: 14, fontWeight: '600' },
});
