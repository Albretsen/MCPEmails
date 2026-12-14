# Existing web dashboard in the isolated stack

The Dockerfile builds the repository's `apps/web` with Next.js standalone output.
Only public browser settings enter the build. It installs dependencies before
compiling offline. The dashboard imports Stripe eagerly, so it gets the same
inert SDK placeholder as CI and no real billing credentials. This deployment
uses synthetic mail only.

The parent Compose project supplies TLS, Supabase Auth, PostgREST, the private
network and the state files. Build again after changing the public origin or
anonymous key. The browser and server use the same public origin for session
cookies. Server-side SDK calls use the private gateway, with redirects refused.
The front door owns `/api/mcp`. There is no hosted MCP fallback. The deployment
flag selects a private topology and does not attest to a physical location.

## Browser check

Run on the machine with the local TLS listener at `https://localhost:18443`
after the fixture mailbox is ready. Use Node 24 and Playwright Core 1.66.0
with its matching Chromium. If the test dependencies are missing, install
them in an isolated QA directory before starting the check.

```sh
qa="$(mktemp -d)"
npm install --prefix "$qa" --ignore-scripts --no-audit --no-fund playwright-core@1.66.0
node "$qa/node_modules/playwright-core/cli.js" install chromium --only-shell
NODE_PATH="$qa/node_modules" node self-host/eu-stack/web/smoke.mjs "$STATE_DIR"
```

For an existing browser binary set `CHROMIUM_PATH`. The check reads
`certs/front/front.crt` and `admin.password` from the private state directory.
It pins the generated test certificate's public key for this browser process,
blocks requests outside the local origin, and uses the real login form. It
checks the protected-route redirect, sign-in, a reload, the seeded inbox,
server-side logout and denial after sign-out. It does not test OAuth providers,
real billing, message delivery or regional placement.
