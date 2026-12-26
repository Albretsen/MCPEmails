import { eligible, leftOut, leftOutText, selectionKey } from './batch.ts';
import type { AppData, AttentionItem } from './contract.ts';

type Selecting = {
  /** Exactly the versions somebody chose. Undefined: nobody is selecting. */
  keys?: readonly string[];
  /** Some of them left by themselves, and why. */
  notice?: { message: string; left: ReturnType<typeof leftOut> };
};

/** Which requests are selected, from “Select” until they are decided or somebody stops. `over`: it ended by itself, and why. */
export function createSelecting(over: (message: string) => void) {
  let state: Selecting = {};
  /** Being decided from here. They leave the list at once, and that is no news to whoever does it. */
  const mine = new Set<string>();
  const listeners = new Set<() => void>();
  function put(next: Selecting) {
    state = next;
    listeners.forEach(notify => notify());
  }
  function stop() {
    mine.clear();
    if (state.keys) put({});
  }
  return {
    get: () => state,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
    stop,
    /** These, or none to begin with. */
    choose(items: AttentionItem[]) { put({ keys: items.map(selectionKey) }); },
    toggle(item: AttentionItem) {
      const key = selectionKey(item);
      const { keys = [] } = state;
      put({ keys: keys.includes(key) ? keys.filter(other => other !== key) : [...keys, key] });
    },
    /** `run` decides these. What still waits stays selected, and nothing else is: then the selection is over. */
    async take(items: AttentionItem[], run: () => Promise<boolean>) {
      const taken = items.map(selectionKey);
      taken.forEach(key => mine.add(key));
      put({ keys: state.keys });
      const done = await run();
      const keys = done ? state.keys?.filter(key => !taken.includes(key)) : state.keys;
      if (keys?.length) put({ ...state, keys }); else stop();
      // One can have changed while the phone looked who it is, and Undo can bring back the others. From here on that is news.
      taken.forEach(key => mine.delete(key));
    },
    /** The account as it is now. What was edited or decided somewhere else, or ran out, leaves the selection. */
    look(data: AppData) {
      const { keys, notice } = state;
      const gone = keys ? leftOut(keys.filter(key => !mine.has(key)), data) : [];
      if (!gone.length) return;
      const waiting = eligible(data).map(selectionKey);
      const rest = keys!.filter(key => waiting.includes(key));
      const left = [...notice?.left ?? [], ...gone];
      const message = leftOutText(left, rest.length);
      if (rest.length) return put({ keys: rest, notice: { message, left } });
      stop();
      over(message);
    },
  };
}
