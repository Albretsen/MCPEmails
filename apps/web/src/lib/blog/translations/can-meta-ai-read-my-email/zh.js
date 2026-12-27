const translation = {
  title: 'Meta AI 能读邮件吗？Muse、WhatsApp 和邮箱连接指南',
  description:
    'Meta AI 只能连接应用列表里的邮箱。想让 Muse 帮你查邮件？这里介绍如何连接 Gmail 和 Outlook，如何通过自定义连接器接入 iCloud、Yahoo 和公司的 IMAP 邮箱，以及为什么要先在 Muse 里设置好再用 WhatsApp。',
  coverAlt: 'Meta AI 和 Muse 连接 Gmail、Outlook 及其他邮箱的方式',
  content: `**Meta AI 能读取你已连接的邮箱，但你只能从它提供的应用列表中选择。** 如果邮箱没有出现在列表里，可以看看 Meta 的另一款产品 Muse。它自带 Gmail 和 Outlook Mail 连接器，也允许添加自定义连接器。

比如，公司通知发到企业邮箱，出差的机票却在个人邮箱里。要让 Muse 一次查到两边的邮件，可以先把这两个邮箱接入 MCPEmails，再把 MCPEmails 添加到 Muse。

## 在 Meta AI 中查看能连接哪些邮箱

在 Meta AI 应用中打开菜单，进入 **Settings（设置）**，选择 **Apps（应用）**。网页版从头像进入设置。找到要用的服务后，选择 **Connect（连接）**，再点 **Yes, connect**，按提示授权。

试着问：“昨天收到的邮件中，哪些是我还没回复的？”如果找不到邮箱服务商，[Meta 的应用连接说明](https://www.meta.com/help/artificial-intelligence/1066348732357744/)没有提供手动添加服务器的步骤。

## Muse 可以连接哪些邮箱？

Muse 自带的 [Gmail 连接器](https://muse.ai/c/gmail)能搜索、阅读、起草和发送邮件，还能管理标签。[Outlook Mail 连接器](https://muse.ai/c/outlook-mail)支持搜索、阅读、发送和删除邮件。具体能用哪些连接器，以你账户中 **Settings** 下的 **Connectors** 列表为准。

如果用的是 [Yahoo Mail](/connect/yahoo/muse)、[iCloud 邮箱](/connect/icloud/muse) 或[支持 IMAP 的企业邮箱](/connect/imap/muse)，可以按下面的步骤添加自定义连接器。Meta 在[帮助文档](https://www.meta.com/help/superintelligence/1687253048996149/)中提醒用户，它不会审核自定义连接器。授权前请确认服务来源和权限。

## 在 WhatsApp 里能直接设置吗？

在 WhatsApp、Instagram 和 Messenger 里使用 Meta AI 时，能选的服务仍受应用列表限制。即使你已能在 WhatsApp 中与 Muse 对话，也要先在 Muse 应用里连接自定义服务。[WhatsApp 帮助中心](https://faq.whatsapp.com/1135041965850388/)说明，这项功能仍在部分国家和地区测试。

## 把多个邮箱接入 Muse

1. [免费注册 MCPEmails](/signup)，在邮箱列表中选择添加邮箱。iCloud 和 Yahoo 可使用应用专用密码，Outlook.com 和 Microsoft 365 可通过微软账户登录。
2. 在 Muse 应用或 muse.ai 中打开新对话，粘贴下面这段话。

\`\`\`
请创建一个名为 MCPEmails 的自定义连接器。远程 MCP 服务器地址是 https://mcpemails.com/api/mcp，使用 Streamable HTTP 和 OAuth。请显示登录链接。
\`\`\`

3. 在 Muse 显示的卡片上点 **Connect**。确认登录页的域名是 mcpemails.com，再登录并选择要共享的邮箱。密码只填在登录页，别发到聊天里。
4. 第一次建议只选一个邮箱，授予只读权限。回到 Muse，问“你能看到哪些邮箱？”收到工具调用请求后，可以只允许这一次、始终允许或拒绝。

如果你用的是终端里的 Muse Code，请看 [Muse 配置指南](/docs/muse)。

## 怎样避免误发邮件？

Muse 自带的 Gmail 和 Outlook Mail 连接器都能发信。通过 MCPEmails 连接时，只读权限不允许写草稿或发信。需要起草回复时再改为标准权限。完整权限还包括定时发送、文件夹管理和删除等操作。

你可以按邮箱设置发送规则。选择在聊天中确认，Muse 会先展示邮件，等你同意。选择[发送前审核](/blog/approve-ai-agent-email-sends)，则必须由登录后的邮箱所有者，或企业工作区的所有者或管理员批准。Muse 自己不能批准。

邮件正文中可能夹着诱导 AI 执行操作的指令。让 Muse 把正文当作要分析的材料，并在发信前核对收件人和附件。更多建议见[邮箱授权安全指南](/blog/is-it-safe-to-give-ai-agent-email-access)。

## 常见问题

**连接 Meta AI 后还要给 Muse 授权吗？**
要。两者是独立产品，请在 Muse 中检查并连接需要的邮箱。

**接入后还能用其他 AI 应用吗？**
可以。同一组邮箱还能接入 [Claude](/docs/claude)、[ChatGPT](/docs/chatgpt)、[Gemini](/docs/gemini) 和 [Grok](/docs/grok)，分别授权即可。

**MCPEmails 会保存邮件正文吗？**
MCPEmails 按请求从邮箱服务商实时读取邮件，返回结果后不保留正文。有关保留的数据，请看[安全说明](/security)。`,
};

export default translation;
