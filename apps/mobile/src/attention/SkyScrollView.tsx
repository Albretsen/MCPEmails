import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { ScrollView, type ScrollViewProps, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { space } from '../ui/Touch';
import { type Refresh, usePullToRefresh } from './PullRefresh';
import { useAttention } from './theme';

type Props = ScrollViewProps & {
  /** The paper plane pull to refresh. */
  refresh?: Refresh;
  /** Scrolls with the page, behind the plane. */
  backdrop?: ReactNode;
};

const column = 600;

/** The sky at the top of a page. One color behind the clock, the same as what a pull uncovers above the page:
 * the gradient starts below it. */
export function Sky({ children }: { children?: ReactNode }) {
  const air = useAttention();
  const { top } = useSafeAreaInsets();
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
    <View style={{ height: top, backgroundColor: air.sky }} />
    {children ?? <LinearGradient style={{ height: 340 - top }} colors={[air.sky, air.page]} />}
  </View>;
}

// The moving content covers the two fixed colors at rest. Native bounce
// exposes only the matching edge, including behind the refresh animation.
// The scroll view must be the first native child, inside a view that is not
// flattened away. The tab bar looks for it there to scroll to the top.
/** `page` is the first page of a tab: the sky, below the status bar and above the tab bar.
 * `clock` keeps scrolled text out of the status bar. */
export function SkyScrollView({ refresh, page, clock = page, ...props }: Props & { page?: boolean; clock?: boolean }) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const all: Omit<Props, 'refresh'> = page ? {
    contentInsetAdjustmentBehavior: 'never', automaticallyAdjustContentInsets: false,
    scrollIndicatorInsets: { top: inset.top, bottom: inset.bottom },
    backdrop: <Sky />,
    ...props,
    contentContainerStyle: [{
      gap: space[24], paddingTop: inset.top + 12, paddingBottom: inset.bottom + space[20],
      paddingHorizontal: Math.max(space[20], inset.left, inset.right, (width - column) / 2 + space[20]),
    }, props.contentContainerStyle],
  } : props;
  return (
    <View collapsable={false} style={{ flex: 1, backgroundColor: air.page,
      experimental_backgroundImage: `linear-gradient(${air.sky} 50%, ${air.page} 50%)` }}>
      {refresh ? <Pullable {...all} refresh={refresh} /> : <Plain {...all} />}
      {/* The same sky, cut off below the clock. Text scrolls under it, and at rest it can't be seen. */}
      {clock && <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: inset.top, backgroundColor: air.sky }} />}
    </View>
  );
}

function Plain({ contentContainerStyle, backdrop, children, ...props }: Omit<Props, 'refresh'>) {
  const air = useAttention();
  return (
    <ScrollView {...props} contentContainerStyle={[
      { flexGrow: 1, backgroundColor: air.page }, contentContainerStyle,
    ]}>{backdrop}{children}</ScrollView>
  );
}

function Pullable({ contentContainerStyle, backdrop, children, refresh, ...props }: Props) {
  const air = useAttention();
  const { page, wrap, scroll, control, drawing } = usePullToRefresh(refresh, props);
  const list = (
    <Animated.ScrollView {...props} {...scroll} refreshControl={control} contentContainerStyle={{ flexGrow: 1,
      // Android only lets a finger drag a page that can move. A short one is one pixel or two too tall.
      minHeight: wrap ? '100.1%' : undefined }}>
      <Animated.View style={[{ flexGrow: 1, backgroundColor: air.page }, contentContainerStyle, page]}>
        {backdrop}{drawing}{children}
      </Animated.View>
    </Animated.ScrollView>
  );
  return wrap ? <wrap.View style={{ flex: 1 }} gap={wrap.gap} onPull={wrap.onPull}>{list}</wrap.View> : list;
}
