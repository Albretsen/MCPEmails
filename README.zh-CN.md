# MCPEmails：支持 QQ邮箱、163邮箱和 Outlook 的邮件 MCP 服务器

[English](README.md) | 简体中文

**MCPEmails 是托管的远程邮件 MCP 服务器，代码开源。** QQ邮箱、网易163邮箱用授权码连接，腾讯企业邮箱用邮箱密码或客户端专用密码，Outlook 用 Microsoft 登录，Gmail 和其他邮箱走 IMAP。邮箱只需要连接一次，Kimi、WorkBuddy、豆包工作、DeepSeek Harness、千问办公、TRAE、Cursor、Claude、ChatGPT 等支持 MCP 的 AI 助手就能通过同一个 MCP 服务器地址读取、搜索、起草、发送和整理邮件。

```
https://mcpemails.com/api/mcp
```

- 远程 MCP 服务器，传输方式为 Streamable HTTP，不需要在本地安装
- 用 OAuth 2.1 登录（支持动态客户端注册和 PKCE），也可以用 API 密钥
- 邮件实时读取，不保存副本
- 同一个服务器地址下可以使用多个邮箱
- 开源（AGPL-3.0），可以[自托管](#自托管)

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![npm version](https://img.shields.io/npm/v/mcpemails)](https://www.npmjs.com/package/mcpemails)
[![MCP registry](https://img.shields.io/badge/MCP%20registry-com.mcpemails%2Femails-blue)](https://registry.modelcontextprotocol.io/v0/servers?search=mcpemails)

[中文官网](https://mcpemails.com/zh) · [文档](https://mcpemails.com/zh/docs) · [邮箱连接指南](https://mcpemails.com/zh/connect) · [价格](https://mcpemails.com/zh/pricing)

## 目录

- [三步开始](#三步开始)
- [支持的邮箱](#支持的邮箱qq邮箱163邮箱腾讯企业邮箱outlookimap)
- [把邮件 MCP 服务器添加到 AI 助手](#把邮件-mcp-服务器添加到-ai-助手)
- [助手能做什么](#助手能做什么)
- [安全与隐私](#安全与隐私)
- [自托管](#自托管)
- [许可证](#许可证)
- [链接](#链接)

## 三步开始

1. 在 [mcpemails.com](https://mcpemails.com/zh) 注册并连接邮箱。免费版可连接 1 个邮箱，不需要银行卡。
2. 把 `https://mcpemails.com/api/mcp` 添加到你的 AI 助手，各应用的步骤见[下文](#把邮件-mcp-服务器添加到-ai-助手)。
3. 在浏览器中登录 MCPEmails，选择这个助手的访问权限（只读、标准、完全访问或自定义）和它可以使用的邮箱，然后批准。

建议先完成第 1 步。有些应用的登录窗口有时间限制，账户和邮箱准备好之后，授权时点一次“允许访问”就可以。

## 支持的邮箱：QQ邮箱、163邮箱、腾讯企业邮箱、Outlook、IMAP

| 邮箱 | 连接方式 | 需要准备 |
| --- | --- | --- |
| [QQ邮箱](https://mcpemails.com/zh/connect/qq)（含 Foxmail 地址） | IMAP / SMTP | 在 QQ邮箱 设置中开启 POP3/IMAP/SMTP 服务，按页面提示完成验证，生成 16 位授权码。用授权码登录，不是 QQ 密码。 |
| [网易163邮箱](https://mcpemails.com/zh/connect/netease-163)、[网易126邮箱](https://mcpemails.com/zh/connect/netease-126) | IMAP / SMTP | 在邮箱设置的 POP3/SMTP/IMAP 中开启 IMAP/SMTP 服务，按页面提示完成验证，得到 16 位客户端授权码。163 和 126 的授权码各自独立。 |
| [腾讯企业邮箱](https://mcpemails.com/zh/connect/tencent-exmail) | IMAP / SMTP | 邮箱密码；开启了安全登录的邮箱，使用在网页版邮箱中生成的客户端专用密码。管理员需要先允许成员使用 IMAP/SMTP。 |
| [阿里邮箱](https://mcpemails.com/zh/connect/aliyun) | IMAP / SMTP | 开启 POP/IMAP 代收功能后使用邮箱密码；开启了三方客户端安全密码的账户，使用这个 16 位密码。企业版默认禁止三方客户端，需要先由管理员允许。 |
| [Outlook](https://mcpemails.com/zh/connect/outlook)、[Microsoft 365](https://mcpemails.com/zh/connect/office365) | 使用 Microsoft 登录（OAuth 2.0） | 不需要密码或授权码，在 Microsoft 的页面上登录并批准。工作或学校账户可能需要 IT 管理员先批准一次。 |
| [Gmail](https://mcpemails.com/zh/connect/gmail)、Google Workspace | IMAP / SMTP | 先开启两步验证，再创建 16 位 Google 应用专用密码。 |
| [新浪邮箱](https://mcpemails.com/zh/connect/sina) | IMAP / SMTP | 开启授权码和 POP/IMAP/SMTP 服务，使用 16 位客户端授权码。 |
| [Fastmail](https://mcpemails.com/zh/connect/fastmail)、[Zoho](https://mcpemails.com/zh/connect/zoho) | 使用 Fastmail 或 Zoho 登录，或 IMAP / SMTP | 在服务商的页面上登录并批准，或使用应用专用密码。Zoho 的套餐需要包含 IMAP。 |
| iCloud、Yahoo | IMAP / SMTP | iCloud 使用 App 专用密码，Yahoo 使用应用专用密码。 |
| [任意 IMAP 邮箱](https://mcpemails.com/zh/connect/imap) | IMAP / SMTP | 邮箱地址、IMAP 和 SMTP 服务器，以及邮箱密码或应用专用密码。常见服务商的服务器地址会自动填好。 |

### 授权码和应用专用密码

- 授权码和应用专用密码只显示一次，生成后请直接粘贴到 MCPEmails。
- 网易要求邮件客户端用 IMAP `ID` 命令表明身份，否则打开文件夹时会报 `Unsafe Login`。MCPEmails 已经处理了这一步。
- 每个服务商的逐步说明和常见问题见[邮箱连接指南](https://mcpemails.com/zh/connect)，各服务商支持的功能见[兼容性说明](https://mcpemails.com/zh/docs/providers)。

## 把邮件 MCP 服务器添加到 AI 助手

下面的菜单名称来自各应用的中文界面，应用更新后可能有变化。支持 OAuth 的应用不需要 API 密钥。

### Kimi

1. 打开[这个链接](https://www.kimi.com/?prefill_prompt=%E8%AF%B7%E5%B8%AE%E6%88%91%E5%88%9B%E5%BB%BA%E6%8F%92%E4%BB%B6%EF%BC%8C%E9%9C%80%E6%B1%82%E6%88%96%E6%9D%A5%E6%BA%90%E6%98%AF%EF%BC%9Ahttps%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp%EF%BC%88%E8%BF%9C%E7%A8%8B%20MCP%20%E6%9C%8D%E5%8A%A1%EF%BC%8CStreamable%20HTTP%EF%BC%8COAuth%20%E7%99%BB%E5%BD%95%EF%BC%8C%E4%B8%8D%E9%9C%80%E8%A6%81%20API%20Key%EF%BC%89%E3%80%82%E6%8F%92%E4%BB%B6%E5%90%8D%E7%A7%B0%E7%94%A8%20MCPEmails%EF%BC%8C%E5%B9%B6%E7%99%BB%E8%AE%B0%E5%88%B0%E6%88%91%E7%9A%84%E4%B8%AA%E4%BA%BA%E6%8F%92%E4%BB%B6%E3%80%82)，提示词会填进 Kimi（kimi.com）的输入框，不会自动发送。海外版用[这个链接](https://www.kimi.ai/?prefill_prompt=%E8%AF%B7%E5%B8%AE%E6%88%91%E5%88%9B%E5%BB%BA%E6%8F%92%E4%BB%B6%EF%BC%8C%E9%9C%80%E6%B1%82%E6%88%96%E6%9D%A5%E6%BA%90%E6%98%AF%EF%BC%9Ahttps%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp%EF%BC%88%E8%BF%9C%E7%A8%8B%20MCP%20%E6%9C%8D%E5%8A%A1%EF%BC%8CStreamable%20HTTP%EF%BC%8COAuth%20%E7%99%BB%E5%BD%95%EF%BC%8C%E4%B8%8D%E9%9C%80%E8%A6%81%20API%20Key%EF%BC%89%E3%80%82%E6%8F%92%E4%BB%B6%E5%90%8D%E7%A7%B0%E7%94%A8%20MCPEmails%EF%BC%8C%E5%B9%B6%E7%99%BB%E8%AE%B0%E5%88%B0%E6%88%91%E7%9A%84%E4%B8%AA%E4%BA%BA%E6%8F%92%E4%BB%B6%E3%80%82)（kimi.ai）。也可以自己复制这段提示词：

   ```
   请帮我创建插件，需求或来源是：https://mcpemails.com/api/mcp（远程 MCP 服务，Streamable HTTP，OAuth 登录，不需要 API Key）。插件名称用 MCPEmails，并登记到我的个人插件。
   ```

2. 在输入框右下角的模型菜单里选 K3.2 Flash（选 Instant 的话，Kimi 能写出插件却发布不了），然后发送提示词。
3. 点击 Kimi 回复末尾卡片上的“安装”。这个插件也列在[“插件”](https://www.kimi.com/plugins)的最后一个页签里：网页版是“自定义”，Kimi Work 是“个人”。
4. MCPEmails 的授权页面可能会自己打开，没有打开时点击“连接”。登录 MCPEmails，选好 Kimi 可以使用的邮箱（页面默认选中所有已连接的邮箱），然后批准。这个窗口 120 秒后会超时，所以请先注册好账户、连接好邮箱。

Kimi Code：把下面的配置写入 `~/.kimi-code/mcp.json`，然后运行 `/mcp-config login mcpemails`。

```json
{"mcpServers":{"mcpemails":{"url":"https://mcpemails.com/api/mcp"}}}
```

详细步骤：[mcpemails.com/zh/docs/kimi](https://mcpemails.com/zh/docs/kimi)

### WorkBuddy

新建一个任务，把下面这段话发给 WorkBuddy：

```
请帮我添加一个远程 MCP 连接器。名称：mcpemails。地址：https://mcpemails.com/api/mcp。类型：streamableHttp，用 OAuth 登录授权，不需要 API Key。请保留我已有的其他连接器配置，不要覆盖。完成后告诉我是否连接成功。
```

如果没有添加成功，可以手动添加。打开“专家·技能·连接器” → “连接器”，点击右上角的“自定义连接器”；有些版本的入口是“插件” → “MCP 服务器” → “配置 MCP”。粘贴下面的 JSON 并保存：

```json
{"mcpServers":{"mcpemails":{"type":"streamableHttp","url":"https://mcpemails.com/api/mcp"}}}
```

如果提示信任，点击“信任”。连接器显示“需要认证”时点击“连接”，在浏览器中登录 MCPEmails 并批准，然后新建对话。

WorkBuddy Code 命令行（原 CodeBuddy）：

```bash
codebuddy mcp add --scope user --transport http mcpemails https://mcpemails.com/api/mcp
```

我们没有在腾讯元宝中找到添加 MCP 服务器或连接邮箱的设置。

详细步骤：[mcpemails.com/zh/docs/workbuddy](https://mcpemails.com/zh/docs/workbuddy)

### 豆包工作

在豆包工作桌面客户端中：

1. 打开“插件·技能·伙伴”，点击“+ 添加”，选择“新建自定义连接器”。
2. “服务器名称”填 `mcpemails`，“传输类型”选 HTTP，“服务器 URL”填 `https://mcpemails.com/api/mcp`，“自定义 Headers”留空。
3. 点击“保存”，再点击“去授权”，在浏览器中登录 MCPEmails 并批准。

自定义连接器只能在本地电脑的运行环境中使用。豆包网页版和手机 App 不能添加自定义连接器。

详细步骤：[mcpemails.com/zh/docs/doubao](https://mcpemails.com/zh/docs/doubao)

### DeepSeek Harness

1. 打开“插件”，在“实验性插件”下开启“连接器”。
2. 点击连接器旁的 +，选择“添加 MCP 服务器”。
3. “名称”填 `mcpemails`（小写），地址填 `https://mcpemails.com/api/mcp`，“认证”选 OAuth。Harness 不会自动识别 OAuth，需要手动选择。
4. 点击“保存”，再点击“连接”，在浏览器中登录 MCPEmails 并批准。

DeepSeek 的对话网页和手机 App 没有连接器功能，不能添加 MCP 服务器。

详细步骤：[mcpemails.com/zh/docs/deepseek](https://mcpemails.com/zh/docs/deepseek)

### 千问办公

打开“扩展” → “连接器” → “+ 添加” → “粘贴 JSON 配置”，粘贴下面的内容后点击“导入”，然后在浏览器中登录 MCPEmails 并批准。

```json
{"mcpServers":{"mcpemails":{"type":"streamable-http","url":"https://mcpemails.com/api/mcp"}}}
```

请使用最新版的千问办公。刚开启的连接器在已经打开的对话里不会生效，请新建对话。千问网页版（chat.qwen.ai）和千问手机 App 不能添加自定义 MCP 服务器。

详细步骤：[mcpemails.com/zh/docs/qwenwork](https://mcpemails.com/zh/docs/qwenwork)

### TRAE

把下面的链接粘贴到浏览器地址栏打开，TRAE 会显示填好的配置，点击“确认”，然后按提示在浏览器中登录 MCPEmails 并批准。

TRAE 中国版：

```
trae-cn://trae.ai-ide/mcp-import?type=http&name=mcpemails&config=eyJ1cmwiOiJodHRwczovL21jcGVtYWlscy5jb20vYXBpL21jcCJ9
```

TRAE 国际版：

```
trae://trae.ai-ide/mcp-import?type=http&name=mcpemails&config=eyJ1cmwiOiJodHRwczovL21jcGVtYWlscy5jb20vYXBpL21jcCJ9
```

手动添加：打开“设置” → “MCP”，点击“添加”，选择“手动添加” → “手动配置”，粘贴下面的 JSON 后点击“确认”。

```json
{"mcpServers":{"mcpemails":{"url":"https://mcpemails.com/api/mcp"}}}
```

在“本地”中添加的服务器只用于本地任务，在“云端”中添加的只用于云端任务。

MCPEmails 会向 TRAE 发送精简版工具描述。所有 MCP 服务器仍然共用同一额度，最多加载 40 个工具，工具描述合计不超过 8,000 个字符。如果找不到某个邮件操作，请打开智能体设置，取消勾选暂时用不到的工具或服务器。超出总额度的工具不会加载，TRAE 也不会提示。

详细步骤和安装按钮：[mcpemails.com/zh/docs/trae](https://mcpemails.com/zh/docs/trae)

### Cherry Studio

打开“设置” → “MCP” → “MCP 服务器” → “添加” → “从 JSON 导入”，粘贴：

```json
{"mcpServers":{"mcpemails":{"type":"streamableHttp","url":"https://mcpemails.com/api/mcp"}}}
```

启用这个服务器，在浏览器中登录 MCPEmails 并批准，然后把它绑定到需要用邮件的助手或智能体。Cherry Studio 第一次只请求只读权限，要让助手起草或发信，请在授权页选择“标准”或“完全访问”。如果浏览器没有打开登录页，可以改用 [API 密钥](#其他-mcp-客户端和-api-密钥)。

详细步骤：[mcpemails.com/zh/docs/cherry-studio](https://mcpemails.com/zh/docs/cherry-studio)

### Claude

点击[添加到 Claude](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp)，连接器的名称和地址已经填好，确认后登录 MCPEmails 并批准。Claude 免费版可以添加一个自定义连接器。Claude 目前不在中国大陆和香港提供服务。

Claude Code：

```bash
claude mcp add --transport http mcpemails https://mcpemails.com/api/mcp
```

详细步骤：[mcpemails.com/zh/docs/claude](https://mcpemails.com/zh/docs/claude)

### ChatGPT

在 [ChatGPT 插件目录](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e)中安装 **Any Mailbox**。这是 MCPEmails 在 ChatGPT 中的名称，发布者是 MCPEmails。也可以把 `https://mcpemails.com/api/mcp` 添加为自定义连接器，两种方式连接的是同一个服务器，用其中一种就可以。ChatGPT 目前不在中国大陆和香港提供服务。

详细步骤：[mcpemails.com/zh/docs/chatgpt](https://mcpemails.com/zh/docs/chatgpt)

### Cursor

点击[添加到 Cursor](https://cursor.com/install-mcp?name=mcpemails&config=eyJ1cmwiOiJodHRwczovL21jcGVtYWlscy5jb20vYXBpL21jcCJ9)，或把下面的配置写入 `~/.cursor/mcp.json`。Cursor 会提示登录，不需要 API 密钥。

```json
{
  "mcpServers": {
    "mcpemails": {
      "url": "https://mcpemails.com/api/mcp"
    }
  }
}
```

详细步骤：[mcpemails.com/zh/docs/cursor](https://mcpemails.com/zh/docs/cursor)

### Codex

```bash
codex mcp add mcpemails --url https://mcpemails.com/api/mcp
```

Codex 会打开浏览器，请登录 MCPEmails 并批准。如果浏览器没有打开，请运行 `codex mcp login mcpemails`。

详细步骤：[mcpemails.com/zh/docs/codex](https://mcpemails.com/zh/docs/codex)

### 其他 MCP 客户端和 API 密钥

支持 OAuth 的客户端：添加一个远程 MCP 服务器，地址填 `https://mcpemails.com/api/mcp`，然后在浏览器中批准。

不支持 OAuth 的客户端和脚本：在控制台创建 API 密钥，选择它的权限范围，需要的话限定它能使用的邮箱，然后作为 Bearer 令牌发送。

```jsonc
// MCP 客户端配置示例
{
  "mcpServers": {
    "mcpemails": {
      "url": "https://mcpemails.com/api/mcp",
      "headers": { "Authorization": "Bearer mcpe_your_key_here" }
    }
  }
}
```

只能启动本地命令（stdio）的客户端，可以用 npm 包 [`mcpemails`](https://www.npmjs.com/package/mcpemails) 作为桥接，它把请求转发到同一个远程地址：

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

更多客户端（VS Code、Cline、Windsurf、Gemini CLI、Zed、JetBrains 等）的步骤见[客户端文档](https://mcpemails.com/zh/docs/clients)。

## 助手能做什么

连接后，直接用中文告诉助手要做什么，例如：

- “列出 QQ邮箱 里今天还没读的邮件，每封用一句话概括。”
- “在公司邮箱里找王经理上周发的报价单，起草一封回复，先不要发。”
- “把所有带‘发票’字样的邮件移到‘财务’文件夹。”
- “明天上午 9 点把这封邮件发给 li@example.com。”

助手可以使用的能力：

- **读取和搜索**：列出、读取和搜索邮件，读取整个会话、附件和附件中的文字。
- **写信**：发送、回复和转发。邮件由你自己的邮箱服务商从你的地址发出。
- **草稿**：创建、修改、发送和删除草稿。
- **整理**：移动、复制、标记、归档和删除邮件，可以逐封、批量或按搜索结果操作；创建、重命名和删除文件夹（在 Gmail 中是标签）。
- **定时发送**：安排邮件在指定时间发出，发出前可以取消。
- **自动化**：创建定时运行的整理规则，运行时不经过 AI 模型。
- **提醒**：对方没有回复时提醒你跟进，或把邮件延后到你选的时间（Pro 和 Business 套餐）。
- **签名和联系人**：读取和设置签名，从最近的邮件中查找联系人。
- **多个邮箱**：同一个助手可以同时使用多个邮箱，按需要选择用哪一个。

各邮箱服务商在搜索、文件夹等方面略有差异，助手可以通过 `inbox_list` 看到每个邮箱的兼容性说明。完整的工具和权限范围列表见[英文 README](README.md#tools)。

## 安全与隐私

- **邮件实时读取，不保存副本。** 每次调用都直接从你的邮箱服务商读取，结果返回给助手后不留存。
- **只保存连接邮箱所需的凭据。** 登录令牌、授权码或应用专用密码用 AES-256-GCM 加密后存储，只在处理请求时解密。
- **例外情况。** 定时发送和待审批的邮件会加密暂存；跟进提醒、延后和自动化运行记录会保留部分邮件信息。详见[安全说明](https://mcpemails.com/zh/security)。
- **发送前审批。** 可以为每个邮箱开启。开启后，发送、回复、转发、发送草稿和定时发送都会先拦截，等你批准后才发出。
- **权限按连接和邮箱设置。** 授权时选择只读、标准、完全访问或自定义，并选定助手可以使用的邮箱。API 密钥同样可以限定权限范围和邮箱。
- **由你的邮箱服务商发信。** 如果服务商拒绝来自云端地址的连接，连接会经过我们的邮件中继。中继只转发端到端 TLS 加密的数据，看不到你的邮件和密码。少数邮箱服务器只支持较旧的 TLS 加密套件，这时由我们自己的网站服务器与它建立 TLS 连接。
- **数据存储在瑞典斯德哥尔摩。**
- **随时撤销。** 在控制台可以撤销任何连接或 API 密钥。
- **代码公开。** 托管服务运行的就是这个仓库里的服务器，你可以阅读代码，也可以自己运行。

## 自托管

如果不想把邮箱凭据交给托管服务，可以在自己的机器上运行同一个 MCP 服务器。[`self-host/`](self-host/) 提供一套 Docker 环境（Postgres、PostgREST 和 Deno 服务器），凭据用只有你持有的密钥加密。

```bash
cd self-host
make setup      # 生成密钥，写入 .env
make up         # 构建并启动
export IMAP_PASSWORD='你的授权码或应用专用密码'
make provision EMAIL=you@example.com IMAP_HOST=imap.example.com SMTP_HOST=smtp.example.com
make key NAME="my agent"   # 生成 mcpe_ 密钥，然后让客户端连接 http://localhost:8787
```

自托管通过 IMAP/SMTP 连接邮箱。使用 Microsoft 登录的 Outlook 连接和网页控制台只在托管服务中提供。完整说明见 [`self-host/README.md`](self-host/README.md)（英文），与托管服务的对比见[自托管指南](https://mcpemails.com/zh/self-hosting)。

## 许可证

MCPEmails 以 [GNU Affero General Public License v3.0](LICENSE)（AGPL-3.0）开源。

MCPEmails 由挪威公司 Albretsen AS 开发和运营。

## 链接

- 中文官网：[mcpemails.com/zh](https://mcpemails.com/zh)
- 文档：[mcpemails.com/zh/docs](https://mcpemails.com/zh/docs)
- 各邮箱的连接指南：[mcpemails.com/zh/connect](https://mcpemails.com/zh/connect)
- 各客户端的设置步骤：[mcpemails.com/zh/docs/clients](https://mcpemails.com/zh/docs/clients)
- 价格：[mcpemails.com/zh/pricing](https://mcpemails.com/zh/pricing)
- 安全说明：[mcpemails.com/zh/security](https://mcpemails.com/zh/security)
- 隐私政策：[mcpemails.com/zh/privacy](https://mcpemails.com/zh/privacy)
- 问题和建议：[GitHub Issues](https://github.com/Albretsen/MCPEmails/issues)，或写信至 support@mcpemails.com
