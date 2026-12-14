# Isolated EU test stack

This is a disposable MCP and IMAP interoperability check. It reuses the self-host schema and CLI with an isolated Compose project, fresh Postgres volume, new encryption and signing keys, one synthetic inbox and a scoped one-day token. The only advertised calls are `inbox_list`, `folder_list` and two `email_read` actions for the fixed synthetic message `INBOX:1`. The container never connects to an actual mailbox.

No profile runs by default. Do not start Compose manually. Use Docker Compose v2, Deno 2.6, Node 24, Bash, OpenSSL and curl. From this directory run:

```sh
node site.mjs --test
./local.sh --synthetic
```

The script generates a short-lived private CA and certificates, binds HTTPS to loopback only, tests authentication, restricted tools, dispatch denial, encryption and IMAP-over-TLS reads, then removes the generated project, volume and credentials on exit. Check cleanup after interruptions. The build fetches dependencies. The API starts from its cache with narrowly limited network permissions. Only the app has an ingress network and published port. PostgREST, Postgres and the gateway are private. Container logging is disabled. The fixture adapter is wired through an image-only import map. It accepts one fixed synthetic IMAP target and connects to its in-process loopback listener. Never ship this adapter in a general mail service.

The fixture answers authenticated `EXAMINE` and `UID FETCH … BODY.PEEK[]` over loopback TLS. It serves one in-memory multipart message. Two HTTPS calls through the shared MCP handler exercise MIME parsing. The first checks the headers, quoted-printable UTF-8 body, unread flag and attachment metadata. The second checks all six binary bytes against an independent expectation and rejects a hosted link. The fixture gateway denies cloud export, raw original export, upload slots and send requests before dispatch. These denials verify the fixture allowlist. The independent shared executor checks are in `supabase/functions/mcp-server/eu-core.test.ts`.

This probe does not test real mailbox providers, production delivery, large files, geographically remote routes or external client retention.

## German host check, disabled by default

Only after separately approving and provisioning an isolated host, configure a read-only Hetzner Cloud CLI context on that host and restrict inbound access to the test operator. The expected server name is eu-core-staging. Route eu-staging.mcpemails.com directly to its IPv4 address without a reverse proxy, AAAA or CNAME. The optional explicit `./local.sh --germany` mode runs there and refuses to start unless provider inventory reports a running German server in fsn1 or nbg1 and the local address and DNS match. It binds port 443 on that address during the check, terminates TLS directly in Deno and tears down afterwards. No public CA, ACME, relay, real mail data or customer credentials are used. The script does not provision anything or edit DNS.

A signed-in provider inventory and DNS match are operational checks, not an independent audit or legal guarantee. The local mode makes no geographic claim. No backup, ongoing hosting, OAuth, dashboard, production keys or client migration is included. Keep the existing hosted staging stack independent. Before any customer trial, separately review host administrator access, egress and firewall rules, network and logging boundaries, certificate management, backup and restore, incident handling and vendor agreements. [Hetzner location and backup information](https://docs.hetzner.com/general/company-and-policy/data-protection-at-hetzner/).
