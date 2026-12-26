---
name: mcpemails
description: Read, search, draft, send, reply to, forward and file email in any inbox (Gmail, Microsoft 365, Outlook, iCloud, Fastmail, Yahoo, or any IMAP/SMTP mailbox) through the hosted MCPEmails MCP server, signed in with OAuth. No mailbox password is stored on this machine.
version: 1.0.0
homepage: https://mcpemails.com/docs/openclaw
metadata:
  openclaw:
    emoji: "📬"
    homepage: https://mcpemails.com/docs/openclaw
    envVars:
      - name: MCPEMAILS_API_KEY
        required: false
        description: Optional scoped API key (mcpe_...) for headless setups that cannot open a browser. Leave unset to sign in with OAuth.
  hermes:
    tags: [email, inbox, imap, gmail, outlook, mcp]
    category: productivity
---

# MCPEmails: email for your agent, without a password file

MCPEmails is a hosted MCP server for email. You connect your mailboxes once at
https://mcpemails.com, then the agent reaches all of them through one MCP
endpoint, `https://mcpemails.com/api/mcp`, with an OAuth token that carries only
the scopes you approve.

This skill does not contain code and never asks for your mailbox password. It
tells the agent how to add the MCP server and how to use its tools well.

## One-time setup (the human does this)

1. Create a free account at https://mcpemails.com and connect a mailbox under
   Dashboard, Inboxes. One inbox is free.
2. Add the MCP server to the agent.

   OpenClaw (stop the Gateway first):

   ```bash
   openclaw gateway stop
   openclaw mcp add mcpemails --url https://mcpemails.com/api/mcp --transport streamable-http --auth oauth
   openclaw mcp login mcpemails
   openclaw gateway start
   ```

   Hermes Agent:

   ```bash
   hermes mcp add mcpemails --url https://mcpemails.com/api/mcp --auth oauth
   hermes mcp login mcpemails
   ```

   Then `/reload mcp` in a running Hermes session, or start a new one.

3. Approve the scopes in the browser. Leave `send:email` unticked if the agent
   should only read and draft. For an agent other people can message, set the
   inbox's sending rule to **Review before sending** in the MCPEmails dashboard
   (Inboxes, the inbox, Sending rule), so every send waits for a person.

Headless server with no browser: create a scoped key in Dashboard, API Keys,
store it as `MCPEMAILS_API_KEY`, and send it as an `Authorization: Bearer`
header on the server entry instead of `auth: oauth`.

## How the agent should use the tools

- Call `inbox_list` first. It returns every connected mailbox and its id; pass
  that id to the other tools when more than one inbox is connected.
- Search with `email_read` before acting on mail, and quote the sender, date and
  subject of the messages you rely on.
- Prefer `draft` over sending when the user has not clearly asked to send. A
  draft lands in the user's own Drafts folder.
- When a tool answers that a send is waiting for approval, tell the user it is
  held and give them the review link from the answer. Do not retry the send.
- When a send is refused with `chat_confirmation_required`, show the user the
  message, ask for a yes, then repeat the same call with the `confirmation` code
  from the answer.
- If a send times out, ask `email_read` with `action: "send_status"` whether it
  went out before sending again.
- Never delete mail unless the user asked for that exact deletion.
- New mail does not wake the agent: the MCP connection never pushes. Check on a
  schedule if the user wants regular triage. On Pro and Business, a webhook can
  start the user's own workflow when mail arrives (mcpemails.com/docs/api).

## If the tools are missing

- OpenClaw: `openclaw mcp status --verbose`. `authorization-required` means run
  `openclaw mcp login mcpemails` again (with the Gateway stopped).
- Hermes: `hermes mcp test mcpemails`, then `hermes mcp login mcpemails`.

Full guides: https://mcpemails.com/docs/openclaw and
https://mcpemails.com/docs/hermes. Source: https://github.com/Albretsen/MCPEmails
