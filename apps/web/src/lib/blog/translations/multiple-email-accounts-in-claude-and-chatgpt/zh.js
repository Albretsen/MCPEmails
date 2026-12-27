const translation = {
  title: '把多个 Gmail 账户连接到 Claude 和 ChatGPT',
  description:
    '多个 Gmail 账户可以同时连接到 Claude：在 Customize 里打开 Gmail，选择 Add another account。文章说明自带连接器什么时候够用，什么时候更适合用一个 MCP 连接器连接所有邮箱。',
  coverAlt:
    '多个工作和个人邮箱账户通过一个 MCP 连接器接入 Claude 和 ChatGPT',
  content: `**可以，你能把多个 Gmail 账户连接到 Claude。** 自 2026 年 12 月 16 日起，Claude 自带的 Gmail 连接器支持多个 Google 账户：在 **Customize** 中打开 **Gmail**，选择 **Add another account**（添加另一个账户）。ChatGPT 的 Gmail 插件从 2026 年 8 月起也能这样做。如果你的每个邮箱都是 Gmail 账户，这就够了。

本指南先讲这几步，然后讲内置连接器覆盖不到的部分：你自己的地址、info@、sales@ 和收发票的邮箱分散在不同服务商时，如何在同一个对话里、在两个助手中都得到答案。

**跳转到：** [在 Claude 中使用多个 Gmail 账户](#把多个-gmail-账户连接到-claude) · [内置连接器](#内置连接器能做什么) · [一个连接器接入所有邮箱](#一个连接器接入所有邮箱) · [Claude 设置](#添加到-claude) · [ChatGPT 设置](#添加到-chatgpt) · [套餐](#每个套餐能连接多少个邮箱)

## 把多个 Gmail 账户连接到 Claude

1. 在 Claude 中打开 **Customize**，再打开 **Gmail**。
2. 选择 **Add another account**（添加另一个账户），用下一个 Google 账户登录。
3. 在对话中一起提问，例如“在我的工作 Gmail 和个人 Gmail 里找 Hetzner 的发票”。

[Anthropic 的更新日志](https://claude.com/changelog/connect-multiple-google-accounts)把它列为面向个人 Free、Pro 和 Max 方案的测试版功能，可在 claude.ai、桌面应用、iOS 和 Android 上使用。同样的步骤还能添加更多 Google Calendar 和 Google Drive 账户。

**谁用这个就够了。** 邮件全部在 Gmail、并且只需要在 Claude 里使用的人。无需安装任何东西。

**什么时候 MCPEmails 更合适：**

- **Gmail 和其他服务商一起用。** Outlook.com、iCloud、Yahoo，或放在自有域名、任意 IMAP 主机上的公司邮箱，与 Gmail 出现在同一个对话里。
- **每个助手里都是同一批邮箱。** 一个连接可在 Claude、ChatGPT、Cursor 和其他 MCP 客户端中使用。
- **对发送有更多控制。** 发送可以在对话之外、在 mcpemails.com 上等待你的批准。连接可以设为只读。邮件可以定时稍后发送。

## 内置连接器能做什么

两个助手都自带邮件连接器，而且更新得很快，下面是 2026 年 12 月的情况。

- **ChatGPT。** 自 2026 年 8 月下旬起，它自己的 Gmail、Google Calendar 和 Google Contacts 插件在 Plus、Pro、Business 和 Enterprise 上可以添加多个账户，所以个人 Gmail 和工作 Gmail 可以出现在同一个对话里。9 月，OpenAI 把多账户支持扩展到了其他插件。如果你的每个邮箱都是 Google 账户，ChatGPT 自己的插件可能就够用了。
- **Claude。** 自 2026 年 12 月 16 日起，Gmail 连接器可以添加多个 Google 账户，这是面向个人 Free、Pro 和 Max 方案的测试版功能。[步骤见上文](#把多个-gmail-账户连接到-claude)。

两者都不是为这类邮箱设计的：公司在自己域名上实际使用、但域名不在 Google 或 Microsoft 上的邮箱，例如 IONOS、Zoho Mail、Namecheap Private Email、STRATO、Migadu、cPanel 主机或你自己的服务器。这些邮箱使用 IMAP 和 SMTP，要访问它们，就需要一个支持 IMAP 的工具。[如何把任意邮箱账户连接到 Claude 或 ChatGPT](/blog/connect-any-email-to-claude-and-chatgpt) 列出了所有途径，包括其他托管服务和自托管方案。

## 一个连接器，接入所有邮箱

MCPEmails 是一个托管 MCP 服务器。你把每个邮箱连接到它一次，你的 AI 客户端就能通过一个 URL 访问所有邮箱：

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **服务商可以任意组合。** Gmail 和 Google Workspace（Google 应用专用密码）、Outlook 和 Microsoft 365（使用 Microsoft 登录）、iCloud、Fastmail、Yahoo、Zoho、Yandex，以及任何支持 IMAP 和 SMTP 的邮箱。[connect](/connect) 下每家服务商都有独立页面，包括 [IONOS](/connect/ionos)、[Zoho Mail](/connect/zoho)、[Namecheap](/connect/namecheap)、[STRATO](/connect/strato)、[Migadu](/connect/migadu)、[Google Workspace](/connect/google-workspace) 和 [Microsoft 365](/connect/office365)。
- **两个助手用的是同一批邮箱。** 它是标准的 MCP 服务器，所以同一个连接既能在 Claude 中使用，也能在 ChatGPT 中使用，Cursor、VS Code 和其他 MCP 客户端同样可以。邮箱只需添加一次，每个客户端都能看到。
- **智能体知道哪个邮箱是哪个。** 它会调用 \`inbox_list\`，拿到每个已连接地址及其显示名称。其他每个工具都会指明它操作的是哪个邮箱，所以你只需用日常语言说“在 sales@ 里”就行。
- **回复从正确的地址发出。** 每个邮箱都通过自己的服务商或 SMTP 服务器发信，使用自己的发件人名称和签名。在 support@ 里回复一个邮件线程，回复就从 support@ 发出。

助手读取的邮件在每次请求时实时获取，不做存储。保留的只是需要等待的内容或你开启的功能所需的内容，例如你安排稍后发送的邮件，或暂缓等待你批准的发送。

## 连接邮箱

在 MCPEmails 控制台中，打开 **邮箱**，再点 **连接邮箱**，每个邮箱操作一次：

- **使用自己域名的公司邮箱。** 选择 **IMAP** 并输入地址。常见的主机会根据地址自动识别，Google Workspace 域名则通过它的邮件记录识别，所以设置会自动填好。请使用你的主机要求的密码或应用专用密码。
- **Gmail 或 Google Workspace。** 通过 IMAP 使用 Google 应用专用密码。只有开启两步验证后 Google 才会提供应用专用密码；在 Workspace 上，管理员可以关闭应用专用密码和 IMAP。
- **Outlook 或 Microsoft 365。** 使用 Microsoft 登录。工作或学校账户可能需要 IT 管理员为整个组织批准一次该应用。

给每个邮箱起一个清楚的显示名称，比如“Acme Sales”，而不是“work2”。智能体靠它区分各个邮箱，收件人看到的也是这个名称。

## 添加到 Claude

在 claude.ai 或 Claude Desktop 中：

1. 打开 **Customize → Connectors**。
2. 点击 **+ Add**，然后选择 **Add custom connector**。将其命名为 MCPEmails，粘贴 \`https://mcpemails.com/api/mcp\`，再点击 **Continue**。
3. 保留检测到的登录设置，点击 **Add**，登录 MCPEmails 并批准。
4. 在对话中点击左下角的 **+**，选择 **Connectors**，然后打开 MCPEmails。

Claude 的 Free 方案允许一个自定义连接器，Pro 和 Max 不限数量。在 Team 和 Enterprise 上，由 Owner 在 **Organization settings → Connectors** 下添加，成员再到 **Customize → Connectors** 中点击 **Connect**。

你连接的每个邮箱现在都可以使用了。详细步骤见 [Claude 指南](/blog/connect-claude-to-email)。

如果你有两个 Outlook 工作账户，请参阅[如何把多个 Microsoft 365 账户连接到 Claude](/blog/multiple-microsoft-365-accounts-in-claude)。该教程为每个地址提供了测试方法，并单独介绍了委派邮箱的做法。

## 添加到 ChatGPT

**最快的方式：插件目录。** 自 2026 年 11 月 16 日起，MCPEmails 以 **Any Mailbox** 的名称上架 ChatGPT 插件目录。在 ChatGPT 中打开 **Plugins**，搜索 Any Mailbox，点击 **Install plugin**（安装插件），再点击 **Connect**，然后登录 MCPEmails。Any Mailbox 可以在所有 ChatGPT 套餐上安装，包括 Free、Go 和 Plus。在 Business 或 Enterprise 工作区中，可能需要管理员先允许。如果你的工作区不允许，请按以下步骤添加自定义 MCP 服务器。

ChatGPT 付费方案可以在浏览器中的 chatgpt.com 上添加自定义 MCP 服务器；移动端应用无法添加。OpenAI 的帮助页面列出的是 Business 和 Enterprise/Edu（由管理员或所有者为工作区添加）以及仅限读取和获取工具的 Pro；未提及 Go 或 Plus。

1. 依次打开 **Plugins** 和 **Personal**，点击右上角的 **Add**，然后选择 **Add custom MCP server**。
2. 命名为 MCPEmails，在 **Connection** 下粘贴 \`https://mcpemails.com/api/mcp\`，选择 **OAuth**，勾选 **I understand and want to continue**，然后点击 **Create as a plugin**。
3. 使用 MCPEmails 登录并批准。
4. 在对话中输入 **@** 并选择 MCPEmails。这个选择只对当前这条消息有效，所以后续问题需要用到邮件时，请再次 @ MCPEmails。

[ChatGPT 指南](/blog/connect-chatgpt-to-email)介绍了各个菜单和常见错误。

## 跨多个邮箱的提示词

> 查看 sales@ 和 info@，列出本周所有还没人回复的询问。合并成一份列表，并标注每条来自哪个邮箱。不要发送或移动任何邮件。

> 找到 Hetzner 八月份的发票。在每个已连接的邮箱中搜索，并告诉我它在哪个邮箱里。

> 用 support@ 起草一封回复，回应最新的一条配送投诉。发送前先给我看。

在 Pro 和 Business 套餐上，一次调用可以同时搜索所有邮箱。在免费和 Personal 套餐上，一次调用只能到达一个邮箱，所以“搜索所有邮箱”实际上是智能体在每个邮箱里各搜索一次，再把结果合并起来。请要求它给出一份合并列表，否则你可能会得到每个账户各一份报告。[用 AI 管理多个邮箱账户](/blog/manage-multiple-email-accounts-with-ai)更深入地介绍了如何限定范围、发件人身份以及按邮箱设置的审核。

## 让人来按发送键

把某个邮箱的 **发送规则** 设为 **发送前审批**，该邮箱的每一次发送、回复、转发、草稿发送和定时发送，都会等待已登录状态下的批准：在控制台的 **审批** 页面、通过审批邮件，或在 MCPEmails 手机应用中。它是按邮箱设置的，所以可以扣下收发票的邮箱，同时让你自己的邮箱自由发送。所有套餐都包含这项功能，免费版也不例外。参见[AI 邮件发送的人工批准](/blog/approve-ai-agent-email-sends)。

## 每个套餐能连接多少个邮箱

- **免费版：** 一个邮箱。
- **Personal：** 几个邮箱，供一个人使用。
- **Pro：** 更多邮箱，仍然只需一个登录账号。
- **Business：** 含一组邮箱（超出部分按邮箱计价），也适用于第二个人需要自己的登录账号的情况。

一家公司有 info@、sales@ 和 invoices@，再加上你自己的地址，就是四个邮箱，这就落在 Pro 上。当前邮箱数量和价格见[价格页面](/pricing)，[面向企业的 MCPEmails](/for/business) 介绍了一个人如何用一个智能体管理公司的所有邮箱。

如果有两个人回复 support@ 的邮件，请[给每个人单独设置邮箱权限](/blog/shared-inbox-chatgpt-claude)。

## 常见问题

**怎样把多个 Gmail 账户连接到 Claude？**
在 Claude 中打开 **Customize**，再打开 **Gmail**，选择 **Add another account**（添加另一个账户），用下一个 Google 账户登录。Anthropic 把它列为面向个人 Free、Pro 和 Max 方案的测试版功能。

**Claude 能同时使用多个邮箱账户吗？**
能。Claude 自带的 Gmail 连接器可以添加多个 Google 账户。对于其他服务商，或多家服务商混用，把每个邮箱连接到 MCPEmails，在 Claude 中添加一个自定义连接器，Claude 就能看到所有邮箱，并在每次调用时指明所用的邮箱。

**ChatGPT 能使用多个邮箱账户吗？**
它自己的 Gmail 插件现在可以添加多个 Google 账户。对于不在 Google 上的邮箱，例如放在 IONOS、Zoho 或 cPanel 主机上的公司地址，把 MCPEmails 作为 Any Mailbox 插件安装，所有已连接的邮箱就都能使用。

**每个邮箱都需要单独的连接器吗？**
不需要。一个连接器 URL 就能覆盖你 MCPEmails 工作区中的所有邮箱，同一个 URL 也适用于 Claude、ChatGPT 和其他 MCP 客户端。

**回复会从正确的地址发出吗？**
会。每个邮箱都通过自己的服务商或邮件服务器发信，使用自己的显示名称和签名。要在 IMAP 邮箱上用另一个地址发信，请在控制台中该邮箱的设置里添加这个地址，并用发送到该地址的验证码完成验证。Outlook 从已连接的地址发信，未验证的 From 地址会被拒绝。

**所有这些账户的邮件会被存储吗？**
助手读取的邮件不会：它在每次请求时从你的服务商实时获取，用完即丢弃。每个邮箱加密后的凭据会保留，以及你开启的功能所需的内容，例如定时邮件。参见[安全](/security)。

## 下一步

[免费开始](/signup)，先连接你最繁忙的邮箱，把 MCPEmails 连接器添加到 Claude 或 ChatGPT，然后问问今天有哪些邮件需要回复。当你想要一个答案而不是好几个时，再添加其他邮箱。`,
};

export default translation;
