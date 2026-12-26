import type { Photo } from './photoUtils.ts';

/**
 * What the phone's own screens hand over to a form: photos, files, an address. On Android such a screen lies over the
 * app. With the app lock on, the form behind it is taken away meanwhile and opens again a moment later, so what arrives
 * waits here until the form takes it. Only in memory, and by form: nothing ends up in another email.
 */
export function createArrivals<T>(none: T) {
  const forms = new Map<string, T>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(notify => notify());
  return {
    get: (form: string) => forms.get(form) ?? none,
    set(form: string, value: T) {
      if (value === none) forms.delete(form);
      else forms.set(form, value);
      changed();
    },
    /** On sign-out. */
    clear() { forms.clear(); changed(); },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}

export type Adding<F> = {
  /** A screen of the phone is open, or still hands over what was chosen in it. */
  open?: symbol;
  /** Not small enough yet, in the order they were chosen. */
  photos: readonly Photo[];
  ready: readonly F[];
  /** Something could not be added. */
  failed: boolean;
};

/** Files on their way into an email. `prepare` makes a photo fit in the room it gets, `remove` deletes a copy nobody wants. */
export function createAdding<F extends { uri: string; size?: number }>({ prepare, remove }: {
  prepare: (photo: Photo, room: number) => Promise<F>; remove: (uri: string) => void;
}) {
  const nothing: Adding<F> = { photos: [], ready: [], failed: false };
  const { get, set, subscribe, clear } = createArrivals(nothing);
  function change(form: string, part: Partial<Adding<F>>) {
    const next = { ...get(form), ...part };
    set(form, next.open || next.photos.length || next.ready.length || next.failed ? next : nothing);
  }
  const without = (form: string, photo: Photo) => get(form).photos.filter(other => other !== photo);
  return {
    get, subscribe, clear,
    /** `choose` shows a screen of the phone. `room`: the bytes that are left in the email. */
    async add(form: string, room: number, choose: () => Promise<{ photos?: Photo[]; files?: F[] }>) {
      if (get(form).open || get(form).photos.length) return;
      const open = Symbol();
      change(form, { open, failed: false });
      const chosen = await choose().catch(() => undefined);
      const { photos = [], files = [] } = chosen ?? {};
      // The email was saved or left before they came.
      if (get(form).open !== open) return [...photos, ...files].forEach(({ uri }) => remove(uri));
      change(form, { open: undefined, photos, ready: [...get(form).ready, ...files], failed: !chosen });
      for (const photo of photos) {
        // Each gets an equal part of what the ones before it left.
        const file = get(form).photos.includes(photo) ? await prepare(photo, room / get(form).photos.length).catch(() => undefined)
          : void remove(photo.uri);
        // Taken out meanwhile.
        if (!get(form).photos.includes(photo)) { if (file) remove(file.uri); continue; }
        room -= file?.size ?? 0;
        change(form, { photos: without(form, photo), ...(file ? { ready: [...get(form).ready, file] } : { failed: true }) });
      }
    },
    /** The form has a place for these now. */
    take(form: string) {
      const { ready } = get(form);
      if (ready.length) change(form, { ready: nothing.ready });
      return ready;
    },
    leaveOut(form: string, photo: Photo) { change(form, { photos: without(form, photo) }); },
    /** The email was saved or left. */
    end(form: string) {
      get(form).ready.forEach(({ uri }) => remove(uri));
      set(form, nothing);
    },
  };
}
