import type { Device, Saved } from './session.ts';

type Store = {
  read(): Promise<string | null>;
  write(record: string): Promise<void>;
  /** Every end of a session. */
  remove(): Promise<void>;
};
/** A file that goes when somebody removes the app. */
export type Marker = {
  /** Fails when the phone can't tell. */
  there(): boolean;
  make(): void;
};

/** The saved sign-in. An iPhone keeps it when the app is removed, so whoever installs the app again would be signed in.
 * The marker does go, and each record says whether there was one when it was written. */
export function createRecord(store: Store, marker?: Marker): Pick<Device, 'load' | 'save' | 'remove'> {
  function mark() {
    try {
      if (!marker) return false;
      if (!marker.there()) marker.make();
      return marker.there();
    } catch { return false; }
  }
  return {
    async load() {
      const record = await store.read();
      if (record === null) return null;
      const { marked, ...saved } = JSON.parse(record) as Saved & { marked?: true };
      if (typeof saved.id !== 'string' || typeof saved.refresh !== 'string' || typeof saved.lock !== 'boolean') {
        throw new Error('Invalid local session');
      }
      // Written before the app was removed and installed again. Versions before 0.3.0 made no marker, and what they
      // wrote stays good.
      if (marked && marker && !marker.there()) {
        await store.remove();
        return null;
      }
      return saved;
    },
    save: saved => store.write(JSON.stringify(mark() ? { ...saved, marked: true } : saved)),
    remove: store.remove,
  };
}
