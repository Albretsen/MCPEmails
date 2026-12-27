import { useIsFocused } from '@react-navigation/native';
import { type ComponentProps, type ComponentType, createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { type NativeScrollEvent, type NativeSyntheticEvent, type SectionBase, SectionList, type SectionListProps, StyleSheet, type ViewProps } from 'react-native';
import Animated, { type EntryAnimationsValues, type ExitAnimationsValues, FadeIn, LayoutAnimationConfig, withTiming } from 'react-native-reanimated';
import { SkyScrollView } from '../attention/SkyScrollView';
import { usePullRefresh } from '../settings/usePullRefresh';
import { bottomBar } from './bottomBar.ts';
import { glide, gliding } from './JoinedCard';
import { useReducedMotion } from './Motion';
import { closeRow, RowKey } from './RowActions';
import { cellKeys, type Change, firstRows, nextRows } from './rows.ts';
import { space } from './Touch';

const reveal = FadeIn.duration(140);
// The gap closes from the bottom, at the pace the rows below move up.
const shut = ({ currentHeight }: ExitAnimationsValues) => {
  'worklet';
  return { initialValues: { height: currentHeight }, animations: { height: withTiming(0, gliding) } };
};
const unfold = ({ targetHeight }: EntryAnimationsValues) => {
  'worklet';
  return { initialValues: { height: 0 }, animations: { height: withTiming(targetHeight, gliding) } };
};

type Rows = {
  change: Change;
  /** The change is on screen. A row that is drawn or dropped later was only scrolled to. */
  shown: boolean;
  /** Until then a tap may be meant for a row that just moved away. */
  quiet: number;
};
const Movement = createContext<{ rows: { current: Rows }; calm: boolean; moves: boolean } | null>(null);

type LeavingProps = ComponentProps<typeof LayoutAnimationConfig> & { leaves: () => boolean };
/** Whether a row closes or is just gone is known when it goes, not before. */
const Leaving = class extends LayoutAnimationConfig {
  componentWillUnmount() {
    if (!(this.props as LeavingProps).leaves()) super.componentWillUnmount();
  }
} as unknown as ComponentType<LeavingProps>;

function Cell({ cellKey, style, children, ...props }: ViewProps & { cellKey: string; children?: ReactNode }) {
  const { rows, moves, calm } = useContext(Movement)!;
  const [enter] = useState(() => {
    const { shown, change } = rows.current;
    if (shown || calm) return undefined;
    if (change.fade) return reveal;
    return change.come.has(cellKey) ? unfold : undefined;
  });
  return <RowKey.Provider value={cellKey}>
    <Leaving skipExiting leaves={() => !rows.current.shown && rows.current.change.gone.has(cellKey)}>
      <Animated.View onLayout={props.onLayout} onFocusCapture={props.onFocusCapture} style={[style, s.cell]}
        layout={moves ? glide : undefined} exiting={calm ? undefined : shut} entering={enter}
        // A tap outside the row that stands open only closes it.
        onStartShouldSetResponderCapture={() => Date.now() < rows.current.quiet || closeRow(cellKey)}>
        {children}
      </Animated.View>
    </Leaving>
  </RowKey.Provider>;
}

/** The list on the first page of a tab: the sky, the title that scrolls away, and the paper plane pull to refresh.
 * Rows that come and go move, when their section has a `key`. */
export function TabList<Item, Group>({ refresh, refreshing, failed, paused, ...props }: Omit<SectionListProps<Item, Group>,
  'refreshControl' | 'onRefresh' | 'refreshing' | 'renderScrollComponent' | 'stickySectionHeadersEnabled' | 'CellRendererComponent' | 'keyExtractor'> & {
  keyExtractor: (item: Item, index: number) => string;
  refresh: () => void; refreshing: boolean;
  /** The last check did not get through. */
  failed: boolean;
  /** No pull to refresh for now, while rows are being selected. */
  paused?: boolean;
}) {
  const pull = usePullRefresh(refresh, refreshing, failed);
  const calm = useReducedMotion();
  const focused = useIsFocused();
  // The last row can be scrolled above the bar with the choice.
  const bar = useSyncExternalStore(bottomBar.subscribe, bottomBar.get);
  const { sections, keyExtractor } = props;
  const keys = useMemo(() => cellKeys(sections as readonly SectionBase<Item>[], keyExtractor), [sections]);
  const rows = useRef<Rows>(undefined);
  rows.current ??= { change: firstRows(keys), shown: false, quiet: 0 };
  const change = nextRows(rows.current.change, keys);
  if (change !== rows.current.change) rows.current = { ...rows.current, change, shown: false };
  useEffect(() => {
    rows.current!.shown = true;
    if (change.moved) rows.current!.quiet = Date.now() + 350;
  }, [change]);
  useEffect(() => { if (!focused) closeRow(); }, [focused]);
  const moves = !calm && change.glide;
  const movement = useMemo(() => ({ rows: rows as { current: Rows }, calm, moves }), [calm, moves]);
  return <Movement.Provider value={movement}>
    <SectionList {...props} stickySectionHeadersEnabled={false} contentContainerStyle={[{ gap: 0 }, !!bar && { paddingBottom: bar + space[20] }, props.contentContainerStyle]}
      CellRendererComponent={Cell} onScrollBeginDrag={(event: NativeSyntheticEvent<NativeScrollEvent>) => { closeRow(); props.onScrollBeginDrag?.(event); }}
      renderScrollComponent={scroll => <SkyScrollView {...scroll} page refresh={{ ...pull, paused }} />} />
  </Movement.Provider>;
}

const s = StyleSheet.create({ cell: { overflow: 'hidden' } });
