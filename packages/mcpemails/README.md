# mcpemails

Email for AI agents. Read, search, send, organize, draft and schedule email across your inboxes from any MCP client.

[![Glama quality grade](https://glama.ai/mcp/servers/Albretsen/MCPEmails/badge)](https://glama.ai/mcp/servers/Albretsen/MCPEmails)
[![npm version](https://img.shields.io/npm/v/mcpemails)](https://www.npmjs.com/package/mcpemails)
[![MCP registry](https://img.shields.io/badge/MCP%20registry-com.mcpemails%2Femails-blue)](https://registry.modelcontextprotocol.io/v0/servers?search=mcpemails)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](https://github.com/Albretsen/MCPEmails/blob/main/LICENSE)

This package is a **stdio bridge**. [MCPEmails](https://mcpemails.com) is a hosted MCP server that speaks JSON-RPC over HTTPS, and many MCP clients can only launch a local command and talk over stdin/stdout. `mcpemails` sits between the two: it forwards every JSON-RPC message from your client to `https://mcpemails.com/api/mcp` and writes every response straight back. It adds nothing to the protocol.

Works with Gmail, Outlook / Microsoft 365, Fastmail, iCloud, Yahoo, Zoho, Yandex, and any IMAP/SMTP mailbox you connect at [mcpemails.com](https://mcpemails.com).

## Quick start

1. Sign up at [mcpemails.com](https://mcpemails.com) and connect an inbox.
2. Create an API key at [mcpemails.com/dashboard/keys](https://mcpemails.com/dashboard/keys). It looks like `mcpe_` followed by 64 hex characters. Give it only the scopes you want the agent to have.
3. Drop one of the config blocks below into your client and restart it.

Nothing to install. `npx -y mcpemails` fetches the package on first run.

## Configuration

Every client below uses the same three things: the command `npx`, the args `["-y", "mcpemails"]`, and your key in the `MCPEMAILS_API_KEY` environment variable. Replace `mcpe_your_key_here` with your own key.

The five clients below are the common ones. Setup pages for every client we document, including ChatGPT, VS Code, Gemini CLI, Zed, JetBrains, Raycast, Warp and plain `curl`, live at [mcpemails.com/docs/clients](https://mcpemails.com/docs/clients).

### Claude Desktop

Full guide: [mcpemails.com/docs/claude](https://mcpemails.com/docs/claude). Edit `claude_desktop_config.json` (Settings, Developer, Edit Config):

- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

```json
{
  "mcpServers": {
    "mcpemails": {
      "command": "npx",
      "args": ["-y", "mcpemails"],
      "env": {
        "MCPEMAILS_API_KEY": "mcpe_your_key_here"
      }
    }
  }
}
```

Restart Claude Desktop. The email tools appear under the connectors icon.

### Cursor

Full guide: [mcpemails.com/docs/cursor](https://mcpemails.com/docs/cursor). Edit `~/.cursor/mcp.json` for every project, or `.cursor/mcp.json` inside one project:

```json
{
  "mcpServers": {
    "mcpemails": {
      "command": "npx",
      "args": ["-y", "mcpemails"],
      "env": {
        "MCPEMAILS_API_KEY": "mcpe_your_key_here"
      }
    }
  }
}
```

Then open Settings, MCP, and confirm the server shows a green status.

### Cline

Full guide: [mcpemails.com/docs/cline](https://mcpemails.com/docs/cline). Open the MCP Servers panel, choose Configure MCP Servers, and add this to `cline_mcp_settings.json`:

```json
{
  "mcpServers": {
    "mcpemails": {
      "command": "npx",
      "args": ["-y", "mcpemails"],
      "env": {
        "MCPEMAILS_API_KEY": "mcpe_your_key_here"
      },
      "disabled": false,
      "autoApprove": []
    }
  }
}
```

Leaving `autoApprove` empty means Cline asks before every call. Add read-only tool names such as `"inbox_list"` and `"email_read"` if you want those to run without a prompt; think twice before auto-approving `email_compose`, `email_delete` or `schedule`.

### Windsurf

Full guide: [mcpemails.com/docs/windsurf](https://mcpemails.com/docs/windsurf). Edit `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "mcpemails": {
      "command": "npx",
      "args": ["-y", "mcpemails"],
      "env": {
        "MCPEMAILS_API_KEY": "mcpe_your_key_here"
      }
    }
  }
}
```

Then press Refresh in the Cascade MCP panel.

### Claude Code

Full guide: [mcpemails.com/docs/claude-code](https://mcpemails.com/docs/claude-code).

```bash
claude mcp add mcpemails --env MCPEMAILS_API_KEY=mcpe_your_key_here -- npx -y mcpemails
```

### Any other stdio client

```bash
MCPEMAILS_API_KEY=mcpe_your_key_here npx -y mcpemails
```

The process reads newline-delimited JSON-RPC on stdin and writes newline-delimited JSON-RPC on stdout.

## Do you actually need this bridge?

If your client supports remote MCP servers natively, you do not. Point it straight at:

```
https://mcpemails.com/api/mcp
```

with an `Authorization: Bearer mcpe_...` header, or let it run the OAuth flow. Claude.ai and other remote-capable clients take that path. Use this package when your client can only spawn a local command.

## Tools

24 tools you call directly. Most take an `action` argument that selects the specific operation:

- `inbox_list` - Lists the inboxes the key can reach, with each one's provider capabilities.
- `email_read` - Lists, reads and searches messages, plus conversations, attachments and the original `.eml` (`list`, `read`, `read_batch`, `thread`, `search`, `attachment`, `extract`, `original`, `invoice_status`). `send_status` says whether an earlier send went out.
- `email_save_to_cloud` - Saves one attachment, or the whole message as a `.eml`, into your own Google Drive or OneDrive, server side, and returns the file's link. Grant `manage:folders` and connect the drive separately in Settings. After setup, confirm the save in the original chat. Use a unique `idempotency_key` per save and reuse it with the same credential and arguments for retries within 24 hours.
- `email_organize` - Moves, copies, flags and archives messages you name by id (`move`, `move_batch`, `copy`, `copy_batch`, `flag`, `archive`).
- `email_search_and_move` - Moves every message matching a search into a folder. Its own tool, and the destructive one, because a wrong filter relocates a whole inbox.
- `email_delete` - Trashes or permanently deletes messages (`delete`, `delete_batch`, `search_and_delete`).
- `email_compose` - Sends, replies and forwards through your own provider (`send`, `reply`, `forward`).
- `folder_list` - Lists folders, or labels on Gmail, with their IDs and message counts. Read-only.
- `folder` - Creates, renames and deletes folders (`create`, `rename`, `delete`).
- `draft_list` - Lists the drafts saved in the inbox, with their draft ids. Read-only.
- `draft` - Creates, updates, sends and deletes drafts (`create`, `reply`, `update`, `send`, `delete`), and makes an upload link for a file to attach (`upload_link`).
- `schedule_list` - Lists what is queued for future delivery. Read-only.
- `schedule` - Queues a message for future delivery, or cancels one (`create`, `cancel`).
- `inbox_memory` - Read your last review, open window and saved shortcuts.
- `inbox_memory_update` - Change review progress or saved shortcuts for the selected inbox. Use `read:email` and `manage:automations`.
  - `review_start` opens or resumes a review. Check every page from `since` through `started_at`. Pass the returned `review_id` as `id` to `review_finish` only after full coverage and user confirmation. Use `review_discard` with the same ID to close without advancing.
  - `shortcut_save` takes `kind` (`document` or `workflow`), `name` and `query`. For documents, also supply `days` (1–365). Pass `id` to replace a shortcut. Use `shortcut_use` with its ID to record reuse or `shortcut_remove` to delete it. Neither executes the saved text.
  - Example arguments for `inbox_memory_update` are `{"action":"review_start","inbox":"me@example.com"}`. ChatGPT and Codex list each write separately as `inbox_<action>`, such as `inbox_review_start`. Omit `action` there.
- `reminder_list` - Lists the follow-ups and snoozes the server tracks. Read-only. Pro and Business.
- `reminder` - Follows up on sent mail nobody replied to, and snoozes a message until a time you choose (`follow_up`, `snooze`, `done`, `cancel`). Pro and Business.
- `signature_get` - Reads the signature and sender name configured for an inbox. Read-only.
- `signature_set` - Sets the signature appended to outbound mail, and the sender name.
- `automation_read` - Lists triage rules, reads one, shows run history, dry-runs a filter (`list`, `get`, `runs`, `preview`). Read-only.
- `automation` - Creates and manages unattended triage rules, with no model in the loop (`create`, `update`, `enable`, `disable`, `delete`).
- `contact_search` - Looks up people in recent mail, scanned live, and in any address book you have connected.
- `draft_read` - Reads one unsent draft in full, for example after the user edited it in the draft editor card. Read-only.
- `draft_editor_hide` - Hides or shows the in-chat draft editor card for one inbox or the whole workspace. A display preference only.

A full-scope key sees 32 tools in `tools/list`: the 24 above plus eight app-only tools (`approval_*`, `bulk_*`, `draft_editor_save`, `card_automation`) that drive the cards your MCP client renders for a held send, a previewed bulk operation, a draft being edited or an automation rule. There are also 7 workflow prompts in `prompts/list`.

Each tool is gated by the scopes on your API key, so a key issued with read scopes only cannot send or delete anything no matter what the agent asks for. Each inbox also has a sending rule in the dashboard: with **Review before sending**, every send waits until a person approves it, signed in on mcpemails.com. Full reference at [mcpemails.com/docs](https://mcpemails.com/docs).

## Options

| Flag | Environment variable | Default |
| --- | --- | --- |
| `--key <mcpe_...>` | `MCPEMAILS_API_KEY` | required |
| `--url <url>` | `MCPEMAILS_URL` | `https://mcpemails.com/api/mcp` |
| `--verbose` | | off |
| `--version`, `--help` | | |

Prefer the environment variable over `--key`. Command-line arguments are visible to any other process on the machine that can list processes.

`--url` exists for self-hosting. The MCPEmails server is source-available and can be run on your own infrastructure; see [the repository](https://github.com/Albretsen/MCPEmails) and [mcpemails.com/security](https://mcpemails.com/security).

## Where your key goes

- It is sent in the `Authorization` header, over HTTPS, to the configured endpoint and nowhere else.
- It is never written to disk, never printed to stdout, and never included in the diagnostics this process writes to stderr. `--verbose` logs method names and HTTP status codes only, never bodies or credentials.
- There is no telemetry, no analytics, and no network call to any host other than the endpoint you configure.

Revoke a key at any time from [the dashboard](https://mcpemails.com/dashboard/keys); revocation takes effect on the next request.

## Troubleshooting

**"No API key"** — the client did not pass `MCPEMAILS_API_KEY`. Some clients ignore a shell's exported environment and only read the `env` block in their config file, so put the key there.

**"The API key is not in the expected format"** — the key is `mcpe_` plus exactly 64 hex characters. A truncated paste, or the shortened prefix the dashboard displays for an existing key, will not authenticate. Keys are shown in full only once, at creation.

**"Invalid or revoked API key"** — the key was deleted or has expired. Create a new one.

**Server shows as failed, no other detail** — run it by hand to see the real error:

```bash
MCPEMAILS_API_KEY=mcpe_your_key_here npx -y mcpemails --verbose
```

then paste an initialize request and press Enter:

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"manual","version":"0"}}}
```

**`npx` not found** — install Node 18 or newer. Some clients do not inherit your shell's PATH, in which case give `command` the absolute path to `npx` (`which npx`).

## Requirements

Node 18 or newer. No dependencies.

## License

AGPL-3.0-only. See [LICENSE](./LICENSE).
