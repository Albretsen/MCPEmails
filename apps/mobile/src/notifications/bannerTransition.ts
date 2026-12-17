// Retain only display data. The live snapshot owns all review actions.
export type Banner = { key: string; subject?: string };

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

export function remainingBannerTime(started: number, recommended: number, now = Date.now()) {
  const lifetime = Number.isFinite(recommended) ? Math.min(60000, Math.max(6500, recommended)) : 6500;
  return Math.max(0, lifetime - Math.max(0, now - started));
}
