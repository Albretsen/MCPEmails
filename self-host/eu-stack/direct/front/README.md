# German staging front end

Only use this on the dedicated public staging machine. The separate private
rehearsal host keeps its own firewall and environment. The public host needs
encrypted persistent Docker data, a trusted certificate pair under
~/eu-direct/state/tls (front.crt and front.key), and the backend described
in ../backend. The deploy user owns this directory and its mode is 0700.

From a clean checkout with tracked files only, run as deploy in this directory.
The build uses public keys generated for this database. Never copy hosted
service credentials or old tokens into the build context.

```sh
./control build
BIND_IP="$STAGING_IPV4" ./control start
python3 smoke.py "$STAGING_IPV4"
```

Check both public TLS origins and DNS as described in ../dns. After DNS
propagates run `python3 smoke.py` without arguments on the same host.
Use the browser to verify Google login on both origins. Only the two staging
hostnames are served. Port 80 serves ACME challenges only. SSH stays limited
to the operator. Public HTTPS terminates at nginx and only explicit backend
routes are forwarded to the internal gateway. Docker logging is disabled.

## Deployment and rollback

The [release service](../deploy) checks the exact staging branch revision
and CI result before building. For a manual deployment pause the timer, keep
the previous tags for rollback and run the same verification. Changing database keys requires rebuilding both browser
bundles. To roll back the DNS move restore the two previous DNS-only CNAMEs
from the inventory in ../dns and verify their targets. Sessions and changes
in the new project are independent. Do not erase either database on rollback.

The fresh database has no hosted mailboxes. The deployment requires new
sign-in and explicit reconnection. The web build uses a dummy Stripe key only at compile time.
Before starting, populate the encrypted web.env with the dedicated Stripe test
key, test webhook secret, portal configuration and active staging price IDs.
Verify that the test endpoint is enabled at
`https://staging.mcpemails.com/api/stripe/webhook`. Omit RESEND_API_KEY.
The web allowlist controls who may sign in. Only the dedicated test workspace runs scheduled mail and automation jobs.
Two private attachment buckets use the encrypted storage volume. The provider networks permit
outbound connections. Direct ingress alone does not establish legal compliance
or guarantee residency of data handled by external providers.
