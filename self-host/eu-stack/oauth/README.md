# Private staging mailbox OAuth rehearsal

Run from the repository root with Node 24. No install or environment file is needed.

```sh
node --permission --allow-fs-read=. self-host/eu-stack/oauth/routes.test.mjs
```

This runs the web application's Gmail and Outlook mailbox start and callback
handlers, provider token adapters and AES-GCM code at the private staging
origin. The test process uses generated keys, fake credentials, an in-memory
state table and synthetic provider responses. It substitutes the Next.js
request wrappers, session, workspace, billing, eligibility, analytics and
database dependencies. No request goes to a provider or deployment.

The checks cover unsigned users, cancelled consent, stale and mismatched
sessions, wrong provider, expired state, callback mismatch, sequential replay,
encrypted mailbox writes, refresh, access probes and revoked tokens. They
do not establish that live consent, database policy, a refresh worker, or
provider access in Germany works. Dashboard password sign-in is tested
separately by the [operator browser](../ingress/README.md).

## Live rehearsal prerequisites

The private TLS gateway blocks these routes. The operator browser blocks
other origins and the web container is on an internal network. Keep the
synthetic fixture isolated. Registering a redirect alone cannot enable the flow.

| Dedicated test registration | Exact mailbox redirect URI |
| --- | --- |
| Google | `https://eu-staging.mcpemails.com/auth/gmail/callback` |
| Microsoft Entra | `https://eu-staging.mcpemails.com/auth/outlook/callback` |

1. Use separate test registrations and dedicated synthetic mailboxes with
   provider consent. Verify Google test-user eligibility and Microsoft tenant
   consent for the exact scopes requested by each handler. Exclude production
   and hosted staging credentials. Keep the actual tenant consistent between
   authorization, exchange and refresh. The offline Microsoft fixture uses
   the organizations authority.
2. Before exposing any route, constrain the live rehearsal to the operator
   and approved synthetic mailbox identities. The callbacks also handle
   contacts, calendars and cloud storage. Keep these alternate flows closed.
   Use a separate operator browser profile and a reviewed outbound policy.
   Preserve the original client-certificate requirement, exact origin, private
   session and no-log handling of callback query parameters.
3. Provide isolated runtime secrets and an encryption key shared only with
   the corresponding private mail and refresh services. Check dashboard
   sign-in, browser return to the same session, denial, initial connection,
   read-only mailbox access, worker renewal, revoked access, reconnect and
   cleanup. Verify the mailbox row and refresh job by status only.
   Never retain authorization URLs, callback codes, raw tokens, browser
   traces or mailbox contents as evidence.

## Private operator verification

The [direct mTLS launcher](operator/README.md) tests the private hostname.
For an existing browser session with no private hostname mapping, use
`./loopback gmail` or `./loopback outlook` from this directory instead.
Provide the [one-time input](live/README.md) through a pipe from the approved
credential source with `loopbackCallback` set to true. Never use a command-line
secret. Use only a trusted operator machine with no other localhost services
handling OAuth. The bridge checks the private host key, server certificate
and client certificate and binds only 127.0.0.1. Open the printed localhost
URL. This mode tests the registered localhost redirect with German token
exchange and refresh. It does not test browser routing to the private hostname.
A separate browser window or fresh session may require consent again.

The operator and loopback launchers temporarily use the existing approved
SSH forward to port 18443. The normal loopback front pauses during the grant.
Verify its restoration after exit and keep the separate mTLS dashboard running.
For each launch place the tracked OAuth directory at
`~/eu-parity-<full commit>/self-host/eu-stack/oauth` on the German host.
Never copy the local staging environment or the user's browser profile.
