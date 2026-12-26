/** What each meaning feels like on this Android version. Android 14 brought the tick for a choice, Android 11 the ones for
 * yes and no. An older phone gets the nearest one it has: asked for one it doesn't know, it would stay still. */
export const androidFeel = (version: number) => ({
  select: version < 34 ? 'clock-tick' : 'segment-tick',
  press: 'context-click',
  lift: 'long-press',
  success: version < 30 ? 'context-click' : 'confirm',
  warning: version < 30 ? 'long-press' : 'reject',
  error: version < 30 ? 'long-press' : 'reject',
}) as const;
