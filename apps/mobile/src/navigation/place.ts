import { createContext, useCallback, useContext, useState } from 'react';
import type { NavigationState, PartialState } from '@react-navigation/native';
import { memory, type Memory } from '../approval/memory.ts';
import type { AppData } from '../settings/contract.ts';
import type { Guide } from '../onboarding/progress.ts';

/**
 * Where one account is in one workspace: the tab, the pages on it, a search and
 * a filter. The app lock takes every screen away, and this brings them back.
 * Ids and search words only, in memory only. It is gone on sign-out, for another
 * account, when another workspace is chosen and when the app is closed.
 */
export const places = memory();

const Current = createContext<Memory | undefined>(undefined);
export const PlaceProvider = Current.Provider;
export const usePlace = () => useContext(Current);

/** State of a screen that is still there after a lock. */
export function useKept<T>(key: string, initial: T) {
  const place = usePlace();
  const [value, setValue] = useState<T>(() => place?.get<T>(key) ?? initial);
  const keep = useCallback((next: T) => { place?.set(key, next); setValue(next); }, [place, key]);
  return [value, keep] as const;
}

type Saved = NavigationState | PartialState<NavigationState>;
// A sheet asks for a choice, and a tap on a notification can carry one. Neither
// may be waiting when the app opens again: that takes a new tap.
const passing = ['Ask'];
const once = ['choice', 'sheet', 'notificationTicket', 'edit'];

/** The pages to open again, without anything that was asked or answered on them. */
export function pagesOf(state: Saved | undefined): PartialState<NavigationState> | undefined {
  if (!state) return;
  const open = state.routes[state.index ?? state.routes.length - 1];
  const routes = state.routes.filter(route => !passing.includes(route.name)).map(({ name, params, state: inner }) => {
    const kept = params && Object.fromEntries(Object.entries(params).filter(([key]) => !once.includes(key)));
    // `screen` and `params` were one jump to a page. The pages inside say where that led.
    if (kept && inner) { delete kept.screen; delete kept.params; }
    return { name, ...(kept && Object.keys(kept).length ? { params: kept } : {}), ...(inner ? { state: pagesOf(inner as Saved) } : {}) };
  });
  if (!routes.length) return;
  const at = state.routes.filter(route => !passing.includes(route.name)).indexOf(open);
  return { routes, index: at < 0 ? routes.length - 1 : at } as PartialState<NavigationState>;
}

/** What was on screen, for a return so soon that no unlock is asked. */
type Glance = { owner: string; id?: string; guide: Guide; data?: AppData; page?: { key: string; value: unknown } };
let last: Glance | undefined;
export const glance = {
  // The default workspace gets its id once it is shown. It is still the same one.
  keep(value: Omit<Glance, 'data' | 'page'>) {
    const same = last?.owner === value.owner && (last.id ?? value.id) === value.id ? last : undefined;
    last = { ...value, data: same?.data, page: same?.page };
  },
  /** What the open page last read. Nothing when it has closed. */
  page(key: string, value?: unknown) { if (last && (value !== undefined || last.page?.key === key)) last.page = value === undefined ? undefined : { key, value }; },
  /** The same page after a return: shown while it is read again, and never acted on before that. */
  again: <T>(key: string) => last?.page?.key === key ? last.page.value as T : undefined,
  /** The latest answer of the server. Without a visit it belongs to nobody. */
  data(owner: string, data: AppData) { if (last?.owner === owner) last.data = data; },
  /** Only for the same person, and only while the session says the lock was never needed. */
  take: (owner: string, resumed: boolean) => resumed && last?.owner === owner ? last : undefined,
  drop() { last = undefined; },
};
