/**
 * Every redirect from this authorization server back to a client's
 * redirect_uri is built here, so none of them can leave without `iss`
 * (RFC 9207).
 *
 * The discovery metadata advertises
 * `authorization_response_iss_parameter_supported: true`, which makes a client
 * REJECT any authorization response without `iss`, success and error alike.
 * A new redirect to a client must go through this function.
 *
 * `issuer` is the metadata `issuer` (issuerBase() in ./metadata), passed on
 * as is: clients compare the two as strings.
 *
 * Pure (no node: imports) because the consent component builds the Deny
 * redirect in the browser.
 */
export function authorizationResponseUrl(
  redirectUri: string,
  issuer: string,
  params: Record<string, string | null | undefined>,
): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  url.searchParams.set('iss', issuer);
  return url.toString();
}
