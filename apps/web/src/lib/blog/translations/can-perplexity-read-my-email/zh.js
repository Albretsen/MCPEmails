const translation = {
  title: 'Perplexity 能读写邮件吗？Gmail、Outlook 和 IMAP 连接指南',
  description:
    'Perplexity 的 Gmail 和 Outlook 连接器都支持读信和发信。本文介绍如何接入 iCloud、Yahoo 和企业邮箱，哪些套餐能添加远程 MCP 连接器，如何限制邮箱权限，以及旧版 Email Assistant 有什么变化。',
  coverAlt: '通过 Perplexity 自带的连接器和自定义 MCP 连接器收发邮件',
  content: `**可以。Perplexity 自带的 Gmail 和 Outlook 连接器都能读信和发信。** 如果要查的是 iCloud、Yahoo、Fastmail 或公司自建服务器上的邮件，可以通过 MCPEmails 添加自定义连接器。这条路径需要 Perplexity Pro、Max 或 Enterprise 套餐。

## Gmail 和 Outlook 怎样连接？

登录后打开 [Plugins（插件）](https://www.perplexity.ai/plugins)，找到对应服务，点击 **Connect**，再按邮箱服务商的提示登录并授权。

- **Gmail** 和 Google 日历在同一个连接器里。你可以搜索和阅读邮件、写草稿、管理标签和发信。
- **Outlook** 的插件页列出了读取和写入工具，其中包括发信。部分较早的帮助文档仍把发信列为未来功能，具体请查看你账户里的工具列表。

可以先问：“找到上周发来的酒店预订确认信，告诉我最晚能在什么时候免费取消。”只想查邮件时，先核对授权页上列出的权限。

## Email Assistant 停用会影响连接器吗？

Email Assistant 是另一项功能，只读取收件箱和部分已发送邮件。Perplexity 在 [Email Assistant 帮助页](https://www.perplexity.ai/help-center/en/articles/12691905-email-assistant-troubleshooting)上提示该功能即将停用，未公布具体日期，也未指定替代产品。这则通知没有说 Gmail 和 Outlook 连接器会停用。

## 添加 iCloud、Yahoo 或企业邮箱

如果收据分散在私人邮箱和公司的财务邮箱里，可以把两个地址都连接到 MCPEmails。这样，在 Perplexity 中只需要添加一个连接器，就能请它按邮箱分别列出本月收到的发票。

1. [免费注册 MCPEmails](/signup)，在邮箱列表中添加邮箱。[Yahoo Mail](/connect/yahoo) 和 [iCloud 邮箱](/connect/icloud) 使用应用专用密码。也可添加 [Fastmail](/connect/fastmail) 或支持 [IMAP 和 SMTP](/connect/imap) 的邮箱。
2. 先登录付费的 Perplexity 账户，再打开[插件页](https://www.perplexity.ai/plugins)。选择 **Add custom**，再选 **Add MCP connector**。如果需要在本地和远程之间选择，请选 **Remote**。
3. 在 **Name** 中填写 MCPEmails，在 **MCP server URL** 中粘贴下面的地址。

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. 阅读并勾选自定义连接器的风险提示，点击 **Add as plugin**。部分账户显示的是 **Add**。
5. 在插件页点击 **Connect**，登录 MCPEmails，选择要共享的邮箱和权限。先选只读，再让 Perplexity 列出能看到的邮箱。

如果没有添加按钮，先检查是否已登录以及套餐是否符合要求。Enterprise 用户还需要管理员开启 **Allow members to add custom connectors**，默认关闭。详见 [Perplexity 的远程连接器说明](https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors)。

## 在终端中连接

已经安装并登录 Perplexity 命令行工具的用户，可以依次运行以下命令，随后在浏览器中完成授权。

\`\`\`
perplexity computer connectors create "MCPEmails" --url https://mcpemails.com/api/mcp
perplexity computer connectors connect "MCPEmails"
\`\`\`

更多设置见 [Perplexity 配置指南](/docs/perplexity)。

## 谁能批准发信？

通过 MCPEmails 连接时，只读权限允许查阅邮件，不能写草稿或发信。标准权限增加草稿和发信功能，完整权限还允许定时发送、管理文件夹和删除邮件。

如果你希望每次都由人核对收件人，可以在对应邮箱上启用[发送前审核](/blog/approve-ai-agent-email-sends)。私人邮箱由邮箱所有者批准，企业邮箱由工作区所有者或管理员批准。Perplexity 无法替你完成这一步。这个设置只管通过 MCPEmails 发出的邮件。

## 常见问题

**免费账户可以添加 MCPEmails 吗？**
Perplexity 的免费套餐不能添加自定义连接器。MCPEmails 提供的免费邮箱名额与 Perplexity 的套餐分开计算。

**要把 API 密钥发给 Perplexity 吗？**
不需要。使用上面的服务器地址，在浏览器中登录并授权即可。请勿在聊天中输入邮箱密码。

**MCPEmails 会保存邮件副本吗？**
MCPEmails 从服务商实时获取邮件，返回结果后不保留正文。有关保留的数据，请看[安全说明](/security)。`,
};

export default translation;
