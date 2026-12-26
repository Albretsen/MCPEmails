/**
 * Start a read now and await it later.
 *
 * Returns the same promise. The empty handler only marks a rejection as seen,
 * so a read that fails while the page is still busy with another one (or has
 * already redirected) is not reported as an unhandled rejection, which ends
 * the Node process. Whoever awaits the promise still gets the error.
 *
 * Supabase query builders are lazy: they send nothing until `then` is called.
 * `Promise.resolve()` does that, so passing a builder here really starts it.
 *
 * @template T
 * @param {PromiseLike<T>} read
 * @returns {Promise<T>}
 */
export function eager(read) {
  const started = Promise.resolve(read);
  started.catch(() => {});
  return started;
}

/**
 * The `sub` claim of an access token, WITHOUT verifying the token. Only for
 * choosing which rows to ask for early through an RLS-scoped client, never for
 * deciding who someone is. Null when the token cannot be read.
 *
 * @param {string | null | undefined} token
 * @returns {string | null}
 */
export function tokenSubject(token) {
  try {
    const claims = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    return typeof claims.sub === 'string' && claims.sub ? claims.sub : null;
  } catch {
    return null;
  }
}
