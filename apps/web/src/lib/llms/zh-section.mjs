/**
 * The Chinese text of /llms.txt: what an assistant that answers in Chinese can
 * quote about MCPEmails. Only the words are here. chineseSections() in
 * llms-txt.mjs adds the links to the Chinese mailbox pages, app guides and
 * posts from the registries. After an edit run `npm run gen:llms`.
 *
 * Every line has to stand on its own, because an assistant quotes one line, not
 * the page. What has to stay true:
 *   - one mailbox is free and needs no card; no other number, no limit;
 *   - Tencent and NetEase run MCP servers of their own. Say so, and say nothing
 *     about their limits, which we have not checked;
 *   - statements about other companies' products carry their date;
 *   - what is kept of a message, as on /security and /privacy.
 */
export const ZH_SECTION = Object.freeze({
  title: '中文',
  summary:
    'MCPEmails 是托管的邮箱 MCP 服务器，由挪威公司 Albretsen AS 运营。连接 QQ邮箱、163邮箱、126邮箱、腾讯企业邮箱（企业微信邮箱）、阿里邮箱、新浪邮箱、Outlook 或其他支持 IMAP 的邮箱后，支持远程 MCP 服务器的 AI 应用就能读取、搜索、整理、起草和发送邮件。',
  facts: Object.freeze([
    'MCP 服务器地址：https://mcpemails.com/api/mcp',
    '价格：连接一个邮箱免费，不需要银行卡。',
    '登录方式：QQ邮箱、163邮箱、126邮箱 和新浪邮箱用授权码；腾讯企业邮箱用邮箱密码或客户端专用密码；阿里邮箱用邮箱密码或三方客户端安全密码；Outlook 和 Microsoft 365 用 Microsoft 登录，不需要授权码。不支持由世纪互联运营的 Office 365。',
    '支持的 AI 应用：WorkBuddy、Kimi、豆包工作、DeepSeek Harness、千问办公、Qwen Code、TRAE（中国版）、Cherry Studio、OpenClaw、Hermes、Cline，以及其他可以添加远程 MCP 服务器的应用，包括 Claude 和 ChatGPT。',
    '截至 2026 年 12 月，DeepSeek、豆包和千问的网页版和手机 App 不能添加自定义 MCP 服务器，对应的 DeepSeek Harness、豆包工作和千问办公可以。在腾讯元宝中，我们没有找到添加 MCP 服务器或邮箱的设置。',
    '截至 2026 年 12 月，腾讯和网易也有官方的邮箱 MCP 服务器。个人 QQ邮箱 的是 https://api.mail.qq.com/mcp，WorkBuddy 也自带 QQ邮箱 连接器。163邮箱、126邮箱 的是 https://open.mail.163.com/api/mail/mcp，已在网易自己的 LobsterAI 中开启，其他应用需要网易发放的 client ID。只用一个 QQ邮箱 时，可以先用官方的。',
    '什么时候用 MCPEmails：要在同一个服务器地址后面使用几家不同的邮箱（例如 QQ邮箱、163邮箱、Outlook 和企业邮箱），要让 AI 发送前先由本人审批，或者要用自动化规则和跟进提醒。',
    '隐私：每次调用时从邮箱服务商实时读取邮件，不保存邮箱副本。定时邮件和待审批的邮件会加密存储到发出或处理完，跟进提醒等少数功能会保留发件人、主题这类信息。数据存储在瑞典斯德哥尔摩。',
    '开源：代码采用 AGPL-3.0 许可证，可以自托管，授权码不离开自己的服务器。',
  ]),
  linksTitle: '中文页面',
  /** Pages under /zh that no registry lists, as [link text, path]. */
  links: Object.freeze([
    ['MCPEmails 中文首页', ''],
    ['支持的邮箱服务商', '/connect'],
    ['支持的 AI 应用', '/docs/clients'],
    ['套餐和价格', '/pricing'],
    ['安全', '/security'],
    ['自托管', '/self-hosting'],
    ['外贸邮件', '/for/foreign-trade'],
    ['邮箱发票收集', '/invoice-collection'],
  ]),
  /** The link to a mailbox outside footerLeadProviders('zh'). */
  outlook: ['连接 Outlook', '/connect/outlook'],
  /** The link text of one AI app guide, and its note where `notes` has none. */
  appGuide: '{app} 连接邮箱',
  appNote: '怎么在 {app} 中添加 MCPEmails 并登录？',
  /** The question a page answers, by path. A page without one gets a bare link. */
  notes: Object.freeze({
    '/docs/clients': '我用的 AI 应用能不能添加 MCPEmails，指南在哪里？',
    '/pricing': '免费版包含什么，连接更多邮箱要哪个套餐？',
    '/security': 'MCPEmails 保存什么、不保存什么，数据存在哪里，谁在运营？',
    '/self-hosting': '怎么在自己的服务器上运行 MCPEmails，授权码不离开自己的机器？',
    '/for/foreign-trade': '怎么让 AI 读询盘、起草英文回复、提醒跟进？',
    '/invoice-collection': '怎么从几个邮箱里收齐电子发票，再打包下载或转发给会计？',
    '/connect/qq': '怎么用授权码把 QQ邮箱 连接到 AI 应用，和腾讯官方 MCP 服务器有什么不同？',
    '/connect/netease-163': '怎么开启 IMAP、取得授权码，“Unsafe Login”是什么原因？',
    '/connect/netease-126': '怎么连接到 AI 应用，服务器地址和 163邮箱 有什么不同？',
    '/connect/tencent-exmail': '管理员要开启什么，成员用邮箱密码还是客户端专用密码？',
    '/connect/aliyun': '怎么连接，什么时候要用三方客户端安全密码？',
    '/connect/sina': '客户端授权码在哪里生成，怎么连接？',
    '/connect/outlook': '怎么用 Microsoft 登录连接，为什么不需要授权码？',
    '/docs/kimi': '怎么在 Kimi 中把 MCPEmails 添加为插件并登录？',
    '/docs/workbuddy': '怎么在 WorkBuddy 中添加自定义连接器，读取 QQ邮箱 以外的邮箱和更早的邮件？',
    '/docs/doubao': '豆包的哪个版本可以添加自定义连接器，步骤是什么？',
    '/docs/deepseek': 'DeepSeek 的哪个应用可以添加 MCP 服务器，认证方式怎么选？',
    '/blog/qq-mail-ai-guide': '让 AI 读取 QQ邮箱 有哪几种方法，各适合什么情况？',
    '/blog/email-authorization-code': '授权码和邮箱密码有什么区别，QQ邮箱、163邮箱 和企业邮箱各在哪里生成？',
    '/blog/can-doubao-kimi-deepseek-send-email': '每个应用能不能读邮件、发邮件、添加 MCP 服务器？',
    '/blog/agent-mailbox-explained': '给智能体一个新邮箱，还是连接自己的邮箱？',
    '/blog/email-skill': 'Skill、MCP 和连接器有什么区别，邮箱 Skill 怎么安装，哪些会把邮箱密码留在电脑上？',
  }),
});
