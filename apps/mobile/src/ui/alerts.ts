/** The questions and messages of the app itself. Drawn by ui/AlertHost.tsx, so none of them outlives the screens under it. */
export type AlertButton = { text?: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };
export type Shown = { title: string; message?: string; buttons: AlertButton[]; host: symbol };
type Host = { id: symbol; depth: number };

export function createAlerts() {
  let hosts: Host[] = [];
  let queue: Shown[] = [];
  let blocked = 0;
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(notify => notify());
  const cancelOf = ({ buttons }: Shown) => buttons.find(button => button.style === 'cancel');
  /** A question waits for a choice. A message only for being read. */
  const asks = ({ buttons }: Shown) => buttons.length > 1;
  // The highest one. A sheet that opened last is above the one before it.
  const top = () => hosts.reduce<Host | undefined>((best, host) => best && best.depth > host.depth ? best : host, undefined);

  function answer(alert: Shown, button?: AlertButton) {
    // Closed already: a late or second tap does nothing.
    if (!queue.includes(alert)) return;
    queue = queue.filter(item => item !== alert);
    changed();
    button?.onPress?.();
  }
  /** Taken away without an answer, which counts as Cancel. */
  function drop(which: (alert: Shown) => boolean) {
    for (const alert of queue.filter(which)) answer(alert, cancelOf(alert));
  }

  return {
    show(title: string, message?: string, buttons: AlertButton[] = []) {
      const host = top();
      const alert: Shown = { title, message, buttons, host: host?.id ?? Symbol() };
      // Nobody can see it: the app is locked, or its screens are gone.
      if (!host || blocked) return cancelOf(alert)?.onPress?.();
      queue = [...queue, alert];
      changed();
    },
    answer,
    /** Back, a tap outside or a swipe. True when there was something to close. */
    dismiss() {
      const alert = queue[0];
      if (alert) answer(alert, cancelOf(alert));
      return !!alert;
    },
    /** The app goes out of sight. A question is gone as soon as anything covers the app, a message when it is left. */
    left(state: string) {
      if (state === 'background') drop(() => true);
      else if (state !== 'active') drop(asks);
    },
    clear: () => drop(() => true),
    /** While the lock is up nothing is shown, not even the answer to what was asked before it. */
    block() {
      blocked++;
      drop(() => true);
      return () => { blocked--; };
    },
    /** A place that can show them: the app, or a sheet above it. */
    host(id: symbol, depth: number) {
      hosts = [...hosts, { id, depth }];
      changed();
      return () => {
        hosts = hosts.filter(host => host.id !== id);
        // Its screen is gone, and so is what it asked. A message can still be read below.
        drop(alert => alert.host === id && asks(alert));
        changed();
      };
    },
    shown: (id: symbol) => top()?.id === id ? queue[0] : undefined,
    open: () => queue.length > 0,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
}
