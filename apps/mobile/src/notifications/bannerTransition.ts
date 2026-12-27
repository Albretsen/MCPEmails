// Retain only display data. The live snapshot owns all review actions.
export type Banner = { key: string; count: number; title: string; line: string; inbox?: string };

/** For a screen reader. */
export const bannerSays = ({ title, line, inbox }: Pick<Banner, 'title' | 'line' | 'inbox'>) => [title, line, inbox].filter(Boolean).join('. ');

export function bannerFrame(previous: Banner | undefined, current: Banner | undefined, reduced: boolean) {
  const leaving = !reduced && !!previous && previous.key !== current?.key;
  return { shown: leaving ? previous : current, leaving };
}

export function finishBanner(previous: Banner | undefined, key: string) {
  return previous?.key === key ? undefined : previous;
}

export type Layer = { id: symbol; modal: boolean };

export function topBannerLayer(layers: Layer[]) {
  return layers.filter(item => item.modal).at(-1) ?? layers.at(-1);
}

/** Kept outside the card, which can leave for a form and come back. `used` is how long it was there to be read:
 * not under a form, not under a finger. */
export type Lease = { key: string; count: number; used: number };

/** A card is `first` seen once, however often it comes back. Its time starts over when another request joins it. */
export function takeLease(old: Lease | undefined, { key, count }: Pick<Banner, 'key' | 'count'>) {
  const first = old?.key !== key;
  const more = first || count > old.count;
  return { first, more, lease: { key, count, used: more ? 0 : old.used } };
}

/** How much longer it stays. There is always time to read it when it comes back. */
export function remainingBannerTime(used: number, recommended: number) {
  const lifetime = Number.isFinite(recommended) ? Math.min(60000, Math.max(6500, recommended)) : 6500;
  return Math.max(3000, lifetime - used);
}

/** Where a finger that lets go throws the card, or nowhere: then it comes back. Down is never away. */
export function thrown({ dx, dy, vx, vy }: { dx: number; dy: number; vx: number; vy: number }) {
  if (Math.abs(dx) > Math.abs(dy)) return Math.abs(dx) > 90 || Math.abs(vx) > .8 ? dx < 0 ? 'left' : 'right' : undefined;
  return dy < -24 || (dy < 0 && vy < -.5) ? 'up' : undefined;
}
