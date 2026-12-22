import { badgeCount } from '../notifications/badge.ts';
import type { ActivityKey } from '../settings/recovery.ts';
import type { AppData } from '../settings/contract.ts';

// Each tab is a stack of its own. Pages inside one keep the tab bar. Decisions,
// settings and setup belong to the stack around the tabs and cover the bar.
export type AttentionRoutes = { Feed: undefined; History: ActivityKey };
export type AutomationRoutes = { AutomationList: undefined };
export type ActivityRoutes = { Timeline: undefined; History: ActivityKey };
export type TabRoutes = { Attention: undefined; Automations: undefined; Activity: undefined };

// The icons of Material and SF Symbols for one meaning. Android reads its own
// from modules/air-preview/android/src/main/res/drawable.
export const tabIcons = {
  Attention: { ios: ['bell', 'bell.fill'], android: 'ic_tab_attention' },
  Automations: { ios: ['bolt', 'bolt.fill'], android: 'ic_tab_automations' },
  Activity: { ios: ['clock.arrow.circlepath', 'clock.arrow.circlepath'], android: 'ic_tab_activity' },
} as const satisfies Record<keyof TabRoutes, { ios: readonly [string, string]; android: string }>;

// No badge for zero or for a number that makes no sense.
export function badge(count: number): string | undefined {
  if (!Number.isSafeInteger(count) || count <= 0) return;
  return count > 99 ? '99+' : String(count);
}

// Attention shows the number on the app icon: requests this person can decide.
export function tabBadges(data: AppData, stopped: number) {
  return { Attention: badge(badgeCount(data)), Automations: badge(stopped), Activity: undefined };
}

// Leaves whatever covers the tabs and shows the Attention list itself, also
// when another tab or a page inside Attention was open before.
export const attentionHome = { screen: 'Attention', params: { screen: 'Feed', pop: true } } as const;

// Identifies whose numbers a shared value holds. Another person or workspace
// on this phone never sees them.
export function workspaceKey(environment: string, { user, workspaceId }: Pick<AppData, 'user' | 'workspaceId'>) {
  return JSON.stringify([environment, user.id, workspaceId]);
}
