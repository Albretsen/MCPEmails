# Checkpoint 8 · Real account readiness

In a paired development build, open Settings and select **Switch to real sign-in**. Switching signs out the current account and unregisters its phone alerts. Enable approval notifications again for the selected account. Return with **Return to test account** before signing in or switch back from Settings after sign-in. A cold launch defaults to the test account. A previously saved real session can restore after an explicit switch, subject to device lock and session verification.

On staging, open **Connect an inbox** in Settings. It opens the web page through a short-lived browser handoff for the current account and workspace, and the provider is chosen there. **Assistants** lists the assistants in the app, and the page of each leads to its own setup. Attention and first-run setup lead to the same places. Reconnect an existing mailbox from **Manage inboxes**.

On iPhone, inbox setup opens in a Safari sheet. For assistant setup, confirm the system browser prompt and continue in the browser. If it cannot confirm the session, return to Settings. After an unsuccessful connection, **Retry in secure browser** starts a fresh handoff in the system authentication sheet. Verify the workspace and inboxes before granting access. Canceling a browser prompt does not confirm a connection.

On an empty Attention screen with an active inbox, **Connect an assistant** appears only when staging confirms there is no recorded initialization or successful tool call for this account and workspace on a current non-dashboard credential since the last onboarding reset. A valid OAuth refresh grant keeps an idle connection eligible. Creating a key or granting permissions alone does not count. Return to Attention or pull to refresh after connecting or revoking. If status is unavailable, use Settings to reopen setup.

Ask the assistant which inboxes it can access. A recorded initialization alone cannot verify access to specific inboxes. The offline preview can still display sample choices and cannot create a connection.

## Verified on 17 December 2026

- The EU Auth service reported Google, Apple and email enabled after configuration. The iPhone 17 simulator reached the Google account prompt. Cancelling returned to Apple and Google plus password sign-in. Android reached Google and password sign-in and returned to paired Attention. The initial concurrent Maestro run logged an iOS artifact error after its assertions passed. The follow-up cancellation flow passed.
- The signed iPhone build passed bundle checks and deep signature verification. The physical phone was unavailable for installation. The isolated local Auth tests covered new registration, wrong passwords, login, rotation, restored session and logout. The mobile suite passed 150 tests and TypeScript passed. Expo recommended patch updates to Expo and React Native Worklets. Rebuild both native clients together when adopting them.
- The connected staging plugin needed reauthorization. The EU operator's scoped MCP client listed the two dedicated test inboxes. Using a separate password session, the mobile API returned a writable account with delivery enabled. A temporary dashboard approval rule on the first synthetic inbox was restored to its original off state. The MCP send request produced a pending approval. Its response could not be decoded by the smoke client, so the operator checked the snapshot without replaying the request. After checking the intended sender, sole recipient, exact subject and body, the operator approved the current revision through the mobile endpoint. Activity progressed from scheduled to sent. A direct IMAP query in the isolated jobs network confirmed exactly one matching receipt in the second inbox. Public MCP cannot resolve this synthetic IMAP host. No mail left the staging test network.

## Open acceptance checks

Complete Apple consent with an admitted account, verify GitHub after interactive authorization, then connect a mailbox and assistant and initiate a new request from that assistant. Verify locked and unlocked physical-device delivery, review, attachments, scheduled changes, offline recovery and provider receipt. Test new-user provisioning in an environment that permits it. Check both appearances and accessibility sizes before sign-off. The staging SMTP and IMAP test cannot establish external provider delivery.


## Staging OAuth follow-up

The EU GitHub callback is registered. The public Auth settings endpoint lists Google, Apple, GitHub and email. The Google and GitHub authorization routes redirected to their respective provider hosts with the exact EU callback. The iPhone simulator displayed all three provider options. Shared staging registration remains closed.

During an earlier Google attempt the Auth server issued a PKCE code for the mobile callback but the app rejected the response before exchange. The parser now accepts an empty fragment or a known inert marker after a single valid code. It still rejects extra query parameters, wrong destinations and fragments carrying credentials. After the update the owner retried Google on iPhone 17 Simulator. The app reached the real staging workspace with Attention and Recent activity visible. The original rejected URL was not captured. Do not capture authorization URLs, authorization codes or tokens in diagnostics.
