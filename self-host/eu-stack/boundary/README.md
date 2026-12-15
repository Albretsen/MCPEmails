# Milestone 2 · EU data boundary

**Decision on 15 December 2026: keep customer traffic out of the rehearsal.**
The private German stack, public German staging and former hosted staging are separate deployments.
An EU execution region covers one part of a request. A production migration
needs evidence for each system that receives data, including operators,
mail providers and the caller. No production promotion is part of this work.

## Staging changes after the inventory

Both public staging names now resolve directly to a dedicated Falkenstein
server using DNS-only A records. See [front end](../direct/front),
[backend](../direct/backend) and [DNS and renewal](../direct/dns).
The former hosted deployment remains separate for rollback. Historical
inventory and hosted region tests below refer to that environment.

Verified trusted TLS, Google sign-in to the dashboard and client, an empty
owner workspace, a synthetic authenticated API session, workspace isolation,
CORS, refused administrative and private function routes, and simulated
certificate renewal. The staging owner has a test plan and web client access.
No hosted mailboxes were copied. Gmail and Outlook were authorized separately
and both refresh paths were verified. The server requires manual unlock after
a reboot. The recovery procedure was exercised following a stalled build.
The dedicated deployment now uses [private attachment storage](../direct/backend),
[isolated job fixtures](../direct/jobs), [test billing](../direct/front) and
[a CI-gated release service](../direct/deploy). Only the synthetic workspace
runs scheduled sends and mailbox automations. Database cron, real-provider
background delivery and transactional email remain disabled. Provider egress and the operator browser remain outside the
server boundary. Revisit vendor retention, recovery and legacy access before
making any production decision.

* The [scoped credential key](seal.md) now protects all three application
  inputs and rollback copies on LUKS. The unrelated global key stayed in
  place. The OAuth and health checks passed after migration. Service output
  uses a private memory journal. See [host checks](host.md).
* The owner approved removal of exactly the 29 identified test attachments.
  The storage API confirmed 26 downloads and 3 uploads. A separate metadata
  check found all three buckets empty and private. The one-time retirement
  tool refuses a different object set. Keep writes disabled. This does
  not attest to deletion of earlier cached copies or provider backups.
* Hosted staging restricts browser connections to its own project, removes
  optional telemetry, site feed publication and external settings lookups,
  and prevents the image optimizer from following external redirects.
  Explicit mail provider traffic still leaves the application. Test the
  browser policies on both deployed aliases.
* The restricted invoice delivery endpoint refuses exports. Automated hosted
  mail jobs require a configured recipient list. Existing cloud connections
  and provider consent have not been revoked.

## Initial inventory before these changes

| Path | Control and evidence | Residual decision |
| --- | --- | --- |
| Private dashboard | Falkenstein terminates mutual TLS for the approved operator. Login, session denial and the two provider cards were checked after worker isolation. | Operator device, browser state and SSH access remain outside the host. Plan certificate rotation and review access records. |
| Private application | All 11 running containers had Docker logging off. All 14 observed mounts, Docker and containerd data and swap were on the encrypted staging volume. | Review host diagnostics separately. Kernel, root and deployment administrators remain trusted. |
| OAuth | A dedicated user without Docker membership or effective capabilities holds the two encrypted grants. The gateway group can access the status socket. Both identities refreshed after the change. Terminal revocation clears the token and subject on the next check. | The configured addresses persist in systemd credentials. Active and retryable grants have no fixed expiry. Define retention and offboarding. Browser redirects use localhost. Google and Microsoft receive OAuth and mailbox metadata requests. |
| Keys and diagnostics | The credential envelopes are on LUKS. The root-only systemd host key is on a separate unencrypted partition. The OAuth service uses memory-backed temporary paths. Worker and backup journals contained only expected labels in the sampled window. | Review independent key release and rotation. System logs and crash reports are outside LUKS. Apport is active and an older cloud-init crash report was present. Its contents were not examined. |
| Synthetic backup | The signed, encrypted Helsinki archive passed a fresh download and digest comparison. The verification unit ran with memory-backed temporary paths and a zero core limit. Backup and prune timers were active. | Verify the next write and prune, repeat a restore drill and validate remote deletion. Same-provider backup lacks immutable protection. OAuth grants, host keys and live provider messages are excluded. |
| Hosted web → API | The web build pins the staging project. The static client derives its API from that project. The Edge guard checks staging markers, project and Frankfurt runtime. Nine database dispatchers had the regional header and none were missing it. | Global ingress, middleware, caches, provider diagnostics and managed key access need separate treatment. Verify both deployed aliases, all six functions and the client after every change. |
| Hosted attachments | Restricted listings and dispatch reject shared conversation files, upload slots and external exports. Inline and mailbox-reference attachments remain available. | The three private buckets still held 26 downloads and 3 uploads. All were older than one day and 28 older than seven days. No object had owner metadata. The three uploads lacked slot records. Review ownership, retention, signed URLs and cache lifetime before authorizing removal. |
| Other processors | The hosted watcher was paused. The service role lacked the three watch and webhook execution grants. No pending webhook deliveries or push subscriptions were observed. | Inventory calendar, contacts, mail, AI, billing, support and telemetry destinations, access locations and retention. Calendar rollout was enabled. Confirm which features the EU offering includes and gate the rest. |

The evidence is a point-in-time sample. No message contents or stored objects
were retrieved for the inventory. The backup verification read encrypted bytes.
Keep detailed command output in the private operator directory.

## Recheck and production decision

1. Run the [German host inventory](host.md) and inspect every field. Verify the
   prior service is disabled and the isolated service is enabled. Check the
   operator dashboard without triggering another consent flow.
2. Follow the [hosted runbook](../../../docs/runbooks/eu-staging.md) on the
   exact staging revision. Confirm that the client and web alias point to
   reviewed builds. Run the read-only regional and storage checks. Record
   failed checks alongside successes.
3. Reconcile retained object counts against owner instructions. Download
   cleanup depends on another download, which is disabled on staging.
   Deleting database rows alone cannot demonstrate object deletion.
4. Inventory data classes, processing locations, administrative access,
   contracts and deletion evidence for every allowed destination. Decide
   whether to remove global ingress or document a narrower service scope.
5. Require an independently reviewed recovery and rollback exercise before
   moving production traffic. Include key loss, expired grants, stale jobs,
   outbound delivery reconciliation and a tested stop condition.
