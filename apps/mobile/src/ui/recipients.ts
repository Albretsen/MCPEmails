/** Who an email goes to, in the room of a row: the first one, and how many more. */
export function shortTo(to: readonly string[]): { first?: string; more: number } {
  const all = to.map(address => address.trim()).filter(Boolean);
  const different = new Set(all.map(address => address.toLowerCase()));
  return { first: all[0], more: Math.max(0, different.size - 1) };
}

/** An address that may go on the next line after its @ and its dots. In one piece it is broken in the middle of a word. */
export const foldable = (address: string) => address.replace(/[@.](?=.)/g, '$&\u200b');

/** The beginning of an email as one line. */
export const firstWords = (body?: string) => body?.replace(/\s+/g, ' ').trim().slice(0, 240) || undefined;
