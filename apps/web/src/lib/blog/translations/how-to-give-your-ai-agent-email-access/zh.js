const translation = {
  title: '如何让 AI 智能体访问邮箱（2026 完整指南）',
  description:
    '让 AI 智能体访问邮箱的完整指南：把邮箱连接到一台 MCP 服务器，再把智能体指向它，就能读取和发送 Gmail、Outlook、iCloud、Fastmail 或 IMAP 邮箱里的邮件。原理、工具、各服务商的连接方式和安全机制都讲到了。',
  coverAlt: '如何通过 MCP 让你的 AI 智能体访问邮箱——MCPEmails',
  content: `要让 AI 智能体访问邮箱，你需要把邮箱连接到一台 MCP 服务器，再把智能体指向一个端点 URL。智能体随后就能拿到一小组工具，用来读取、搜索和发送邮件。难点其实不在智能体本身——而在于如何做到这一点，又不让你的密码泄露到提示词、日志或向量库里。这"最后一公里"正是本指南要讲的内容。

如果你只想走最快的路径：在仪表盘里连接一个邮箱，把 MCP 端点粘贴到 [claude.ai](https://claude.ai)、Claude Desktop、Cursor 或你自己的智能体里，然后先调用一次 \`inbox_list\`。本文余下部分会解释背后实际发生了什么、为什么安全模型至关重要，以及如何接入每一个受支持的服务商。

## "通过 MCP 收发邮件"到底意味着什么

[Model Context Protocol](https://modelcontextprotocol.io) 是一种通过 HTTP 向语言模型暴露工具的标准方式。一台 MCP 邮件服务器不会把你的邮箱当作原始 IMAP 暴露出来，而是呈现为智能体可以调用的几个带类型的动词：列出邮件、读取某封、搜索、发送、回复。智能体围绕这些动词进行推理。它从不接触底层的邮箱协议，也从不看到你的凭据。

这正是 [MCPEmails](/) 的核心理念。一个端点，一组工具，适配任何兼容 MCP 的客户端。如果你想从头理解整个架构，配套文章 [什么是 MCP 邮件服务器](/blog/what-is-an-mcp-email-server) 用通俗的语言做了讲解。

## 为什么"最后一公里"这么难

把模型接到邮箱看上去稀松平常，真正动手做时才会发现没那么简单。有三件事会让你头疼：

1. **每个服务商的鉴权方式都不一样。** Outlook 和 Microsoft 365 需要通过 Microsoft 身份认证走 OAuth。Gmail 需要 Google 应用密码，而 Google 只有在开启两步验证后才允许你创建。iCloud 需要专用应用密码，Fastmail 则可以用自己的登录或应用密码。每一种都有自己的 token 刷新周期，也有各自的失败模式。
2. **凭据是高危品。** 一个躺在聊天记录或日志行里的邮箱密码，就是一次随时会引爆的数据泄露。你不能让模型持有这个密钥。
3. **邮件的结构对智能体很不友好。** MIME、线程头、HTML 与纯文本之争、附件、其实是标签的文件夹。模型需要的是干净的响应，而不是 RFC 5322。

那种最朴素的 DIY 做法——丢给模型一个 IMAP 库再加上你的密码——这三关一关都过不了。GitHub 上大多数"Gmail MCP 服务器"仓库恰恰就止步于此。

## MCPEmails 是如何解决的

四个设计决策挑起了大梁。它们正是我敢用它来管自己邮箱的原因。

### 邮件实时拉取，从不存储

每一次工具调用都会实时打到你的服务商：Gmail、iCloud、Fastmail 等走 IMAP/SMTP，Outlook 走 Microsoft Graph。邮件正文、主题和附件交给智能体后即刻丢弃。你的智能体读取的邮件不会被缓存、建索引或落库存档。每个邮箱保留的是加密凭据，以及你开启的功能所需的内容，例如定时邮件或等待你批准的发送。如果你想看为什么这一点很重要的详细版本，请读 [为什么"邮件从不存储"很重要](/blog/why-email-never-stored-matters)。

### 凭据以 AES-256-GCM 静态加密

每个邮箱的应用密码或 OAuth token 在写入数据库之前都会先加密。只有在请求需要时，它才会在我们的服务器上解密，而且从不发送给你的智能体。加密密钥作为服务器密钥保存，与数据库相互独立。所以即便数据库泄露，攻击者拿到的也只是密文，而不是你的邮箱。

### 发送走你自己的服务商

当智能体发送或回复时，邮件是通过你的 Gmail、你的 Microsoft 365 或你的 SMTP 服务器发出去的。MCPEmails 从不用自己的域名做中转。你的送达率和域名信誉完全归你所有——不必再玩共享 IP 那种"进不进垃圾箱看运气"的轮盘赌。

### 它就是基于 HTTP 的标准 MCP

服务器按照 MCP 2025-06-18 规范说 Streamable HTTP。无需安装 SDK，无需自定义客户端。任何会说 MCP 的东西都能直接接入。

## 你的智能体能拿到哪些工具

一小组整合后的、基于动作（action）的工具覆盖了全部能力面：读取、撰写、整理，另有若干用于文件夹、定时和联系人的工具。智能体总是先调用 \`inbox_list\` 来发现连接了哪些账户、并取得每个邮箱的 ID——它从不把 UUID 写死在代码里。

- \`inbox_list\`：发现已连接的账户及其能力
- \`email_read\`（动作 \`list\`）：分页、按最新优先、按邮箱列出
- \`email_read\`（动作 \`read\`）：解析后的纯文本，可选经过净化的 HTML，可选附件
- \`email_read\`（动作 \`search\`）：结构化字段（发件人、主题、日期、未读状态），并转换为各服务商自己的搜索方式
- \`email_compose\`（动作 \`send\`）：撰写邮件，支持 CC/BCC、HTML 以及总计不超过 15 MB 的附件
- \`email_compose\`（动作 \`reply\`）：同上，并且会替你设置好线程头（In-Reply-To、References）
- \`email_organize\`：移动、复制、标记或归档（每次调用一个动作）

有一件事值得开门见山说清楚：这些工具本身是**请求与响应**式的。服务器只在你的智能体发问时作答，对新邮件做出反应最简单的方式就是按计划轮询，例如带 \`unread: true\` 的 \`email_read\`（动作 \`list\`）。如果你想要推送，Pro 和 Business 工作区可以在仪表盘的 **API 密钥** 页面添加一个 webhook：新邮件到达时 MCPEmails 会向你的 URL 发送一个带签名的 POST，附上消息 ID，你的智能体再用 \`email_read\` 打开它们。[自动回复器搭建指南](/blog/build-email-auto-responder-mcp-agent) 展示了这两种模式。

一次早间整理流程读起来是这样的：

\`\`\`json
{
  "step1": "inbox_list                  → finds your work Gmail",
  "step2": "email_read (action list)    → last 24h, unread: true",
  "step3": "email_read (action read)    → full body for anything urgent",
  "step4": "email_compose (action reply) → draft, or just summarize and wait"
}
\`\`\`

没有任何密码在网络上传输过。智能体持有的是能力，而非凭据。想要更多点子，可以看 [AI 智能体拥有邮箱权限后能做的 7 件事](/blog/7-things-ai-agent-can-do-with-inbox-access) 以及更深入的 [整理与摘要收件箱实战](/blog/ai-agent-triage-summarize-inbox)。

## 受支持的服务商及各自的连接方式

你只需在 **控制台 → 收件箱 → 连接收件箱** 里把邮箱连接一次。具体如何鉴权取决于服务商。

### OAuth 服务商（登录即可，无需密码）

- **Outlook / Microsoft 365**：通过使用 Microsoft 登录走 OAuth 2.0，经由 Microsoft Graph 而不是 IMAP。个人 Outlook.com、Hotmail、Live 和 MSN 账户可以直接连接。工作或学校的 Microsoft 365 账户可能需要 IT 管理员先为整个组织一次性批准该应用；控制台会给你一个可以发给管理员的链接。配置细节见 [将 Outlook 和 Microsoft 365 连接到 AI 智能体](/blog/connect-outlook-microsoft-365-ai-agent-mcp)。

### 应用密码服务商

Gmail、iCloud、Fastmail、Yahoo、Zoho、Yandex 以及任何通用 IMAP 邮箱，都用专用应用密码来连接。你在服务商的安全设置里生成密码，再粘贴到 MCPEmails 中。Gmail 应用密码在你的 Google 账号里创建，Google 要求先开启两步验证才能创建。iCloud 密码来自 account.apple.com；Fastmail 同样可以用应用密码（在 Fastmail 设置里创建一个），也可以完全不用密码，直接**使用 Fastmail 登录**，Zoho 也支持**使用 Zoho 登录**。它们都跑在同一套 IMAP/SMTP 传输之上，共享一套完全相同的功能集。完整教程见 [将 iCloud、Fastmail 或任意 IMAP 邮箱连接到 Claude](/blog/connect-icloud-fastmail-imap-to-claude)。

## 连接你的 AI 客户端

同一个端点、同一组工具，根据你的客户端是否会说 OAuth，有两种接入方式。

### 支持 OAuth 的客户端（无需 API key）

claude.ai、Claude Desktop、Cursor 等同类客户端，通过 OAuth 2.0 授权码 + PKCE 以及 RFC 7591 动态客户端注册来连接。在 claude.ai 里依次是 **Customize → Connectors → + Add → Add custom connector**，粘贴 MCP 端点 URL，点击 **Continue**，然后点击 **Add**，登录你的 MCPEmails 账户，然后授权。Token 携带的正是你在同意页上选择的访问级别：**只读**、**标准**（增加发送和草稿）、**完全访问**（增加定时发送、文件夹和删除），或逐项开关权限的**自定义**组合。分步教程请看[为 Claude 设置你的收件箱](/blog/connect-claude-to-email)和[把你的邮箱添加到 ChatGPT](/blog/connect-chatgpt-to-email)。

### 不支持 OAuth 的客户端（API key）

Cline、JetBrains、自定义脚本以及裸 cURL 使用带 scope 的 API key。在 **控制台 → API 密钥** 里创建一个，挑选它的 scope，然后复制（它只会显示一次）。以 \`Authorization: Bearer YOUR_API_KEY\` 的形式传入。这些客户端的完整配置见 [在 Cursor、Cline 和 VS Code 中为 AI 智能体接入邮件](/blog/email-for-ai-agents-cursor-cline-vscode)，两种方式之间的取舍则在 [AI 邮件访问：OAuth 与 API key 之争](/blog/oauth-vs-api-keys-ai-email-access) 中有详述。

无论哪种方式，你都可以在仪表盘里一键吊销任意连接。请从 [文档](/docs) 里取得准确的端点 URL——直接从那里复制，别手动敲。

## 这样安全吗？以及速率限制

安全，而 [让 AI 智能体访问邮箱安全吗](/blog/is-it-safe-to-give-ai-agent-email-access) 这篇文章把完整的论证讲透了。模型持有的是受限的能力，而不是你的密码；凭据经过加密；读取的邮件不会被存储；发送始终留在你自己的服务商；访问权一键即可吊销。

关于速率限制，每个工作区都有一个随套餐递增的每分钟上限（见[定价](/pricing)），每个 API 密钥会得到按该套餐确定大小的每分钟、每小时和每天窗口，所以单个密钥就能用满整个上限，多个密钥则共享它。当你触及上限时，服务器会返回一个可重试的错误，并附带一个以秒为单位的 \`retry_after\` 值。请遵守它。另外，绝不要盲目地自动重试 \`email_compose\` 的发送，那样你会发出重复邮件：用 action \`send_status\` 调用 \`email_read\` 可以查到它是否已发出。

## 价格

套餐按连接的收件箱数量定价。API key 在所有档位都不限量，各档之间还在突发速率、分析历史长度、团队功能和技术支持上有差别。

- **免费版。** 永久免费，无需信用卡。一个已连接收件箱，用量分析，帮助中心和邮件支持。
- **Personal。** 为一个人提供更多收件箱、更高的突发速率、更长的分析历史、优先邮件支持。
- **Pro。** 面向一个人经营业务：再多一些收件箱、更高一级的突发速率、长达数年的分析历史，以及新邮件 webhook。
- **Business。** 包含 Pro 的全部内容，面向团队，成员不另外收费：每个人自己的邮箱保持私密，共享邮箱在全公司范围内共用，包含一组邮箱，超出部分按邮箱计价，支持角色，由管理员审批被暂停的发送，提供可导出 CSV 的审计日志，每个客户或业务一个独立工作区。

当前价格和收件箱数量见 [价格页面](/pricing)。

## 开始上手

连接一个邮箱，把端点粘贴进你的智能体，然后调用 \`inbox_list\`。整个上手过程就这么多。[免费开始](/signup) 或浏览一下 [快速上手](/docs#quickstart)——几分钟内你就能让一个智能体读取真实的邮件了。`,
};

export default translation;
