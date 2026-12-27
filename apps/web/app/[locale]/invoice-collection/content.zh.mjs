// Chinese copy for /zh/invoice-collection, in the shape of `copy.en` in
// content.mjs, which imports it.
//
// Facts this copy rests on:
// - Preview is free; delivery and the ZIP need a paid plan (limits.ts: the free
//   plan has a document limit of 0; the Kingdee guide says the same).
// - A document from an inbox set to review or confirm sends waits for a person,
//   as in the English copy.
// - Only PDF, JPG and PNG attachments are collected (invoiceMedia in
//   supabase/functions/mcp-server/invoice-classifier.ts). OFD and XML are not.
// - No attachment copies are kept; duplicates are flagged (privacy.invoiceP).
// - QQ邮箱 has its own free 发票助手 for one QQ mailbox: say so.
export const zh = {
  meta: {
    title: '邮箱发票批量下载：从 QQ、163、企业邮箱收齐电子发票',
    description: '邮箱发票批量下载：MCPEmails 在 QQ邮箱、163邮箱、企业邮箱和 Outlook 里按日期找出电子发票附件，标出重复的，打包成 ZIP 并附 CSV 清单，也可以转发给会计。可免费预览结果。发票都在一个 QQ邮箱里时，用它自带的发票助手就够了。',
  },
  label: '邮箱发票收集', title: '邮箱发票批量下载，', accent: '几个邮箱一次收齐。',
  lead: '报销和记账要用的电子发票，分散在 QQ邮箱、163邮箱和企业邮箱里？MCPEmails 按日期在这些邮箱里找出发票附件，标出可能重复的，核对后打包下载，或转发给会计。发票都在同一个 QQ邮箱里时，用它自带的发票助手就够了。',
  cta: '免费查找发票', secondary: '发票可以送到哪里',
  note: '可免费预览查找结果。发送和打包下载需要付费套餐。',
  document: '电子发票', status: '已发送到', source: '来自',
  steps: [
    ['连接收发票的邮箱', 'QQ邮箱和 163邮箱用授权码连接，腾讯企业邮箱用邮箱密码或客户端专用密码，阿里邮箱用邮箱密码或三方客户端安全密码，Outlook 用 Microsoft 登录。公司用来收供应商发票的公共邮箱也可以连接。'],
    ['核对第一批结果', '在控制台选择日期范围，免费预览找到的发票。能查多久以前的发票取决于套餐。发送或下载之前，先核对扫描件、由邮件内容生成的摘要和可能重复的发票。'],
    ['决定发票去哪里', '在付费套餐中，可以逐张确认后发送，也可以开启自动发送。拿不准的发票会留下来等你确认，来自“发送前审批”或“在对话中确认”邮箱的发票也一样。只找以前的发票时，自动发送可以一直关着。'],
  ],
  software: '发票可以送到哪里？',
  intro: '在付费套餐中，可以把发票转发到会计或代账公司的邮箱，保存到 OneDrive 或 Google Drive，或者下载 ZIP 后自己导入财务软件。你的财务软件如果提供收票邮箱地址（例如 Xero、QuickBooks），选择国家或地区，把这个地址复制到 MCPEmails，附件会直接转发过去。',
  country: '国家或地区', guide: '设置指南', others: '更多财务软件',
  fallback: '下载的 ZIP 附带 CSV 清单，方便逐张核对。用金蝶精斗云云会计的话，可以按下面的指南导入原始发票文件。',
  faqTitle: '开始之前',
  faq: [
    ['QQ邮箱自带的发票助手和这个有什么不同？', '截至 2026 年 12 月，QQ邮箱的发票助手免费，管理的是这一个 QQ邮箱里的发票。发票都在同一个 QQ邮箱时，用它就够了。发票分散在几个邮箱（QQ邮箱、163邮箱、企业邮箱、Outlook）时，MCPEmails 可以一起查找，再统一下载或转发。'],
    ['支持哪些格式的电子发票？', '目前收集 PDF 和 JPG、PNG 图片格式的发票附件，OFD 和 XML 文件暂不支持。邮件里只有下载链接时，请先从开票方提供的页面下载发票原件。'],
    ['会转发整封邮件、自动记账或付款吗？', '不会。只发送你选中的发票文件，原邮件和无关的附件留在邮箱里。MCPEmails 不保存附件副本，也不会生成凭证或批准任何付款，凭证由你在财务软件里核对后生成。'],
  ],
  pricing: '查看套餐',
};
