import { type Ref, useCallback, useRef } from 'react';
import {
  type NativeScrollEvent, type NativeSyntheticEvent, Platform, type ScrollViewProps, View,
} from 'react-native';
import Animated, { useAnimatedRef, useDerivedValue, useScrollOffset } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { settledAt } from '../ui/bars.ts';
import { FlightHeader } from '../ui/SkyBackdrop';
import { ClockEdge } from '../ui/ClockEdge';
import { BarProvider, TopBar, useTopBar } from '../ui/Header';
import { useReducedMotion } from '../ui/Motion';
import { space } from '../ui/Touch';
import { type Refresh, usePullToRefresh, useScreenReader } from './PullRefresh';
import { useAttention } from './theme';

type Scroller = Parameters<ReturnType<typeof useAnimatedRef<Animated.ScrollView>>>[0];
type Props = ScrollViewProps & {
  ref?: Ref<Scroller>;
  /** The paper plane pull to refresh. */
  refresh?: Refresh;
  /** The first page of a tab: the sky, below its bar and above the tab bar. */
  page?: boolean;
  /** Keeps scrolled text out of the status bar, on a page that draws its own title. */
  clock?: boolean;
};
type Scrolled = NativeSyntheticEvent<NativeScrollEvent>;

// The scroll view must be the first native child, inside a view that is not
// flattened away. The tab bar looks for it there to scroll to the top.
export function SkyScrollView({ refresh, page, clock, contentContainerStyle, children, ref, ...props }: Props) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const own: ScrollViewProps = page ? { contentInsetAdjustmentBehavior: 'never', automaticallyAdjustContentInsets: false } : {};
  const reader = useScreenReader();
  const bar = useTopBar(reader);
  const { page: pulled, shift, wrap, scroll, control, drawing } = usePullToRefresh(refresh, { ...own, ...props }, reader,
    inset.top + (page && bar.low ? bar.height : 0));
  const scroller = useAnimatedRef<Animated.ScrollView>();
  // A list has its own hold on the scroll view.
  const hold = useCallback((node: Scroller) => {
    scroller(node);
    if (typeof ref === 'function') ref(node ?? null);
    else if (ref) ref.current = node ?? null;
  }, [scroller, ref]);
  const offset = useScrollOffset(scroller);
  // The space a pull opens is not a scroll: the title stays large below it.
  const y = useDerivedValue(() => offset.value - shift.value);
  const go = (to: number) => scroller.current?.scrollTo({ y: to, animated: !reduced });

  const size = useRef({ page: 0, window: 0 });
  /** A page never rests with its title half under the bar. */
  function settle({ nativeEvent: { contentOffset, targetContentOffset } }: Scrolled) {
    if (!page || bar.low || reader || refresh?.refreshing) return;
    // iOS says where a fling will stop. That stop has an event of its own.
    if (targetContentOffset && Math.abs(targetContentOffset.y - contentOffset.y) > 1) return;
    const to = settledAt(contentOffset.y, bar.end, size.current.page - size.current.window);
    if (to !== undefined) go(to);
  }
  const list = (
    <Animated.ScrollView {...own} scrollIndicatorInsets={page ? { top: inset.top + bar.height, bottom: inset.bottom } : undefined}
      {...props} {...scroll} ref={hold} refreshControl={control ?? props.refreshControl}
      onLayout={event => { size.current.window = event.nativeEvent.layout.height; props.onLayout?.(event); }}
      onContentSizeChange={(width, height) => { size.current.page = height; props.onContentSizeChange?.(width, height); }}
      onScrollEndDrag={event => { props.onScrollEndDrag?.(event); if (Platform.OS === 'ios') settle(event); }}
      onMomentumScrollEnd={event => { props.onMomentumScrollEnd?.(event); settle(event); }}
      contentContainerStyle={{ flexGrow: 1,
        // Android only lets a finger drag a page that can move. A short one is one pixel or two too tall.
        minHeight: wrap ? '100.1%' : undefined }}>
      <Animated.View style={[{ flexGrow: 1 }, page ? {
        gap: bar.low ? space[16] : space[24], paddingTop: inset.top + bar.above.start, paddingBottom: inset.bottom + space[20], paddingHorizontal: bar.side,
      } : null, contentContainerStyle, pulled]}>
        {drawing}<BarProvider value={page ? bar.above : null}>{children}</BarProvider>
      </Animated.View>
    </Animated.ScrollView>
  );
  return (
    <View collapsable={false} style={{ flex: 1, backgroundColor: air.page }}>
      {wrap ? <wrap.View style={{ flex: 1 }} gap={wrap.gap} onPull={wrap.onPull}>{list}</wrap.View> : list}
      <FlightHeader />
      {page ? <TopBar y={y} bar={bar} toTop={() => go(0)} /> : clock && <ClockEdge y={y} color={air.page} />}
    </View>
  );
}
