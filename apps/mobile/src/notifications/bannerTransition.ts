// Retain only display data. The live snapshot owns all review actions.
export type Banner = { key: string; subject?: string };

export function bannerFrame(previous: Banner | undefined, current: Banner | undefined, reduced: boolean) {
  const leaving = !reduced && !!previous && previous.key !== current?.key;
  return { shown: leaving ? previous : current, leaving };
}

export function finishBanner(previous: Banner | undefined, key: string) {
  return previous?.key === key ? undefined : previous;
}
