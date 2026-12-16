# Staging data-flow review, 16 December 2026

This inventory covers the two public staging sites, their backend, the
private rehearsal host and the backup route. It records technical controls
and observations. No production traffic, customer database, vendor contract
or legal transfer mechanism was inspected.

Run `python3 check.py` as root on the German public staging host, with
both web slots provisioned. The check prints only the release and control
results. Check the placement separately using the staging Hetzner project
inventory. Repeat after any change to providers, DNS, networking or telemetry.

| Processing path | Evidence and boundary |
| --- | --- |
| Browser → staging and app-staging | Both DNS names reached one German IPv4 endpoint. Both roots returned 200 with trusted TLS. The deployed CSP restricts browser connections to self and staging. The web layout omits PostHog and Vercel Analytics on staging. DNS providers, certificate issuance, operator devices and deliberate redirects remain separate. |
| HTTPS → application | Only the front publishes ports. The two web slots connect to the Docker gateway. All 15 observed service containers had Docker logging disabled and persistent mounts on the encrypted volume. The TLS proxy, web slots, Auth, MCP, client API and token refresh roles have outbound networking. Network membership does not limit those roles to an approved domain list. |
| Authentication and mailbox access | Local Auth uses Google sign-in. Gmail, Outlook and Fastmail OAuth transmit authorization data to their respective providers. Gmail and Outlook grants exist. Fastmail consent was blocked by its plan requirement. Mailbox APIs and IMAP/SMTP can exchange addresses, content and attachments with the selected provider. Provider processing location is outside the German host controls. |
| ChatGPT and other MCP clients | The caller receives requested tool output and card content. The live ChatGPT check used one Outlook draft and no recipients. The client can process or retain the conversation independently. A staging address does not constrain the caller's storage geography. |
| Local database and storage | PostgreSQL, private storage, extraction and retention are internal. Three buckets were private and zero objects remained at inspection. Attachment expiry targets two hours. Auth logs contained IP and agent metadata. Activity records included tool metadata. With DB cron off, do not assume general log expiry. Check the lifetime of logs, account exports and deletions separately. |
| Delivery and optional integrations | Only the isolated job worker runs synthetic mail. Zero enabled database cron jobs, webhook endpoints or push registrations were observed. No pending or sending rows at inspection. The staging tool filter removes cloud save. Web runtime checks require a Stripe test key and no Resend key. Stripe checkout still exchanges test billing metadata with an external processor. |
| Build and operations | GitHub supplies code and CI status, registries supply packages and images. Operator SSH and cloud control-plane actions expose operational metadata. Service status and redacted incident labels stay on the two German hosts. No external paging destination is configured. |
| Recovery | Encrypted PostgreSQL and service state travel over pinned SFTP to Helsinki. The scheduled service has only the public age recipient. The operator supplies the private identity during drills. Volatile mail and transient attachment bytes are excluded. Backup metadata, including transient database records, can outlive live records. |
| Legacy hosting | Former Vercel and hosted Supabase environments are outside the current ingress path. Old data, prior grants, caches and vendor backups require independent retirement evidence. |

## Before authorizing production

* Review each processor's agreement, processing locations, retention and
  onward access against the chosen service commitments. Include the
  mailbox provider, AI caller, billing, DNS, support and monitoring paths.
* Review actual outbound destinations over a representative interval.
  Require an approved egress policy before making geographic guarantees.
* Define the retention policy for auth, activity and delivery logs and
  prove deletion through restore. Review backup key custody, immutable
  copies, recovery objectives and independent incident escalation.
* Reconcile any production-only jobs, notification routes, storage and
  tenant configurations against this inventory. Do not promote staging
  secrets, test billing or the fixture scheduler.
