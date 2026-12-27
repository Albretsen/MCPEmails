# Agent2Agent reply drafts on staging

This pilot covers one skill. A signed-in workspace owner grants a bearer permission for a single reply draft. The holder supplies plain text. MCPEmails resolves the authorized mailbox and source again, saves the draft through the existing MCP dispatcher and reads it back. No AI model runs in this service. The mailbox owner reviews the result in Drafts. There is no send action.

## Try it

1. Sign into the [staging handoff page](https://staging.mcpemails.com/dashboard/a2a) with a staging workspace owner account. Use a seeded test inbox. Choose a recent test message with one unambiguous reply address. Verify both addresses. The selector checks the newest twelve messages and omits ineligible messages.
2. Enter a non-sensitive label and optionally a case reference. Choose **Allow one draft**. Anyone holding the token has this permission. The label is for your records and does not authenticate the agent.
3. Either edit the sample reply and save it through A2A, or expand the external agent instructions and copy the token privately. Both use the same permission. Reloading loses the displayed token. To start over, revoke an unused grant in the recent list.
4. Check the resulting reply and destination in your usual mail client's Drafts folder. The staging page shows the latest 50 grants. Refresh after an external request or an interrupted session. An uncertain write requires checking Drafts before creating a new grant.

## Wire contract

The [Agent Card](https://staging.mcpemails.com/.well-known/agent-card.json) advertises a single A2A 1.0 JSON-RPC interface. Use the POST URL below with an Authorization bearer header and A2A-Version 1.0. Never put the grant in a URL, ticket or log. The dashboard provides a copyable example. This Bash example reads the secret without echo and keeps it out of command arguments.

```bash
read -rs -p 'Draft permission ' A2A_TOKEN
printf '\n'
printf 'Authorization: Bearer %s\n' "$A2A_TOKEN" | curl -sS -H @- \
  -H 'A2A-Version: 1.0' -H 'Content-Type: application/json' \
  https://staging.mcpemails.com/api/a2a \
  --data-binary '{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"message":{"messageId":"example-1","role":"ROLE_USER","parts":[{"text":"A staging test reply for review."}]}}}'
unset A2A_TOKEN
```

Only one nonempty plain text part up to 8,000 UTF-16 code units is accepted. No addressing, attachments, HTML mode, remote callbacks or streaming. The grant selects the case. Do not supply taskId or contextId to start it. For deferred execution use params.configuration.returnImmediately = true. Poll GetTask with params.id from result.task.id, or use ListTasks with empty params. A bearer can see only its own task. A ready permission can be revoked with CancelTask using the grant ID before a write starts. Once claimed the task is no longer cancelable. Cancellation invalidates the token. No cancel operation deletes drafts.

A completed task means a draft was verified. Identical retries retrieve the outcome without a second write. Different text conflicts. A synchronously retried in-progress request returns a conflict. Inspect status and check Drafts after any interruption. Do not retry a failed or uncertain job using a new grant until the mailbox is reconciled. The agent cannot read the thread or retrieve the saved draft.

## Operations

The dashboard and card are gated by managedStagingReady and the A2A_DISABLED kill switch (set to 1 to disable). Production, the OAuth-only surface and self-hosted environments are outside this pilot. No edge change is needed. The web integration uses temporary server-side MCP credentials bound to one mailbox and its owner. They expire after 90 seconds and are revoked on exit. Calls use ordinary MCP usage accounting. An owner needs current send-level mailbox access, but neither the temporary credential nor the agent permission has send scope.

Grant expiry is 15 minutes. Labels, optional reference, mailbox and actor IDs, source identifier, hashes and state are purged by the five-minute cleanup after 24 hours past expiry. The job table stores neither the message body nor the bearer token. Existing MCP audit records and provider drafts have separate retention. Stalled writes become uncertain after three minutes on the next cleanup run. A2A receipts omit the mailbox, message, draft identifiers and content. Outside agent hosts may independently retain proposed text.

Run npm run test:a2a and npm run test:a2a-ui under apps/web, then the repository CI suite. The database tests cover role restrictions and the atomic claim. Test with a synthetic mailbox only. No customer outreach, billing, inbox-triggered agents, SMTP transport, or provider delivery is part of this pilot.
