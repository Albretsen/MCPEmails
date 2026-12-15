# Synthetic mailbox for the isolated stack

The parent Compose project supplies a private network, database, PostgREST gateway, CA, scoped MCP key and generated credentials. No container publishes a port. This component requires the synthetic workspace and operator UUIDs used by the self-host CLI. Only use synthetic data. The fixture is an in-memory GreenMail server. Its messages, including drafts, disappear on a fixture restart. Restart the mail service too to seed an empty mailbox. Restoring PostgreSQL alone does not restore messages.

The mail worker provisions the single inbox with the shared CLI and sends a welcome message through authenticated SMTP over TLS. The image-only import map routes connections for fixture.invalid to two fixed TLS sockets. The provider allowlist only accepts probe@fixture.invalid. The CLI and the server have separate Deno network permissions. The server can reach only the private gateway and the fixture sockets, plus its own listener.

The private POST endpoint at /api/mcp accepts a scoped bearer key. The adapter limits tools, actions and fields, then delegates requests to the existing MCP handler. A five-second timer calls the existing scheduled send dispatcher in-process. HTTP callers cannot trigger dispatch. The health check reports a recent successful dispatch tick, so it does not independently establish mailbox availability.

Use the parent Compose wrapper to run the following command inside the mail service after it becomes healthy.

```sh
deno run --cached-only --allow-net=127.0.0.1:8000 --allow-read=/run/mcp.key verify.ts
```

The check reads the welcome attachment and verifies that a synthetic draft retains its attachment metadata after a body edit. It compares inline attachment bytes after immediate and scheduled deliveries, cancels a second queued message, and checks the inbox again after another worker interval for cancellation and replay. It also tests denied routes, recipients and exports.

Draft creation, immediate delivery and scheduled creation accept one optional inline file named `fixture.txt` of type `text/plain`, up to 3 KiB of decoded data in canonical base64. Draft edits accept only the existing draft ID and body in the same inbox. Stored uploads and message references remain disabled.

The check leaves synthetic data for inspection. Use a fresh stack for independent runs. This does not exercise real providers, public ingress, hosted OAuth, backup or regional attestation.

To exercise the same workflow through the local TLS front, set `state` to the absolute path used by the parent stack and run from this directory. The TLS mode also rejects access to Storage and the public Edge dispatch route. It only connects to localhost on port 18443.

```sh
deno run --no-config --cached-only --allow-net=localhost:18443 \
  --allow-read="$state/shared/mcp.key" --cert="$state/ca.crt" \
  verify.ts --loopback "$state"
```
