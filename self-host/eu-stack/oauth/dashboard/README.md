# Provider access in private staging

Install the [persistent worker](../deploy/README.md) before updating the
[operator ingress](../../ingress/README.md). Retain the previous ingress
directory for rollback. Replace the deployed ingress directory with the
reviewed version from the same commit and run `./control tls` there.
Only the TLS service needs recreation. The socket directory
`/srv/eu/mail-oauth/run` must be readable by the same deploy UID in that
container. The worker alone mounts the grant files. To roll back, restore
the previous ingress directory and run its `./control tls` again.

Use `../../ingress/operator check` and `../../ingress/operator smoke` on the
approved Mac. Open the signed-in private dashboard with
`../../ingress/operator`. Select **Provider access** below **Inboxes**.
The page shows the last successful check and connection state of each
configured account. Use **Refresh access** for another check. Follow the
[operator instructions](../deploy/README.md) for consent and reload the
status after connecting. Disconnect removes the local grant. Revoke
consent separately with the provider.

The private listener keeps its existing mutual TLS and exact hostname
checks. The sidebar script is constant. The page and account operations
also require the existing web profile handler to authenticate the session.
Only this single-user synthetic stack is supported. The worker receives
no session cookie or Authorization header. The operator must originate
mutations from the same origin with the dashboard's custom header.
OAuth callbacks, arbitrary destinations and mailbox operations remain
unavailable through this socket.

## Offline tests

With repository dependencies installed and nginx:1.28-alpine already
cached, run from this directory.

```sh
node --test page.test.mjs ../deploy/routes.test.mjs
./ingress.test.sh
```

The DOM tests simulate the status API. The isolated nginx test uses
temporary certificates, a fake profile endpoint and a Unix socket
fixture. Neither test contacts a provider or uses live credentials.
