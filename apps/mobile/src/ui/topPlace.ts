/** The place at the top of the screen where messages drop in. One at a time: the
 * others wait their turn. A new approval request goes before them all. */
export function createTopPlace() {
  let waiting: { id: symbol; first: boolean }[] = [];
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(notify => notify());
  return {
    join(id: symbol, first = false) {
      waiting = [...waiting, { id, first }];
      changed();
      return () => {
        waiting = waiting.filter(item => item.id !== id);
        changed();
      };
    },
    has: (id: symbol) => (waiting.find(item => item.first) ?? waiting[0])?.id === id,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
}
export const topPlace = createTopPlace();

/** "Not sent. The limit is reached." is a title and a reason. One sentence is only a title. */
export function titleAndReason(message: string): [title: string, reason?: string] {
  const [, title, , reason] = /^(.+?)(\.\s+|。\s*)(\S.*)$/su.exec(message) ?? [];
  return title ? [title, reason] : [message.replace(/(?<!\.)\.$|。$/u, '')];
}
