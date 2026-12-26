import type { AboutEmail } from './Question';

/** The questions and messages of the app itself. Drawn by ui/AlertHost.tsx, so none of them outlives the screens under it. */
export type AlertButton = { text?: string; style?: 'default' | 'cancel' | 'destructive' | 'quiet'; id?: string; onPress?: () => void };
export type Asked = { title: string; message?: string; email?: AboutEmail; buttons: AlertButton[] };
export type Shown = Asked & { id: number; host: symbol };
/** `apart`: in a window of its own, with nothing of the places below it. */
type Host = { id: symbol; depth: number; apart: boolean };
/** As long as the second tap of a double tap can take. */
export const settleTime = 350;

export function createAlerts() {
  let hosts: Host[] = [];
  let queue: Shown[] = [];
  let count = 0;
  let blocked = 0;
  let here = true;
  let settling: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(notify => notify());
  const cancelOf = ({ buttons }: Shown) => buttons.find(button => button.style === 'cancel');
  /** A question waits for a choice. A message only for being read. */
  const asks = ({ buttons }: Shown) => buttons.length > 1;
  // The highest one. A sheet that opened last is above the one before it.
  const top = () => hosts.reduce<Host | undefined>((best, host) => best && best.depth > host.depth ? best : host, undefined);

  /** Something was closed. The second tap of a double tap must not reach what lay under it. */
  function settle() {
    if (!here || blocked) return;
    clearTimeout(settling);
    settling = setTimeout(settled, settleTime);
    changed();
  }
  function settled() {
    if (settling === undefined) return;
    clearTimeout(settling);
    settling = undefined;
    changed();
  }
  function answer(alert: Shown, button?: AlertButton) {
    // Closed already: a late or second tap does nothing.
    if (!queue.includes(alert)) return;
    settle();
    close(alert, button);
  }
  function close(alert: Shown, button?: AlertButton) {
    queue = queue.filter(item => item !== alert);
    changed();
    button?.onPress?.();
  }
  function add(asked: Asked) {
    const host = top();
    const alert: Shown = { ...asked, id: ++count, host: host?.id ?? Symbol() };
    // Nobody can see it: the app is locked, or its screens are gone.
    if (!host || blocked) cancelOf(alert)?.onPress?.();
    else {
      queue = [...queue, alert];
      changed();
    }
    return alert.id;
  }
  /** Taken away without an answer, which counts as Cancel. */
  function drop(which: (alert: Shown) => boolean) {
    for (const alert of queue.filter(which)) close(alert, cancelOf(alert));
  }

  return {
    show(title: string, message?: string, buttons: AlertButton[] = []) { add({ title, message, buttons }); },
    /** A question that belongs to one page: it changes with the page, and goes with it (`close`), which is no answer. */
    ask(asked: Asked) {
      const id = add(asked);
      return {
        change(next: Asked) {
          queue = queue.map(alert => alert.id === id ? { ...alert, ...next } : alert);
          changed();
        },
        close() { queue.filter(alert => alert.id === id).forEach(alert => close(alert)); },
      };
    },
    answer,
    /** For something small that a tap takes away, such as a receipt. */
    settle,
    /** Back, a tap outside or a swipe. True when there was something to close. */
    dismiss() {
      const alert = queue[0];
      if (alert) answer(alert, cancelOf(alert));
      return !!alert;
    },
    /** The app goes out of sight. A question is gone as soon as anything covers the app, a message when it is left. */
    left(state: string) {
      here = state === 'active';
      if (!here) settled();
      if (state === 'background') drop(() => true);
      else if (state !== 'active') drop(asks);
    },
    clear() { settled(); drop(() => true); },
    /** While the lock is up nothing is shown, not even the answer to what was asked before it. */
    block() {
      blocked++;
      settled();
      drop(() => true);
      return () => { blocked--; };
    },
    blocked: () => blocked > 0,
    /** A place that can show them: the app, or a sheet above it. */
    host(id: symbol, depth: number, apart = false) {
      hosts = [...hosts, { id, depth, apart }];
      changed();
      return () => {
        hosts = hosts.filter(host => host.id !== id);
        // A sheet closed, by whatever was tapped in it.
        if (depth) settle();
        // Its screen is gone, and so is what it asked. A message can still be read below.
        drop(alert => alert.host === id && asks(alert));
        changed();
      };
    },
    shown: (id: symbol) => top()?.id === id ? queue[0] : undefined,
    /** For a moment after something closed: whether this place takes the taps meant for it.
     * Already while a modal is over it. That one is gone before a render can answer. */
    settling(id: symbol) {
      if (settling !== undefined && top()?.id === id) return true;
      const mine = hosts.find(host => host.id === id);
      return !!mine && hosts.some(host => host.apart && host.depth > mine.depth);
    },
    open: () => queue.length > 0,
    subscribe(notify: () => void) { listeners.add(notify); return () => { listeners.delete(notify); }; },
  };
}
