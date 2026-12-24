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
  let first = start;
  let seen: string | undefined;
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
    /**
     * The text to start the field with. React Native writes it into the field
     * again when the look of the text changes, for example from light to dark.
     * It is then what is typed by now. Any other render gets the same text
     * back, so nothing is written while someone types.
     */
    startWith(look: string) {
      if (seen !== undefined && look !== seen) first = latest;
      seen = look;
      return first;
    },
  };
}

const attributes = ['color', 'opacity', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'fontVariant', 'letterSpacing', 'lineHeight', 'textAlign',
  'textTransform', 'textDecorationLine', 'textDecorationColor', 'textDecorationStyle', 'textShadowColor', 'textShadowOffset', 'textShadowRadius', 'writingDirection'];
/** Everything that makes React Native write a field's text again. */
export function lookOf(style: object | null | undefined, ...more: unknown[]) {
  const values = style as Record<string, unknown> | undefined;
  return JSON.stringify([...attributes.map(name => values?.[name] ?? null), ...more]);
}
