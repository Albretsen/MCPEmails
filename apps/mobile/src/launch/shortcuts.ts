import { t } from '../i18n/index.ts';
import { badge, tabIcons, type TabRoutes } from '../navigation/tabs.ts';
import type { AppData, AttentionItem } from '../settings/contract.ts';

const places = { attention: 'Attention', drafts: 'Drafts', activity: 'Activity' } as const satisfies Record<string, keyof TabRoutes>;
type Place = keyof typeof places;

/** The menu of a held app icon, for a signed-in person. */
export function shortcuts(waiting: number) {
  const count = badge(waiting);
  return (Object.keys(places) as Place[]).map(id => ({
    id, title: t(places[id]), icon: tabIcons[places[id]].ios[0],
    ...(id === 'attention' && count ? { subtitle: t('{count} waiting', { count }) } : {}),
  }));
}

export type Press = { tab: keyof TabRoutes; id?: string };

/** What was pressed: something in that menu, or the widget. Any app can open the widget's link, so nothing is taken for granted. */
export function readPress(value: unknown): Press | undefined {
  const { to, id } = (value ?? {}) as { to?: unknown; id?: unknown };
  if (typeof to !== 'string' || !Object.hasOwn(places, to)) return;
  return { tab: places[to as Place], ...(to === 'attention' && typeof id === 'string' ? { id } : {}) };
}

/** The request it is about, while that one still waits. The Attention list has the others. */
export const pressedRequest = (press: Press, data: Pick<AppData, 'attention'>): AttentionItem | undefined =>
  press.id ? data.attention.find(item => item.kind === 'approval' && item.id === press.id) : undefined;
