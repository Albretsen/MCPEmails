// Join only before SELECT. A listing submitted after any mailbox state was
// sampled must get its own snapshot, even if the previous FETCH is still slow.
export class PendingListings<T> {
  private pending = new Map<string, Promise<T>>();

  async run(
    key: string | null,
    read: (seal: () => void) => Promise<T>,
    joined?: () => void,
  ): Promise<T> {
    if (!key) return await read(() => {});
    const active = this.pending.get(key);
    if (active) {
      joined?.();
      return structuredClone(await active);
    }
    const seal = () => {
      if (this.pending.get(key) === result) this.pending.delete(key);
    };
    const result: Promise<T> = Promise.resolve().then(() => read(seal)).finally(
      seal,
    );
    this.pending.set(key, result);
    return await result;
  }
}
