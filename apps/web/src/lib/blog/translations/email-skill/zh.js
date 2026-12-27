const translation = {
  title: '邮箱 Skill 怎么选：Skill、MCP、连接器有什么区别',
  description:
    '邮箱 Skill 是写给智能体的说明文件，MCP 服务器提供读信、发信的工具，连接器是 AI 应用里添加服务器的入口。选邮箱 Skill 先看三点：密码存在哪里，是否在你的电脑上运行，能不能不经确认就发信。附 OpenClaw 和 Hermes 的添加命令。',
  coverAlt: 'Skill、MCP 服务器和连接器三者关系的示意图',
  content: `Skill 是一份写给智能体的说明文件，告诉它某件事该怎么做。MCP 是 AI 应用调用外部工具的开放协议，读信、发信这些工具由 MCP 服务器提供。连接器是 AI 应用里添加 MCP 服务器的那个入口。选邮箱 Skill，先看三点：邮箱密码存在哪里，它是否在你的电脑上运行，能不能不经你确认就发信。

## Skill、MCP、连接器有什么区别

| 名称 | 是什么 | 在哪里 | 例子 |
| --- | --- | --- | --- |
| Skill | 一份 SKILL.md 说明文件，有的还附带脚本 | 智能体所在的电脑上 | 教智能体怎么查邮件、怎么写回复 |
| MCP 服务器 | 按 MCP 协议提供工具的服务，可以在本机运行，也可以是一个远程地址 | 本机进程，或 \`https://\` 开头的地址 | \`inbox_list\`、\`email_read\`、\`draft\` 这些工具 |
| 连接器 | AI 应用里添加 MCP 服务器或自带服务的入口 | AI 应用的设置页 | WorkBuddy 的“自定义连接器”，豆包工作的“新建自定义连接器” |

三者不冲突。Skill 讲“怎么做”，MCP 服务器提供“能做什么”，连接器是把服务器接进应用的地方。有的应用把连接器叫插件，Kimi 就是这样。

## 邮箱 Skill 常见的三种做法

**1. 自带脚本，直接登录邮箱。** Skill 里的脚本用 IMAP 和 SMTP 登录，授权码或邮箱密码保存在本机的配置文件或环境变量里。好处是免费，授权码不离开你的电脑。要留意两点：同一台电脑上的其他程序也可能读到这个文件；发信由脚本直接走 SMTP，模型决定发，信就发出去了。

**2. 调用邮箱服务商自己的工具。** 例如企业微信的命令行工具 [wecom-cli](https://github.com/WecomTeam/wecom-cli)，可以收发腾讯企业邮箱的邮件。服务商自己维护，只管自家的邮箱。腾讯的 Agent Mail 也支持 OpenClaw、Hermes 等智能体，但它给智能体的是新地址，不是你原来的邮箱，区别见 [Agent 邮箱和 QQ邮箱有什么区别](/blog/agent-mailbox-explained)。

**3. 只有说明，工具来自远程 MCP 服务器。** Skill 不含代码，不问邮箱密码，只教智能体添加服务器、用好工具。MCPEmails 的 Skill 属于这一种。

## MCPEmails 的 Skill 怎么安装

这个 Skill 发布在 [ClawHub](https://clawhub.ai/albretsen/mcpemails)，源文件是我们[代码仓库](https://github.com/Albretsen/MCPEmails)里的 \`skills/mcpemails/SKILL.md\`。它不含代码，也不问邮箱密码，写的是怎么添加 MCPEmails 的 MCP 服务器、怎么用好这些工具。ClawHub 页面上有“Install in OpenClaw”按钮，需要 OpenClaw 桌面应用。添加服务器这一步由你来做，命令如下。

先在 mcpemails.com 注册并连接邮箱。QQ邮箱、163邮箱 用授权码，Outlook 用 Microsoft 登录。连接一个邮箱免费。

OpenClaw（先停止 Gateway）：

\`\`\`bash
openclaw gateway stop
openclaw mcp add mcpemails --url https://mcpemails.com/api/mcp --transport streamable-http --auth oauth
openclaw mcp login mcpemails
openclaw gateway start
\`\`\`

Hermes：

\`\`\`bash
hermes mcp add mcpemails --url https://mcpemails.com/api/mcp --auth oauth
hermes mcp login mcpemails
\`\`\`

然后在正在运行的 Hermes 会话里输入 \`/reload mcp\`，或者新开一个会话。

浏览器会打开授权页。如果智能体只需要读信和起草，不要勾选 \`send:email\`。没有浏览器的服务器可以在控制台的“API 密钥”页创建密钥，存为环境变量 \`MCPEMAILS_API_KEY\`，在服务器配置里作为 \`Authorization: Bearer\` 请求头发送。完整步骤见 [OpenClaw 教程](/docs/openclaw)和 [Hermes 教程](/docs/hermes)。

这样做，智能体所在的电脑上只有一个令牌，权限以你批准的为准，可以在控制台撤销，邮箱密码不用改。代价是邮件会经过我们的服务器：实时读取，不保存，例外情况见[安全说明](/security)。不想经过第三方，可以选第一种做法，或者[自己部署](/self-hosting)。

## 安装任何邮箱 Skill 之前先查这几点

- **邮箱密码或授权码存在哪里？** 本机文件、环境变量，还是服务商的服务器。
- **它在你的电脑上运行脚本吗？** 有脚本就打开看一遍，重点看它把数据发到哪里。
- **能不能不经你确认就发信？** 找一找有没有只读模式、草稿模式或发送前审批。
- **支持哪些邮箱？** 163邮箱 要求客户端用 IMAP ID 命令表明身份，否则打开文件夹时会提示 Unsafe Login，不是每个 Skill 都处理了这一点。
- **怎么停用？** 删掉 Skill 不等于收回权限，还要让授权码失效，或撤销令牌。

## 不装 Skill 也能先做的事

把你想让智能体做的事写成三句话：读哪个邮箱，能不能发信，发之前要不要你看。带着这三句话去读 Skill 的 SKILL.md，合不合适就清楚了。`,
};

export default translation;
