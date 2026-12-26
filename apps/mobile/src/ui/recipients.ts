/** Who an email goes to, in the room of a row: the first one, and how many more. */
export function shortTo(to: readonly string[]): { first?: string; more: number } {
  const all = to.map(address => address.trim()).filter(Boolean);
  const different = new Set(all.map(address => address.toLowerCase()));
  return { first: all[0], more: Math.max(0, different.size - 1) };
}

/** The beginning of an email as one line. */
export const firstWords = (body?: string) => body?.replace(/\s+/g, ' ').trim().slice(0, 240) || undefined;
