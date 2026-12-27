/**
 * Leaving the dashboard once this browser is signed out.
 *
 * Next keeps the last pages in memory, so a sign-out that moved to `/` with
 * the app router left the dashboard one press of Back away: it came back on
 * screen, looked usable, and every request it made was refused with a 401. The
 * same happened to a dashboard open in another tab.
 */

/** Loads `path` as a new document, which drops every page Next holds in memory. */
export function openFresh(path, win = window) {
  win.location.assign(path);
}

/** Whether the Supabase session cookie (whole, or its first chunk) is present. */
export function hasSessionCookie(cookies) {
  return /(?:^|;\s*)sb-[^=;]+-auth-token(?:\.0)?=[^;]/.test(cookies);
}

/**
 * Sends a dashboard whose session cookie has gone to sign-in, when the person
 * comes back to it: a tab switch, a window focus, or a page the browser
 * restored from memory. It reads the cookie only and sends no request.
 *
 * It does nothing unless the cookie was readable at the start. A browser where
 * it never is would otherwise bounce between sign-in and the dashboard.
 */
export function watchSignedOut(win) {
  const { document, location } = win;
  if (!hasSessionCookie(document.cookie)) return () => {};
  let left = false;
  const check = () => {
    if (left || document.visibilityState === 'hidden' || hasSessionCookie(document.cookie)) return;
    left = true;
    // replace: Back must not return to the page that was just left.
    location.replace(`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`);
  };
  document.addEventListener('visibilitychange', check);
  win.addEventListener('focus', check);
  win.addEventListener('pageshow', check);
  return () => {
    document.removeEventListener('visibilitychange', check);
    win.removeEventListener('focus', check);
    win.removeEventListener('pageshow', check);
  };
}
