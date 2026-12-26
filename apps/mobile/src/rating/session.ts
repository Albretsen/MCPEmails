import { blocked, countApproval, countAsk, decode, limits, type Block, type History, type Moment } from './policy.ts';

type Ports = {
  read: () => Promise<string | null>;
  save: (value: string) => Promise<void>;
  available: () => Promise<boolean>;
  request: () => Promise<void>;
  now?: () => number;
};
type Screen = Omit<Moment, 'cleared' | 'trouble'>;
export type Outcome = Block | 'asked' | 'left' | 'unavailable' | 'failed';

// The queue must have just emptied when the screen starts to settle. The card that says "Sent" goes first, and a
// screen reader keeps it longer.
const fresh = 30_000;

function localDay(time: number) {
  const d = new Date(time);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
}

export function createRating({ read, save, available, request, now = Date.now }: Ports, rule = limits) {
  let trouble = false;
  let cleared: number | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  // One storage step at a time. Failed storage never blocks a decision, and
  // an unreadable record is left alone rather than started over.
  function step<T>(work: () => Promise<T>) {
    const task = queue.then(work);
    queue = task.catch(() => {});
    return task;
  }
  function change(next: (history: History) => History) {
    void step(async () => save(JSON.stringify(next(decode(await read()))))).catch(() => {});
  }

  return {
    // A visit lasts until the app goes to the background.
    reset() { trouble = false; cleared = undefined; },
    hold() { trouble = true; },
    approved(empty: boolean) {
      const time = now();
      cleared = empty ? time : undefined;
      change(history => countApproval(history, localDay(time)));
    },
    // A rejection, or a decision that started on a notification button.
    pass() { cleared = undefined; },
    support() {
      trouble = true;
      const time = now();
      change(history => ({ ...history, support: time }));
    },
    justCleared: () => cleared !== undefined && Math.abs(now() - cleared) < fresh,
    // screen returns undefined once the settled screen is gone.
    ask(screen: () => Promise<Screen | undefined>): Promise<Outcome> {
      return step(async (): Promise<Outcome> => {
        const history = decode(await read());
        const check = async () => {
          const current = await screen();
          return current ? blocked(history, { ...current, cleared: cleared !== undefined, trouble }, now(), rule) : 'left';
        };
        const reason = await check();
        if (reason) return reason;
        // TestFlight and phones without a store do not use up a turn.
        if (!await available()) return 'unavailable';
        const version = (await screen())?.version;
        // Neither store says whether it showed anything. Spend the turn
        // first, so a crash or a failed save can never ask again and again.
        await save(JSON.stringify(countAsk(history, now(), version)));
        const late = await check();
        if (late) { await save(JSON.stringify(history)); return late; }
        cleared = undefined;
        await request();
        return 'asked';
      }).catch((): Outcome => 'failed');
    },
  };
}
