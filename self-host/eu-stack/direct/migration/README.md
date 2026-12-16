# Synthetic migration, switch and reversal

Run as deploy on the German public staging host from a clean staging
release with its matching migrations, Compose files and web crypto module.

```sh
cd self-host/eu-stack/direct/migration
python3 -u rehearse.py
```

The host must already have the pinned staging Postgres, Auth, Storage,
PostgREST, nginx and Node images. No ports are exposed. Each run creates
two disposable PostgreSQL volumes, isolated internal networks, fresh
Auth keys and fresh mailbox encryption keys. The generated source and
destination names start with a random eudrill prefix. Do not attach either
project to an existing application. If the process is forcibly killed,
inspect those project labels and remove only the resources belonging to
that drill before rerunning.

This exercise deliberately fences requests with HTTP 503 on its **private**
test proxy during the data transfer. It validates identity login, RLS
workspace visibility, six selected identity and mailbox tables, three
simulated OAuth providers, one IMAP password, a replaced Fastmail refresh
token and one workspace edit. It tests the application's actual AES-GCM code
without making provider calls. The reverse transfer covers only these known
changes. Copying trigger-suppressed rows into a fresh disposable cluster is
not an instruction for production.

## Before a production migration

1. Inventory all tables, generated columns, identities, sequences, object
   versions and encrypted payloads. Reconcile production schema drift.
   Use an approved encrypted backup and run a full restore separately.
2. Pause writes, cron, background dispatch and provider refresh on the old
   stack. Drain in-flight sends and capture the final change position.
   Keep the recovery keys separate. Never run two refresh workers against
   the same rotating grant.
3. Compare data manifests, ownership, foreign keys, billing state and
   permissions. Validate provider client IDs, redirect registrations and
   session handling. Rehearse decrypting every encrypted data class before
   rotating keys. Require fresh sign-in where keys differ.
4. Switch traffic only after preflight succeeds. Hold outbound and scheduled
   jobs until identity, queue ownership and recipient checks pass. Failure
   of integrity, tenancy isolation, login or credential checks stops release.
5. To reverse after any writes, fence both stacks and reconcile the complete
   write delta including tokens, queue receipts, object versions and billing
   events before opening the old stack. If reconciliation fails, remain
   fenced and restore under incident control. Do not blindly replay sends.

## Rehearsal evidence

On 16 December 2026 the German staging host ran both isolated clusters
against release `625444522`. Each installed 321 migrations. The six table
fingerprints matched before re-encryption. All seven simulated credentials
survived both key changes. Login and authenticated workspace retrieval
succeeded after each switch, and the other cluster's JWT was rejected
both ways. The private test fence lasted 6.8 seconds on migration and
5.0 seconds on reversal. No drill containers, networks or volumes remained.
These timings cover a small fixture and do not estimate production downtime.
