type Dependencies = {
  digest(value: string): Promise<string>;
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
  /** Hands the key to the code that opens a notification while the app is closed. Null takes it away. */
  share(key: string | null): boolean;
  /** 32 random bytes as base64url. */
  newKey(): Promise<string>;
  uuid(): string;
};
export type PreviewKey = { id: string; key: string };
type Saved = { owner: string } & Partial<PreviewKey>;

/**
 * "Show the subject", for one account on this phone. The server seals the subject with a key that only this phone has,
 * so nobody on the way can read it. The key exists while notifications are on, and there is a new one every time. After
 * signing out only the choice is left, with a hash of the account, like the choice to get notifications (pushConsent.ts).
 */
export function previewChoice({ digest, get, set, remove, share, newKey, uuid }: Dependencies) {
  // The key native code has. What an earlier run of the app gave it is not known.
  let given: string | null | undefined;
  // Counts how often the key was taken away. Work that started before must not bring it back.
  let taken = 0;
  let last: Promise<unknown> = Promise.resolve();
  function inTurn<T>(work: () => Promise<T>): Promise<T> {
    const next = last.then(work);
    last = next.catch(() => {});
    return next;
  }

  function hand(next: PreviewKey | null) {
    const id = next && next.id;
    if (given === id) return true;
    let kept = false;
    try { kept = share(next && next.key); } catch { /* Not kept. */ }
    given = kept ? id : undefined;
    return kept;
  }
  // At once. Storage follows in its turn.
  function take() {
    taken++;
    hand(null);
    return taken;
  }

  async function read(): Promise<Saved | undefined> {
    try {
      const { owner, id, key } = JSON.parse(await get() || '{}') ?? {};
      if (typeof owner !== 'string') return;
      return typeof id === 'string' && typeof key === 'string' ? { owner, id, key } : { owner };
    } catch (error) { if (!(error instanceof SyntaxError)) throw error; }
  }
  const save = (value: Saved) => set(JSON.stringify(value));
  const withoutKey = async (saved?: Saved) => { if (saved?.key) await save({ owner: saved.owner }); };
  const make = async (): Promise<PreviewKey> => ({ id: uuid(), key: await newKey() });
  // What this account chose. Another account's key goes, and its choice waits until it is back.
  async function own(user: string) {
    const [saved, owner] = await Promise.all([read(), digest(user)]);
    if (!saved || saved.owner === owner) return saved;
    take();
    await withoutKey(saved);
  }

  return {
    chosen: (user: string) => inTurn(async () => !!await own(user)),
    /** What this account registers with, or nothing when it didn't choose this. */
    key(user: string): Promise<PreviewKey | undefined> {
      const before = taken;
      return inTurn(async () => {
        const saved = await own(user);
        if (!saved || taken !== before) return;
        const { owner, id, key } = saved;
        const current = id && key ? { id, key } : await make();
        if (!key) await save({ owner, ...current });
        return taken === before && hand(current) ? current : undefined;
      });
    },
    /** False when this phone can't keep the key. Then the choice isn't kept either. */
    choose(user: string, on: boolean): Promise<boolean> {
      const before = take();
      return inTurn(async () => {
        if (!on) { await remove(); return true; }
        const key = await make();
        await save({ owner: await digest(user), ...key });
        // Signed out or changed again in the meantime. What was asked last decides.
        if (taken !== before || hand(key)) return true;
        await remove();
        return false;
      });
    },
    /** This phone follows this account from now on. What another one chose goes. */
    only: (user: string) => inTurn(async () => { if (!await own(user)) await remove(); }),
    /** Signed out, or no notifications come here any more. The key goes and the choice stays. */
    rest() {
      take();
      return inTurn(async () => withoutKey(await read()));
    },
    forget() {
      take();
      return inTurn(remove);
    },
  };
}
export type PreviewChoice = ReturnType<typeof previewChoice>;
