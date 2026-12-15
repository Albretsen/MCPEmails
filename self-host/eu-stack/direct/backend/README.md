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

## Direct attachments

The default storage initializer prepares only schemas. For the dedicated host
with Docker data on `/dev/mapper/eu_stage`, stage the local Storage API and
retention worker after `up`. Configure the TLS front to accept only the two
signed HTTP routes in the front configuration. Verify that it cannot proxy
unsigned reads, public buckets, admin operations, or object listing.

```sh
./backend storage "$state"
project="eudirect$(cat "$state/project")"
docker exec -i "$project-mcp-1" deno run --no-config --cached-only \
  --allow-env --allow-net=backend:8080,staging.mcpemails.com:443 - < storage-probe.ts
./backend enable-attachments "$state"
./backend check "$state"
```

Use `EU_DIRECT_BUILDER` with `build` to select the resource-limited BuildKit
builder if configured. Build workers before enabling. The synthetic probe
issues a slot, checks the signed TLS path, rejects overwrite, resolves bytes,
extracts text privately, downloads a synthetic object, checks expiry and
removes its own fixtures. It never reads a mailbox. The web runtime also
requires `EU_DIRECT_ATTACHMENTS=1` for the browser upload page.

Objects are private on the encrypted German volume. Encryption is at the
volume layer. The Docker host can read mounted files. Signed URLs grant
bearer access and must stay out of logs. Uploaded objects and download
objects are checked every minute against the two-hour retention target.
The sidecar removes stale objects through Storage, including objects with
no matching upload slot. It keeps expired rows on API failure. A failed
sweep stops updating the three-minute liveness probe. Investigate any
unhealthy sweep before continuing to issue upload links. Hosted staging,
external file fetching, signature assets and cloud export remain disabled
for this path.

For rollback, run `./backend disable-attachments "$state"`, remove the
web runtime flag, and close the signed paths at the front. Existing signed
URLs otherwise remain usable until expiry. Leave the local Storage API and
retention worker running to drain expired objects. Never drop the volume
during a rollback.
