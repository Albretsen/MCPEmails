# Manual OAuth check through private mutual TLS

Use only the approved operator Mac and the [dedicated test registration](../live/README.md).
This launcher uses the private HTTPS redirect. The [localhost callback](../loopback)
uses a different launcher. Neither changes DNS, firewall rules or the existing
operator dashboard.

1. Use Node 24, Chrome and the operator certificate and Playwright setup in
   [the ingress guide](../../ingress/README.md). Deploy a clean archive at
   `~/eu-parity-<full commit hash>` on the encrypted German server. Keep
   the main and operator stacks running and install Node 24 at `~/bin/node`.
2. From this directory, pipe the dedicated configuration as one JSON object
   on stdin to `./open gmail` or `./open outlook`. Never put secrets on the
   command line. The wrapper verifies the live source checksums and uses
   pinned SSH forwarding only to 127.0.0.1 port 18443.
3. In the empty temporary browser, manually navigate to the displayed URL,
   sign in with the synthetic account and check the requested scopes before
   consenting. Keep only the pass or fail status. The launcher supplies the
   certificate solely for the private origin. It checks the private CA and
   server public key before opening the browser. The local CONNECT proxy
   maps the private name to the tunnel and limits other connections to the
   selected provider's login and asset hosts. A provider may decline this
   browser or require an additional MFA host. Do not disable verification.
4. The private window closes after the one-time result or timeout. Follow the
   provider's steps to remove app consent when testing is complete.

The host pauses only the original loopback front container. Avoid concurrent
loopback tests or stack changes. The exit trap restarts that container and
a detached watchdog retries after 625 seconds if the session is lost.
On interruption, wait for recovery and confirm the original listener is back
with `curl --cacert ~/eu-state/ca.crt https://localhost:18443/healthz` on
the German host. Expect `up`. If needed, restart only the original stopped
front container after the verifier has exited. Use `../../ingress/operator check`
on the operator Mac to verify the independent dashboard ingress.

Run `node --test operator.test.mjs` offline to test the origin allowlist,
certificate checks and CONNECT against a simulated mTLS service. This test
does not open a browser or contact a provider.
