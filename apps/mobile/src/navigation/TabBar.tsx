import { createNativeBottomTabNavigator, type NativeBottomTabNavigationOptions } from '@react-navigation/bottom-tabs/unstable';
import { useIsFocused } from '@react-navigation/native';
import { type ReactNode, useEffect } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { type EdgeInsets, SafeAreaProvider, useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from 'react-native-screens/experimental';
import { useAttention } from '../attention/theme';
import { useStoppedAutomations } from '../automations/Automations';
import { fill } from '../ui/Air';
import type { AppData } from '../settings/contract';
import { tabBack } from './back';
import { tabBadges, tabIcons, labelSize, sidewaysLabelSize, tabLabel, type TabRoutes } from './tabs';

// The system's own bar: UITabBarController on iOS, Liquid Glass from iOS 26,
// and Material's bottom navigation on Android. Nothing here is drawn by us.
export const Tab = createNativeBottomTabNavigator<TabRoutes>();

/** Mount it below AutomationsProvider: one badge comes from there. */
export function SystemTabs({ data, reduced, hidden, children }: {
  data: AppData; reduced: boolean; hidden: boolean; children: ReactNode;
}) {
  const air = useAttention();
  const { width, height, fontScale } = useWindowDimensions();
  const fontSize = Platform.OS === 'android' ? labelSize(fontScale)
    : width > height ? sidewaysLabelSize((Object.keys(tabIcons) as (keyof TabRoutes)[]).map(name => tabLabel(name)), width, fontScale) : undefined;
  const badges = tabBadges(data, useStoppedAutomations());
  return <Tab.Navigator backBehavior={tabBack(Platform.OS)} screenOptions={({ route }) => options(route.name, { air, badges, reduced, hidden, fontSize })}>{children}</Tab.Navigator>;
}

function options(name: keyof TabRoutes, { air, badges, reduced, hidden, fontSize }: {
  air: ReturnType<typeof useAttention>; badges: ReturnType<typeof tabBadges>; reduced: boolean; hidden: boolean; fontSize?: number;
}): NativeBottomTabNavigationOptions {
  const icon = tabIcons[name];
  return {
    title: tabLabel(name), headerShown: false,
    // Android names only the open tab when there are four or more.
    tabBarLabelVisibilityMode: 'labeled',
    tabBarIcon: ({ focused }) => Platform.OS === 'ios'
      ? { type: 'sfSymbol', name: icon.ios[focused ? 1 : 0] } : { type: 'image', source: { uri: icon.android } },
    // Material’s own bar doesn’t grow its labels, and an upright iPhone doesn’t either. Without a limit they are cut off.
    tabBarLabelStyle: fontSize ? { fontSize } : undefined,
    tabBarBadge: badges[name],
    // One color for every tab: iOS paints all badges like the open tab's.
    tabBarBadgeStyle: { backgroundColor: fill.solid, color: '#fff' },
    tabBarActiveTintColor: air.blue, tabBarBlurEffect: 'systemDefault',
    tabBarStyle: { display: hidden ? 'none' : 'flex', ...Platform.OS === 'android' && { backgroundColor: air.paper } },
    tabBarVisibilityAnimationEnabled: !reduced,
    // Our pages handle their own insets, measured by TabPane.
    overrideScrollViewContentInsetAdjustmentBehavior: false,
  };
}

// The room above the bar, as the last tab measured it. A new tab starts from it: starting from
// the room outside the bar, its content jumped up when the measure came in.
let last: { insets: EdgeInsets; width: number; height: number } | undefined;
function Remember({ width, height }: { width: number; height: number }) {
  const insets = useSafeAreaInsets();
  useEffect(() => { last = { insets, width, height }; }, [insets, width, height]);
  return null;
}

// Measures the safe area again inside the tab, so every `inset.bottom` in it
// ends above the bar. iOS content scrolls under the glass. Android's bar is
// opaque and covers its content, so there the page itself ends at the bar.
export function TabPane({ children, toast }: { children: ReactNode; toast?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const frame = useSafeAreaFrame();
  const focused = useIsFocused();
  const { width, height } = frame;
  const known = last?.width === width && last.height === height ? last.insets : insets;
  const pane = <SafeAreaProvider initialMetrics={{ insets: known, frame }}><Remember width={width} height={height} />{children}{focused && toast}</SafeAreaProvider>;
  return Platform.OS === 'android' ? <SafeAreaView edges={{ bottom: true }} insetType="interface">{pane}</SafeAreaView> : pane;
}
