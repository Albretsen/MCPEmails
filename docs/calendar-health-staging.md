# Calendar setup and recovery on staging

Open [Calendar settings](https://staging.mcpemails.com/dashboard/calendars) with a controlled test account. Choose an active MCP key you created. Your workspace role must allow changes. Mail sending permissions do not control calendar access.

## Connect a provider

- **Microsoft Outlook** defaults to personal calendar consent. To request shared access, select **Include shared calendars in Outlook** before sign-in or open **Reconnect and privacy** on an existing account and authorize shared calendars. Accept shares in Outlook first. Microsoft decides which calendars appear in the signed-in account’s list. Optionally enter one delegated mailbox email for its default calendar. Your organization must already have granted access. See [Microsoft’s shared calendar guide](https://learn.microsoft.com/en-us/graph/outlook-get-shared-events-calendars).
- **Google Calendar** requires calendar list and events permissions. Allow both in the consent window. If Google reports the API disabled, the staging OAuth project owner must enable Calendar API access.
- **Apple iCloud, Zoho, Fastmail and mailbox.org** use CalDAV. Use the provider’s calendar app password where supported. Choose the correct Zoho region. For Migadu use the mailbox password.
- **Nextcloud** requires the public HTTPS installation URL, including any installation subdirectory. **Custom CalDAV** accepts the public HTTPS discovery URL. If your login is a username, also supply a scheduling email. Private network endpoints cannot connect.

## Choose what the key can see

Select calendars after sign-in, save and refresh tools in the MCP client. Every new calendar starts off. Availability exposes busy times while hiding event details and guests. Read access exposes event details. Write access also allows proposed changes that require dashboard approval. The provider must permit editing. Teams and Google Meet badges reflect advertised capabilities and do not guarantee meeting creation.

## Change access on a saved CalDAV account

Open **Reconnect and privacy** on the account for the intended key. Choose **Allow change requests**, verify the account and key, then choose **Confirm account access** within two minutes. MCPEmails checks the stored credential and provider permissions. You can cancel before confirming. Updating a password alone keeps the existing access mode.

The calendar picker opens with your original choices. Select **Read and request changes** on just the calendar you want to edit and save. Each actual change still needs a dashboard approval. If no editable calendar is available, check access at the provider.

To restore read-only access, remove change permission from every calendar and save. In **Reconnect and privacy**, choose **Switch to read only** and confirm. Read and availability selections stay in place.

## Check and repair

**Check connection** requests calendar metadata and compares it with saved grants. It may refresh the OAuth token. It does not open events, write meetings or send invitations. Results describe that check only. Reloading resets the indicator.

| Result | Next step |
| --- | --- |
| Connected with no calendars selected | Choose permissions for the key. |
| Changed permissions or missing calendars | Check sharing at the provider, then review and save calendar selections. |
| Delegated calendar unavailable | Check the mailbox address and provider permissions. Other calendars remain available. |
| Expired or rejected credentials | Sign in again with the original account or update the stored CalDAV password. |
| Provider busy or unavailable | Retry later. Avoid disconnecting the account. |

**Reconnect and privacy** keeps the account, MCP key and calendar grants together. A successful reconnect invalidates previous approvals. Reauthorizing with another account or a stale version cannot replace the original connection. Password updates use the stored CalDAV endpoint and login. Remove access to a delegated calendar before switching its mailbox.

**Remove all calendar access** clears the key’s grants while keeping the connection. **Disconnect** deletes that connection and its credentials. Both require confirmation. Remove the app authorization or app password at the provider to revoke provider-side access too.

## Staging acceptance checks

1. Use only controlled fixtures. Check a fresh connection before granting any calendar and confirm that no events are exposed to the key.
2. Select availability on one calendar and read on another. Verify the key cannot read details on the first calendar. Check that read-only provider calendars offer no write grant.
3. Reauthorize the original account. Confirm the key and selections persist, new calendars stay off and earlier approvals cannot execute. A canceled sign-in must leave the connection unchanged.
4. For CalDAV, verify a rejected replacement password leaves the original usable. Check a valid replacement and confirm the login and endpoint remain unchanged.
5. For Microsoft shared access, verify the owner and capabilities in the picker. A denied delegate must produce guidance while personal calendars remain listed.
6. Confirm removal on a disposable fixture and verify the MCP key loses calendar access. Disconnect only the disposable fixture. Never send invitations to external recipients.

Run the offline tests from `apps/web` with `npm run test:calendar`.
