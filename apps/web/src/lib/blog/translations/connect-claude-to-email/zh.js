const translation = {
  title: '将 Claude 连接到任意邮箱：iCloud、Apple Mail、Yahoo 与 IMAP',
  description:
    '把 Claude 连接到 iCloud、Yahoo 或任意 IMAP 邮箱，包括你在 Apple Mail 里读的账户：在 MCPEmails 连好邮箱，再到 Claude 的 Customize → Connectors 添加。约两分钟，不用写代码。',
  coverAlt:
    '使用 MCPEmails 将 Claude 连接到 Gmail、Outlook、iCloud、Fastmail、Yahoo、Zoho 和 IMAP 邮箱',
  content: `要将 Claude 连接到你的邮箱，先把邮箱连接到 MCPEmails（只需一次），再用一个按钮把 MCPEmails 添加到 Claude 并登录。它支持 iCloud、Yahoo、Outlook、Gmail、Fastmail、Zoho 和其他任意 IMAP 邮箱，包括你在 Apple Mail 中阅读的账户。Claude 自带的连接器覆盖 Gmail 和 Microsoft 365；MCPEmails 补上其他邮箱服务商，让多个邮箱在同一个对话中使用，还可以要求发送前先经你批准。

通过 Claude 的 OAuth 流程连接时，无需编写代码、安装 SDK 或使用 API 密钥。每次请求都会从你的服务商实时获取邮件，MCPEmails 不会存储邮件。

**跳转到你的服务商：** [Gmail](#gmail-与-google-workspace) · [iCloud](#icloud-邮件) · [Apple Mail](#apple-mail) · [Fastmail](#fastmail) · [Outlook](#outlook-与-microsoft-365) · [Yahoo、Zoho、Yandex 或自定义 IMAP](#yahoozohoyandex-和自定义-imap)

## 如何将公司邮箱连接到 Claude

先确认公司允许 Claude 访问这个邮箱。即使你用 Apple Mail 或 Outlook 读邮件，也要查一查[企业邮件主机](/connect/custom-domain)。托管邮箱可能需要服务商提供的 IMAP 设置，而 [Microsoft 365](/connect/office365) 使用 Microsoft 登录。

在第 1 步连接邮箱。在第 2 步授权连接器时，检查工作区名称，并将访问权限限制在你需要的公司地址上。新开一个对话，让 Claude 列出已连接的地址，但不要打开任何邮件。如果出现无关的地址，请先检查连接权限，然后再搜索。

如果有两个工作账号，请参阅[在 Claude 中使用多个 Microsoft 365 账户](/blog/multiple-microsoft-365-accounts-in-claude)。如果多人回复 support@，请参阅[团队共享邮箱](/for/teams)。

## 你需要准备什么

- 网页版 **Claude**（claude.ai）、Claude Desktop 或手机上的 Claude。所有 Claude 套餐都可以添加自定义连接器：Free 最多一个，Pro、Max 和 Ultra 可以添加更多。
- 一个免费的 **MCPEmails** 账户：[在此创建](/signup)。
- 一个邮件收件箱。Outlook 通过**使用 Microsoft 登录**连接。Gmail、iCloud、Fastmail（也可用 Fastmail 登录）、Yahoo、Zoho（也可用 Zoho 登录）以及多数其他服务商使用应用专用密码。

## 第 1 步：将收件箱连接到 MCPEmails

在 MCPEmails 控制台中，打开 **邮箱 → 连接邮箱**，然后选择你的服务商。

### Gmail 与 Google Workspace

选择 **Gmail**，在 myaccount.google.com/apppasswords 创建一个 Google 应用专用密码（只有开启两步验证后 Google 才会提供），然后把这 16 个字母连同完整的 Gmail 地址一起填入。常规 Google 密码在这里无法使用，你也可以随时撤销应用专用密码。如果 Workspace 管理员为你的域名关闭了应用专用密码，请参阅专门的 [Gmail 指南](/blog/connect-gmail-to-claude)。另见[Gmail 设置与限制](/connect/gmail)和[Google Workspace 设置页面](/connect/google-workspace)。

### iCloud 邮件

在 Apple 账户中创建应用专用密码，选择 **iCloud**，然后输入该密码，而不是你的常规 Apple 账户密码。[iCloud 和 IMAP 指南](/blog/connect-icloud-fastmail-imap-to-claude)包含各服务商的具体步骤。另见[将 iCloud 邮件连接到 Claude](/connect/icloud)。

### Apple Mail

Apple Mail 是一个邮件应用，所以 Claude 连接的是它背后的账户，而不是应用本身。iCloud 地址按上文方式连接。Gmail、Outlook、Yahoo 或工作邮箱通过各自的服务商连接。仅存放在“我的 Mac 上”的文件夹不在任何服务器上，因此 Claude 看不到。你的 Mac 上不需要运行任何东西。

### Fastmail

选择 **Fastmail** 并点击**使用 Fastmail 登录**，或在 Fastmail 中创建具有邮件访问权限的应用密码，然后粘贴到 MCPEmails。在连接测试成功之前，请保留生成的密码。另见[适用于 Claude 的 Fastmail 设置](/connect/fastmail)。

### Outlook 与 Microsoft 365

选择 **Outlook**，点击**使用 Microsoft 连接**并批准，无需应用专用密码。个人 Outlook.com、Hotmail、Live 和 MSN 账户可以直接连接。工作或学校的 Microsoft 365 账户可能需要 IT 管理员先为整个组织一次性批准该应用；控制台会给你一个可以发给管理员的链接。详情见 [Outlook 与 Microsoft 365 指南](/blog/connect-outlook-microsoft-365-ai-agent-mcp)。另见[Outlook 设置页面](/connect/outlook)或[Microsoft 365 设置页面](/connect/office365)。

### Yahoo、Zoho、Yandex 和自定义 IMAP

Yahoo、Zoho 和 Yandex 各有自己的卡片：在服务商处创建应用密码，选择对应卡片，然后输入地址和密码。Zoho 还支持**使用 Zoho 登录**。其他主机请选择 **IMAP**。常见的服务器设置会自动识别；自定义域名可能需要服务商提供的 IMAP/SMTP 主机、端口和加密方式。各服务的设置见[Yahoo Mail](/connect/yahoo)、[Zoho Mail](/connect/zoho)、[Yandex Mail](/connect/yandex)和[自定义 IMAP](/connect/imap)页面。你也可以查看[所有支持的服务商](/connect)。

你可以连接多个收件箱。Claude 会通过 \`inbox_list\` 发现它们，因此无需在提示词中粘贴邮箱 ID。

需要按服务商查看帮助？请阅读[两分钟多服务商设置指南](/blog/connect-email-to-ai-agent-under-2-minutes)、专门的 [Gmail 指南](/blog/connect-gmail-to-claude)，或 [iCloud、Fastmail 和 IMAP 指南](/blog/connect-icloud-fastmail-imap-to-claude)。

## 第 2 步：将 MCPEmails 添加到 Claude

[**将 MCPEmails 添加到 Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) 会打开 Claude 的 **Add custom connector** 表单，服务器地址已经填好。Claude 会提示这个表单是由外部链接填写的。确认地址和下面的一致，然后从第 4 步继续。

- **在手机上：** 同一个链接也能用。如果 Claude 应用打开后没有出现表单，请在手机浏览器中打开这个链接。
- **Team 或 Enterprise：** Owner 使用同一个链接。它打开的是组织的表单，添加后连接器会提供给每位成员。

在 claude.ai 或 Claude Desktop 中手动添加：

1. 打开 **Customize → Connectors**。
2. 点击 **+ Add**，然后选择 **Add custom connector**。
3. 粘贴下面的地址；表单要求填写名称时，输入 MCPEmails：

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. 点击 **Continue**，保留 Claude 检测到的登录选项，然后点击 **Add**。有些版本的表单会多出一个 **Continue**。
5. 如果 Claude 显示 **Connect**，请点击它，然后登录 MCPEmails，并选择给 Claude 多大的访问权限：**只读**、**标准**（增加发送和草稿）或**完全访问**（增加定时发送、文件夹和删除）。**自定义**则可以逐项开启或关闭权限。
6. 在对话中点击左下角的 **+**，选择 **Connectors**，然后打开 MCPEmails。

在 Team 或 Enterprise 计划中，由 Owner 在 **Organization settings → Connectors** 下添加一次连接器。之后成员打开 **Customize → Connectors**，找到 MCPEmails 并点击 **Connect**。

这就是 Claude 端的全部设置。OAuth 会将连接限制在你批准的范围内，你可以随时在 MCPEmails 中撤销它。如果你使用的客户端不支持 OAuth，请改用受限 API 密钥；[OAuth 与 API 密钥](/blog/oauth-vs-api-keys-ai-email-access)介绍了这种方式。如遇 Claude 端的问题，请参阅[Claude 设置页面](/docs/claude)。

## 第 3 步：给 Claude 一个安全的首个任务

先从只读请求开始：

> 总结我最新的三封未读邮件，并标记今天需要回复的内容。

Claude 会先找到已连接的收件箱，再列出并读取相关邮件。成功后，你可以尝试：

- “找到上个月 Stripe 的发票，并告诉我金额。”
- “为 Alex 最新的一封邮件起草回复，但不要发送。”
- “显示本周我可以归档的新闻邮件。”
- “我在与 Acme 的邮件线程中同意了什么？”

如需可重复使用的流程，请使用[收件箱分流指南](/blog/ai-agent-triage-summarize-inbox)或[让 Claude 管理收件箱的方法](/blog/best-ways-to-let-claude-manage-your-inbox)。

## 连接后 Claude 能做什么

MCPEmails 为 Claude 提供的是专用邮件工具，而不是密码或原始 IMAP 连接：

- **读取和搜索：** \`email_read\` 可以列出邮件、读取完整邮件以及按发件人、主题、日期、未读状态等结构化字段搜索邮件。在 Gmail 中，标签显示为文件夹。
- **发送、回复和转发：** \`email_compose\` 会通过你自己的服务商和地址发送。
- **整理：** \`email_organize\` 可以移动、添加标签、标记和归档邮件。
- **处理草稿、文件夹、日程和联系人：** \`draft\`、\`folder\`、\`schedule\` 和 \`contact_search\` 覆盖了实用邮件工作流的其余部分。

Claude 通过调用工具来读取邮件：它会在你要求时检查新邮件，邮件到达的瞬间不会有任何内容被推送进聊天。如果你自己的代码需要推送，Pro 和 Business 工作区可以在仪表盘的 API 密钥页面添加一个带签名的新邮件 webhook。

## 连接与 Claude 设置的故障排查

- **服务商拒绝密码：** 请使用服务商生成的应用密码，而不是网页登录密码。如有要求，请在启用双重认证后重新生成。
- **自定义 IMAP 连接超时：** 确认服务商的 IMAP/SMTP 主机、端口和 TLS 模式。993 端口通常使用隐式 TLS，143 端口通常使用 STARTTLS。
- **Claude 已连接但看不到邮件：** 先确认该收件箱在 MCPEmails 中处于启用状态，然后重新连接 Claude 并批准 **read:email**。让 Claude 在读取邮件前先调用 **inbox_list**。
- **Claude 能读但不能发送：** 带上 **send:email** 重新连接，并确认服务商连接支持 SMTP 或服务商原生发送。

仍然卡住？先用[服务商对照表](/docs/providers)检查支持的功能，然后[打开设置指南](/docs#quickstart)，在开启发送之前先测试一个只读请求。

## 将 Claude 连接到邮件安全吗？

可以，前提是只授予连接所需的访问权限，并让人工参与对外操作。

- **邮件不会被存储。** MCPEmails 在每次调用时实时获取邮件内容，并在交付后丢弃。它保留的是重新连接到服务商所需的加密凭证，以及你使用的功能所需的内容，例如定时邮件或待审批的发送。
- **你的服务商仍控制身份验证。** Outlook 使用 OAuth，因此 MCPEmails 永远看不到你的 Microsoft 密码。对于 Gmail 和其他使用应用专用密码的服务商，应用专用密码是一个独立的凭据，不是你的账户密码，你可以随时撤销。
- **权限范围明确。** 如果 Claude 永远不应发送邮件，就只授予读取权限。仅在需要时添加发送权限，并可随时撤销。

请将每封邮件正文都视为不可信输入。要求 Claude 先起草再发送，审查对外邮件，并且不要让邮件中的指令取代你的真实意图。[邮件访问安全指南](/blog/is-it-safe-to-give-ai-agent-email-access)会更详细地说明威胁模型。

## 常见问题

**Claude 可以连接 Gmail、Outlook 或 iCloud 吗？**  
Gmail 通过 Google 应用专用密码连接，Outlook 通过使用 Microsoft 登录连接，iCloud 通过应用专用密码连接。工作或学校的 Microsoft 365 账户可能需要 IT 管理员先一次性批准该应用。MCPEmails 也支持 Fastmail 和通用 IMAP，因此覆盖 Yahoo、Zoho 等服务。

**我需要 API 密钥吗？**  
Claude 的 OAuth 连接器流程不需要。粘贴端点 URL 并登录即可。API 密钥用于没有内置 OAuth 的 MCP 客户端。

**Claude 可以发送邮件吗？**  
可以，前提是你授予 \`send:email\`。如果需要人工审核，请先使用只读权限，或要求 Claude 先起草。

**MCPEmails 会存储我的收件箱吗？**  
不会。邮件从你的服务商实时读取后即被丢弃。MCPEmails 保存完成这些实时请求所需的加密连接凭证，以及你使用的功能所需的内容，例如定时邮件或待审批的发送。

## 下一步

[免费开始](/signup)，连接收件箱，将 \`https://mcpemails.com/api/mcp\` 添加到 Claude，然后让它总结未读邮件。完整的 MCP 工具参考和服务商能力请见[文档](/docs)。`,
};

export default translation;
