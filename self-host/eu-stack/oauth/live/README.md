# One-time mailbox access check

The standalone Node 24 service checks a single approved test address against
the provider and repeats the check after refreshing the grant. Use only on
the verified German host through the [operator wrapper](../operator/).
It is separate from dashboard sign-in, the shared mail handlers and the
[offline application tests](../README.md). It never saves the account,
calls a message endpoint, or makes a mailbox available to the application.

| Provider | Registered web redirect URI | Delegated access |
| --- | --- | --- |
| Google | `https://eu-staging.mcpemails.com/auth/gmail/callback` | `openid email https://www.googleapis.com/auth/gmail.metadata` |
| Microsoft | `https://eu-staging.mcpemails.com/auth/outlook/callback` | `offline_access User.Read Mail.ReadBasic` on Microsoft Graph |

With the [loopback bridge](../loopback.mjs) only, the operator may supply
the literal boolean `loopbackCallback: true` in the private input. This
selects exactly `http://localhost:3000/auth/gmail/callback` or
`http://localhost:3000/auth/outlook/callback` for both authorization and
exchange. Register that exact callback on the test client. The browser and
operator machine receive the one-time authorization code. The bridge forwards
it over pinned mutual TLS and does not receive the PKCE verifier, client
secret or issued tokens. The private HTTPS server continues to enforce
the German hostname and client certificate. Do not use this path to claim
that every part of the flow stays in Germany.

Use dedicated test clients with only these permissions. Enable the Gmail
API for the Google client and allow the intended test account. Microsoft's
common authority requires an app registration supporting the target account
type, including personal accounts when used. Do not use a registration with
existing broader grants. The check rejects missing or unexpected scopes.
The metadata permissions can authorize more than this probe uses. The only
mailbox calls here request Google's profile email address or the Microsoft
inbox folder ID. The address must match the operator's configuration exactly,
ignoring case. No alias expansion is performed.

The wrapper passes one JSON object over standard input with fields
`provider` (`gmail` or `outlook`), `email`, `clientId` and `clientSecret`.
Keep these values out of commands, environment files and transcripts. The
server uses the existing private CA and TLS leaf under
`~/eu-state/operator-tls`. Its only listener is 127.0.0.1 on port 19443
or port 18443 when the wrapper sets `EU_OPERATOR_LOOPBACK=1`. It requires
the operator client certificate and the exact private hostname for both
TLS and HTTP. No public DNS or ingress changes are needed.

The browser starts at `/auth/gmail` or `/auth/outlook`. A secure session
cookie, one-use state and S256 PKCE bind the returned code to the initiating
browser. The service checks the expected identity before each mailbox call,
including Google's verified-email flag and a stable subject after refresh.
The callback redirects to a one-time `/result` response containing only
`verified` or `failed`. Fetching that result writes one line to the private
operator session with the fixed phase names and pass/fail statuses only.
No provider errors or response bodies are logged.
The process exits three seconds after the result or after ten minutes total.
Closing the process releases the in-memory tokens. It does not revoke
consent at the provider. Remove test app access through the provider when
finished if consent should not persist.

Run the tests locally without external credentials or network requests.

```sh
node --permission --allow-fs-read=. self-host/eu-stack/oauth/live/verify.test.mjs
```

Tests use synthetic HTTP requests, TLS attributes and provider responses.
They do not verify a real TLS connection, account consent, refresh policy,
physical location or production readiness.

### Personal Microsoft test registration

Use a separate personal-accounts-only public client with a native redirect
of `http://localhost:3000/auth/outlook/callback` for the operator loopback
test. Supply `personalDesktop: true` and `loopbackCallback: true` in the JSON
input with `provider: "outlook"`, `email` and `clientId`. Omit `clientSecret`.
This mode requires S256 PKCE and uses the consumers authority. Both token
requests specify the same restricted scopes. Unexpected permissions fail
closed before account access. Exchange failures can include a fixed local
category such as `extra-permission`. Never retry by accepting broader grants.
