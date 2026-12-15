# Private provider and inference checks

These optional checks run outside the application network on the pinned German staging host. They never change the private stack's routing, accounts, secrets or assistant configuration. Use the operator machine and verified host identity from the [deployment guide](../README.md). Deploy the reviewed code under `~/eu-release` first. The checks require the existing Deno 2.6.10 container image and the dedicated staging-b Migadu account with the synthetic corpus defined in `scripts/seed-reviewer-mailbox.py`. Do not reset an inbox to run these checks.

From this directory, use `./check.sh prepare` once to fetch the digest-pinned CPU server and checksum-verified [Qwen 0.5B model](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/tree/9217f5db79a29953eb74d5343926648285ec7e67). Preparation downloads public artifacts only. Docker image layers and the model remain cached on the encrypted host volume.

| Command | Evidence |
| --- | --- |
| `./check.sh inference` | Two synthetic references are extracted through the shared streaming Responses adapter against a private [llama.cpp server](https://github.com/ggml-org/llama.cpp/tree/master/tools/server). |
| `./check.sh migadu` | The shared IMAP client searches only for the seeded invoice in read-only mode. A single match must pass the exact sender, subject and body marker checks. |
| `./check.sh provider` | The shared webmail executors decrypt a temporary staging-b credential, search the synthetic mailbox, read the exact Meridian Legal renewal message and verify the SHA-256 digest of its scope note attachment. |
| `./check.sh smtp` | The TLS probe authenticates and quits. It never issues an envelope or a delivery command. |
| `./check.sh invoice` | After the IMAP check exits successfully, only the exact expected synthetic invoice reference may enter inference. The model must reproduce it exactly. |

For `provider`, use a clean checkout and a running private mail service. Deploy a fresh archive of the same commit under `~/eu-release` with its full commit hash in `REVISION`. The wrapper checks the revision and source checksums before passing a password. It starts a separate container with the mail image's cached dependencies and the reviewed release's unmodified IMAP transport. The connection uses TLS on port 993. The process only dispatches search, read and attachment operations. It supplies a single encrypted row through the webmail inbox cache, with a fresh key per run. This exercises provider reads independently of dashboard login, database persistence and queue execution. The private application's network remains isolated. Run `./check.sh smtp` separately for authentication only.

To exercise the same read logic offline from this directory, run `deno test --no-config --allow-env ../provider/read.test.ts`. The scripted IMAP server checks EXAMINE and BODY.PEEK, duplicate matches and altered bytes. No mailbox access or Docker is required.

The operator wrapper pipes only the test mailbox password over pinned SSH into a short-lived process. The Deno network allowlist restricts provider access to specific IMAPS or SMTPS addresses and the host's DNS resolvers. Recheck address allocations and provider documentation before changing those pins. [Migadu describes French data centers](https://www.migadu.com/procon/) and [Swiss company operations](https://www.migadu.com/privacy/). This external mailbox provider remains outside the isolated deployment.

The model and inference client share a temporary Docker network namespace with loopback only. No mailbox credentials, tools or email bodies are passed to inference. The application assistant remains disabled and ordinary MCP clients retain their own AI and data policies. A small model completing these examples establishes protocol compatibility only. In early trials, a less specific prompt produced an extra digit. Use strict verification and never treat generated text as a trusted mailbox action.

## Opt-in real delivery

Only with approval for each live send, use the following commands separately.
Each sends one synthetic message with a text attachment from staging-b to
itself and leaves the receipt in the test inbox. Never retry after a failure
without reconciling the previous attempt. No other addresses are supported.

```sh
./check.sh deliver --send-staging-b-to-self
./check.sh schedule --send-staging-b-to-self
```

The first checks the shared SMTP transport and an IMAP receipt. The second
exercises the shared schedule writer and dispatcher with a single encrypted
in-memory row and real delivery. It checks early, due and replay ticks.
Durable queue recovery is a separate test with the isolated mailbox.
For an isolated proof release set `EU_PROOF_CANDIDATE=1` to select
`~/eu-parity-<full git HEAD>` instead of the running release. Provision
that private directory from the same committed archive, include
`supabase/functions`, `self-host/eu-stack` and `deno.lock`, and write its
full commit ID to `REVISION`. No web listener or database is needed.

For an approved end-to-end queue check run
`./check.sh durable --send-staging-b-to-self`. This sends one additional
message. Include the entire committed `self-host/eu-stack`, `self-host/cli`,
`supabase/migrations`, `supabase/functions` and lockfile in the proof
release. The host needs the stack prerequisites, local images and GNU timeout.

The disposable writer inserts one encrypted scheduled send. It recreates
the database and gateway containers on the same private volume before a
separate dispatcher runs. Its provider adapter passes one strictly validated
synthetic message to an isolated sender and waits for IMAP confirmation.
The sender has no database access. The private workers never receive a real
password. The final check requires a sent timestamp and no replay. This is
a one-shot test with a dedicated adapter, not a permanent scheduler.
If the receipt is uncertain, reconcile it before any new send. Verify removal
of the temporary Compose project and volume when the process exits.
