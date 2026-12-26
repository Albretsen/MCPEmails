/**
 * Reading keys next to an input method editor.
 *
 * Chinese, Japanese and Korean text is composed: the person types letters and
 * picks characters, and while they do, Enter confirms the letters and Escape
 * cancels them. Both keys still reach our keydown handlers, so an unguarded
 * Enter ran the first search hit or created a workspace with half a name.
 *
 * `isComposing` is the standard flag. React puts it on the native event, and
 * Safari sends the confirming Enter after the composition has ended, marked
 * only by keyCode 229.
 * https://developer.mozilla.org/en-US/docs/Web/API/Element/keydown_event
 */

/** True when this key press belongs to the input method, not to us. */
export function isComposing(event) {
  return Boolean(event.isComposing || event.nativeEvent?.isComposing) || event.keyCode === 229;
}

/** `event.key === key`, except while text is being composed. */
export function isKey(event, key) {
  return event.key === key && !isComposing(event);
}
