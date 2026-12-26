const translation = {
  title: '将自有域名的工作邮箱连接到 ChatGPT',
  description:
    '用 Any Mailbox 将自有域名的工作邮箱连接到 ChatGPT：先确认邮箱服务商，填入 IMAP 和 SMTP 设置，再把访问范围限制在这一个邮箱，并用一封测试邮件验证。所有 ChatGPT 套餐都能安装，1 个邮箱免费。',
  coverAlt:
    '使用 MCPEmails 将 ChatGPT 和 OpenAI Codex 连接到 Gmail、Outlook、iCloud、Fastmail 与 IMAP 邮箱',
  content: `要将自有域名的工作邮箱连接到 ChatGPT，先用邮箱服务商提供的 IMAP 和 SMTP 设置把邮箱添加到 MCPEmails，再打开 [ChatGPT 中的 Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e)，选择 **Connect** 并登录。Any Mailbox 是 MCPEmails 在 ChatGPT 插件目录中的插件，所有 ChatGPT 套餐都能安装。ChatGPT 自带的 Gmail 和 Outlook 插件访问的是 Google 和 Microsoft 托管的邮箱，所以放在主机商或自有服务器上的地址需要走这条路。

这篇指南针对的是 orders@example.com 这类地址。如果是个人的 Outlook.com、Hotmail、Yahoo、iCloud 或 Gmail 地址，请看 [ChatGPT 设置页面](/docs/chatgpt)，那里有每种邮箱的指南链接。

**跳转到：** [确认邮箱服务商](#第-1-步确认邮箱托管在哪里) · [连接邮箱](#第-2-步将邮箱连接到-mcpemails) · [添加到 ChatGPT](#第-3-步在-chatgpt-中打开-any-mailbox) · [常见问题排查](#常见问题排查)

## 如何将工作邮箱连接到 ChatGPT

先确认公司允许使用哪些应用。如果你已经可以在 ChatGPT 中使用某个获批的邮件应用，先用一封测试邮件试一试。对于 orders@example.com 这类不在 Gmail 或 Outlook 上的地址，请先[确认邮箱服务商](/connect/custom-domain)，并在第 2 步连接实际收信的邮箱。然后选择工作区允许的 [ChatGPT 连接方式](#第-3-步在-chatgpt-中打开-any-mailbox)。

第一次连接只限一个工作邮箱。如果 orders@ 会转发到你的个人地址，连接那个邮箱可能会连带暴露无关的邮件。在[设置共享队列](/for/customer-support)之前，请向 IT 申请一个单独的邮箱。

## 你需要准备什么

- **ChatGPT，任意套餐。** 所有 ChatGPT 套餐都能安装 Any Mailbox，包括 Free、Go 和 Plus。在 Business 或 Enterprise 工作区中，可能需要管理员先允许使用。
- **免费的 MCPEmails 账户。** [在这里创建](/signup)。免费版可以连接一个邮箱，不需要银行卡。
- **邮箱的登录信息。** 完整的邮箱地址、密码或应用专用密码，以及邮箱服务商提供的 IMAP 和 SMTP 服务器名称。

## 第 1 步：确认邮箱托管在哪里

邮箱地址里的域名并不能说明邮箱放在哪里。大多数公司地址属于下面三种情况：

- **Google Workspace。** 这类邮箱就是 Gmail 邮箱，如果工作区允许，ChatGPT 自带的 Gmail 插件可能就够用了。要通过 Any Mailbox 使用，请用 Google 应用专用密码连接。参见 [Google Workspace 设置](/connect/google-workspace)。
- **Microsoft 365。** OpenAI 介绍自己的 Outlook 插件时说的是工作和学校账户，并且需要管理员批准。通过 Any Mailbox 使用时，选择 **Outlook**，然后点击**使用 Microsoft 连接**。Microsoft 365 工作或学校账户可能需要 IT 管理员为整个组织批准一次这个应用；控制台会给你一个可以发给管理员的链接。参见 [Microsoft 365 设置](/connect/office365)。
- **主机商或自有服务器。** 放在 IONOS、STRATO、cPanel 主机或公司自建邮件服务器上的邮箱是 IMAP 邮箱。ChatGPT 没有针对它的自带插件。本指南的其余部分讲的就是这种情况。

如果不确定是哪一种，把地址输入 [IMAP 和 SMTP 设置查询工具](/tools/email-settings-lookup)。它会读取域名的 MX 记录，显示邮箱由哪家服务商运行，以及服务器名称和端口。

## 第 2 步：将邮箱连接到 MCPEmails

在 MCPEmails 控制台中打开**邮箱**，然后点击**连接邮箱**。选择 **IMAP / SMTP**，再选择**输入凭据**。对照邮箱服务商的设置核对服务器名称和端口。按要求使用邮箱密码或应用专用密码。在**高级设置**中可以填写单独的用户名，或选择只接收。

[ChatGPT IMAP 连接器页面](/connect/imap/chatgpt)逐项说明了每个字段，[IONOS](/connect/ionos/chatgpt) 和 [STRATO](/connect/strato/chatgpt) 也有列出各自服务器名称的页面。其他服务商都在[设置指南](/connect)和[服务商对照表](/docs/providers)中。

如果套餐允许，可以连接多个邮箱。ChatGPT 通过 \`inbox_list\` 找到它们，所以你不需要在提示词里粘贴邮箱 ID。

## 第 3 步：在 ChatGPT 中打开 Any Mailbox

[**在 ChatGPT 中打开 Any Mailbox**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e)，然后选择 **Connect**（如果看到 **Install plugin**，请先选择它）。如果还没有登录，ChatGPT 会让你先登录，然后回到同一页面。这个链接在手机上也能用。在桌面应用中，打开侧边栏的 **Plugins**，搜索 Any Mailbox。

在 Business 或 Enterprise 工作区中，可能需要管理员先允许使用 Any Mailbox。如果工作区不允许，管理员可以把 MCPEmails 添加为自定义 MCP 服务器。OpenAI 只在 chatgpt.com 上向 Business、Enterprise 和 Edu 工作区提供[自定义 MCP 服务器](https://help.openai.com/en/articles/12584461)：

1. 在 chatgpt.com 上打开 **Plugins**，点击加号按钮，然后选择 **Add custom MCP server**。
2. 将它命名为 MCPEmails，并在 **Connection** 下粘贴这个地址：

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. 选择 **OAuth**，勾选 **I understand and want to continue**，然后点击 **Create as a plugin**。
4. 用 MCPEmails 登录并批准。
5. 在对话中输入 **@** 并选择 MCPEmails。这次选择只对当前这条消息有效，后续问题需要用到邮件时，请再次 @ MCPEmails。

OpenAI 会不时调整这些菜单的位置，最新路径请看 [ChatGPT 设置页面](/docs/chatgpt)。

## 第 4 步：让 ChatGPT 只能访问工作邮箱

授权页面是我们的，不是 OpenAI 的。对 ChatGPT 来说，它默认选中**完全访问**，因为 ChatGPT 之后不会再回来申请更多权限。第一次连接时，请选择**只读**和**指定邮箱**，取消勾选工作地址以外的所有邮箱，然后点击**允许访问**。**只读**足够用来分拣、总结和查找邮件，也排除了所有不可恢复的操作。**自定义权限**会列出全部九项权限（读取、搜索、发送、文件夹、删除、草稿、联系人、定时发送和自动化）。

权限给少了可以补救。如果某个工具需要的权限不在 ChatGPT 的连接里，工具结果会说明缺少哪一项，并要求 ChatGPT 重新连接。邮箱所有者还可以在控制台中要求[人工审批](/blog/approve-ai-agent-email-sends)，这样每一次发送、回复、转发、草稿发送和定时发送都会等到有人放行。

## 第 5 步：用一封邮件验证

从 Outlook 或网页邮箱向工作地址发一封测试邮件，主题要独一无二，然后在新对话中试试这句话。

> 只在 orders@example.com 中搜索“订单测试 218”。显示发件人、日期和主题。邮件保持原样，不要做任何更改。

如果 ChatGPT 没有查看你的邮件就作答，请输入 **@** 并选择 Any Mailbox。搜索成功后，可以再试试：

- “找到上个月 Stripe 发来的账单，告诉我金额。”
- “给 Alex 最新的一封邮件起草回复，但只保存为草稿。”
- “列出本周可以归档的订阅邮件，等我确认后再操作。”

想做成可重复的流程，可以从[邮箱分拣手册](/blog/ai-agent-triage-summarize-inbox)或[工作流提示词合集](/blog/ai-agent-email-workflows-and-prompts)开始。

## 连接完成后 ChatGPT 能做什么

按顺序试试下面这些任务。每一项都需要对应的权限。

- **只读**。问它连接了哪些邮箱，然后在某个地址中按发件人和主题搜索。让它读出受支持附件中的文字。
- **标准**。把回复保存为草稿，再到你的邮件客户端里检查。发送还需要 SMTP。
- **完全访问或自定义权限**。把邮件移到已有的文件夹，或定时发送回复。在依赖自动发送之前，请先检查邮箱的审批设置。

有一个限制需要提前考虑：在对话中，ChatGPT 是在你要求时才检查新邮件，而不是邮件一到就检查。连接器里没有任何东西会主动唤醒 ChatGPT。（你自己的代码可以被唤醒：Pro 和 Business 工作区可以在 API 密钥页面添加 Webhook，新邮件到达时会向你的地址发送 POST 请求。）

## 常见问题排查

- **ChatGPT 没有查看邮件就作答。** 输入 **@** 并选择 **Any Mailbox**，或你为自定义服务器起的名称。
- **工作区里无法安装 Any Mailbox。** 在 Business 或 Enterprise 工作区中，成员能用哪些插件由管理员决定。请让管理员允许使用它。
- **没有添加自定义 MCP 服务器的选项。** 自定义 MCP 服务器要在浏览器中的 chatgpt.com 上添加，手机应用不行，而且 OpenAI 只向 Business、Enterprise 和 Edu 工作区提供。在 Business 工作区中，只有管理员或所有者可以创建。
- **邮箱服务商拒绝了你的密码。** 检查登录名，并确认服务商是否要求使用应用专用密码。有些服务商只有在开启两步验证后才会发放。
- **自定义 IMAP 连接超时。** 确认主机、端口和 TLS 模式。993 端口通常使用隐式 TLS，143 端口通常使用 STARTTLS。
- **ChatGPT 已连接，但看不到邮件。** 检查邮箱在控制台中是否正常，确认连接拥有 \`read:email\` 权限，并让 ChatGPT 先调用 \`inbox_list\`。
- **ChatGPT 能读邮件，但无法发送。** 检查这个邮箱是否已连接 SMTP，以及连接是否有发送权限。如果邮箱要求审批，请到控制台的“审批”页查看待审批的邮件。

## 常见问题

**我可以把企业邮箱连接到 ChatGPT 吗？**
可以。把邮箱连接到 MCPEmails，在 ChatGPT 中打开 Any Mailbox 并登录。自有域名下的地址都适用，无论邮箱放在主机商、Google Workspace 还是 Microsoft 365。

**ChatGPT 支持 IMAP 邮箱吗？**
它本身不支持。ChatGPT 自带的邮件插件只针对 Gmail、Outlook 和 iCloud Mail。Any Mailbox 可以连接任何支持 IMAP 和 SMTP 的邮箱。

**用 ChatGPT 需要 API 密钥吗？**
不需要。Any Mailbox 用 OAuth 登录，自定义 MCP 服务器选择 OAuth 时也一样。API 密钥是给脚本和无法在浏览器中登录的客户端用的。OpenAI Codex 有单独的[设置页面](/docs/codex)。

**我的邮件会存在你们的服务器上吗？**
MCPEmails 在收到请求时从你的邮箱服务商获取邮件。它会加密邮箱凭据，并可能保留待审批邮件、定时发送等功能所需的内容。ChatGPT 按照你工作区的数据设置接收工具结果。

**价格是多少？**
免费版可以连接一个邮箱。付费套餐可以连接更多邮箱，详见[价格页面](/pricing)。

## 下一步

[免费开始](/signup)，添加邮箱，然后在 ChatGPT 中打开 Any Mailbox。问问它能访问哪些邮箱。其他邮箱请看 [ChatGPT 设置指南](/docs/chatgpt)或[工具参考](/docs)。`,
};

export default translation;
