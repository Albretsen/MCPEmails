let height = 0;
const listeners = new Set<() => void>();

/** How high the bar is that takes the place of the tab bar while something is selected (ui/Selection.tsx). It lies over the
 * page: a list ends above it (ui/TabList.tsx), and so does the card with Undo (attention/DecisionToast.tsx). */
export const bottomBar = {
  set(next: number) {
    if (next === height) return;
    height = next;
    listeners.forEach(notify => notify());
  },
  get: () => height,
  subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
};
