// Simplified Chinese copy for /docs/microsoft-365-admin-consent. Same shape as
// `en` in content.mjs; the source notes for every claim are there.
// Microsoft's "Need admin approval" stays in English with the Chinese meaning
// in brackets once, in the title. The Entra role names and the admin center
// labels (Entra ID, Enterprise apps, All applications, Permissions, Grant
// admin consent, Assignment required) stay in English as the English page
// shows them: they were not read against the Chinese portal. MCPEmails
// dashboard labels follow messages/zh/dashboardChrome.json.

import { MS_GRANT, MS_ASSIGN, CLAUDE_M365 } from './links.mjs';

const zh = {
  meta: {
    title: 'Microsoft 365 提示需要管理员批准？批准 MCPEmails 的方法',
    description:
      '把工作用的 Outlook 或 Microsoft 365 邮箱连接到 Claude 或 ChatGPT 时，Microsoft 为什么显示“Need admin approval”，以及该把哪个链接发给 IT 管理员。',
  },
  breadcrumb: 'Microsoft 365 管理员批准',
  eyebrow: '文档',
  title: 'Microsoft 365：“Need admin approval”（需要管理员批准）',
  lead:
    '如果你所在的组织不允许员工自行批准应用访问邮件，Microsoft 就会显示“Need admin approval”。IT 管理员批准一次 MCPEmails 后，组织里的每个人都可以连接自己的邮箱。这个页面同时写给两方：连接邮箱的人要做什么，管理员批准的是什么。',
  sections: [
    {
      id: 'why',
      h: 'Microsoft 为什么要求管理员批准',
      items: [
        '自 2025 年底起，Microsoft 面向工作和学校租户的默认同意策略不再允许员工为应用批准 `Mail.Read`、`Mail.ReadWrite` 这类邮件权限。Microsoft 不显示平常的同意页面，而是显示 **Need admin approval**。',
        '这是组织的设置，不取决于你的账户，也不取决于 MCPEmails。应用即使通过了发布者验证也绕不过它，有些组织还对所有应用关闭了用户同意。',
        '个人 Microsoft 账户（Outlook.com、Hotmail、Live）没有组织，也没有管理员，所以不会遇到这个页面。',
        `Claude 自带的 Microsoft 365 连接器也有同样的要求：[Anthropic 的帮助文章](${CLAUDE_M365})说明，必须先由 Microsoft Entra Global Administrator（全局管理员）同意，组织里的人才能使用它。下面的步骤针对 MCPEmails，它把邮箱连接到 Claude、ChatGPT 和其他 MCP 客户端。`,
      ],
    },
    {
      id: 'connecting',
      h: '如果你是连接邮箱的人',
      ordered: true,
      items: [
        '在 MCPEmails 控制台打开**邮箱**，点击**连接邮箱**，选择 Outlook，再点击**使用 Microsoft 连接**。',
        '如果 Microsoft 显示 **Need admin approval**，请回到控制台。控制台会提示你的组织需要先批准邮箱访问权限，并提供**获取发给 IT 管理员的链接**。在连接窗口的 Outlook 选项下，点击**获取发给管理员的批准链接**也能拿到同一个链接。',
        '复制链接，通过邮件或聊天工具发给 IT 管理员。链接 7 天内有效，可以多次打开。管理员不需要 MCPEmails 账户。',
        '管理员批准后，再次点击**使用 Microsoft 连接**。用你自己的账户登录，邮箱就连接好了。',
      ],
    },
    {
      id: 'self-admin',
      h: '如果你自己就是管理员',
      items: [
        '在同一个对话框中点击**我就是管理员，现在批准**。Microsoft 的批准页面会在当前标签页打开，批准后回到控制台连接邮箱。',
        '在那个页面上，请用拥有下一节所列角色之一的账户登录。没有角色的普通用户账户无法批准，租户再小也一样。',
      ],
    },
    {
      id: 'admin',
      h: '如果你是 IT 管理员',
      items: [
        '链接打开的是 Microsoft 自己的管理员同意页面（`login.microsoftonline.com/organizations/v2.0/adminconsent`），批准对象是 MCPEmails。你在 Microsoft 的页面上用 Microsoft 工作账户登录，MCPEmails 不会看到你的密码。',
        `批准需要一个可以为委托权限授予全租户同意的角色。[Microsoft 列出的角色](${MS_GRANT})有 Privileged Role Administrator、Cloud Application Administrator、Application Administrator 和 AI Administrator，Global Administrator 也可以批准。`,
        '查看权限后接受。批准一次，对整个组织生效。每个人连接时仍然用自己的账户登录，并且只能访问这个账户本来就能打开的内容。',
        '之后你会进入 MCPEmails 的页面，上面显示 Microsoft 是否确认了这次批准。你不需要再做别的。',
        '链接本身不授予任何权限。它只是启动 Microsoft 的流程，在你到 Microsoft 的页面上接受之前，租户里不会有任何变化。',
        `更习惯用管理中心？如果 MCPEmails 已经出现在 **Entra ID**、**Enterprise apps**、**All applications** 下，打开它，选择 **Permissions**，再点击 **Grant admin consent**。[Microsoft 的指南](${MS_GRANT})介绍了这种做法。`,
      ],
    },
    {
      id: 'permissions',
      h: '管理员批准的权限',
      items: [
        '`Mail.ReadWrite`（委托权限）：读取和修改登录者本人邮箱中的邮件，这样 AI 才能搜索、读取、起草、移动、标记、管理文件夹和删除邮件。',
        '`Mail.Send`（委托权限）：以登录者本人的身份发送邮件。`Mail.ReadWrite` 不包含发送，所以这是一项单独的权限。',
        '`offline_access`：不必反复登录也能保持连接，直到本人断开连接或访问权限被移除。',
        '每个人登录时，MCPEmails 还会请求 `openid`、`profile` 和 `email`，用来读取姓名和邮箱地址。同意策略不限制这些基本的登录权限，所以管理员批准中不包含它们。',
        '所有权限都是委托权限。MCPEmails 不请求任何应用程序权限，所以只能代表登录者本人操作，并且只能访问本人本来就能打开的内容：自己的邮箱，以及 Exchange 已授权本人使用的共享邮箱。',
        '共享邮箱或委托邮箱还需要另外两项委托权限：`Mail.ReadWrite.Shared` 和 `Mail.Send.Shared`。为普通邮箱给出的批准不包含这两项：连接的人在连接窗口中勾选**共享邮箱或委托邮箱**，就会得到一个新的批准链接。读取需要 Exchange 的 Full Access 权限，发送需要 Send As 或 Send on Behalf 权限。',
        '邮件在每次请求时从 Microsoft 实时获取，不会存储。每次登录得到的令牌静态加密保存，数据存储在斯德哥尔摩。详见[安全](/security)页面。',
      ],
    },
    {
      id: 'control',
      h: '之后限制或移除访问权限',
      items: [
        `如果只想让部分人连接，请在 **Enterprise apps** 中为 MCPEmails 开启 **Assignment required**，并分配可以登录的用户或组。步骤见 [Microsoft 的指南](${MS_ASSIGN})。`,
        '如果要对整个组织移除访问权限，请在 **Enterprise apps** 中删除或禁用 MCPEmails。',
        '每个人都可以随时在 MCPEmails 控制台删除邮箱，断开自己邮箱的连接。',
      ],
    },
    {
      id: 'problems',
      h: '如果还是不行',
      items: [
        '**“批准没有完成”。**Microsoft 没有确认这次批准，所以 Outlook 仍然无法连接。请管理员用拥有上述角色之一的账户登录，再次打开链接。',
        '**“未批准”。**批准在 Microsoft 的页面上被取消了，没有任何变化。准备好后再次打开链接。',
        '**“链接已过期”或“链接无效”。**链接有效期为 7 天，复制时必须完整。请在控制台重新获取。',
        '**“请重新开始”。**批准过程超过了 10 分钟，或者是在另一个浏览器中完成的。请再次打开链接，并在同一个浏览器中完成。',
        '**没有 Outlook 邮箱。**没有 Exchange Online 邮箱的账户（例如没有 Exchange 许可证的管理员账户）没有可连接的邮箱，所以 MCPEmails 会拒绝。如果你的邮件托管在别处，请改用 IMAP 连接。',
        '**出现的是申请表单，而不是批准页面。**如果你的组织开启了 Microsoft 的管理员同意工作流，尝试连接的用户可能会看到一份申请批准的表单。管理员可以批准这份申请，也可以直接打开 MCPEmails 的链接。',
      ],
    },
  ],
  evidence: {
    h: '自己核实',
    intro: 'MCPEmails 是开源的。下面这些文件负责生成链接、发起批准，并列出本页提到的权限：',
    labels: {
      link: '带签名、7 天有效的批准链接，以及各种结果状态',
      route: '链接打开的公开路由，以及它向管理员请求的权限',
      oauth: '每个人登录时授予的权限，以及如何识别“Need admin approval”这一响应',
    },
  },
  cta: {
    title: '连接你的 Microsoft 365 邮箱',
    sub: '一个邮箱永久免费。',
    button: '开始使用',
    providers: 'Microsoft 365 设置指南',
  },
};

export default zh;
