const translation = {
  title: '如何将 iCloud、Fastmail 或任意 IMAP 邮箱连接到 Claude',
  description:
    'iCloud、Fastmail 或任意 IMAP 邮箱连接到 Claude 只需要一样东西：应用专用密码。文章分步讲怎样在 iCloud 和 Fastmail 生成它，在 MCPEmails 粘贴一次，以及 IMAP 上的删除怎样运作。',
  coverAlt: '通过 MCP 将 iCloud、Fastmail 及任意 IMAP 邮箱连接到 Claude',
  content: `把 iCloud、Fastmail 或任意 IMAP 邮箱连接到 Claude，只需要一样 Outlook 不需要的东西：**应用专用密码**。你在邮件服务商那里生成它，在 MCPEmails 里粘贴一次，Claude 就能读取、搜索并通过这个邮箱发信。没有 OAuth 的来回授权，也不用记一堆 SMTP 服务器设置。

这条路适用于所有不是 Gmail 或 Microsoft 的服务商。iCloud、Fastmail、Yahoo、Zoho、Yandex，以及任何通用 IMAP 主机，都走相同的 IMAP/SMTP 传输方式，所以它们共享完全一致的功能集。只要你能从服务商那里拿到应用专用密码，就能连接它。Gmail 也用同样的方式连接：通过 IMAP 使用 Google 应用密码。

## 为什么这些服务商用应用专用密码，而不是 OAuth

Outlook 提供现代化的 OAuth API，所以 MCPEmails 通过**使用 Microsoft 登录**而不是密码来连接它。（工作或学校的 Microsoft 365 账户可能需要 IT 管理员先一次性批准该应用；[Outlook 与 Microsoft 365 指南](/blog/connect-outlook-microsoft-365-ai-agent-mcp)有说明。）Gmail 和本文这些服务商一样：通过 IMAP 使用 Google 应用专用密码连接，而 Google 只有在开启两步验证后才允许你创建这种密码。iCloud 没有为第三方邮件工具提供这条路径，Fastmail 则两种方式都支持。走密码这条路时，它们给你的是**应用专用密码**：一段随机生成的长密码，作用范围限定在单个应用，与你真正的账户密码相互独立，可以单独吊销。

Fastmail 让你二选一：**使用 Fastmail 登录**，在 Fastmail 自己的页面上批准访问，无需复制任何密码；或者在 Fastmail 的设置里生成一个应用专用密码，跟 iCloud 一样。两种方式走的都是同一套 IMAP/SMTP 传输。

应用专用密码会成为 MCPEmails 为该邮箱存储的唯一凭据，[以 AES-256-GCM 加密保存于静态存储](/blog/why-email-never-stored-matters)，只有在请求需要时才在我们的服务器上解密，而且从不发送给 Claude。Claude 读取的邮件不会被存储：每次工具调用都从服务商那里实时获取，用完即弃。

## 为 iCloud 生成应用专用密码

1. 打开 [account.apple.com](https://account.apple.com)，用你的 Apple Account 登录。
2. 在 **Sign-In and Security** 区域，打开 **App-Specific Passwords**。
3. 点击 **+**（Generate an app-specific password），起一个像 \`MCPEmails\` 这样的标签，并用你的 Apple Account 密码确认。
4. Apple 会以 \`abcd-efgh-ijkl-mnop\` 的格式显示一个密码。现在就复制它，之后你无法再次查看。

你需要为 Apple Account 开启双重认证，没有它就用不了应用专用密码。iCloud 的 IMAP 主机是 \`imap.mail.me.com\`，SMTP 是 \`smtp.mail.me.com\`，但当你选择 iCloud 作为服务商时，MCPEmails 会帮你自动填好，所以通常你不用碰它们。[iCloud Mail 设置页面](/connect/icloud)列出了同样的参数。ChatGPT 现在也有自己的 iCloud 插件，[ChatGPT 的 iCloud Mail 插件涵盖哪些功能](/blog/chatgpt-icloud-mail-plugin)说明了两者的区别。

连接 iCloud 邮件只会授予助手访问邮件的权限。如果工作区支持，你可以分别连接 iCloud 日历和通讯录。

## 为 Fastmail 生成应用密码

如果你用“使用 Fastmail 登录”，可以跳过这一节。

1. 登录 Fastmail，打开 **Settings → Privacy & Security → Connected apps & API tokens**（较早的账户里标为 **App Passwords**）。
2. 点击 **New app password**。
3. 给它起个名字（\`MCPEmails\` 就行），访问权限选择 **Mail (IMAP/SMTP)**，这样它既能读取也能发送。
4. Fastmail 只会生成密码一次。在关闭对话框之前复制它。

Fastmail 的 IMAP 主机是 \`imap.fastmail.com\`，SMTP 是 \`smtp.fastmail.com\`。同样，在 MCPEmails 里选择 Fastmail 会自动设置好这些。[Fastmail 设置页面](/connect/fastmail)里也有这些信息。

## 连接通用 IMAP 邮箱（其余所有情况）

对于 Yahoo、Zoho、Yandex、自托管邮件服务器，或任何其他带 IMAP 端点的邮箱，步骤的形态是一样的：从服务商那里拿到应用密码（大多支持双重认证的服务商都要求用它；Zoho 还支持**使用 Zoho 登录**，无需复制任何密码），然后把四样东西交给 MCPEmails：

- **IMAP 主机和端口**（TLS 通常是 \`993\`）
- **SMTP 主机和端口**（通常是 \`465\` 或 \`587\`）
- 用你的**电子邮件地址**作为用户名
- 用**应用密码**作为密码

如果你确实只有一个普通密码，而且服务商不提供应用密码，那个也能用，但应用密码才是正确的选择。它能限制波及范围。吊销它，只有这个连接失效，而不会牵连你的整个账户。其他主机的端口、TLS 模式和故障排查，请参阅[完整的 IMAP 连接器指南](/blog/claude-imap-connector)。

## 在 MCPEmails 中连接邮箱

复制好密码之后：

1. 打开 dashboard，进入 **收件箱 → 连接收件箱**。
2. 选择你的服务商——**iCloud**、**Fastmail** 或 **Generic IMAP**。
3. 粘贴你的电子邮件地址和应用专用密码。对于通用 IMAP，还要确认主机和端口。
4. 保存。不到一分钟，邮箱就上线了。

就这么简单。如果你想要适用于任意服务商的最快版本，[两分钟内完成连接的完整演示](/blog/connect-email-to-ai-agent-under-2-minutes)从头到尾都讲到了。

## 把 Claude 指向你的邮箱

连接邮箱和连接 Claude 是两个独立的步骤。邮箱存在于 MCPEmails 里；现在你要把 [MCP](https://modelcontextprotocol.io) 端点交给 Claude，让它能调用这些工具。

在 claude.ai 里：

1. 进入 **Customize → Connectors**。
2. 点击 **+ Add**，然后选择 **Add custom connector**，粘贴这个端点：\`https://mcpemails.com/api/mcp\`
3. 点击 **Continue**，然后点击 **Add**，用你的 MCPEmails 账户登录，并选择给 Claude 多大的访问权限：**只读**、**标准**（增加发送和草稿）或**完全访问**（增加定时发送、文件夹和删除）。

不用 API key，不用配置文件。claude.ai 在底层使用带 PKCE 的 OAuth，Claude 拿到的令牌恰好被限定在你批准的范围。如果你用的客户端无法做 OAuth（Cline、JetBrains、一段 cURL 脚本），那就改为生成一个限定范围的密钥，这一点我在 [Cursor、Cline 和 VS Code 的邮件访问](/blog/email-for-ai-agents-cursor-cline-vscode)里有讲到。

连上之后，先让 Claude 运行 \`inbox_list\`。它会返回你的邮箱及其 \`inbox_id\`，这样你永远不用手动复制粘贴 UUID。从那里开始就是[核心工具](/docs)了——\`email_read\`（列出、读取并搜索邮件）、\`email_compose\`（发送、回复、转发）和 \`email_organize\`——外加几个用于文件夹、草稿、定时和联系人的工具。每个都通过一个 \`action\` 参数来调用。

一段用来确认它能跑通的提示词：

\`\`\`
Use inbox_list to find my iCloud inbox, then summarize my 5 most recent unread messages.
\`\`\`

## IMAP 上的删除如何运作

这是大家容易忽略的地方。普通删除在所有服务商上都会把邮件移到回收站。设置 \`permanent: true\` 时，MCPEmails 在 IMAP 上会把邮件标记为已删除并清除（expunge），在 Outlook 上则使用 Microsoft Graph 的永久删除。通过 IMAP 连接的 Gmail 接下来遵循 Gmail 自己的 IMAP 设置：默认情况下，从收件箱或某个标签中清除邮件只会移除该标签，邮件仍保留在「所有邮件」中；而从回收站中清除则会彻底删除。

在其他 IMAP 主机上更简单。Fastmail、iCloud、Yahoo、Zoho、Yandex 以及通用 IMAP 都支持**硬性清除（hard expunge）**：Claude 可以永久移除一封邮件，而不只是把它扔进回收站。如果你想要一个真正会替自己收拾干净的代理，IMAP（或 Outlook）可以做到。这很有用，同时也是一个理由，让你慎重对待自己授予了哪些权限。清除是不可逆的。

搜索的行为也略有不同。Claude 使用结构化字段（发件人、主题、日期、未读状态）搜索，MCPEmails 会为每个服务商进行转换。在 IMAP 上（包括用应用密码连接的 Gmail），就是 IMAP 搜索，因此 Gmail 自己的操作符不适用。如果你要写大量依赖搜索的提示词，这一点值得了解。

## 连接之后你能搭建什么

不论用哪个服务商，机制都是一样的，所以你见过的任何 Gmail 工作流，在你的 Fastmail 或 iCloud 邮箱上都行得通。几个特别值回票价的：

- 早间分拣：标记出需要人工处理的，并为其余的起草回复。参见[收件箱分拣与摘要](/blog/ai-agent-triage-summarize-inbox)。
- 近实时的自动回复器。一个提醒：在聊天里，代理是按计划检查新邮件的；要推送就需要新邮件 webhook，Pro 和 Business 工作区可以在 API 密钥页面添加它。[自动回复器搭建](/blog/build-email-auto-responder-mcp-agent)讲了这两种做法。

如果你还在犹豫要不要把邮件接入代理，那就从纲领文章开始：[如何让你的 AI 代理访问邮件](/blog/how-to-give-your-ai-agent-email-access)。

## 小结

iCloud、Fastmail 和 IMAP 在这里绝非二等公民。生成一个应用密码，把它粘贴进 **收件箱 → 连接收件箱**，把 Claude 指向[端点](/docs)，你就拥有了一个具备完整读取/发送权限的代理，外加真正的永久删除。它[免费起步](/signup)，无需信用卡，可永久连接一个邮箱。`,
};

export default translation;
