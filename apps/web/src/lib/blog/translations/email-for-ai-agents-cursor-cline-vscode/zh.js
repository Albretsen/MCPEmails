const translation = {
  title: '在 Cursor、Cline 和 VS Code 中为 AI 智能体配置邮箱访问',
  description: '让 Cursor、Cline 和 VS Code 里的编码智能体用上邮箱：Cursor 粘贴 MCP 地址后用 OAuth 登录，Cline、VS Code 的原始配置和自定义脚本在 Authorization 请求头里带上有权限范围的 API 密钥。',
  coverAlt: '通过 MCP 为 Cursor、Cline 和 VS Code 中的 AI 编码智能体配置邮箱访问',
  content: `先说简短版本。要让编辑器里的编码智能体访问一个真实的收件箱，只需把它指向一个 MCP 端点：\`https://mcpemails.com/api/mcp\`。Cursor 和 VS Code 支持 OAuth，所以你粘贴这个 URL 然后登录即可。Cline、JetBrains，以及任何自定义脚本都不会走 OAuth 流程，所以它们通过一个带权限范围的 API 密钥来认证，该密钥作为 \`Authorization: Bearer\` 请求头发送。同一个端点，同一套工具，两种接入方式。

本指南涵盖这两条路径，演示如何签发一个权限范围正好限定为 \`read:email\` 和 \`send:email\` 的 API 密钥，并以一个我实际在用的开发工作流收尾：智能体帮我整理收件箱并发送回复，全程不用离开编辑器。如果你想先了解更宏观的全貌，那篇关于[如何让你的 AI 智能体访问邮箱](/blog/how-to-give-your-ai-agent-email-access)的支柱指南是最好的起点。

## 接入任何客户端之前：先连接一个收件箱

MCP 服务器并不持有你的邮件。它代理一条到你已在使用的邮件服务商的实时连接，在调用时拉取消息，随后丢弃。你的智能体读取的邮件不会被存储。所以第一步发生在控制台里，而不是在你的编辑器里。

进入 **控制台 → 收件箱 → 连接收件箱**，选择一个服务商：

- **Gmail** → 通过 IMAP 使用 Google 应用专用密码。开启两步验证，在 myaccount.google.com/apppasswords 创建一个，然后把这 16 个字母连同完整的 Gmail 地址一起填入。Google Workspace 管理员可以为整个域名关闭应用专用密码。
- **Outlook / Microsoft 365** → 通过使用 Microsoft 登录完成 OAuth，无需应用专用密码。个人 Outlook.com、Hotmail、Live 和 MSN 账户可以直接连接。工作或学校的 Microsoft 365 账户可能需要 IT 管理员先为整个组织一次性批准该应用；控制台会给你一个可以发给管理员的链接。
- **iCloud、Fastmail、Yahoo、Zoho，或任何通用 IMAP 主机** → 使用应用专用密码。在服务商的设置中生成它（iCloud 是在 account.apple.com），然后粘贴进去。

Fastmail 和 Zoho 还支持各自的登录方式（**使用 Fastmail 登录**、**使用 Zoho 登录**），这样就不需要应用专用密码了。如果你用的是 iCloud 或 Fastmail，那篇 [iCloud、Fastmail 和 IMAP 设置详解](/blog/connect-icloud-fastmail-imap-to-claude)有针对各服务商的具体细节。如果用 Outlook，请看[连接 Outlook 和 Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp)。

收件箱一旦连接好，你的智能体就通过工具来访问它。你永远不需要把 UUID 或密码粘贴进编辑器配置里。

## Cursor：粘贴 URL，登录，搞定

Cursor 为 MCP 服务器支持 OAuth 2.0，这是最省心的路径。没有 API 密钥，也没有需要在配置文件里管理的密钥。

1. 打开 Cursor 设置，找到 MCP servers 部分。
2. 添加一个新服务器，URL 填 \`https://mcpemails.com/api/mcp\`。
3. Cursor 会打开一个浏览器窗口。登录你的 MCPEmails 账号，并选择给智能体多大的访问权限：**只读**、**标准**（增加发送和草稿）或**完全访问**（增加定时发送、文件夹和删除）。
4. 连接变为绿色，邮件工具出现在 Cursor 的工具列表中。

在底层，这是带 PKCE 的 OAuth 2.0 授权码流程，而 Cursor 持有的令牌的权限范围正好就是你批准的那些。如果你只授予了 \`read:email\`，智能体就根本无法发送。用完之后，从 **控制台 → API 密钥** 一键撤销该连接（OAuth 授权也在那里管理），Cursor 的访问权限会立即失效。

VS Code 的流程相同：在命令面板中运行 **MCP: Add Server**，选择 **HTTP**，粘贴 URL，然后批准登录。如果你同时也运行 Claude Desktop 和 claude.ai，它们也是如此。

## Cline、JetBrains 和自定义脚本：使用 API 密钥

Cline、JetBrains，以及任何你自己编写脚本的工具都没有实现 OAuth 握手。对于这些，你需要创建一个 API 密钥并把它作为 bearer 令牌发送。对于没有人去点击授权页面的 CI 任务和 cron 驱动的自动化场景，这同样是正确的做法。

### 第一步：创建一个带权限范围的 API 密钥

在 **控制台 → API 密钥** 中，点击 **创建密钥**。给它起一个你以后能认出来的名字（\`cline-laptop\`、\`triage-cron\`），然后选择它的权限范围：

- \`read:email\` 用于列出、搜索和读取。
- \`send:email\` 用于发送和回复。

只授予客户端所需的权限。一个只读的整理助手没有理由持有 \`send:email\`。密钥只会显示一次——它出现的那一刻就立即复制，因为你无法再次查看它。弄丢了你就只能轮换它，而不是找回它。

### 第二步：把密钥放进你的客户端配置

对于 Cline，可以在 **Remote Servers** 标签页中添加服务器（粘贴 URL，将 Transport Type 设为 **Streamable HTTP**，然后添加一个 \`Authorization\` 请求头，值为 \`Bearer\`、一个空格和你的密钥），或者打开 **Configure MCP Servers**，把下面的内容添加到 \`cline_mcp_settings.json\`。它运行 \`mcpemails\` npm 包，该包会带上你的密钥把每次调用传给端点：

\`\`\`json
{
  "mcpServers": {
    "mcpemails": {
      "command": "npx",
      "args": ["-y", "mcpemails"],
      "env": {
        "MCPEMAILS_API_KEY": "YOUR_API_KEY"
      }
    }
  }
}
\`\`\`

在动任何编辑器之前，用一条原始的 cURL 调用确认密钥可用：

\`\`\`bash
curl -s https://mcpemails.com/api/mcp \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
\`\`\`

如果你拿到了一个工具列表，说明你已经连上了。出现 \`-32001\` 错误意味着密钥无效，出现 \`-32004\`（HTTP 403）则意味着缺少工具所需的权限范围——这两个错误都不可重试，所以应该去修正密钥，而不是循环重试。不要把密钥提交到代码库。从环境变量里读取它，并让它远离 git。如果你正在权衡在什么场景该用哪种认证模型，[OAuth 与 API 密钥用于 AI 邮箱访问的对比](/blog/oauth-vs-api-keys-ai-email-access)梳理了各自的取舍。

## 你的智能体能用到的工具

两条路径暴露的是同一套能力。少数几个整合后的、基于动作（action）的工具覆盖了主要工作：

- \`inbox_list\`：总是先调用它，以发现已连接的收件箱及其 ID。
- \`email_read\`（动作 \`list\`）：分页，最新的在前。
- \`email_read\`（动作 \`read\`）：解析后的纯文本、可选的经过净化的 HTML，以及附件。
- \`email_read\`（动作 \`search\`）：按发件人、主题、日期、未读状态等结构化字段搜索，并转换为各服务商自己的搜索方式。
- \`email_compose\`（动作 \`send\`）：撰写邮件，支持 CC/BCC、HTML，以及最大 15 MB 的附件。
- \`email_compose\`（动作 \`reply\`）：为你设置 In-Reply-To 和 References 请求头，让邮件会话保持完整。

另外还有几个工具用于标记和移动（\`email_organize\`）、文件夹、定时发送和联系人，但上面这几个承担了实际工作的大部分。

## 一个真正物有所值的开发工作流

价值正是在这里体现出来。我在编辑器里常驻一个读+发权限的密钥，在那些原本会被收件箱拖掉的时段里依靠智能体。

早晨整理，直接打字进聊天面板：

> 调用 inbox_list，然后列出我工作收件箱里过去 12 小时内的未读邮件。把它们分组：需要回复、仅供参考、噪音。对于仅供参考那一组，每封给我一行说明。

智能体会运行 \`inbox_list\`，接着用动作 \`list\` 且设置了 \`unread\` 的 \`email_read\`，读取那些重要的邮件，然后把一份排好序的摘要交还给我。当我看到一封想要回复的，我就跟进一句：

> 回复那位设计外包人员的邮件，确认周四下午 2 点可以，写短一点。

它会调用动作为 \`reply\` 的 \`email_compose\`，会话串联会被自动处理，回复通过我自己的 Gmail 发出，所以它从我的地址寄出，带着我自己域名的信誉。想要更深入地了解整理类提示词，请看[如何让 AI 智能体整理并总结你的收件箱](/blog/ai-agent-triage-summarize-inbox)。

一个局限：MCP 工具从不会主动呼叫你。如果你想让智能体对收到的邮件做出反应，就需要轮询——按计划周期性地调用动作 \`list\` 且带 \`unread: true\` 的 \`email_read\`，或者让新邮件 webhook 唤醒你的代码（Pro 和 Business 工作区可以在控制台的 API 密钥页面添加一个，它会把消息 ID 以 POST 发到你的 URL）。无论哪种方式，它都决定了你如何构建任何带反应性的东西，比如一个[基于 MCP 的自动回复器](/blog/build-email-auto-responder-mcp-agent)。

## 脚本化访问的速率限制

如果你是从一个 cron 任务或一个紧密的智能体循环来驱动服务器，要留意限制。每个套餐对整个工作区都有一个每分钟上限，每个 API 密钥会得到按该套餐确定大小的每分钟、每小时和每天窗口，所以单个密钥就能用满套餐的每分钟上限，多个密钥则共享它。成功的 \`tools/call\` 响应带有 \`RateLimit-Limit\`、\`RateLimit-Remaining\` 和 \`RateLimit-Reset\`，429 响应带有 \`Retry-After\`。各套餐的上限见[价格页面](/pricing)。

当你触及速率限制时，服务器会返回一个可重试的错误（代码 \`-32003\`），并在 \`data.retry_after\` 中给出以秒为单位的等待时间。请遵守它：退避这么长时间再重试。不过并非所有错误都可重试：如果工作区达到了套餐用量上限，调用会返回一个普通工具结果，带 \`isError: true\` 和一个 \`_meta["com.mcpemails/usage_limit"]\` 区块，没有 \`retry_after\`，在 \`reset_at\` 之前无论重试多少次都不会成功。另外，永远不要在一次通用失败后盲目重试 \`email_compose\` 的发送；你会发出重复邮件。先用 action \`send_status\` 调用 \`email_read\`，检查它是否已发出。

## 小结

Cursor 和 VS Code 让你用一个 URL 和一次登录就连上。Cline、JetBrains 和脚本则需要一个带权限范围的密钥。两者命中的是同一个端点和同一套工具，并且都让你的凭据远离代码库，也远离模型的上下文。在编辑器之外还用 ChatGPT 或 Codex？[ChatGPT 邮箱设置指南](/blog/connect-chatgpt-to-email)两者都有讲解。

[免费开始](/signup)并连接你的第一个收件箱，或者阅读[文档](/docs)获取完整的工具参考。`,
};

export default translation;
