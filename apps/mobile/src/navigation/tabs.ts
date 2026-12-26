import type { NavigatorScreenParams } from '@react-navigation/native';
import { badgeCount } from '../notifications/badge.ts';
import { locale, translate, type Locale } from '../i18n/index.ts';
import { OVERLAY, textWidth } from '../ui/scale.ts';
import type { ActivityKey } from '../settings/recovery.ts';
import type { AppData } from '../settings/contract.ts';

// Each tab is a stack of its own. Pages inside one keep the tab bar. Decisions,
// settings and setup belong to the stack around the tabs and cover the bar.
export type AttentionRoutes = { Feed: undefined; History: ActivityKey };
export type DraftRoutes = { DraftList: undefined };
export type AutomationRoutes = { AutomationList: undefined; Automation: { id: string }; Run: { id: string; runId: string } };
export type ActivityRoutes = { Timeline: undefined; History: ActivityKey };
export type TabRoutes = {
  Attention: NavigatorScreenParams<AttentionRoutes> | undefined;
  Drafts: NavigatorScreenParams<DraftRoutes> | undefined;
  Automations: NavigatorScreenParams<AutomationRoutes> | undefined;
  Activity: NavigatorScreenParams<ActivityRoutes> | undefined;
};

// The icons of Material and SF Symbols for one meaning. Android reads its own
// from modules/air-preview/android/src/main/res/drawable.
export const tabIcons = {
  Attention: { ios: ['bell', 'bell.fill'], android: 'ic_tab_attention' },
  Drafts: { ios: ['square.and.pencil', 'square.and.pencil'], android: 'ic_tab_drafts' },
  Automations: { ios: ['bolt', 'bolt.fill'], android: 'ic_tab_automations' },
  Activity: { ios: ['clock.arrow.circlepath', 'clock.arrow.circlepath'], android: 'ic_tab_activity' },
} as const satisfies Record<keyof TabRoutes, { ios: readonly [string, string]; android: string }>;

// With four tabs a label has about 80 points. The page itself keeps the full word.
const short: Partial<Record<Locale, string>> = { nb: 'Automatikk', es: 'Automático', fr: 'Automatique', de: 'Automatik' };
export function tabLabel(name: keyof TabRoutes, language: Locale = locale): string {
  return name === 'Automations' && short[language] || translate(language, name);
}

// No badge for zero or for a number that makes no sense.
export function badge(count: number): string | undefined {
  if (!Number.isSafeInteger(count) || count <= 0) return;
  return count > 99 ? '99+' : String(count);
}

// Attention shows the number on the app icon: requests this person can decide.
// Drafts has none: nobody waits for one.
export function tabBadges(data: AppData, stopped: number) {
  return { Attention: badge(badgeCount(data)), Drafts: undefined, Automations: badge(stopped), Activity: undefined };
}

// Leaves whatever covers the tabs and shows the Attention list itself, also
// when another tab or a page inside Attention was open before.
export const attentionHome = { screen: 'Attention', params: { screen: 'Feed', pop: true } } as const;

const roots = { Attention: 'Feed', Drafts: 'DraftList', Automations: 'AutomationList', Activity: 'Timeline' } as const satisfies {
  Attention: keyof AttentionRoutes; Drafts: keyof DraftRoutes; Automations: keyof AutomationRoutes; Activity: keyof ActivityRoutes;
};
/** The same for any tab. */
export const tabHome = (tab: keyof TabRoutes) => ({ screen: tab, params: { screen: roots[tab], pop: true } });

/** Material’s 12, in a size that the phone multiplies with its text size. Never more than 1.3 times as large. */
export const labelSize = (fontScale: number) => 12 * Math.min(1, 1.3 / fontScale);

/** An iPhone on its side has each label beside its icon. There iOS lets them grow until they are cut off, and keeps the size
 * that the app started with. This is as large as all of them fit: the rest of the bar is margins and icons. */
export const sidewaysLabelSize = (labels: string[], width: number, fontScale: number) =>
  Math.floor(Math.max(12, Math.min(12 * Math.min(OVERLAY, fontScale), (width - 265) / textWidth(labels.join('')))));
