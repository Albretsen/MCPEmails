/**
 * Keeps values while the app locks itself, or Android rebuilds the screens for
 * another text size or language. Both take every screen away, on purpose: a
 * locked app has no content behind its cover.
 *
 * Only in memory. Nothing here is ever written to the phone, and it is gone
 * when the app is closed, on sign-out and as soon as another account asks.
 */
export type Memory = {
  get: <T>(key: string) => T | undefined;
  set: (key: string, value: unknown) => void;
  /** Every value whose key starts with this, newest last. */
  all: <T>(prefix: string) => T[];
};

export function memory() {
  let current: { owner: string; values: Map<string, unknown>; api: Memory } | undefined;
  function start(owner: string) {
    const values = new Map<string, unknown>();
    const api: Memory = {
      get: <T,>(key: string) => values.get(key) as T | undefined,
      set(key, value) {
        values.delete(key);
        // A screen that is still on its way out must not write to the next account's.
        if (value !== undefined && current?.values === values) values.set(key, value);
      },
      all: <T,>(prefix: string) => [...values].flatMap(([key, value]) => key.startsWith(prefix) ? [value as T] : []),
    };
    current = { owner, values, api };
    return current;
  }
  return {
    /** The values of this account. Asking for another account drops them. */
    for: (owner: string) => (current?.owner === owner ? current : start(owner)).api,
    /** Whether something is kept under a key like this, also while the app is locked. Never what, or whose. */
    holds: (part: string) => !!current && [...current.values.keys()].some(key => key.includes(part)),
    clear() { current?.values.clear(); current = undefined; },
  };
}

/** The part of these values that belongs to one workspace. */
export function within({ get, set, all }: Memory, place: string): Memory {
  return { get: key => get(place + key), set: (key, value) => set(place + key, value), all: prefix => all(place + prefix) };
}
