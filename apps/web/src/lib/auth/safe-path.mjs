/**
 * The return path a sign-in page may send someone to: this site only.
 *
 * Checking how the text starts is not enough, because the URL parser drops or
 * rewrites some characters before it reads the host. So the value is resolved
 * the way a browser resolves it, and the origin is compared.
 */
const BASE = 'https://return-path.invalid';

/**
 * @param {unknown} value
 * @returns {string | null} the path unchanged, or null when it is not one of ours
 */
export function safeReturnPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/')) return null;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return null;
  try {
    const url = new URL(value, BASE);
    return url.origin === BASE && !url.pathname.startsWith('//') ? value : null;
  } catch {
    return null;
  }
}
