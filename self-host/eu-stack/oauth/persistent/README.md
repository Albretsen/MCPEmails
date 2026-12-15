# Operator mailbox grants

The private service is separate from the one-time OAuth verifier. Only the
persistent service passes a grant storage callback. It supports one approved
address per configured provider. Both services request the same narrow
[identity and metadata scopes](../live/README.md). They have no message
reading or sending operation.

Use Node 24 with the [service wrapper](../deploy/) holding the exclusive
process lock. Supply a private directory owned by the worker with mode 0700,
an independent random 32-byte encryption key encoded as 64 hexadecimal
characters, and the approved registration list through protected credentials.
Each registration supplies the provider name, exact email, client ID and
loopback callback flag. Confidential clients also require a client secret.
The Microsoft consumer desktop flow uses PKCE without a client secret.
Disconnect before changing an account, registration or key. Never use the
same state directory from two running processes.

A successful consent checks identity and mailbox metadata before and after
refresh. It stores only the resulting refresh token, provider subject, status
and verification time. Each write uses a new AES-256-GCM nonce, binds the
ciphertext to the configured provider, address, client ID and authorization
mode, and atomically replaces a private file. A mismatched key or modified
file blocks startup. The service never writes access tokens, messages, grant
payloads or plaintext tokens to disk.

The worker checks saved grants at startup and hourly. Refreshes and
connection changes serialize per provider. A rotated token is saved before
the next metadata request so a transient outage does not lose it. If the
provider omits a replacement the prior refresh token remains. A crash between
provider issuance and the local write can still require fresh consent.

| Status | Operator action |
| --- | --- |
| connected | Check the last successful verification timestamp after restart. |
| error | Retry refresh and check provider availability and account identity. |
| reconnect | Reauthorize through the operator bridge. The worker skips rejected grants and retains only a reconnect marker. |
| disconnected | No current local grant. Start consent through the operator bridge if needed. |

Disconnect invalidates pending callbacks and removes the local encrypted
grant. It does not revoke provider-side consent or erase historical backup
copies. Reconnecting requires a new successful consent and verification.

## Data destinations and retention

* The operator browser contacts Google or Microsoft for consent. The current
  loopback flow returns a code and state to the operator machine before the
  private bridge forwards them to Germany over mutual TLS. The application
  expires the pending session after ten minutes, even without a callback.
* The German worker sends the code, PKCE verifier and client information or
  the refresh credential to `oauth2.googleapis.com` or
  `login.microsoftonline.com`. It sends access tokens to
  `openidconnect.googleapis.com` and `gmail.googleapis.com`, or to
  `graph.microsoft.com`. It checks identity, Google's profile email or the
  Microsoft inbox folder ID. Requests refuse HTTP redirects. The operator
  Google revocation command also uses `oauth2.googleapis.com`. The code
  constrains those HTTPS destinations. It does not establish the physical
  location of provider processing or prevent other processes from making
  outbound connections.
* Access tokens and provider replies are transient. A terminal grant rejection
  or a mismatched account replaces the local encrypted record with a marker
  that has no provider subject, refresh credential or verification timestamp.
  Version 1 requires two nonempty strings, so both fields use a fixed
  `[removed]` value. Earlier reconnect records are minimized at startup.
  This change requires deployment of the updated worker.
* Active and retryable grants have no fixed expiration in this service.
  Outages, rate limits and client configuration errors preserve the last
  credential for retry. Disconnect the account when the rehearsal ends.
  Disconnect deletes the local grant or reconnect marker. The configured
  address remains visible to the authenticated operator until removed from
  the encrypted registration list. Disconnect **before** removing the
  registration since the worker only manages configured accounts.
* These files are separate from the application database. Deleting or
  replacing a file does not guarantee physical erasure, removal of any
  historical copies, deletion at the provider or revocation of consent.

Run the offline checks from the repository root. Tests create temporary
encrypted files with synthetic grants and do not contact providers.

```sh
node --test self-host/eu-stack/oauth/{persistent/accounts,live/verify}.test.mjs
```

## Explicit Google revocation rehearsal

Use only after authorization for the specific account and staging Google
project. Provider-side revocation may affect other grants for this account
in the same Google project. For local removal alone use Disconnect instead.

Stop the private grant worker. From a pinned administrator SSH session on
the German host, pipe only the exact approved address into this command
using a protected source. Use the installed revision in `sha`. Do not put
the address in the command line or shell history.

```bash
bash "/srv/eu/mail-oauth/$sha/self-host/eu-stack/oauth/persistent/revoke-google" "$sha" --revoke-staging-google
```

The command refuses a running worker lock, non-staging client, mismatched
pin, unreadable grant or disconnected account. It uses the encrypted
credentials and submits only the bound refresh token to Google's fixed
revocation endpoint. A successful response means the request was accepted.
Restart the worker and confirm the account changes to `reconnect` before
performing fresh consent. The command leaves the local file intact so the
worker can test revoked access. If the result is uncertain, verify status
before deciding whether to retry.
