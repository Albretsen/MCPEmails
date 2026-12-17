// If unlock completed before the active event, race the normal listener with
// a bounded native check. Only the latest check can start a read or show retry.
export function initialRead(
  foreground: (current: () => boolean) => Promise<boolean>,
  start: () => void,
  unavailable: () => void,
) {
  let generation = 0;
  return {
    cancel() { generation++; },
    async check() {
      const ticket = ++generation;
      const current = () => ticket === generation;
      const ready = await foreground(current).catch(() => false);
      if (!current()) return;
      if (ready) start();
      else unavailable();
    },
  };
}
