# First account and recovery

Run on demand with a clean managed staging build, the normal browser and test sign-in disabled. Use a fresh allowlisted alias delivered to an owner-controlled staging mailbox. Check that the alias is unused before starting. Record its new user ID, creation time and workspace privately. Never use an existing identity for password changes or global sign-out. Keep passwords, reset URLs, OAuth codes, tokens and unredacted screenshots out of the repository.

## Path checks and run notes

Observed on 18 December 2026 with Pixel 9 API 36 and WebView Browser Tester, managed staging and an owner-controlled IMAP mailbox. These are Android observations. Check browser return separately with Chrome and Safari.

| ID | Replay in order | Observed |
| --- | --- | --- |
| A1 | Welcome → Create account → email signup in browser. Leave marketing unchecked. Confirm the new identity and return to the app. | Created and auto-confirmed on this staging project. Browser Back twice to return. Verification-required signup remains untested. |
| A2 | Sign in with password → enter new credentials → Sign in. Confirm no pre-existing inbox. Choose Connect an inbox, enter owner address and IMAP password, then Return to MCPEmails. | Provider autodetected. Connected and returned to Attention. |
| A3 | On the empty Attention screen check the entire Connect an assistant label. Kill and reopen the app. | Originally clipped after “Connect an”. Verified the full action after width fix and cold restart. Session and inbox persisted. |
| A4 | Open ChatGPT and Codex setup guides. Use a controlled staging OAuth client with a loopback callback, S256 PKCE and read:email. Select Specific inbox, the test inbox and Read-only. Complete consent. Initialize MCP, call inbox_list twice, and return to the app. | Both guides opened. Both reads returned the test inbox without another prompt. Connected toast appeared and setup action disappeared. Third-party assistant clients themselves remain unverified. |
| A5 | Settings → Notifications. With several inboxes, open the test one under New emails in your browser. Note existing values. Toggle details off and quiet hours on rapidly. Immediately go Back, reopen, then force-stop and reopen. | Both choices persisted without Save. Device push unavailable on this build. |
| A6 | Disconnect Wi-Fi and cellular on this test device only. Change details again. Restore connectivity, Try Again, then restore both original values. | Could not confirm changes message and disabled controls. Retry restored server values. |
| A7 | Sign out. Sign in with password → type the new alias → Forgot password? → Continue in your browser → Send reset link. Retrieve only its latest reset email. Open the link in the requesting browser. Submit mismatched passwords, then matching new ones. | Received real reset mail. Inline mismatch warning, then successful change and browser login page. Observed before the app had a Reset password page of its own. |
| A8 | Open that same email link again. Return to native login, try the old password, then the new one. | Spent link rejected but blamed sign-in cancellation. Fixed with a callback regression test. After deployment the hosted callback returned Link expired and Request a new link. Old password failed, new password opened Attention. |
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

## Android session expiry inside a confirmation

For isolated replay use the [failure lab](../failures/README.md) on a disposable Android emulator with an existing development build. Reverse the lab and Metro ports with `adb -s "$SERIAL" reverse tcp:55473 tcp:55473` and `adb -s "$SERIAL" reverse tcp:8197 tcp:8197`. Open `exp+mcpemails-mobile://?__expo_url=http%3A%2F%2F127.0.0.1%3A8197` with the dev client. In parallel runs, substitute unused ports in the temporary lab script, fixture client, server and launch commands. Verify the synthetic identity before testing. Wait for each mode in server.log.

1. Open Inspect contract → Approve. Leave the prompt open. Set mode to expire. Only the synthetic account automatically opens a fresh session. Verify the prompt and draft disappear and no PATCH occurs.
2. Set online. Open Recent activity → Tomorrow reminder → Cancel send. Set expire with that prompt open. Again verify Attention and zero writes.
3. Set online. Repeat the cancellation with Go back. The item stays Scheduled. Confirm cancellation deliberately, then return and approve Inspect contract. Expect exactly one applied cancel and one applied approve.
4. With fresh fixtures try peer during Reject and sending during Cancel send. Both prompts should disappear with no write. Android Back should dismiss only the dialog. Confirm Reject on a fresh item and verify a single rejection.

Pixel 9 API 36 passed steps 1–3 after the shared confirmation changes on 18 December 2026. Step 4 passed before the final review header and active-state guard edits. No email was sent. Stop the lab and remove the two reverse mappings when done.
