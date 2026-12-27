const translation = {
  title: 'Copilot 能读 Gmail 吗？个人版、Outlook 和 GitHub Copilot 设置指南',
  description:
    '用个人微软账户登录 Copilot，可以直接连接 Gmail。新版 Outlook、公司里的 Microsoft 365 Copilot 和 GitHub Copilot 各有不同的接入条件。按你用的版本查看设置步骤、订阅要求和发信权限。',
  coverAlt: '在个人版 Copilot、Outlook、Copilot Studio 和 GitHub Copilot 中连接 Gmail',
  content: `**个人版 Microsoft Copilot 可以直接读取 Gmail。** 从头像进入 **Connectors（连接器）** 就能找到 Gmail。如果你是在 Outlook 里写邮件，或者在 VS Code 里用 GitHub Copilot，入口和授权条件都不一样。

## 个人版 Copilot 应用

在 copilot.com、Windows 或手机上的 Copilot 应用中，用个人微软账户登录。

1. 点击头像，打开 **Connectors**。
2. 在 Gmail 旁点击 **Connect**，再点 **Continue to Gmail**，登录需要查询的 Google 账户。
3. 在聊天窗口点击加号，选择 **Use connectors**，试着问：“上个月收到的航班确认邮件里，回程航班号是多少？”

[微软的连接器说明](https://support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services)列出了 OneDrive、Outlook.com、Google 云端硬盘，以及包含 Google 日历和联系人的 Gmail。个人版没有填写自定义服务器地址的入口，因此[无法直接添加 MCPEmails](/docs/copilot)。

## Windows 新版 Outlook

如果你想让 Copilot 在 Outlook 里整理长邮件或起草回复，先核对订阅所用的微软账户。根据[微软的账户关联说明](https://support.microsoft.com/en-us/outlook/link-non-microsoft-email-accounts-to-your-existing-microsoft-subscription-for-premium-benefits)，该账户要订阅 Microsoft 365 个人版、家庭版或高级版，并且使用与待连接邮箱相同的邮件地址。

这条路径适用于 Gmail、Yahoo 和 iCloud。Copilot 起草邮件后，由你检查内容并点击发送。

## 公司或学校的 Microsoft 365 Copilot

Microsoft 365 Copilot 可以读取工作账户的 Outlook 邮件。微软也在插件目录中提供 Gmail 插件，组织决定哪些插件可用。找不到 Gmail 时，请询问 IT 管理员是否已为你的账户启用。

## Copilot Studio

如果公司希望在 Teams 里查询多个邮箱，可以让负责搭建智能体的同事在 Copilot Studio 中添加 MCPEmails。

1. 打开智能体，依次选择 **Tools**、**Add a tool**、**New tool** 和 **Model Context Protocol**。
2. 填写服务器名称 MCPEmails、用途说明和地址 \`https://mcpemails.com/api/mcp\`。
3. 选择 **OAuth 2.0** 和 **Dynamic discovery**，登录 MCPEmails，选择要共享的邮箱。
4. 测试后，将智能体发布到 Teams 或 Microsoft 365 Copilot。

详细步骤见 [Copilot Studio 配置指南](/docs/copilot-studio)。

## GitHub Copilot

GitHub Copilot 没有个人版 Copilot 应用里的 Gmail 按钮。要在 VS Code 里查邮件，可以添加 MCP 服务器。

1. [免费注册 MCPEmails](/signup)，在邮箱列表中用 [Google 应用专用密码](/connect/gmail)连接 Gmail。
2. 在 VS Code 命令面板运行 **Chat: Open Customizations**，选择 **MCP Servers**、**Add Server (+)** 和 **HTTP**。
3. 粘贴 \`https://mcpemails.com/api/mcp\`，将服务器命名为 \`mcpemails\`，再选 **Global** 和 **Copilot Global**。
4. 在浏览器中登录并授权。第一次可以先选只读，确认 Copilot 找到的是正确的邮箱。

使用 [Copilot CLI](/docs/copilot-cli) 时，先在终端添加服务器，再在 Copilot 会话里发起授权。

\`\`\`
copilot mcp add --transport http mcpemails https://mcpemails.com/api/mcp
/mcp auth mcpemails
\`\`\`

使用 Visual Studio 时，新服务器的工具默认关闭，需要手动开启。使用 Copilot Business 或 Enterprise 时，请让管理员检查 **MCP servers in Copilot** 策略。详见 [GitHub Copilot](/docs/github-copilot) 和 [VS Code](/docs/vscode) 配置指南。

## 如果还要查其他邮箱

个人版 Copilot 应用能连接 Gmail 和 Outlook.com。Windows 新版 Outlook 在符合上述订阅条件时还支持 Yahoo 和 iCloud。若希望同时搜索多个邮箱，GitHub Copilot 和 Copilot Studio 可以通过 MCPEmails 连接 [Yahoo](/connect/yahoo)、[iCloud](/connect/icloud)、[Outlook.com](/connect/outlook)、[Microsoft 365 企业邮箱](/connect/office365)、[Fastmail](/connect/fastmail) 以及支持 [IMAP 和 SMTP](/connect/imap) 的邮箱。

## 常见问题

**连接 Gmail 后，Copilot 就能替我发信吗？**
个人版 Copilot 的连接器说明介绍了查找和总结邮件。在 Outlook 中，Copilot 可以起草回复，由你点击发送。通过 MCPEmails 连接时，只读权限无法起草或发送，标准权限才允许这两项操作。

**怎样保证每封邮件都有人审核？**
在 MCPEmails 中为邮箱选用[发送前审核](/blog/approve-ai-agent-email-sends)。私人邮箱由邮箱所有者批准，企业邮箱由工作区所有者或管理员批准。Copilot 不能自行批准。

**MCPEmails 会保存我的邮件吗？**
MCPEmails 按请求实时读取邮件，返回结果后不保留正文。有关保留的数据，请看[安全说明](/security)。`,
};

export default translation;
