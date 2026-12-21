# OpenAI plugin package ("Any Mailbox")

Source of the ZIP uploaded at platform.openai.com/plugins. The portal takes the
listing, MCP auth settings, test cases and release notes from this package.
Reviewer credentials are entered in the portal, never here.

To build a new version, bump `version`, update `release_notes`, then run this
from this folder and upload `any-mailbox.zip` under "Upload new version":

    zip -r -X ../any-mailbox.zip plugin.json mcp.json assets

## Refresh the published tool catalog

Run this after production changes to tool names, argument schemas, descriptions or
visibility. Include removals and rollbacks. A tool-only refresh requires no ZIP upload.

1. Verify the intended catalog is live at `https://mcpemails.com/api/mcp` for
   an eligible OpenAI OAuth connection. Apply production rollout settings first.
2. In the [publisher portal](https://platform.openai.com/plugins), open
   **Any Mailbox → MCP → Rescan Any Mailbox**.
3. Wait for the check times to advance and “No findings in the latest MCP scan”.
   Investigate any findings before signing off.
4. In a fresh ChatGPT conversation, verify the expected tools and arguments
   through Any Mailbox. Exercise a read using an authorized test account and
   confirm the call in the MCPEmails activity log. For the calendar and contacts
   release, check `calendar_list`, `address_book_list` and `contact_search` with
   `source=address_book`. Verify removed tools are absent.

The edge deployment workflow prints a reminder. It never logs in or performs the
scan. Changes made directly to rollout flags or database policy skip the workflow,
so repeat these steps manually after those changes. A clean scan confirms the
publisher checks passed. Client caches may still lag, and reconnecting a personal
account or sending `notifications/tools/list_changed` cannot guarantee publication.
