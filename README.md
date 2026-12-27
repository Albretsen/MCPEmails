# MCPEmails

English | [简体中文](README.zh-CN.md)

**Give your AI agent an inbox.** A hosted email [Model Context Protocol](https://modelcontextprotocol.io) server that lets Claude, ChatGPT, Cursor or any MCP‑compatible client read, search, send, organize and schedule email through your existing mailboxes, without ever storing your mail.

**Works with** Gmail and Google Workspace, Outlook and Microsoft 365, Fastmail, iCloud, Yahoo, Zoho and any IMAP/SMTP mailbox, several of them behind one MCP URL. Open source (AGPL‑3.0) with a [self‑host](#self-hosting) Docker stack.

[![Glama quality grade](https://glama.ai/mcp/servers/Albretsen/MCPEmails/badge)](https://glama.ai/mcp/servers/Albretsen/MCPEmails)
[![npm version](https://img.shields.io/npm/v/mcpemails)](https://www.npmjs.com/package/mcpemails)
[![MCP registry](https://img.shields.io/badge/MCP%20registry-com.mcpemails%2Femails-blue)](https://registry.modelcontextprotocol.io/v0/servers?search=mcpemails)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

[![Add to Claude](https://img.shields.io/badge/Add%20to-Claude-D97757?logo=claude&logoColor=white)](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp)
[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/install-mcp?name=mcpemails&config=eyJ1cmwiOiJodHRwczovL21jcGVtYWlscy5jb20vYXBpL21jcCJ9)
[![Install in VS Code](https://img.shields.io/badge/Install%20in-VS%20Code-0098FF?logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=mcpemails&config=%7B%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp%22%7D)

> Connect a mailbox once, paste one URL into your agent, and it can work your inbox live. The mail it reads is fetched on demand and not kept; credentials are encrypted at rest and decrypted on our servers only for the request that needs them.

🔗 **[mcpemails.com](https://mcpemails.com)** · 📚 **[Docs](https://mcpemails.com/docs)** · 💳 **[Pricing](https://mcpemails.com/pricing)**

---

## Contents

- [How it works](#how-it-works)
- [Quick start (connecting an agent)](#quick-start-connecting-an-agent)
- [Capabilities](#capabilities)
- [Tools](#tools)
- [OAuth scopes](#oauth-scopes)
- [Supported providers](#supported-providers)
- [Pricing](#pricing)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Local development](#local-development)
- [Environment variables](#environment-variables)
- [Database & migrations](#database--migrations)
- [Deployment](#deployment)
- [Self-hosting](#self-hosting)
- [Internationalization](#internationalization)
- [Security model](#security-model)

---

## How it works

1. **Connect a mailbox.** Sign in at [mcpemails.com](https://mcpemails.com) and connect Outlook / Microsoft 365 (Sign in with Microsoft, over Microsoft Graph), Gmail (a Google app password over IMAP), Fastmail or Zoho (their own sign‑in, or an app password), or any other IMAP/SMTP account (app password or mailbox password). Credentials are encrypted with AES‑256‑GCM before they touch the database.
2. **Get access.** OAuth‑capable clients (claude.ai, Claude Desktop, Cursor) connect in one click via OAuth 2.0 + PKCE. Everything else uses a scoped API key (`mcpe_…`).
3. **Point your client at the server.** The MCP endpoint is a single URL:
   ```
   https://mcpemails.com/api/mcp
   ```
4. **Your agent works the inbox.** It calls tools like `inbox_list`, `email_read` (`action: "search"`), `email_compose` (`action: "send"`), and `schedule` (`action: "create"`). Each request fetches live from your provider; there is no copy of your mailbox on our side.
5. **You decide how mail goes out.** Each inbox has a sending rule: review every send before it goes out, have the assistant ask in the chat first, or send automatically.

Permissions are scoped per key, so you can hand an agent `read:email` only, or grant it send and folder management without ever exposing delete.

## Quick start (connecting an agent)

**One click (OAuth):** [Add to Claude](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp), [Add to Cursor](https://cursor.com/install-mcp?name=mcpemails&config=eyJ1cmwiOiJodHRwczovL21jcGVtYWlscy5jb20vYXBpL21jcCJ9) or [Install in VS Code](https://insiders.vscode.dev/redirect/mcp/install?name=mcpemails&config=%7B%22type%22%3A%22http%22%2C%22url%22%3A%22https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp%22%7D). Each opens the client with the server filled in; sign in (or create an account) and connect your inbox when it asks. Claude Free allows one custom connector.

**Claude Code:** `claude mcp add --transport http mcpemails https://mcpemails.com/api/mcp`

**ChatGPT:** install **Any Mailbox** (our ChatGPT listing) from the [ChatGPT plugin directory](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e), or add `https://mcpemails.com/api/mcp` as a custom connector. Steps: [mcpemails.com/docs/chatgpt](https://mcpemails.com/docs/chatgpt).

**Meta Muse:** Ask Muse to create a custom connector for `https://mcpemails.com/api/mcp` with Streamable HTTP and OAuth. Choose read-only access to try a search. [Copy the prompt or set up Muse Code](https://mcpemails.com/docs/muse).

**Other OAuth clients:** add a remote MCP server pointing at `https://mcpemails.com/api/mcp` and approve the consent screen. Pick the scopes the agent should have.

**API key (any MCP client):** create a key in the dashboard, choose its scopes and (optionally) restrict it to specific inboxes, then send it as a bearer token:

```jsonc
// Example MCP client config
{
  "mcpServers": {
    "mcpemails": {
      "url": "https://mcpemails.com/api/mcp",
      "headers": { "Authorization": "Bearer mcpe_your_key_here" }
    }
  }
}
```

The protocol is JSON‑RPC 2.0 over Streamable HTTP (MCP `2025-06-18`, and `2026-07-28` for clients that ask for it). Start every session with `inbox_list`: it returns the inboxes the key can reach, their per‑provider capabilities, and a versioned compatibility profile. The profile marks normalized operations as `exact`, `different`, or `unavailable`, so agents can preserve provider differences rather than silently weakening a request.

### Setup guides

Copy‑paste instructions per client, including where each one keeps its config file: **[mcpemails.com/docs/clients](https://mcpemails.com/docs/clients)**.

[Claude](https://mcpemails.com/docs/claude) · [Claude Code](https://mcpemails.com/docs/claude-code) · [Claude Cowork](https://mcpemails.com/docs/cowork) · [ChatGPT](https://mcpemails.com/docs/chatgpt) · [OpenAI Codex](https://mcpemails.com/docs/codex) · [Gemini](https://mcpemails.com/docs/gemini) · [Gemini CLI](https://mcpemails.com/docs/gemini-cli) · [Grok](https://mcpemails.com/docs/grok) · [Mistral Vibe (Le Chat)](https://mcpemails.com/docs/le-chat) · [Meta Muse](https://mcpemails.com/docs/muse) · [Perplexity](https://mcpemails.com/docs/perplexity) · [Microsoft Copilot Studio](https://mcpemails.com/docs/copilot-studio) · [Cursor](https://mcpemails.com/docs/cursor) · [VS Code](https://mcpemails.com/docs/vscode) · [Cline](https://mcpemails.com/docs/cline) · [Windsurf](https://mcpemails.com/docs/windsurf) · [Zed](https://mcpemails.com/docs/zed) · [JetBrains](https://mcpemails.com/docs/jetbrains) · [Raycast](https://mcpemails.com/docs/raycast) · [Warp](https://mcpemails.com/docs/warp) · [n8n](https://mcpemails.com/docs/n8n) · [curl](https://mcpemails.com/docs/curl) · [all clients](https://mcpemails.com/docs/clients)

## Capabilities

- **Live, never stored**: the mail your agent reads comes straight from your provider on each call and is not written to our database. A few features keep part of a message while you use them, such as scheduled sends, sends waiting for approval, follow‑ups and the automation run log. [mcpemails.com/security](https://mcpemails.com/security) lists each one and how long it is kept.
- **Multi‑provider**: Outlook / Microsoft 365 via Microsoft Graph (Sign in with Microsoft, shared and delegated mailboxes included), Gmail via a Google app password over IMAP, Fastmail and Zoho via their own sign‑in or an app password, plus any IMAP/SMTP mailbox (iCloud, Yahoo, Yandex, mail at your own domain, self‑hosted…).
- **Approvals**: with **Review before sending**, a send waits until a person approves it, signed in on mcpemails.com or in the phone app; the request also arrives by email, and in Slack if you connect it. With **Confirm in chat**, the assistant shows the message and asks for a yes first. **Send automatically** skips the routine check. An agent or API key can never approve a held send.
- **Your provider sends**: outbound mail is sent through *your* provider's SMTP/API, from your real address. When a provider refuses connections from cloud addresses, the IMAP/SMTP connection goes through our own tunnel (an HTTP CONNECT relay); TLS still runs end to end to the provider, so the relay never sees mail or credentials. For a few hosts that only offer older TLS ciphers, our own web app makes the TLS connection to the provider instead.
- **Granular scopes**: nine permission scopes, grantable independently per API key and per inbox.
- **Batch & search‑and‑act**: read, move, delete, or flag up to hundreds of messages in one call, including "search then move/delete" combinators.
- **Drafts & scheduling**: compose drafts and queue messages for future send (server‑side dispatch).
- **Provider‑agnostic search**: Gmail syntax, Microsoft Graph KQL and IMAP `SEARCH` are normalized behind one `email_read` (`action: "search"`) interface.
- **Business‑ready**: on the Business plan each person connects their own mailboxes privately and shared addresses are company‑wide, with roles, admin approval of held sends, recipient rules, a per‑person audit log with CSV export, and several workspaces.

## Tools

24 tools you call directly. Most are resource-oriented and take an `action` argument that selects the specific operation (and, for actions that need different privileges, the required scope):

- `inbox_list` - Lists the inboxes the key can reach, with each one's provider capabilities.
- `email_read` - Lists, reads and searches messages, in batches or by conversation, plus attachments, extracted attachment text and the original `.eml`. Also says whether an earlier send went out.
- `email_save_to_cloud` - Saves one attachment, or the whole message as a `.eml`, into your own Google Drive or OneDrive, server side, and returns the file's link. Connect the drive once in the dashboard.
- `email_organize` - Moves, copies, flags and archives messages you name by id, singly or in batches.
- `email_search_and_move` - Moves every message matching a search into a folder. Its own tool, and the destructive one, because a wrong filter relocates a whole inbox.
- `email_delete` - Trashes or permanently deletes messages, singly, in batches, or by search.
- `email_compose` - Sends, replies and forwards through your own provider, from your real address.
- `folder_list` - Lists folders (labels on Gmail) with their provider-native IDs and message counts. Read-only.
- `folder` - Creates, renames and deletes folders (labels on Gmail).
- `draft_list` - Lists the drafts saved in the inbox, with their draft ids. Read-only.
- `draft` - Creates, updates, sends and deletes drafts, including provider-native replies, and makes an upload link for a file you want attached.
- `schedule_list` - Lists what is queued for future delivery. Read-only.
- `schedule` - Queues a message for future delivery, and cancels one that is queued.
- `inbox_memory` - Read your last review, open window and saved shortcuts.
- `inbox_memory_update` - Change review progress or saved shortcuts for the selected inbox. Use `read:email` and `manage:automations`.
  - `review_start` opens or resumes a review. Check every page from `since` through `started_at`. Pass the returned `review_id` as `id` to `review_finish` only after full coverage and user confirmation. Use `review_discard` with the same ID to close without advancing.
  - `shortcut_save` takes `kind` (`document` or `workflow`), `name` and `query`. For documents, also supply `days` (1–365). Pass `id` to replace a shortcut. Use `shortcut_use` with its ID to record reuse or `shortcut_remove` to delete it. Neither executes the saved text.
  - Example arguments for `inbox_memory_update` are `{"action":"review_start","inbox":"me@example.com"}`. ChatGPT and Codex list each write separately as `inbox_<action>`, such as `inbox_review_start`. Omit `action` there.
- `reminder_list` - Lists the follow-ups and snoozes the server tracks: due, upcoming or all. Read-only. Pro and Business.
- `reminder` - Follows up on sent mail nobody replied to, and snoozes a message out of the inbox until a time you choose. Runs server-side while the chat is closed. Pro and Business.
- `signature_get` - Reads the signature and sender name configured for an inbox. Read-only.
- `signature_set` - Sets the signature appended to outbound mail, and the sender name.
- `automation_read` - Lists triage rules, reads one, shows run history, and dry-runs a filter. Read-only.
- `automation` - Creates, updates, enables, disables and deletes unattended triage rules, with no model in the loop.
- `contact_search` - Looks up people by name or address, in recent mail scanned live and in any address book you have connected.
- `draft_read` - Reads one unsent draft in full, for example after the user edited it in the draft editor card. Read-only.
- `draft_editor_hide` - Hides or shows the in-chat draft editor card for one inbox or the whole workspace. A display preference only.

| Tool | Actions | Scope(s) |
| --- | --- | --- |
| `inbox_list` | *(single action)* | `read:email` |
| `email_read` | `list`, `read`, `read_batch`, `thread`, `search`, `attachment`, `extract`, `original`, `invoice_status`, `send_status` | `read:email` (`search` also accepts `search:email`, `send_status` also accepts `send:email`) |
| `email_save_to_cloud` | *(single action)* | `manage:folders` |
| `email_organize` | `move`, `move_batch`, `copy`, `copy_batch`, `flag`, `archive` | `manage:folders` (moving to Trash also needs `delete:email`) |
| `email_search_and_move` | *(single action)* | `manage:folders` (moving to Trash also needs `delete:email`) |
| `email_delete` | `delete`, `delete_batch`, `search_and_delete` | `delete:email` |
| `email_compose` | `send`, `reply`, `forward` | `send:email` |
| `folder_list` | *(single action)* | `read:email` |
| `folder` | `create`, `rename`, `delete` | `manage:folders` (deleting a folder that still holds mail also needs `delete:email`) |
| `draft_list` | *(single action)* | `manage:drafts` |
| `draft` | `create`, `reply`, `update`, `send`, `delete`, `upload_link` | `manage:drafts` (create/reply/update/delete/upload_link), `read:email` (reply also), `send:email` (send) |
| `schedule_list` | *(single action)* | `schedule:email` |
| `schedule` | `create`, `cancel` | `schedule:email` |
| `inbox_memory` | *(single action)* | `read:email` |
| `inbox_memory_update` | `review_start`, `review_finish`, `review_discard`, `shortcut_save`, `shortcut_remove`, `shortcut_use` | `read:email`, `manage:automations` |
| `reminder_list` | *(single action)* | `read:email` |
| `reminder` | `follow_up`, `snooze`, `done`, `cancel` | `manage:automations` (`snooze`, and `cancel` of a snooze, also need `manage:folders`) |
| `signature_get` | *(single action)* | `read:email` |
| `signature_set` | *(single action)* | `send:email` |
| `automation_read` | `list`, `get`, `runs`, `preview` | `manage:automations` |
| `automation` | `create`, `update`, `enable`, `disable`, `delete` | `manage:automations` |
| `contact_search` | *(single action)* | `manage:contacts` (also accepts `read:email`) |
| `draft_read` | *(single action)* | `manage:drafts` and `read:email` |
| `draft_editor_hide` | *(single action)* | `manage:drafts` |

A full-scope key sees **32** tools in `tools/list`: the 24 above plus eight app-only tools that drive the in-chat cards rather than being composed by hand: `approval_review`, `approval_decide`, `approval_update`, `approval_schedule` (a held send), `bulk_execute`, `bulk_cancel` (a previewed bulk operation), `draft_editor_save` (the draft editor's Save button) and `card_automation` (the automation card's On/Off switch). The six `approval_*` and `bulk_*` tools always carry `_meta.ui.visibility: ["app"]`; `draft_editor_save` carries it where the draft editor is on and refuses every call where it is off; `card_automation` is listed only where the card is on.

A key you give access to a calendar or an address book, on the dashboard's Calendars and Contacts pages, is also listed `calendar_list`, `calendar_events`, `calendar_availability`, `calendar_find_times`, `calendar_from_email`, `calendar_prepare` and `address_book_list`. Other keys never see them.

`prompts/list` holds 7 user-invoked workflow prompts (`morning_inbox_triage`, `find_and_brief`, `follow_up_radar`, `decision_tracker`, `prepare_reply_drafts`, `clean_up_safely`, `review_scheduled_sends`), each listed only to a key holding its scopes.

Notes:
- Tools accept either an explicit `inbox_id` (UUID) or an `inbox` email address; single‑inbox keys auto‑resolve the target.
- To read a conversation, call `email_read` with `action: "thread"`, the same `inbox_id` and any `message_id` from a list or search. It returns the newest 20 messages in chronological order (set `limit` from 1 to 50). Set `body_max_chars` to 0 for headers only. Check `partial`, `partial_reason` and per-message errors before drawing conclusions. On standard IMAP, a changed subject or a message outside the searched folders can leave gaps even when the search finishes.
- Batch actions cap at 50 (`email_read`'s `read_batch`) to 500 (move/delete/flag) messages per call.
- A send can come back held instead of sent. `pending_approval` means a person must approve it on mcpemails.com; no tool call can. `chat_confirmation_required` means the inbox is set to **Confirm in chat**: show the user the message, ask, then repeat the identical call with the `confirmation` code you were given. Workspace rules and safety limits can hold a send from any inbox.
- If a send times out or its result is lost, call `email_read` with `action: "send_status"` and the `idempotency_key` or `send_id` before sending again.
- For a targeted mutation, first use `email_read` with `action: "search"`, then pass the returned `message_id` or `message_ids` to `email_organize` or `email_delete`. Search fields are accepted only by `email_search_and_move` and `email_delete`'s `search_and_delete` action.
- `contact_search` scans recent mail live. An address book is searched only when you have connected one and given the key access to it.
- In hosted workspaces, `email_read` with `action: "invoice_status"` (`invoice_status` on per-operation clients) lets owners and admins check document counts by status for one authorized inbox. It returns a dashboard review link and no vendor names, payment details, or destination addresses. It cannot trigger collection or send files. Sent means submitted to the destination and does not confirm bookkeeping.
- `email_read`'s `original` action returns one complete provider-stored MIME message as a portable `.eml` file (up to 30 MB). It is read-only and never marks the message as read.
- `draft`'s `send` action requires `send:email`, not `manage:drafts`, so a key that can only manage drafts can't use them to bypass the send‑mail consent.
- `draft`'s `reply` action creates an unsent, provider-native reply in the source conversation. It needs both `manage:drafts` and `read:email`, and defaults to replying only to the sender.
- The read-only halves (`folder_list`, `draft_list`, `schedule_list`, `signature_get`, `automation_read`) were split out of their write tools on 2026-09-09, so a read-only key is never shown a write tool. The old combined shapes (`folder` `action: "list"`, `draft` `action: "list"`, `schedule` `action: "list"`, `signature` `action: "get"`/`"set"`, `automation` `action: "list"`/`"get"`/`"runs"`/`"preview"`) are still accepted on the wire for already-connected clients, but are no longer advertised.
- `automation` manages unattended scheduled triage rules: a stored search plus one fixed action, evaluated on a cadence with no model in the loop. There is no delete-mail action, and `draft_reply` only ever writes a draft. A `forward` waits for a person to approve it, unless a no-approval rule that a workspace owner or admin made in the dashboard covers every address it goes to. See `docs/automations-trust-boundary.md`.
- For an API key, `tools/list` returns only the tools its scopes allow. An OAuth connection is listed every tool, and a call that needs a scope it was not granted gets the MCP step-up challenge (`insufficient_scope`).

## OAuth scopes

| Scope | Grants |
| --- | --- |
| `read:email` | List inboxes & folders; list, read, and search messages; read an inbox's signature; look up contacts |
| `search:email` | Narrower alternative that grants only `email_read`'s `search` action |
| `send:email` | Send, reply and forward; set the signature and sender name; also required to send a draft |
| `manage:folders` | Create/rename/delete folders; move, copy, flag and archive messages (Trash also needs `delete:email`) |
| `delete:email` | Trash or permanently expunge messages |
| `manage:drafts` | Create, edit, and delete drafts (sending one also requires `send:email`) |
| `manage:contacts` | Look up people in recent mail, and in an address book connected to the key |
| `schedule:email` | Queue messages for future delivery |
| `manage:automations` | Create and manage unattended scheduled triage rules (no delete action; forwards wait for approval unless a no-approval rule covers them) |

## Supported providers

| Provider | Connect via | Read/Search | Send | Folders | Permanent delete | Drafts |
| --- | --- | --- | --- | --- | --- | --- |
| **[Gmail](https://mcpemails.com/connect/gmail) / [Google Workspace](https://mcpemails.com/connect/google-workspace)** | App password (IMAP/SMTP) | ✅ | ✅ | Labels | ✅ (follows Gmail's IMAP expunge settings) | ✅ |
| **[Fastmail](https://mcpemails.com/connect/fastmail)** | Sign in with Fastmail, or app password (IMAP/SMTP) | ✅ | ✅ | ✅ | ✅ | ✅ |
| **[Zoho](https://mcpemails.com/connect/zoho)** (a plan with IMAP) | Sign in with Zoho, or app password (IMAP/SMTP) | ✅ | ✅ | ✅ | ✅ | ✅ |
| **[iCloud](https://mcpemails.com/connect/icloud), [Yahoo](https://mcpemails.com/connect/yahoo), [AOL](https://mcpemails.com/connect/aol), [GMX](https://mcpemails.com/connect/gmx), [Yandex](https://mcpemails.com/connect/yandex)** | App password (IMAP/SMTP) | ✅ | ✅ | ✅ | ✅ | ✅ |
| **[IONOS](https://mcpemails.com/connect/ionos), [STRATO](https://mcpemails.com/connect/strato), [One.com](https://mcpemails.com/connect/one-com), [OVHcloud](https://mcpemails.com/connect/ovh), [Namecheap Private Email](https://mcpemails.com/connect/namecheap), [Hostinger](https://mcpemails.com/connect/hostinger), [Infomaniak](https://mcpemails.com/connect/infomaniak), [Hetzner](https://mcpemails.com/connect/hetzner)** | Mailbox password (IMAP/SMTP) | ✅ | ✅ | ✅ | ✅ | ✅ |
| **[cPanel](https://mcpemails.com/connect/cpanel), [Plesk](https://mcpemails.com/connect/plesk), [SiteGround](https://mcpemails.com/connect/siteground), [Bluehost](https://mcpemails.com/connect/bluehost) and other shared hosts** | Mailbox password (IMAP/SMTP) | ✅ | ✅ | ✅ | ✅ | ✅ |
| **[Any other IMAP/SMTP mailbox](https://mcpemails.com/connect/imap)** | App password or mailbox password | ✅ | ✅ | ✅ | ✅ | ✅ |
| **[Outlook](https://mcpemails.com/connect/outlook) / [Microsoft 365](https://mcpemails.com/connect/office365)** | OAuth 2.0 (Microsoft Graph) | ✅ | ✅ | ✅ (nested) | ✅ | ✅ |

> Mail on your own domain at a web host connects like any IMAP mailbox, and one workspace can hold several of them (info@, sales@, support@). Per-host settings and known pitfalls for more than 150 providers are at [mcpemails.com/connect](https://mcpemails.com/connect). Feature support per provider is in the [provider compatibility matrix](https://mcpemails.com/docs/providers), and the probed IMAP/SMTP hosts, login mechanisms and size limits are free to download as an [open provider dataset](https://mcpemails.com/docs/providers/data) (JSON and CSV, CC BY 4.0).

> Outlook uses Microsoft Graph with "Sign in with Microsoft", not IMAP. Personal Microsoft accounts (outlook.com, hotmail.com, live.com, msn.com) connect directly. On work or school Microsoft 365 tenants, Microsoft's default consent policy stops employees approving mail permissions themselves, so an IT admin approves the app once for the organisation; the dashboard gives the user a shareable approval link to send them (`/auth/outlook/admin-consent`), and the admin needs no MCPEmails account. A Microsoft account with no Exchange Online mailbox is refused, with a pointer to IMAP. The label tools are Gmail-only (Outlook uses folders), except that an automation's label action applies an Outlook category; and Graph cannot combine a text search with the unread, attachment, flagged or date filters.

## Pricing

The value metric is **connected inboxes**. Free connects one mailbox, Personal connects up to three, Pro connects up to 10 for one person running a business, and Business is for a team: $39 a month with 10 mailboxes included, then $3 a month for each one after that, and any number of members at no extra cost. On Business each person's own mailboxes can stay private, and company‑wide mailboxes are shared with the team. Annual billing saves about 20%.

| | **Free** | **Personal** | **Pro** | **Business** |
| --- | --- | --- | --- | --- |
| Price | $0 | $9/mo · $86.40/yr ($7.20/mo) | $19/mo · $182.40/yr ($15.20/mo) | $39/mo · $374.40/yr ($31.20/mo) |
| Connected inboxes | 1 | 3 | 10 | 10 included, then $3/mo each ($28.80/yr) |
| Email actions / month | 150 (first 3 days uncounted) | No monthly cap (fair use) | No monthly cap (fair use) | No monthly cap (fair use) |
| API keys | Unlimited | Unlimited | Unlimited | Unlimited |
| Members | 1 (owner only) | 1 (owner only) | 1 (owner only) | Unlimited, at no extra cost |
| Fair‑use rate limit | 60 req/min | 120 req/min | 300 req/min | 1,000 req/min |
| Roles, admin send approval, several workspaces | No | No | No | ✅ |
| Recipient rules, audit log with CSV export, VAT ID on invoices | No | No | No | ✅ |
| Support | Community | Email | Email | Email |

Per‑API‑key limits also apply (100 req/min · 1,000/hr · 10,000/day). Rate limits are retryable: they come back as JSON-RPC error `-32003` with `data.retry_after` in seconds.

Free workspaces get **150 email actions per calendar month (UTC)**. The first 3 days after signup are not counted (7 days for workspaces created before 2026-10-17), and `inbox_list` and the dashboard are never counted. When the allowance is reached, every other email action is refused until the 1st of the next month, unattended automations pause and resume automatically on the 1st, and the owner is emailed at 80% and at 100%. Personal, Pro and Business have no monthly cap, subject to fair use (their ceilings are abuse guards, not plan features, and are not printed anywhere). A refusal is not retryable and not a JSON-RPC error: it comes back as a normal tool result with `isError: true`, text that opens with the count and the reset date, and a `_meta["com.mcpemails/usage_limit"]` block that clears at `reset_at`.

Internal plan ids predate the names: `solo` is sold as **Pro** and `pro` is sold as **Business** (it was **Team** until 2026-10-19). The newer `personal` id is the only one that matches its display name, **Personal**. Every user who existed before the 2026-08-19 repricing keeps unlimited inboxes for free, permanently, every workspace already on Pro when the 10-inbox cap arrived keeps unlimited inboxes, and every workspace created before the 2026-09-12 launch of the action allowance is an early member that is not metered against it. See [`apps/web/src/lib/stripe/plans.ts`](apps/web/src/lib/stripe/plans.ts).

## Architecture

```mermaid
flowchart LR
    Agent["MCP client<br/>(Claude, Cursor, …)"] -->|"JSON-RPC / OAuth or API key"| Web

    subgraph Vercel["Vercel — Next.js 16"]
      Web["/api/mcp rewrite<br/>+ marketing site + dashboard"]
    end

    subgraph Supabase
      Edge["mcp-server<br/>edge function (Deno)"]
      DB[("Postgres<br/>RLS + encrypted creds")]
      Auto["mcp-automations<br/>edge function"]
      Cron["outlook-token-refresh<br/>edge function"]
    end

    Web -->|rewrites| Edge
    Edge -->|decrypt creds, fetch live| Providers["Email providers<br/>Gmail API · Microsoft Graph · IMAP/SMTP"]
    Edge --> DB
    Auto -->|every minute| Providers
    Auto --> DB
    Cron --> DB
    Web --> Stripe[("Stripe<br/>billing")]
```

- **`/api/mcp`** is a rewrite in `apps/web/next.config.js` to the Supabase edge function `mcp-server`, the real MCP implementation, where credentials are decrypted and provider calls are made.
- **The Postgres database** stores workspaces, members, inboxes (encrypted tokens/passwords), hashed API keys, OAuth clients, scheduled sends, held sends, automations and an activity log, all guarded by Row‑Level Security.
- **`mcp-automations`** runs the automations every minute with the same code as `mcp-server`, in workers of its own.
- **A cron edge function** (`outlook-token-refresh`) refreshes Outlook and Zoho OAuth tokens before expiry.

**Stack:** Next.js 16 (App Router) · React 19 · next‑intl 4 · Supabase (Auth, Postgres, Edge Functions) · Stripe · Resend · TypeScript. Email parsing and sanitization run in the edge functions (`supabase/functions/mcp-server/mime.ts`); signature HTML is sanitized with DOMPurify in the browser and a dependency-free allow-list on the server.

## Repository layout

```
.
├── apps/
│   ├── client/                  # Vite + React web mail client (app.mcpemails.com)
│   ├── mcp-app/                 # the in-chat draft, approval and bulk cards
│   └── web/                     # Next.js 16 app (marketing, docs, dashboard, API routes)
│       ├── app/                 # App Router routes ([locale], dashboard, api, auth)
│       ├── components/          # marketing/ + dashboard/ React components
│       ├── messages/            # next-intl translations, one folder per locale
│       ├── src/lib/             # stripe/, supabase/, blog/, crypto helpers
│       └── proxy.ts             # middleware: i18n + Supabase session + CDN cache
├── supabase/
│   ├── functions/
│   │   ├── mcp-server/          # the MCP server (tools, auth, scopes)
│   │   ├── mcp-automations/     # runs the automations, with mcp-server's code
│   │   ├── mcp-inbox/           # the same server behind inbox.mcpemails.com (OAuth only)
│   │   ├── client-api/          # API for the web mail client
│   │   ├── attachment-extract/  # attachment text extraction
│   │   ├── outlook-token-refresh/
│   │   ├── synthetic-monitor/   # health checks against production
│   │   └── system-notify/       # account and operator emails
│   ├── migrations/              # SQL migrations (schema + RLS)
│   └── tests/                   # pgTAP tests
├── packages/mcpemails/          # the npm package (stdio bridge)
├── self-host/                   # Docker self-host stack
├── docs/                        # maintainer docs
└── package.json                 # npm workspaces (apps/*)
```

## Local development

**Prerequisites:** Node.js 24 (see `.nvmrc`), npm, and the [Supabase CLI](https://supabase.com/docs/guides/cli) (for migrations and edge functions).

```bash
# 1. Install (npm workspaces, run from the repo root)
npm ci

# 2. Configure environment
cp .env.example apps/web/.env.local
#   then fill in the values (see below) and generate the two secrets:
openssl rand -hex 32   # ENCRYPTION_KEY
openssl rand -hex 32   # CSRF_SECRET

# 3. Run the web app (http://localhost:3000)
npm run dev

# 4. Production build
npm run build
```

> `next.config.js` validates required env vars at build/start and rejects weak `ENCRYPTION_KEY` values, so a misconfigured environment fails fast instead of at runtime.

## Environment variables

Copy [`.env.example`](.env.example) and fill in real values. Required in every environment:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase client (public) |
| `SUPABASE_SERVICE_ROLE_KEY` | Server‑side admin key (bypasses RLS) — **secret** |
| `NEXT_PUBLIC_APP_URL` | Canonical base URL; drives OAuth redirect URIs |
| `GOOGLE_SITE_VERIFICATION` *(optional)* | Google Search Console HTML-tag verification token; set only in production |
| `ENCRYPTION_KEY` | 64‑hex AES‑256‑GCM key for credentials at rest — **secret** |
| `CSRF_SECRET` | 64‑hex HMAC key for CSRF tokens (distinct from above) — **secret** |

Feature‑dependent:

| Variable(s) | Needed for |
| --- | --- |
| `GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` | Gmail OAuth (`openid`, `email`, `gmail.modify`) |
| `OUTLOOK_CLIENT_ID` / `OUTLOOK_CLIENT_SECRET` / `OUTLOOK_TENANT_ID` | Outlook OAuth (`Mail.ReadWrite`, `Mail.Send`, `offline_access`, `openid`, `profile`, `email`; a shared or delegated mailbox also asks for `Mail.ReadWrite.Shared` and `Mail.Send.Shared`). `OUTLOOK_TENANT_ID` is optional and defaults to `common` |
| `ZOHO_CLIENT_ID` / `ZOHO_CLIENT_SECRET` | Sign in with Zoho. Unset hides the button |
| `FASTMAIL_CLIENT_ID` | Sign in with Fastmail (public PKCE client, no secret). Unset hides the button |
| `NEXT_PUBLIC_OAUTH_VERIFICATION_PENDING` | Shows the unverified‑app warning until Google verification completes (the Microsoft publisher is already verified) |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` / `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Billing |
| `STRIPE_PRICE_PERSONAL_MONTHLY` / `_YEARLY`, `STRIPE_PRICE_SOLO_MONTHLY` / `_YEARLY`, `STRIPE_PRICE_PRO_MONTHLY` / `_YEARLY` | Plan price IDs (`personal` = Personal, `solo` = Pro, `pro` = Business; the current Business prices live in `STRIPE_PRICE_BUSINESS_*`) |
| `STRIPE_WEBHOOK_PROXY_KEY` | Optional. Restricts `/api/stripe/webhook` to the delivery queue in front of it. Unset = no restriction. Set it only AFTER the queue is sending the key, or every delivery 401s and is dead‑lettered. |
| `STRIPE_WEBHOOK_TOLERANCE_SECONDS` | Optional. Stripe signature age limit, default 7 days. Wide because a queued replay carries its original signature; Stripe's own 300s default would reject every held retry. |

> Every IMAP provider, Fastmail and Zoho included, also connects with an app password or mailbox password and needs no OAuth credentials.

> **Stripe webhooks are delivered through a queue.** Stripe posts to the Queuey ingress, which forwards to `/api/stripe/webhook`. Two settings on that queue are load‑bearing: the payload must be **raw passthrough** (the signature is over exact bytes), and a **mapped header** must forward `header:Stripe-Signature`. Without the mapped header every delivery fails with `Missing stripe-signature header.` Note that `STRIPE_WEBHOOK_SECRET` must be the signing secret of the Stripe endpoint pointed at the *ingress*, not of any older direct endpoint.

## Database & migrations

Schema and Row‑Level Security policies live in [`supabase/migrations/`](supabase/migrations/). Core tables: `workspaces`, `workspace_members`, `inboxes` (encrypted credentials, soft‑deleted), `api_keys` (hashed, scoped, inbox‑restricted), `oauth_clients`, `scheduled_sends`, `workspace_invites`, and a month‑partitioned `activity_log`.

```bash
# Apply one migration to the linked project, then record it in the history
npx supabase db query --linked -f supabase/migrations/<file>.sql
npx supabase migration repair --status applied <version> --linked

# Regenerate TypeScript types from the live schema
npm run gen:types
```

> The Supabase CLI is the source of truth for DB changes in this project.

### `apps/web/src/types/database.types.ts` is GENERATED

It is written in full by `npm run gen:types` (`supabase gen types typescript
--linked`), which reads the **live linked project**, not the migration files.
Do not hand-edit it: a hand-added column is silently dropped by the next
regeneration, and a hand-added column that never existed in the database
compiles clean and 500s in production. Regenerate it in the same change that
applies a migration, and commit the result.

Tables, views and RPC functions are all covered, and every Supabase client
declared in the `.ts`/`.tsx` of `apps/web` (which is the whole typechecked
program) is `SupabaseClient<Database>`, so `.from()`, `.select()`, `.insert()`
and `.rpc()` are type-checked against the real schema. If a table or column
looks missing, the fix is `npm run gen:types`, never a local `as any` on the
Supabase client. Casts that remain are for things the generator genuinely
cannot express: jsonb payload shapes, nullable function arguments, and one
helper that dispatches many RPCs through a single signature. Each of those
carries a comment saying so.

The `.ts`/`.tsx` qualifier is load-bearing. `apps/web/tsconfig.json` sets no
`checkJs` and its `include` is `**/*.ts` and `**/*.tsx`, so a `.js` file such as
`app/dashboard/[[...section]]/page.js` is outside the program entirely: its
JSDoc `@param` types are documentation and nothing verifies them. They are
written as `SchemaTypedClient` (a `@typedef` for
`SupabaseClient<Database>`) so the documentation at least agrees with what the
callers pass, but keeping it honest is a manual job.

**Never write a bare `SupabaseClient`.** With no type argument it resolves to
`SupabaseClient<any, "public", any>`, which is an `as any` that no grep for
`as any` will find: a function declared `db: SupabaseClient` gets no column
checking at all, and a nonexistent column in an `.insert()` compiles clean.
`SupabaseClient<any>` is the same hole spelled out loud, and so are
`SupabaseClient<any | Database>` and `SupabaseClient<Alias>` where the alias is
`any`. `apps/web/eslint.config.mjs` therefore does not hunt for `any`; it
requires `Database`, and `npm run lint` errors on any `SupabaseClient` type
reference that does not carry it, plus an un-parameterised
`createServerClient(...)` / `createBrowserClient(...)`.

Those are syntactic selectors (the repo runs no type-aware linting), so they
match on the spelling at the use site and three things could otherwise walk
straight past them: `import { SupabaseClient as SB }`, `import * as Supa` then
`Supa.SupabaseClient`, and `const mk = createServerClient; mk(...)`. No selector
can see through any of those, so the config closes them one level up instead:
renaming the `SupabaseClient` import and namespace-importing `@supabase/ssr` or
`@supabase/supabase-js` are themselves errors, and `no-restricted-imports`
keeps `createClient` / `createServerClient` / `createBrowserClient` out of every
file except the wrappers in `src/lib/supabase/`, which are the one place that
constructs a client and always passes `<Database>`. Everything else imports
those wrappers.

The rules are not scoped to `**/*.ts(x)`, so the import and call restrictions
apply in `.js`/`.jsx`/`.mjs` too. What they cannot do there is read a JSDoc
type: a syntactic selector sees no AST node for it. That is the known limit
above, not a gap the rules pretend to cover.

Two things a green `tsc` still does not tell you:

- **`--linked` reads production, not `supabase/migrations/`.** Whatever the
  live project actually has is what lands in the file, drift included, and a
  migration that exists locally but has not been pushed is invisible to it.
  Regenerating needs credentials for the linked project, so CI cannot reproduce
  this file from the repo alone. Check `supabase migration list --linked`
  before believing the types describe what the migrations say. As of
  2026-09-16 that command reports eight mismatches in both directions.
- **A cast still switches checking off.** `(row as any).some_column` and
  `client as unknown as SupabaseClient<Database>` both compile whatever you
  write. The lint rules above catch the client *declaration*, not a client that
  is cast to `any` at the call site; `@typescript-eslint/no-explicit-any` is
  what catches those, and an `eslint-disable` on it is a deliberate choice that
  should say why.

## Deployment

**Web app → Vercel** (project `mcp-emails-web`): a push to `main` is the production deploy. Vercel promotes the build once the `CI passed` check in `.github/workflows/ci.yml` is green.

Security headers and function timeouts are defined in `vercel.json`. The marketing routes are served with a CDN‑cacheable `Cache-Control` (set in `proxy.ts`) so crawlers and repeat visitors hit the edge cache; the dashboard, auth, and API routes stay `no-store`.

**MCP server → Supabase edge function:**

```bash
npx supabase functions deploy mcp-server --project-ref <your-project-ref> --no-verify-jwt
```

> **Migrations first, function second.** PostgREST does not return `undefined` for a column it does
> not know about — it errors — and the server's shared inbox projection
> (`INBOX_SELECT_COLUMNS`) is used by every mail tool, which all read a query error as
> "inbox not found". Deploying the function ahead of its migration can therefore take the whole
> mail surface down, not just the feature that wanted the new column. Newly-migrated inbox columns
> are deliberately read in their own small queries (`readSendReviewMode`, `readBulkReviewMode`,
> `readInboxDraftEditorHidden`) so an out-of-order deploy degrades that one feature instead of
> breaking everything — that is a safety net, not a licence to skip the order.

## Self-hosting

Don't want to trust the hosted service with your mail? Run the **same MCP server** on your own
machine. [`self-host/`](self-host/) ships a containerized stack (Postgres + PostgREST + the Deno
server, no Supabase/Stripe/dashboard), so your credentials are encrypted with a key only you hold
and decrypted only inside your own container. The [self-hosting guide](https://mcpemails.com/self-hosting) compares it with the hosted service.

```bash
cd self-host
make setup      # generate secrets (.env)
make up         # build + start the stack
export IMAP_PASSWORD='your-app-password'
make provision EMAIL=you@example.com IMAP_HOST=imap.fastmail.com SMTP_HOST=smtp.fastmail.com SERVICE=fastmail
make key NAME="my agent"   # mint an mcpe_ key, then point your client at http://localhost:8787
```

It is IMAP/SMTP-first (Fastmail, iCloud, Yahoo, Zoho, Yandex, generic) via app password; Gmail/Outlook
OAuth and the web dashboard remain hosted-only (Outlook would also need your own Microsoft Entra app registration). The container runs `supabase/functions/mcp-server/`
unmodified; see [`self-host/README.md`](self-host/README.md) for the full guide.

## Internationalization

Built with **next‑intl** (`localePrefix: 'as-needed'`, `localeDetection: false` for stable canonical URLs). English is served at `/`; other locales carry a prefix (`/nb`, `/es`, `/fr`, `/de`, `/pt`, `/it`, `/ja`, `/ko`, `/zh`). Translations live under [`apps/web/messages/`](apps/web/messages/).

Supported locales: **English, Norwegian Bokmål, Spanish, French, German, Portuguese, Italian, Japanese, Korean, Chinese (Simplified)**. Some pages exist in only some of them.

## Security model

- **Credentials encrypted at rest** with AES‑256‑GCM; decrypted on the server only for the request that needs them (the `mcp-server` edge function, and the web API routes that check or test a connection).
- **No copy of your mailbox**: the messages and attachments your agent reads are fetched live and not persisted, and attachment text extraction runs transiently in the request. A few features keep part of a message (scheduled and held sends, follow‑ups and snoozes, the automation run log, invoice details, a file you upload to attach); [mcpemails.com/security](https://mcpemails.com/security) lists what each one keeps and for how long.
- **API keys are hashed** (only a prefix is stored for display) and scoped per permission and per inbox, with optional expiry.
- **OAuth 2.0 + PKCE** for client authorization; **Dynamic Client Registration** (RFC 7591) for MCP clients.
- **Row‑Level Security** isolates every workspace's data at the database layer.
- **Strict CSP**, HSTS, `X-Frame-Options: DENY`, and related headers on every response.

## License

MCPEmails is open source under the [GNU Affero General Public License v3.0](LICENSE) (AGPL‑3.0). The hosted service at [mcpemails.com](https://mcpemails.com) runs the same server you can [self-host](self-host/), so you can read the code, verify it, and run it yourself. See [`/security`](https://mcpemails.com/security) for the trust model.

---

<sub>Send and receive email from any agent. © MCPEmails, AGPL‑3.0.</sub>
