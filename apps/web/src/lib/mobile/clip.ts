const characters = new Intl.Segmenter();

/** At most `max` UTF-16 units, and never half an emoji or a letter without its accent. */
export function clip(text: string, max: number) {
  if (text.length <= max) return text;
  let end = 0;
  for (const { index, segment } of characters.segment(text)) {
    if (index + segment.length > max) break;
    end = index + segment.length;
  }
  // One "character" longer than all the room there is: a letter under a pile of accents.
  return end ? text.slice(0, end) : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
}
