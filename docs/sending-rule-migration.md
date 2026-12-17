# Sending rule rollout runbook

Internal release plan. All gates start closed. No schema change, backfill, default change, device registration or queue migration is required. Keep public documentation, setup, assistant prompts, tool results, cards and fallback links on the existing signed-in web flow. No mobile release is implied by any gate here.

## What the user sees

| Sending rule | Show review card in chat | Existing wire value | Approval required |
| --- | --- | --- | --- |
| Review before sending | Unchecked | dashboard | true |
| Review before sending | Checked | inline | true |
| Confirm in chat | Hidden | chat | false |
| Send automatically | Hidden | off | false |

* An existing inline inbox opens with Review before sending selected and the card checked. Clearing the checkbox and saving changes only where review is presented. Supported hosts can show the card. Signed-in review remains available in the dashboard.
* An automatic inbox switching to Review before sending starts with the card unchecked. Selecting a choice does not save it. Cancel restores the saved value. During authorization, save or cancel the edited inbox before continuing. A saved choice applies in every app even if authorization is abandoned.
* Confirm in chat asks for a yes in the conversation. It provides no signed-in approval boundary. With chat disabled, omit it for new selections and mark a saved chat choice inactive. Pausing chat can allow ordinary mail through without a prompt. Never use the chat switch to roll back this UI.
* Send automatically skips routine confirmation. Recipient restrictions, safety holds, sending limits and workspace freezes still apply. Keep the existing permissions for changing policy and deciding a hold, including private mailbox ownership.

## Compatibility and safety

The server remains authoritative. Read known values verbatim. Web display falls back to dashboard for a true legacy boolean and off otherwise when mode is missing or unknown. Never write this projection on load, unrelated saves or rollout. If a known mode and boolean disagree, preserve both and investigate before widening rollout. Dispatch still uses the boolean for a required hold. Leave existing new-inbox defaults alone.

Keep PATCH /api/inboxes/[id] with send_review_mode and its existing boolean mirror. Old boolean-only clients still map true to dashboard and false to off. The existing route validates the mode, mirrors the boolean, enforces roles, checks chat_send_confirm_enabled for transitions into chat and retains its missing-column fallback. Keep existing approvals, revisions, expiry, scheduled dispatch, retries and idempotency keys intact. Neither rollback nor a new preference decides a pending item.

## Release gates and mobile handoff

SENDING_RULE_WEB controls the dashboard (panel and legacy modal) and Air authorization. SENDING_RULE_IOS and SENDING_RULE_ANDROID independently control presentation hints in authenticated settings snapshots. Each server environment variable accepts an exact comma-separated workspace ID list or the literal all. Unset or empty disables it. Apply server configuration through the normal release process and verify on a fresh load. Existing tabs can retain old controls until refreshed. These flags grant no access and leave all mobile admission checks in place.

The settings-v1 snapshot omits sendingRuleV2 when both native gates are closed. Otherwise the optional top-level object contains ios and android booleans. For example, an iOS-only canary gets `{"sendingRuleV2":{"ios":true,"android":false}}`. Old builds ignore this extension. The separate mobile team should:

1. Require a capable build and an exact true for its own platform from the current authenticated workspace. On missing, malformed or stale flags use the existing editor. Clear cached eligibility at account or workspace change. Leave unknown policies untouched and refresh instead of writing a default.
2. Project mailbox.policy using the table. Respect canWrite, canEdit and chatEnabled, preserving a paused chat selection. Send mailboxId, policy and the originally displayed expectedPolicy to PATCH /api/mobile/settings/policy. Deploy the API first. Older clients can still send just mailboxId and policy. Re-read after a conflict and never retry without the expectation. Do not retry against another mailbox.
3. Keep device enrollment separate. The existing notifications object comes from user/inbox browser preferences and cannot establish device consent. Start each device unsubscribed. Require explicit device opt-in, OS permission and successful registration before showing enabled. Support per-device revocation and account removal. Policy changes must never request permission, register a token or alter notification preferences.
4. Verify old and new builds, inaccessible mailboxes, two devices with opposite preferences, denied permission, logout, pending approvals and rollback in isolated fixtures before native rollout. Native consumption and device registration are outside this checkout. Public availability copy requires a separate release decision for each platform.

## Sequence, monitoring and rollback

1. Establish a baseline with gates absent. Compare policy counts, mismatched pairs, pending count and oldest age, workspace holds, chat refusals and save failures. Use aggregate data only. Do not log addresses, tokens, subjects or bodies.
2. Enable web for an internal fixture workspace. Exercise all four wire values, legacy boolean PATCH, read-only roles, paused chat, unsupported chat cards, out-of-domain recipients and an already pending approval. Reload after every explicit save. Turn the flag off and verify the old controls read the same values.
3. Expand web by workspace after a clean observation window. Track existing setting_saved events for review_mode, PATCH status rates, chat_confirmation_required, recipient holds, approval expiry and dispatch errors against comparable unflagged workspaces. Check authorization separately since panel events do not cover it. Investigate unexpected movement toward off or falling hold rates before expanding.
4. Canary each native platform separately only after its client passes the handoff checks. Keep the other platform closed. Use all only after reviewing that platform's results.
5. Stop immediately on an unrequested policy or subscription write, a bypassed hold, incorrect permissions or duplicate delivery. Clear the affected flag, refresh clients, compare snapshots and queued items, and revert the application build if needed. No reverse SQL. Retain explicit user saves. Investigate any unintended writes individually from audit evidence before remediation.
