/**
 * The consent screen's navigation back to the client, in its own module so a
 * test can read the exact URL (jsdom cannot navigate and does not report where
 * it was asked to go). Callers check the redirect scheme first.
 */
export function leaveForClient(url: string): void {
  window.location.href = url;
}
