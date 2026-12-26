type Page = { addListener(type: string, listener: (event: { data?: unknown }) => void): () => void };
const closing = ({ data }: { data?: unknown }) => !!(data as { closing?: boolean } | undefined)?.closing;

/**
 * Tells when a page is about to leave the screen, for good or under another
 * page, and when it is there again. `leave` always runs before the page is gone.
 */
export function watchLeaving(page: Page, leave: () => void, stay: () => void) {
  const stop = [
    // Every way back that starts in the app, such as Android's back button.
    page.addListener('beforeRemove', leave),
    // iOS starts its own back button and swipe, and only then tells.
    page.addListener('transitionStart', event => { if (closing(event)) leave(); }),
    page.addListener('transitionEnd', event => { if (!closing(event)) stay(); }),
    // The finger went back, so the page stayed. Nothing else is sent for that.
    page.addListener('gestureCancel', stay),
  ];
  return () => stop.forEach(end => end());
}
