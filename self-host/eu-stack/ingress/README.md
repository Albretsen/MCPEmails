# Operator-only direct TLS

The optional overlay adds a second instance of the shared web image, a dedicated
mutual TLS listener and private file-backed Supabase Storage. The original
loopback project must stay up. Its SSH-only verification remains the default.
This is for the single synthetic workspace. Keep real customer data out.

## Open the dashboard

From this directory on the approved operator Mac, run `./operator`. The
launcher checks the leaf pin, opens a temporary browser, authenticates with
the operator certificate, and reads the synthetic password through pinned SSH.
Close the browser to discard its temporary profile. Use `./operator check`
for the client certificate and denied routes, and `./operator smoke` to test
sign-in, the seed inbox, reload, sign-out and isolation without a visible window.

The approved machine needs Node 24, Chrome, OpenSSL 3, curl and the original
private operator directory. Install the browser driver once.

```sh
base="$HOME/.config/mcpemails-staging/eu-core-staging"
npm install --prefix "$base/browser-tools" --ignore-scripts --no-audit --no-fund playwright-core@1.66.0
```

The launcher resolves only eu-staging.mcpemails.com to server.ip within its
process. No system trust or DNS changes are needed. Plain browser visits will
fail without the private certificate. Never publish private material in Git.

## Deployment and renewal

1. Verify the pinned SSH host and use the original operator-only SSH firewall.
   Run `node ../verify-host.mjs "$OPERATOR_IPV4"` before adding HTTPS. Confirm the
   approved German host matches server.ip. Deploy a committed archive of this
   directory as ~/eu-ingress on its encrypted filesystem. Keep ~/eu-state and
   the base stack separate. On that host in the shared repository root, run

   ```sh
   export NEXT_PUBLIC_SUPABASE_ANON_KEY=$(sed -n 's/^NEXT_PUBLIC_SUPABASE_ANON_KEY=//p' ~/eu-state/compose.env)
   docker build --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY \
     --build-arg NEXT_PUBLIC_APP_URL=https://eu-staging.mcpemails.com \
     -f self-host/eu-stack/web/Dockerfile -t eustack-mtls-web:local .
   ```

2. Locally run `./issue "$base/mtls"`. Transfer only mtls/server to the
   server at ~/eu-state/operator-tls over pinned SSH with mode 0700 for
   directories and 0600 for files. The issuing key is discarded. Never copy
   operator.key to the server. From ~/eu-ingress on the German host run
   `./control storage`, `./control verify-storage seed`, `./control web` and
   `./control tls`. Verify missing-client denial before changing the firewall.
3. Only after authorization, add inbound TCP 443 exclusively from the same
   operator IPv4 /32 as SSH. The cloud firewall must have exactly those two
   rules. Run `node ../verify-host.mjs "$OPERATOR_IPV4" --mtls`,
   `./operator check`, then `./operator smoke`. Remove the new 443 rule
   immediately if verification fails. Keep the SSH-only access method.
4. Certificates expire after 30 days. Run `./operator renew` by day 23 and
   `./operator smoke` afterward. This replaces both leaves and trust roots
   and recreates only the TLS container. After validation, retire the dated
   prior pairs on both machines. To roll back, first close the 443 rule,
   move the failed pairs aside, rename matching mtls-previous-* and
   operator-previous-* back to mtls and operator-tls, and run `./control tls`
   before repeating step 3. Never restore a compromised pair.
5. To remove direct ingress close only the HTTPS firewall rule, verify the
   original SSH-only policy and run `./control stop-tls`. The separate
   `./control down` stops the entire overlay while preserving the private files.

## Storage boundary

Storage has no published port, public route, gateway mapping or public bucket.
The file backend is mounted from ~/eu-state/private-storage. Run
`./control restart-storage`, `./control storage`, then `./control verify-storage`
to check the existing proof bytes and denied anonymous/public reads. These are
service-only checks. External attachments, cloud providers, unverified APIs
and registration remain blocked. The fixture mailbox still holds messages in memory.

The filesystem and Postgres metadata are separate backup sources. Pause
storage writes for a consistent recovery point. Verify restored object hashes
and the corresponding private bucket and object rows before re-enabling access.
Keep TLS key material outside this backup. This proof does not establish
concurrent-write consistency or restore real customer mail.
