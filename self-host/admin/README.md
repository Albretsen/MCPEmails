# Self-host web admin

An optional web page for a self-hosted MCPEmails server. It does what the `mcpe` CLI does, from a browser:

- connect, edit and disconnect IMAP/SMTP inboxes (passwords are encrypted with `ENCRYPTION_KEY` by the server's own
  `storage-crypto.ts`);
- create, edit and revoke MCP API keys (scopes, allowed inboxes, expiry; a new key is shown once);
- read the activity log, with filters and paging, and the scheduled sends.

It also runs the housekeeping the hosted product does with `pg_cron`: every hour it deletes activity older than
`ACTIVITY_RETENTION_DAYS` and calls `purge_outbound_send_events()` and `purge_send_history()`.

It is not the hosted dashboard: there are no user accounts, OAuth or billing. One operator signs in as `admin` with
`ADMIN_PASSWORD`.

## Run it

```bash
cd self-host
# .env needs ADMIN_PASSWORD (make setup writes one; add it by hand to an older .env)
make up ADMIN=1
```

The admin listens on `http://127.0.0.1:8788/admin`. With the TLS proxy (`docker-compose.tls.yml`) it is served at
`https://<MCP_PUBLIC_HOST>/admin`.

## Configuration

| Variable                  | Default                 |                                                                         |
| ------------------------- | ----------------------- | ----------------------------------------------------------------------- |
| `ADMIN_PASSWORD`          | (required)              | Sign-in password for user `admin`. Changing it signs every session out. |
| `ADMIN_LOCALE`            | `en`                    | UI language: `en` or `fr`.                                              |
| `ADMIN_TIMEZONE`          | `UTC`                   | IANA time zone for dates.                                               |
| `ADMIN_BASE_PATH`         | `/admin`                | Public path. Set `/` to serve the admin at the root of its host.        |
| `ACTIVITY_RETENTION_DAYS` | `90`                    | Days of activity log to keep.                                           |
| `ADMIN_MAINTENANCE`       | `true`                  | `false` turns the hourly housekeeping off.                              |
| `APP_URL`                 | `http://localhost:8787` | MCP endpoint shown next to a new key.                                   |
| `ADMIN_PORT`              | `8788`                  | Host port (compose only, bound to 127.0.0.1).                           |

It reaches the database through the stack's `gateway`, with `SERVICE_ROLE_JWT`, like the MCP server.

## Security

- Sign-in form with stable field names, so password managers can save and fill it.
- Session in an `HttpOnly; Secure; SameSite=Strict` cookie, signed with a key derived from `ADMIN_PASSWORD` and valid 7
  days.
- Five failed sign-ins from one address lock it out for 15 minutes.
- Every POST must come from the same origin (`Sec-Fetch-Site`, else `Origin`).
- Views escape every value by default (`html.ts`); no inline script, and a strict Content-Security-Policy.

The cookie is `Secure`, so outside `localhost` the admin must be served over HTTPS.

## Develop

```bash
cd self-host/admin
deno task check
deno task test
deno lint && deno fmt --check
```

The tests run the HTTP handler against an in-memory PostgREST fake (`app_test.ts`). UI strings live in `i18n.ts`; every
locale must define every English key, which a test checks.

The fonts in `static/fonts` are Geist and Geist Mono (latin subset), under the SIL Open Font License 1.1
(`static/fonts/OFL.txt`).
