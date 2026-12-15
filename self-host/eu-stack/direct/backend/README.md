# Direct staging backend

This is a fresh staging project. It never imports a hosted database, key,
account list or mailbox. Keep the private rehearsal and production separate.
Only the gateway joins the pre-created internal Docker network `eu-direct`
as `backend:8080`. No service publishes a host port. Database cron is off,
Storage is schema-only, and the webhook and push queues are disabled.

Use a verified German amd64 host with encrypted Docker data, an unprivileged
deploy user, Docker Compose 2.40+, Bash and OpenSSL. The other tier supplies
the internal `eu-direct` network and the public HTTPS proxy. Keep
`staging.mcpemails.com` for Auth, REST and functions. The client origin is
`https://app-staging.mcpemails.com`. Permit only required public routes at
the front. Keep Auth administration, private functions and dispatch off the
public route list. Apply request limits there. The inner gateway uses HTTP
inside the closed bridge.

From this directory, with a private parent directory outside the source tree:

```sh
umask 077
state="$HOME/eu-direct/state"
./backend init "$state"
./backend config "$state"
./backend build "$state"
./backend up "$state"
./backend check "$state"
```

Use only `public.env` for browser build inputs. Runtime `web.env` includes
service privileges. Keep the state directory, migration logs, and Docker
access private. The synthetic account uses `admin.password`. The check signs
in, verifies workspace isolation, client API access, unauthenticated denials
and closed registration, and signs out. No real mail operations are needed.
Do not repeat initialization after an interrupted migration. Preserve the
failed project for review and use a fresh state directory for a new rehearsal.

## Optional provider access

Before startup, configure `auth.env` in the state directory with
`GOTRUE_EXTERNAL_GOOGLE_ENABLED=true`, `GOTRUE_EXTERNAL_GOOGLE_CLIENT_ID`
and `GOTRUE_EXTERNAL_GOOGLE_SECRET` for the approved staging OAuth client.
Register `https://staging.mcpemails.com/auth/v1/callback` with Google.
GoTrue returns to `https://staging.mcpemails.com/auth/callback`.
For authorized provider testing create the empty file `enable-providers`
in the state directory and rerun `up` and `check`. This adds internet egress
to GoTrue, mcp-server, client-api and the refresh worker. Docker network
membership does not restrict destination hosts. Apply any required outbound
firewall policy separately. Mail OAuth clients require independent credentials.
Scheduled jobs remain disabled. No production relay is configured.

After explicit approval, pipe a single approved existing user's email to
`./backend authorize "$state"`. This checks the Google redirect locally
without following it, then creates one confirmed sign-in account via the
private Auth admin API without a password or invitation. It does not prove
consent or sign-in. The workspace is created by the normal signup trigger.
Verify those flows through the approved TLS origin separately. A synthetic
fixture is the only account granted the web client rollout flag by this setup.

Use `./backend stop "$state"` to stop only this Compose project and preserve
its volume. Retire any frontend targeting it first. Revoke any test grants
separately. Never expose a local management key, diagnostic output or database
listener to restore service.
