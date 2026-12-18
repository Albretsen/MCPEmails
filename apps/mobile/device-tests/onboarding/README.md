# First account and recovery

Run on demand with a clean managed staging build, the normal browser and test sign-in disabled. Use a fresh allowlisted alias delivered to an owner-controlled staging mailbox. Check that the alias is unused before starting. Record its new user ID, creation time and workspace privately. Never use an existing identity for password changes or global sign-out. Keep passwords, reset URLs, OAuth codes, tokens and unredacted screenshots out of the repository.

## Path checks and run notes

Observed on 18 December 2026 with Pixel 9 API 36 and WebView Browser Tester, managed staging and an owner-controlled IMAP mailbox. These are Android observations. Check browser return separately with Chrome and Safari.

| ID | Replay in order | Observed |
| --- | --- | --- |
| A1 | Welcome → Create account → email signup in browser. Leave marketing unchecked. Confirm the new identity and return to the app. | Created and auto-confirmed on this staging project. Browser Back twice to return. Verification-required signup remains untested. |
| A2 | Use password → enter new credentials → Sign in. Confirm no pre-existing inbox. Choose Connect an inbox, enter owner address and IMAP password, then Return to MCPEmails. | Provider autodetected. Connected and returned to Attention. |
| A3 | On the empty Attention screen check the entire Connect an assistant label. Kill and reopen the app. | Originally clipped after “Connect an”. Verified the full action after width fix and cold restart. Session and inbox persisted. |
| A4 | Open ChatGPT and Codex setup guides. Use a controlled staging OAuth client with a loopback callback, S256 PKCE and read:email. Select Specific inbox, the test inbox and Read-only. Complete consent. Initialize MCP, call inbox_list twice, and return to the app. | Both guides opened. Both reads returned the test inbox without another prompt. Connected toast appeared and setup action disappeared. Third-party assistant clients themselves remain unverified. |
| A5 | Settings → Notifications → Web notifications → test mailbox. Note existing values. Toggle details off and quiet hours on rapidly. Immediately go Back, reopen, then force-stop and reopen. | Both choices persisted without Save. Device push unavailable on this build. |
| A6 | Disconnect Wi-Fi and cellular on this test device only. Change details again. Restore connectivity, Try Again, then restore both original values. | Could not confirm changes message and disabled controls. Retry restored server values. |
| A7 | Sign out. Use password → Forgot password → submit the new alias. Retrieve only its latest reset email. Open the link in the requesting browser. Submit mismatched passwords, then matching new ones. | Received real reset mail. Inline mismatch warning, then successful change and browser login page. |
| A8 | Open that same email link again. Return to native login, try the old password, then the new one. | Spent link rejected but blamed sign-in cancellation. Fixed in source with a callback regression test. Recheck hosted UI after deployment. Old password failed, new password opened Attention. |
| A9 | While the app is foregrounded, use a separate authenticated session of this disposable user to sign out all sessions. Open Notifications, background the app, then resume. | Notifications was still visible until resume. Resume returned to Welcome. No claim of immediate revocation of every foreground action. |

For A8, a safe replay without any token is to open `/auth/callback?error=access_denied&error_code=otp_expired&next=%2Freset-password` on staging. Expect **Link expired** and **Request a new link** leading to Forgot password, even when another session is open. A real cancelled OAuth login must retain its cancellation message.

## User goals

- **I signed up to let an assistant read one inbox.** Follow A1–A4. Confirm the inbox is visible to the client, consent is scoped and setup no longer prompts on return. Reached with the controlled client. No mail sent.
- **I want private alerts and I lose coverage on my commute.** Follow A5–A6. Distinguish persisted choices from an unconfirmed edit. Recovered the confirmed values.
- **I forgot my password and accidentally opened yesterday’s email again.** Follow A7–A9. Access restored with the new password. The misleading recovery error and foreground session behavior are noted above.

## Cleanup and evidence

Revoke the test grant at staging /api/oauth/revoke and verify a fresh MCP request with the old token fails. Remove only the newly created staging identity after matching its ID, creation time, workspace ownership and sole membership. Confirm no owned workspaces remain. Remove the loopback forward and discard local secrets. This run confirmed MCP 401 after revocation, user 404 and zero owned workspaces after deletion. The reset message may remain in the owner test mailbox.

From apps/web run the callback suite with Node and installed dependencies.

```sh
node --test --experimental-strip-types --experimental-test-module-mocks --import ./scripts/register-ts-alias.mjs app/auth/callback/route*.test.ts
```
