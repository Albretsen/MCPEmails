---
name: mcpemails
description: Read, search, draft, send, reply to, forward and file email in any inbox (Gmail, Outlook, Microsoft 365, iCloud, Yahoo, QQ Mail, 163, any IMAP mailbox) through the hosted MCPEmails MCP server with OAuth. No mailbox password on this machine. 让智能体读取、搜索、起草、发送和整理 QQ邮箱、网易163邮箱、Outlook 等邮箱的邮件。
version: 1.0.3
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
    tags: [email, inbox, imap, gmail, outlook, qq-mail, 163-mail, mcp]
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

   OpenClaw (paste both lines; the Gateway can keep running):

   ```bash
   openclaw mcp add mcpemails --url https://mcpemails.com/api/mcp --transport streamable-http --auth oauth
   openclaw mcp login mcpemails
   ```

   Open the printed link and approve in the browser. On a version older than
   2026.12.1 (`openclaw --version`), run `openclaw gateway stop` first and
   `openclaw gateway start` afterwards.

   Hermes Agent (one command, it also signs in):

   ```bash
   hermes mcp add mcpemails --url https://mcpemails.com/api/mcp --auth oauth
   ```

   Approve in the browser, press Enter in the terminal to enable the tools,
   then start a new Hermes session or type `/reload mcp` in a running one.

3. On the approval page, choose what the agent may do. OpenClaw opens it on
   **Full access**, which includes deleting mail. Pick **Standard** to read,
   search, draft and send without deleting, or **Read-only** to read and
   search. To read and draft without sending, untick `send:email` (the level
   then shows as **Custom**). Hermes opens it on **Read-only**: pick
   **Standard** or **Full access** if the agent should draft or send. For an
   agent other people can message, set the inbox's sending rule to
   **Review before sending** in the MCPEmails dashboard (Inboxes, the inbox,
   Sending rule), so every send waits for a person.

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
  `openclaw mcp login mcpemails` again. `pending-authorization` means a sign-in
  was started and not finished.
- Hermes: `hermes mcp test mcpemails`. To sign in again or grant more
  permissions, run `hermes mcp login mcpemails`.

Full guides: https://mcpemails.com/docs/openclaw and
https://mcpemails.com/docs/hermes. Source: https://github.com/Albretsen/MCPEmails

## 中文说明

MCPEmails 是托管的邮件 MCP 服务器。邮箱先连接到 MCPEmails，智能体再用 OAuth 登录 MCP 服务器地址 `https://mcpemails.com/api/mcp`，读取、搜索、起草、发送和整理邮件。授权码和邮箱密码不保存在运行智能体的机器上。这个 Skill 不包含代码，也不会索要邮箱密码。

**第一步：连接邮箱。** 在 https://mcpemails.com/zh 注册免费账户，在控制台的“邮箱”页面连接邮箱。1 个邮箱免费。

- QQ邮箱、网易163邮箱、网易126邮箱：先在邮箱设置里开启 IMAP/SMTP 服务并生成授权码，连接时填授权码，不填登录密码。
- 腾讯企业邮箱、阿里邮箱：填邮箱密码。腾讯企业邮箱开启了安全登录的，填客户端专用密码；阿里邮箱开启了三方客户端安全密码的，填三方客户端安全密码。
- Outlook 和 Microsoft 365：使用 Microsoft 登录，不需要授权码。
- 各邮箱的步骤：https://mcpemails.com/zh/connect

**第二步：在 OpenClaw 里添加 MCP 服务器。** 在运行 Gateway 的机器上运行下面两条命令，可以一起粘贴，Gateway 不用停：

```bash
openclaw mcp add mcpemails --url https://mcpemails.com/api/mcp --transport streamable-http --auth oauth
openclaw mcp login mcpemails
```

打开终端里打印的授权链接，在浏览器里选好交给智能体的邮箱和权限，然后允许。OpenClaw 的授权页面默认选中“完全访问”，其中包括删除邮件；想让智能体少做一些，改选“标准”（读取、搜索、起草和发送，不能删除）或“只读”（读取和搜索）。只需要读邮件和写草稿的话，取消勾选 `send:email`，级别会显示为“自定义”。授权完成后不用重启，下一条消息就能用邮箱。

OpenClaw 版本低于 2026.12.1 的（用 `openclaw --version` 查看）：先运行 `openclaw gateway stop`，两条命令执行完再运行 `openclaw gateway start`。

- 机器上没有浏览器：在控制台的“API 密钥”页面创建限定权限范围的 API 密钥，保存为 `MCPEMAILS_API_KEY`，用它代替 OAuth 登录。
- 智能体起草的邮件保存在你自己邮箱的草稿箱里。
- 可以按邮箱开启发送前审批：邮件等你在 MCPEmails 控制台批准后才发出。

完整步骤和常见问题：https://mcpemails.com/zh/docs/openclaw
