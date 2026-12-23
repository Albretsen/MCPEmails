/**
 * Tells text the app wrote into a field from text the person just typed.
 *
 * Fast typing runs ahead of rendering: "ab" can be typed before the render for
 * "a" is done. That late "a" is an echo. Writing it back would restart the
 * field, close the keyboard and lose letters.
 */
export function typing(start: string) {
  let latest = start;
  let ahead = new Set<string>();
  return {
    add(text: string) {
      latest = text;
      ahead.add(text);
    },
    /** Call with each rendered value. */
    changedByApp(value: string) {
      if (value !== latest && ahead.has(value)) return false;
      ahead = new Set();
      if (value === latest) return false;
      latest = value;
      return true;
    },
  };
}
