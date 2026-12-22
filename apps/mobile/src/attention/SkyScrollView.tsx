import type { ReactNode } from 'react';
import { ScrollView, type ScrollViewProps, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { type Refresh, usePullToRefresh } from './PullRefresh';
import { useAttention } from './theme';

type Props = ScrollViewProps & {
  /** The paper plane pull to refresh. */
  refresh?: Refresh;
  /** Scrolls with the page, behind the plane. */
  backdrop?: ReactNode;
};

// The moving content covers the two fixed colors at rest. Native bounce
// exposes only the matching edge, including behind the refresh animation.
export function SkyScrollView({ refresh, ...props }: Props) {
  const air = useAttention();
  return (
    <View style={{ flex: 1, backgroundColor: air.page }}>
      <View pointerEvents="none" style={{
        position: 'absolute', top: 0, left: 0, right: 0, height: '50%', backgroundColor: air.sky,
      }} />
      {refresh ? <Pullable {...props} refresh={refresh} /> : <Plain {...props} />}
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
    <Animated.ScrollView {...props} {...scroll} refreshControl={control} contentContainerStyle={{ flexGrow: 1 }}>
      <Animated.View style={[{ flexGrow: 1, backgroundColor: air.page }, contentContainerStyle, page]}>
        {backdrop}{drawing}{children}
      </Animated.View>
    </Animated.ScrollView>
  );
  return wrap ? <wrap.View style={{ flex: 1 }} gap={wrap.gap} onPull={wrap.onPull}>{list}</wrap.View> : list;
}
