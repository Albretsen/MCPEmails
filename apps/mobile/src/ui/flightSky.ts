/** Keep color in the header, even with a notch or a short landscape viewport.
 * The window height is independent of the native tab bar and list content. */
export function headerHeight(windowHeight: number, safeTop: number) {
  return Math.min(safeTop + 178, Math.round(windowHeight * .36));
}
