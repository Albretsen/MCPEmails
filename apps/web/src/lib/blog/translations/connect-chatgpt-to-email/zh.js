const translation = {
  title: '将 ChatGPT 连接到你的邮箱：Yahoo、iCloud、Outlook 与 IMAP',
  description:
    '用 Any Mailbox 把自有域名邮箱、Yahoo 或 iCloud 接入 ChatGPT，选择权限并测试 IMAP 访问。了解何时可以直接使用工作区的 Gmail 或 Outlook 连接器，以及如何设置自定义 MCP 连接和登录 Codex。',
  coverAlt:
    '使用 MCPEmails 将 ChatGPT 和 OpenAI Codex 连接到 Gmail、Outlook、iCloud、Fastmail 与 IMAP 邮箱',
  content: `如果是你自有域名上的邮箱，请使用 [ChatGPT IMAP 连接器](/connect/imap/chatgpt)。把收件箱添加到 MCPEmails，然后在 ChatGPT 中选择 **Any Mailbox**。如果是 Gmail 或 Outlook，请先确认你的工作区是否已经提供你需要的访问方式。

这里涉及两个 OpenAI 平台，它们的设置方式不同。ChatGPT 在浏览器里走 OAuth 流程，所以没有 API 密钥需要粘贴。OpenAI Codex 运行在终端里，运行一条命令后同样在浏览器里登录。端点相同，工具相同。

**跳转到：** [ChatGPT 设置](#第-2-步在-chatgpt-中添加连接器) · [OpenAI Codex](#终端里的-openai-codex) · [故障排查](#常见问题排查)

## 如何将工作邮箱连接到 ChatGPT

先查清雇主允许使用哪些应用。如果你已经能在 ChatGPT 中使用某个获批的邮件应用，请先用一封测试邮件试试。对于像 orders@example.com 这样托管在 Gmail 或 Outlook 之外的地址，请[查明你的邮件服务商](/connect/custom-domain)，并在第 1 步连接接收邮件的邮箱。然后选择你的工作区允许的 [ChatGPT 连接方式](#第-2-步在-chatgpt-中添加连接器)。

第一次连接请只限一个工作收件箱。从 Outlook 或网页邮箱发一封主题独特的测试邮件，然后在新对话中试试下面这句。

> 只在 orders@example.com 中搜索“Order test 218”。显示发件人、日期和主题。邮件保持原位，不做任何更改。

如果 orders@ 会转发到你的个人地址，连接那个收件箱可能还会暴露无关的邮件。在[建立共享队列](/for/customer-support)之前，请向 IT 申请一个单独的邮箱。

## 你需要准备什么

- **ChatGPT，任何套餐均可。** Any Mailbox 可在所有 ChatGPT 套餐上安装，包括 Free、Go 和 Plus。在 Business 或 Enterprise 工作区中，可能需要管理员先允许。[自定义 MCP 服务器](https://help.openai.com/en/articles/12584461)有另外的要求。
- **一个免费的 MCPEmails 账户。** [在此创建](/signup)。免费方案可连接一个收件箱，无需信用卡。
- **一个邮箱。** Gmail、Outlook 或 Microsoft 365、iCloud、Fastmail、Yahoo、Zoho、Yandex，或任何支持 IMAP 与 SMTP 的邮箱。

如果你的 ChatGPT 工作区既不允许 Any Mailbox，也不允许自定义 MCP 服务器，同一个邮箱和同一个 URL 已经可以在 [Claude](/docs/claude)、[Cursor](/docs/cursor)、[VS Code](/docs/vscode) 以及其他[支持的客户端](/docs/clients)中使用。

## 第 1 步：把收件箱连接到 MCPEmails

在 MCPEmails 控制台中，打开 **邮箱**，再点 **连接邮箱**，然后选择你的服务商。

### Gmail 与 Google Workspace

Gmail 通过 IMAP 使用 Google 应用专用密码连接。开启两步验证，在 myaccount.google.com/apppasswords 创建应用专用密码，然后把这 16 个字母连同完整的 Gmail 地址一起填入；常规 Google 密码无法使用。Google Workspace 管理员可以为整个域名关闭应用专用密码，如果找不到该选项，请询问管理员。[Gmail 操作指南](/blog/connect-gmail-to-claude)列出了具体步骤。

### iCloud、Fastmail、Yahoo 与 Zoho

这些服务商要求应用专用密码，而不是你在网页上输入的登录密码。先在服务商处生成一个，在 MCPEmails 中选择对应服务商，然后粘贴进去。Fastmail 和 Zoho 的卡片上还有登录按钮：**使用 Fastmail 登录** 和 **使用 Zoho 登录**。[iCloud、Fastmail 与 IMAP 指南](/blog/connect-icloud-fastmail-imap-to-claude)给出了准确步骤。

### Outlook 与 Microsoft 365

Outlook 通过使用 Microsoft 登录连接，而不是应用专用密码：选择 **Outlook**，点击**使用 Microsoft 连接**并批准。个人 Outlook.com、Hotmail、Live 和 MSN 账户可以直接连接。工作或学校的 Microsoft 365 账户可能需要 IT 管理员先为整个组织一次性批准该应用；控制台会给你一个可以发给管理员的链接。详情见 [Outlook 与 Microsoft 365 指南](/blog/connect-outlook-microsoft-365-ai-agent-mcp)。

### 其他任意 IMAP 邮箱

选择 **IMAP / SMTP**，然后点击 **填写登录信息**。对照邮件主机的设置检查服务器名称和端口。按要求使用邮箱密码或应用专用密码。在 **高级设置** 下可以输入单独的用户名，或选择 **只收信**。参见[服务商对照表](/docs/providers)和[设置指南](/connect)。

如果你的方案允许，可以连接多个邮箱。ChatGPT 会通过 \`inbox_list\` 发现它们，所以你永远不需要把邮箱 id 粘进提示词里。

## 第 2 步：在 ChatGPT 中添加连接器

**最快的方式：插件目录。** 自 2026 年 11 月 16 日起，MCPEmails 以 **Any Mailbox** 的名称上架 ChatGPT 插件目录。在 ChatGPT 中打开 [Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e)，这个链接在手机上也能打开。在桌面应用里，打开侧边栏的 **Plugins**，搜索 Any Mailbox。如果显示 **Install plugin**（安装插件）就点击它，然后在出现提示时点击 **Connect**，再登录 MCPEmails。Any Mailbox 可以在所有 ChatGPT 套餐上安装，包括 Free、Go 和 Plus。在 Business 或 Enterprise 工作区中，可能需要管理员先允许。如果你的工作区不允许，请按以下步骤添加自定义 MCP 服务器。

1. 在 chatgpt.com 上打开 **Plugins**，点击加号按钮，然后选择 **Add custom MCP server**。在 Business 工作区中，这一步由管理员或所有者完成。
2. 命名为 MCPEmails。
3. 在 **Connection** 下粘贴这个 URL：

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. 选择 **OAuth**，勾选 **I understand and want to continue**，然后点击 **Create as a plugin**。
5. 使用 MCPEmails 登录并批准。
6. 安装刚创建的插件，新建一个对话，输入 **@** 并选择 MCPEmails。这个选择只对当前这条消息有效，所以后续问题需要用到邮件时，请再次 @ MCPEmails。

请选择 OAuth，不要选"无需认证"。本服务器会拒绝匿名调用，因此一个在创建时未配置认证的连接器，设置阶段看起来一切正常，却会在第一次工具调用时失败，这种先后顺序最容易让人困惑。使用 OAuth 时，ChatGPT 会自行注册并完成带 PKCE 的授权码流程：不需要创建 client id，任何地方都不需要客户端密钥。OpenAI 会不时调整这些菜单，因此请查看 [ChatGPT 设置页](/docs/chatgpt)获取当前路径。

## 第 3 步：只授予你需要的权限

同意授权页面来自我们，而不是 OpenAI。对于 ChatGPT，它默认打开在**完全访问**，因为 ChatGPT 之后不会回来请求更多权限。如果你想要更窄的权限，请在点击**允许访问**之前选择：**只读**已经足以做分拣、摘要和查找，并把所有不可撤销的操作都排除在外。**自定义权限**会列出全部九项权限（读取、搜索、发送、文件夹、删除、草稿、联系人、定时和自动化）。该页面默认还允许访问工作区中的每个收件箱，包括你以后连接的收件箱；你可以在那里选择特定收件箱来加以限制。

授权给得太少是可以补救的。当某个工具需要 ChatGPT 连接所缺少的权限时，工具结果会说明缺少哪一项，并请 ChatGPT 重新连接。工作区所有者或管理员还可以在控制台中把收件箱设为 **发送前审批**，从而要求[人工审批](/blog/approve-ai-agent-email-sends)，它会把每一次发送、回复、转发、草稿发送和定时发送都扣住，直到已登录的人批准。

## 第 4 步：给 ChatGPT 一个安全的首个任务

从只读开始：

> 总结我最新的三封未读邮件，并标出今天需要回复的内容。不要发送、移动或删除任何东西。

ChatGPT 会先找到收件箱，然后只读取它需要的邮件。这一步跑通后，可以再试试：

- "找到上个月来自 Stripe 的账单，并告诉我金额。"
- "给 Alex 最新的那封邮件写一份回复，但只存为草稿。"
- "列出本周可以归档的新闻订阅邮件，等我确认后再处理。"

如果要做可复用的例行流程，可以从[收件箱分拣手册](/blog/ai-agent-triage-summarize-inbox)或[工作流提示词合集](/blog/ai-agent-email-workflows-and-prompts)开始。

## 连接完成后 ChatGPT 能做什么

按顺序尝试下面这些任务。每一项都需要相应的权限。

- **只读**。问一问连接了哪些收件箱，然后在某个地址中按发件人和主题搜索。让它读取受支持附件中的文字。
- **标准**。把回复存为草稿，并在邮件应用中查看。发送还需要 SMTP。
- **完全访问或自定义权限**。把邮件移到现有文件夹，或定时发送回复。在依赖自动投递之前，先检查收件箱的发送规则。

有一个限制需要提前考虑：在聊天里，ChatGPT 只在你要求时才去查看新邮件，而不是邮件一到就知道。连接器里没有任何东西会自行唤醒 ChatGPT。（你自己的代码可以被唤醒：Pro 和 Business 工作区可以在 API 密钥页面添加一个 webhook，新邮件到达时它会向你的 URL 发送 POST。）

## 终端里的 OpenAI Codex

Codex 与网页版 ChatGPT 是不同的平台，用一条命令来设置。现在终端也通过浏览器登录，所以不需要创建密钥：

1. 运行 \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`。Codex 检测到服务器支持 OAuth，就会打开浏览器。
2. 登录 MCPEmails，在授权页面上选择给 Codex 多大的访问权限，然后点击 **允许访问**。
3. 如果浏览器没有打开，运行 \`codex mcp login mcpemails\`。

在没有浏览器的机器上，仍然通过 Bearer 请求头传入密钥。在控制台中打开 **API 密钥** 并创建一个密钥，只勾选这个智能体确实需要的权限。把密钥放进环境变量，再用 \`--bearer-token-env-var\` 把变量名传给 \`codex mcp add\`。Codex 会把密钥放进 \`Authorization: Bearer\` 请求头。密钥连接与 OAuth 连接访问的是同一个端点，看到的也是同一份工具清单。唯一的区别在于令牌从哪里来。如果想先验证端点，[原始 HTTP 指南](/docs/curl)提供了一行 \`tools/list\` 调用，而 [OAuth 与 API 密钥的对比](/blog/oauth-vs-api-keys-ai-email-access)解释了两条路径各自适用的场景。

请把访问权限收紧。对编码智能体来说，只读通常是正确的选择：一个能总结支持工单的智能体很有用，一个能在无人看管时发邮件的智能体则属于完全不同的风险等级。

## 常见问题排查

- **没有添加自定义 MCP 服务器的选项。** 自定义 MCP 服务器需要在浏览器中的 chatgpt.com 上添加，移动端应用不行。OpenAI 只向 Business、Enterprise 和 Edu 工作区提供，在 Business 工作区中由管理员或所有者创建。其他套餐请使用 Any Mailbox。
- **连接器在第一次工具调用时失败。** 它多半是在未配置认证的情况下创建的。删除它，用 OAuth 重新创建。
- **连接器已创建，但 ChatGPT 回答时没有读取你的邮件。** 输入 **@**，选择 **Any Mailbox**，或你给自定义服务器起的名字。
- **服务商拒绝你的密码。** 检查登录名，以及你的服务商是否要求应用专用密码。部分服务商只有在开启双重验证后才会签发。
- **自定义 IMAP 连接超时。** 确认主机、端口和 TLS 模式。993 端口通常使用隐式 TLS，143 端口通常使用 STARTTLS。
- **ChatGPT 连上了却看不到邮件。** 检查该收件箱在控制台中是否处于启用状态，确认连接拥有 \`read:email\` 权限，并让 ChatGPT 先调用 \`inbox_list\`。

## 常见问题

**ChatGPT 能读取并发送我的邮件吗？**  
通过 Any Mailbox 插件或自定义 MCP 服务器可以：读取、搜索、发送、回复、转发、整理和定时发送，全部受限于你在设置时批准的权限范围。

**用 ChatGPT 需要 API 密钥吗？**
不需要。选择 OAuth，ChatGPT 会自行注册并完成流程。API 密钥面向脚本和没有浏览器的机器。

**Codex 的设置方式相同吗？**
不同。Codex 在终端里设置：运行 \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`，Codex 会打开浏览器完成同样的登录。\`Authorization: Bearer\` 请求头里的受限 API 密钥面向没有浏览器的机器。端点相同，工具相同。

**我的邮件会存在你们的服务器上吗？**  
MCPEmails 在收到请求时从你的服务商获取邮件。它会加密邮箱凭据，并可能保留待审批和定时发送等功能所需的内容。ChatGPT 按你工作区的数据设置接收工具结果。

**价格是多少？**
免费方案包含一个已连接收件箱，限额见[价格页](/pricing)。付费方案增加收件箱。

## 下一步

[免费开始](/signup)，添加邮箱，在 ChatGPT 中打开 Any Mailbox。问一问它能访问哪些收件箱。参见 [ChatGPT 设置指南](/docs/chatgpt)或[工具参考](/docs)。`,
};

export default translation;
