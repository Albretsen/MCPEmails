// Which rows of a list move when it changes, as plain steps.

type Group<Item> = { key?: string; data: readonly Item[]; keyExtractor?: (item: Item, index: number) => string };

/** The name the list itself gives each cell: the headings, and the rows under them. */
export function cellKeys<Item>(groups: readonly Group<Item>[], keyOf: (item: Item, index: number) => string): string[] {
  return groups.flatMap((group, at) => {
    const name = (group.key || String(at)) + ':';
    return [name + 'header', ...group.data.map((item, i) => name + (group.keyExtractor ?? keyOf)(item, i))];
  });
}

export type Change = {
  keys: readonly string[];
  seen: ReadonlySet<string>;
  /** They open up between the others. */
  come: ReadonlySet<string>;
  /** They close, and the others move together. */
  gone: ReadonlySet<string>;
  /** The first batch appears in its final position, including its headings. */
  fade: boolean;
  /** The others move to their new place. */
  glide: boolean;
  /** What stayed is somewhere else now, maybe just under a finger. */
  moved: boolean;
};

const none: ReadonlySet<string> = new Set();
// More than this at once is another list, not a few new rows.
const FEW = 8;

export function firstRows(keys: readonly string[]): Change {
  return { keys, seen: new Set(keys), come: none, gone: none, fade: keys.length > 0, glide: false, moved: false };
}

export function nextRows(before: Change, keys: readonly string[]): Change {
  // The first pass can be a loading page. Undo after the last removal
  // still has a history and should bring the missing row back normally.
  if (!before.seen.size) return keys.length ? firstRows(keys) : before;
  const old = new Map(before.keys.map((key, at) => [key, at]));
  const now = new Set(keys);
  const gone = before.keys.filter(key => !now.has(key));
  if (!gone.length && keys.length === old.size && keys.every((key, at) => old.get(key) === at)) return before;
  const seen = new Set([...before.seen, ...keys]);
  const stayed = keys.filter(key => old.has(key));
  // Older rows at the end were asked for by scrolling there, so they are just there. One that was in the list before came back.
  const last = keys.lastIndexOf(stayed.at(-1) ?? '');
  const come = keys.filter((key, at) => !old.has(key) && (at < last || before.seen.has(key)));
  const other = come.length > FEW || (!stayed.length && !!keys.length && !!old.size);
  const moved = keys.some((key, at) => old.has(key) && old.get(key) !== at);
  const glide = !other && (moved || come.length > 0 || gone.length > 0);
  return { keys, seen, come: other ? none : new Set(come), gone: other ? none : new Set(gone), fade: false, glide, moved };
}
