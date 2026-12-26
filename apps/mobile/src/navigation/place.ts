import { createContext, useCallback, useContext, useState } from 'react';
import type { NavigationState, PartialState } from '@react-navigation/native';
import type { Memory } from '../approval/memory.ts';
import type { AppData } from '../settings/contract.ts';
import type { Guide } from '../onboarding/progress.ts';

/** `at`: when it last changed, or when the app was left. */
export type Place = { workspace: string; at: number; values: Record<string, unknown> };
export const placeKey = 'copy/place';

/**
 * Where one account is in one workspace: the tab, the pages on it, a search and
 * a filter. The app lock takes every screen away, and this brings them back. So
 * does the first start after the app was closed, as far as src/storage/start.ts
 * lets it. Ids and search words only. One workspace at a time, and nothing is
 * left after a sign-out.
 */
export function placeIn(mine: Memory, workspace: string, now = Date.now): Memory {
  const values = () => {
    const place = mine.get<Place>(placeKey);
    return place?.workspace === workspace ? place.values : {};
  };
  return {
    get: <T,>(key: string) => values()[key] as T | undefined,
    set(key, value) {
      const { [key]: _old, ...rest } = values();
      mine.set(placeKey, { workspace, at: now(), values: value === undefined ? rest : { ...rest, [key]: value } } satisfies Place);
    },
    all: <T,>(prefix: string) => Object.entries(values()).flatMap(([key, value]) => key.startsWith(prefix) ? [value as T] : []),
  };
}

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

export type Page = { name: string; params?: object };
export type Pages = { index?: number; routes: (Page & { state?: unknown })[] };

/** The same pages without the ones that are `gone`. When that is the open one, the page below it is open. */
export function without<T extends Pages>(state: T, gone: (page: Page) => boolean): T | undefined {
  const open = state.index ?? state.routes.length - 1;
  let index = 0;
  let same = true;
  const routes = state.routes.flatMap((route, at) => {
    if (gone(route)) { same = false; return []; }
    if (at < open) index++;
    const inner = route.state && without(route.state as Pages, gone);
    if (inner === route.state) return [route];
    same = false;
    return [{ ...route, state: inner }];
  });
  if (same) return state;
  if (routes.length) return { ...state, routes, index: Math.min(index, routes.length - 1) } as T;
}

export const includes = (state: Pages | undefined, { name, params }: Page): boolean => !!state?.routes.some(route =>
  route.name === name && JSON.stringify(route.params) === JSON.stringify(params) || includes(route.state as Pages | undefined, { name, params }));

/** The pages to open again, without anything that was asked or answered on them. */
export function pagesOf(state: Saved | undefined): PartialState<NavigationState> | undefined {
  const left = state && without(state, ({ name }) => passing.includes(name));
  if (!left) return;
  const routes = left.routes.map(({ name, params, state: inner }) => {
    const kept = params && Object.fromEntries(Object.entries(params).filter(([key]) => !once.includes(key)));
    // `screen` and `params` were one jump to a page. The pages inside say where that led.
    if (kept && inner) { delete kept.screen; delete kept.params; }
    return { name, ...(kept && Object.keys(kept).length ? { params: kept } : {}), ...(inner ? { state: pagesOf(inner as Saved) } : {}) };
  });
  return { routes, index: left.index ?? routes.length - 1 } as PartialState<NavigationState>;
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
