# Microsoft 365 shared and delegated mailboxes

In the dashboard, choose **Connect inbox → Outlook → Shared or delegated mailbox**.
Enter the target mailbox's Microsoft 365 user principal name (UPN). Use a
mailbox whose primary SMTP address matches its UPN. Sign in with your own
work or school account in the same tenant. Do not sign in as the shared
mailbox. Connect each mailbox separately.

The tenant needs Exchange Online. Ask an Exchange administrator for **Full
Access** to the target mailbox. To send, the administrator must also grant
**Send As** or **Send on Behalf**. With Send on Behalf, recipients see the
delegate's identity. Microsoft chooses the effective permission. Full Access
alone does not authorize sending. A successful connection checks Inbox access
and cannot prove permission to send.

If the mailbox or grant is new, try **Open another mailbox** in Outlook on
the web with the same account. Wait for the shared Inbox to open there, then
retry the connection. Exchange can show the member in the admin center before
the mailbox folders are available. A failed check leaves the primary inbox
unchanged. See [Microsoft’s troubleshooting guidance](https://learn.microsoft.com/en-us/microsoft-365/admin/email/about-shared-mailboxes#troubleshoot-shared-mailbox-problems).

If consent is restricted, select the shared mailbox option before getting the
admin link. The link requests delegated Mail.ReadWrite.Shared and
Mail.Send.Shared with offline access. Administrators managing a custom Entra
registration should enable those Microsoft Graph delegated permissions.
Ordinary Outlook connections continue to request Mail.ReadWrite and Mail.Send.
No application permissions or shared mailbox password are needed.

## Scope and approval

The target appears as a separate inbox. Give each key or agent only the
inboxes and operations it needs. Use the target inbox ID from inbox_list
when reading, searching, managing folders, preparing drafts and replying.
Workspace access, read and send permissions, approval rules and recipient
restrictions still apply. Review the From address before approving. Revoking
Exchange access does not route mail through the delegate's personal inbox.
Reconnect from the target inbox after consent changes.

## Operator checks

Deploy the mail functions (mcp-server, mcp-automations, mcp-inbox and
client-api), outlook-token-refresh and the web dashboard together. No migration is required. Both credentials
carry the target and principal inside the existing authenticated encryption.
Older code cannot use these credentials. Keep refresh and mail workers on
compatible versions. A revoked grant requires interactive reconnection.

Use a dedicated test tenant with synthetic messages in two distinct mailboxes.
Connect the delegate and target separately. Check that a key restricted to
one cannot select the other. Verify search, thread reads, pagination, folder
creation, drafts and native replies against the selected mailbox. Test a
token refresh. Check a send denial with Full Access only. With an approved
controlled recipient and explicit send authorization, verify each sending
permission separately in the received From and Sender headers. Check Sent
Items and the approval log. Never use customer messages for these tests.

See Microsoft's [shared mail access guide](https://learn.microsoft.com/en-us/graph/outlook-share-messages-folders)
and [delegated sending guide](https://learn.microsoft.com/en-us/graph/outlook-send-mail-from-other-user).

When changing permissions, wait for Exchange to apply the change before testing
again. If both grants are effective, [Send As takes precedence](https://learn.microsoft.com/en-us/exchange/recipients-in-exchange-online/manage-permissions-for-recipients).

OWED: 2026-12-21 — Review aggregate Outlook connection successes and validation
failures, refresh failures, Graph access denials and approved send failures.
Compare with the week before release and verify mailbox isolation with fixtures.
