type InApp = {
  /** Resolves once the app is in front. */
  front(): Promise<unknown>;
  /** Closes the page that is open. Fails when there is none. */
  close(): Promise<unknown>;
  clear(): Promise<unknown>;
};

/** Takes away what websites kept in the browser inside the app, their sign-ins above all. Nobody waits for it and it
 * never fails: whoever signs out is signed out either way. */
export async function forget({ front, close, clear }: InApp, patience = 1000) {
  async function closed() {
    try { await close(); } catch { /* No page was open. */ }
  }
  try {
    await front();
    // An open page would write its cookies again, so it goes first. It gets the time to slide away, and no more.
    await Promise.race([closed(), new Promise(resolve => setTimeout(resolve, patience))]);
    await clear();
  } catch { /* The next start without an account tries again. */ }
}
