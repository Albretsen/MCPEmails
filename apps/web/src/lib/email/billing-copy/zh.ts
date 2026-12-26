/**
 * Simplified Chinese copy for the billing lifecycle emails, written for
 * mainland readers. 你 throughout, never 您. Vocabulary follows messages/zh and
 * the zh style guide: 套餐 (plan), 邮箱 (a connected inbox), 订阅, 账单页面
 * (billing page), 扣款 (charge), 银行卡 (card), 续费 (renewal), 工作区, 邮件操作
 * (email actions, counted in 次), 额度 (allowance), 上限 (cap), 停用 (parked),
 * 暂停 (pause), 取消订阅 (cancel), 智能体 (agent), 控制台 (dashboard). The Free
 * plan is 免费版; the paid plans keep their names.
 *
 * SPACING. One space between Chinese and a Latin word or a number, none next
 * to full-width punctuation. A value handed in (a plan name, an amount, a
 * date) counts as Latin, so it gets the space too: "将于 2026年12月8日 结束".
 *
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';

/** At the start of a sentence or after a comma: "Personal 套餐" / "当前套餐". */
const planOf = (plan: string | null): string => (plan ? `${plan} 套餐` : '当前套餐');
/** Straight after a Chinese word: " Personal 套餐" (with its space) / "当前套餐". */
const planAfter = (plan: string | null): string => (plan ? ` ${plan} 套餐` : '当前套餐');

/** "大约 27 天", "大约一周". Reads before 后 and after 持续. */
const daysLeft = (n: number): string => (n <= 1 ? '大约 1 天' : n === 7 ? '大约一周' : `大约 ${n} 天`);

const retryWindow = (n: number): string => {
  if (n >= 28 && n <= 31) return '接下来一个月内';
  if (n === 21) return '接下来三周内';
  if (n === 14) return '接下来两周内';
  if (n === 7) return '接下来一周内';
  return `接下来 ${n} 天内`;
};

const perInterval = (interval: 'month' | 'year'): string => (interval === 'year' ? '每年' : '每月');

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `每月 ${free.actions} 次邮件操作，新连接邮箱时上限为 ${free.inboxes} 个`;

const STOP_QUIETLY = '如果你本来就打算停用，什么都不用做，也不用回复。放着不管，订阅会自行关闭。';
const STOP_PAYING = '如果你不想再为它付费，完全没问题，忽略这封邮件就好。订阅会自行关闭。';
const ONE_CONFIRMATION = '向银行确认一次，这件事就解决了：';

export const zh: BillingCopy = {
  lang: 'zh-CN',

  support: {
    footer: (address) =>
      `内容有误，或者现在不方便？请回复这封邮件，或写信至 ${address}。我们会在一个工作日内回复。`,
    cancelFooter: '回复会直接发到真人手里，不进工单系统。这封邮件由开发 MCPEmails 的 Asgeir 撰写。',
  },

  unsubscribe: {
    reason: '你曾订阅 MCPEmails，所以收到这封邮件。',
    label: '退订这类邮件',
    after: '（退订后我们不会再联系你）。账单和账户通知不受影响。',
    separate: '账单和账户通知单独发送，不受影响。',
  },

  common: {
    colon: '：',
    fullStop: '。',
    nothingDeleted:
      '不管怎么选，都不会删除任何内容。邮箱连接、API 密钥和设置都原样保留，以后回来，点一下就能重新连接。',
    stillRunningToday: '套餐今天仍然有效，功能一项都没少。',
    nothingStopped: '一切照常运行',
    whenItCloses: '订阅关闭之后',
    updateCard: '更新银行卡',
    confirmPayment: '确认付款',
    openBilling: '打开账单页面',
    cancelWithoutSignIn: '也可以不登录，直接取消订阅：',
    plan: '套餐',
    amount: '金额',
    billingResumes: '恢复计费日期',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `账户会回到免费版。已连接的邮箱全部保留（你享有老用户的永久额度），速率上限从每分钟 ${paidRpm} 次请求降到 ${freeRpm} 次。`,
    standard: (o) => {
      const from = o.paidInboxes === null ? '不限数量' : ` ${o.paidInboxes} 个`;
      const inboxes = `账户会回到免费版：智能体可用的已连接邮箱从${from}变为 ${o.freeInboxes} 个`;
      return o.rate
        ? `${inboxes}，速率上限从每分钟 ${o.rate.paid} 次请求降到 ${o.rate.free} 次。`
        : `${inboxes}。`;
    },
  },

  decline: {
    why: '原因',
    bankSaid: (reason) => `银行的答复：${reason}。`,
    bankStillSays: (reason) => `银行的答复没有变：${reason}。`,
    codes: {
      insufficient_funds: {
        reason: '账户余额不足',
        fix: '一般往账户里存够钱就行，下次重试会自动扣款。如果想换一张卡，可以在这里更换。',
      },
      expired_card: {
        reason: '银行卡已过期',
        fix: '需要换成目前有效的卡，大约一分钟就能完成。',
      },
      incorrect_cvc: {
        reason: '安全码不匹配',
        fix: '对照卡背面的 CVC，重新填写银行卡信息就能解决。',
      },
      incorrect_number: {
        reason: '卡号无法识别',
        fix: '重新填写卡号就能解决。',
      },
      invalid_expiry: {
        reason: '银行卡有效期不匹配',
        fix: '用正确的有效期重新填写银行卡信息就能解决。',
      },
      authentication_required: {
        reason: '这笔付款需要你本人确认',
        fix: '银行需要你确认这笔扣款，通常会在银行 App 里或通过短信提示。从下面的链接重新发起付款，就会出现确认提示。',
      },
      card_not_supported: {
        reason: '这张卡不能用于自动续费的订阅',
        fix: '换一张卡，或者换另一家发卡行的卡就可以。部分预付卡和虚拟卡不支持订阅。',
      },
      currency_usd: {
        reason: '这张卡不能用美元扣款',
        fix: '换一张支持美元（USD）的卡就可以。大多数卡都支持，少数地区性的卡不支持。',
      },
      currency_eur: {
        reason: '这张卡不能用欧元扣款',
        fix: '换一张支持欧元（EUR）的卡就可以。大多数卡都支持，少数地区性的卡不支持。',
      },
      spending_limit: {
        reason: '银行卡已达到消费限额',
        fix: '限额通常会自动恢复，之后的重试会自动扣款。换一张卡可以马上解决。',
      },
      no_reason: {
        reason: '银行拒绝了扣款，没有说明原因',
        fix: '这种情况建议给银行打个电话，因为我们能看到的信息并不比你多。换一张卡也可以。',
      },
      try_again: {
        reason: '请稍后再试',
        fix: '这种情况往往下次重试就会自己解决，你可能什么都不用做。',
      },
      // Neutral by design: never tell a reader their card is lost or stolen.
      unusable_card: {
        reason: '这张卡已经无法扣款',
        fix: '换一张卡就可以。',
      },
    },
  },

  confirm: {
    d1: {
      subject: '请向银行确认你的 MCPEmails 付款',
      title: '请向银行确认这笔付款',
      lead: (plan, amount) =>
        amount
          ? `${planOf(plan)}的续费（${amount}）需要你先向银行确认，确认后才会扣款。银行卡本身没有问题。`
          : `${planOf(plan)}的续费需要你先向银行确认，确认后才会扣款。银行卡本身没有问题。`,
      running:
        '套餐仍然有效，智能体的功能一项都没少。等你确认付款的这段时间，付费功能会一直保留，不用急着马上处理。',
      whyHeading: '为什么需要你本人操作',
      why: '自动重试没办法替你确认付款，所以这一次需要你自己点一下。银行通常会在 App 里或通过短信提示。如果一直没有确认，订阅会关闭。',
      howHeading: '大约一分钟就能确认',
      how: '打开付款页面，在银行提示时确认。不需要通知我们。',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: '你的 MCPEmails 付款还需要向银行确认',
      title: '这笔付款还需要你确认',
      lead: (plan, amount) =>
        amount
          ? `三天过去了，${planOf(plan)}的续费（${amount}）还在等你向银行确认。`
          : `三天过去了，${planOf(plan)}的续费还在等你向银行确认。`,
      running: '套餐仍然有效。付款等待确认期间，我们不会停掉你的使用权限，但自动重试没办法替你确认。',
      fixLine: '向银行确认一下，问题就解决了：',
      stop: STOP_PAYING,
    },
    d7: {
      subject: '你的 MCPEmails 付款仍在等你确认',
      title: '这笔付款仍在等你确认',
      lead: (plan) =>
        `银行要求你确认${planAfter(plan)}的续费，到现在已经一周。自动重试没办法替你确认，如果一直不确认，订阅会关闭。`,
      fixLine: ONE_CONFIRMATION,
    },
  },

  finalNotice: {
    subject: '关于 MCPEmails 付款的最后一次提醒',
    subjectConfirm: '你的 MCPEmails 付款仍需确认，这是最后一次提醒',
    title: '关于这笔付款的最后一次提醒',
    lead: (plan, days) =>
      `这是关于${planAfter(plan)}扣款失败的最后一次提醒。重试会在${daysLeft(days)}后结束，如果一次都没有成功，订阅会关闭。`,
    leadConfirm: (plan, days) =>
      `这是关于${planAfter(plan)}续费的最后一次提醒，这笔续费仍在等待银行确认。如果一直没有确认，订阅会在${daysLeft(days)}后关闭。`,
    fix: '更新一次银行卡就能解决，下次重试会自动扣款：',
    fixConfirm: ONE_CONFIRMATION,
    stop: '如果你本来就打算停用，什么都不用做。放着不管，订阅会自行关闭。',
  },

  restart: {
    subject: (plan) => (plan ? `你的 MCPEmails ${plan} 套餐已结束` : '你的 MCPEmails 套餐已结束'),
    title: '套餐已结束',
    lead: (plan) =>
      `${plan ? `${plan} 套餐` : '你的 MCPEmails 套餐'}已结束，因为自动重试之后，银行卡扣款仍然没有成功。`,
    free: '账户现在是免费版，可以继续使用。',
    priceKept: (amount, interval) =>
      `如果想恢复套餐，可以通过这个链接按原来的价格（${perInterval(interval)} ${amount}）重新开通。大约一分钟就能完成，也可以换一张卡。`,
    priceKeptNoAmount:
      '如果想恢复套餐，可以通过这个链接按原来的价格重新开通。大约一分钟就能完成，也可以换一张卡。',
    priceShown: '如果想恢复套餐，可以通过这个链接重新开通。付款页面会在付款前显示价格，也可以换一张卡。',
    noAction: '如果不想恢复，什么都不用做。',
    cta: (plan) => (plan ? `重新开通 ${plan}` : '重新开通套餐'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan ? `你的 MCPEmails ${plan} 套餐将于 ${endsOn} 结束` : `你的 MCPEmails 套餐将于 ${endsOn} 结束`,
    title: (endsOn) => `套餐将于 ${endsOn} 结束`,
    lead: (plan, endsOn) =>
      `按照你的设置，${planOf(plan)}将于 ${endsOn} 结束。在那之前，一切和今天一样正常使用。`,
    backToFree: '之后账户会回到免费版。',
    allowance: (actions) => `免费版每月包含 ${actions} 次邮件操作。`,
    keepText: '想保留套餐的话，在账单页面点一下，就能撤销到期结束的设置：',
    pauseText: '也可以改为暂停，最长 3 个月。暂停结束后会自动恢复计费：',
    nothingToDo: '如果你确实想结束，什么都不用做。',
    endsOnLabel: '结束日期',
    keepCta: '保留套餐',
    pauseLabel: '改为暂停',
  },

  usage: {
    counted: (used, cap) => `${cap} 次邮件操作中的 ${used} 次`,
    usedOf: (used, cap) => `${used} / ${cap}`,
    usedLabel: '已用',
    resetsOnLabel: '重置日期',
    resumesOnLabel: '恢复日期',
    automationLabel: '自动化',
    unnamedAutomation: '未命名的自动化',
    usedLine: (used, cap, resetsOn) => `已用：${used} / ${cap}。重置日期：${resetsOn}。`,
    keeps: '邮箱列表、控制台和你的数据不受影响，不会删除任何内容。',
    onUsagePage: '用量和重置日期可以在用量页面查看：',
    openUsage: '打开用量页面',
    onAutomationsPage: '这条规则在自动化页面：',
    openAutomations: '打开自动化页面',
    upgradeLine: (monthly) => `Personal 每月 ${monthly}，没有月度上限。`,

    warning: {
      subject: (used, cap) => `本月 ${cap} 次邮件操作已用 ${used} 次`,
      leadControl: (used, cap, resetsOn) =>
        `你的免费版工作区本月 ${cap} 次邮件操作已用 ${used} 次。用量会在 ${resetsOn} 重置。`,
      whatStops: (cap) => `达到 ${cap} 次后会停止的功能`,
      stops: (cap, resetsOn) =>
        `达到 ${cap} 次后，在用量重置之前无法再执行邮件操作，自动化也会暂停，并在 ${resetsOn} 自动恢复。`,
      whatDoesNot: '不受影响的功能',
      currentCount: '当前用量可以在用量页面查看：',
      ctaControl: '查看当前用量',
      lead: (used, cap, resetsOn) =>
        `你的免费版工作区本月 ${cap} 次邮件操作已用 ${used} 次。达到 ${cap} 次后，在 ${resetsOn} 用量重置之前无法再执行邮件操作，自动化也会暂停到那一天。`,
      after: (cap, resetsOn) =>
        `如果什么都不做，达到 ${cap} 次之前一切照常，用量会在 ${resetsOn} 重置。不会删除任何内容。`,
    },
    limit: {
      subject: (used, cap, resetsOn) => `${cap} 次邮件操作已用 ${used} 次，暂停至 ${resetsOn}`,
      leadControl: (used, cap, resetsOn) =>
        `你的免费版工作区本月 ${cap} 次邮件操作已用 ${used} 次，在 ${resetsOn} 用量重置之前无法再执行邮件操作。在那之前重试也不会成功。`,
      automationsControl: (resetsOn) => `自动化已暂停，会在 ${resetsOn} 自动恢复。`,
      ctaControl: '查看用量页面',
      lead: (cap, resetsOn) =>
        `你的免费版工作区本月的 ${cap} 次邮件操作已全部用完，在 ${resetsOn} 用量重置之前无法再执行邮件操作。在那之前重试也不会成功。`,
      after: (resetsOn) =>
        `如果选择等待，邮件操作和已暂停的自动化会在 ${resetsOn} 自动恢复。邮箱列表、控制台和你的数据不受影响，不会删除任何内容。`,
    },
    automation: {
      subject: (rule, resetsOn) => `自动化“${rule}”已暂停至 ${resetsOn}`,
      title: (resetsOn) => `自动化已暂停至 ${resetsOn}`,
      lead: (rule, used, cap, resetsOn) =>
        `工作区已达到本月额度（${cap} 次邮件操作已用 ${used} 次），自动化“${rule}”和这个工作区的其他自动化都已暂停，会在 ${resetsOn} 自动恢复。`,
      keepsControl:
        '没有删除任何内容。你的规则、规则的设置和已经完成的操作都保持不变，账户的其他部分也不受影响。',
      ctaControl: '查看这条自动化',
      after: (resetsOn) =>
        `如果选择等待，它们会在 ${resetsOn} 自动恢复。你的规则、规则的设置和已经完成的操作都保持不变。`,
    },

    promote: {
      headingWarning: (cap) => `不想在 ${cap} 次时暂停`,
      heading: '今天就继续使用',
      pitchWarning: (monthly, cap) => `Personal 每月 ${monthly}，没有月度上限，到 ${cap} 次也不会暂停。`,
      pitch: (monthly) => `Personal 每月 ${monthly}，没有月度上限。`,
      cta: (monthly) => `升级到 Personal，每月 ${monthly}`,
      bulletNoCap: '邮件操作没有月度上限',
      bulletInboxes: (inboxes) => `最多 ${inboxes} 个邮箱`,
      bulletCancel: '随时可以在账单页面取消订阅',
      yearly: (price, saving) => `想按年付费？每年 ${price}${saving ? `，比按月付费便宜 ${saving}%` : ''}。`,
      payYearly: '按年付费',
      unsubReason: '你的免费版工作区已接近或达到本月额度，所以收到这封邮件。',
      // The link sets the 'lifecycle' category, which also covers win-backs
      // and tips, so the label names all of it.
      unsubLabel: '退订优惠和使用技巧邮件',
      unsubAfter: '（退订后，额度和账单通知仍会发送，只是不再附带优惠信息）。',
    },
    notice: {
      heading: '可以这样选',
      waitWarning: (cap, resetsOn) => `什么都不做：达到 ${cap} 次之前一切照常，用量会在 ${resetsOn} 重置。`,
      waitAutomations: (resetsOn) => `等待：自动化会在 ${resetsOn} 自动恢复。`,
      waitActions: (resetsOn) => `等待：邮件操作会在 ${resetsOn} 自动恢复。`,
      paid: (monthly) => `或者现在换成 Personal（每月 ${monthly}），去掉月度上限：`,
      switchLabel: '切换到 Personal',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1 ? `自动化“${rule}”已自行关闭` : `有 ${count} 条自动化已自行关闭`,
    title: (count) => (count === 1 ? '有一条自动化已自行关闭' : `有 ${count} 条自动化已自行关闭`),
    lead: (count, rule) =>
      count === 1
        ? `自动化“${rule}”连续 5 次运行失败后已停止，现在不处理新邮件。`
        : `有 ${count} 条自动化各自连续 5 次运行失败后已停止，现在不处理新邮件。`,
    more: (count) => `另有 ${count} 条`,
    whyHeading: '原因',
    causes: {
      connection: '你的 AI 应用与 MCPEmails 的连接已中断。请在 AI 应用中重新连接 MCPEmails。',
      key: '运行使用的 API 密钥已撤销，或者没有执行这项操作、访问这个邮箱的权限。请换一个可用的密钥。',
      inbox: '目标邮箱已经不可用。',
      search: '无法搜索这个邮箱。请检查邮箱连接。',
      folder: '在邮箱中找不到目标文件夹。',
      settings: '保存的设置已失效。请编辑后重新保存。',
      unknown: '具体情况可以在自动化页面的运行记录中查看。',
    },
    restart: (count) =>
      count === 1
        ? '在你排除原因并到自动化页面重新开启之前，它会一直关闭。没有删除任何内容，规则和设置都保持不变。'
        : '在你排除原因并到自动化页面重新开启之前，它们会一直关闭。没有删除任何内容，规则和设置都保持不变。',
    cta: '打开自动化页面',
  },

  dunning1: {
    subject: '你的 MCPEmails 付款没有成功',
    title: '付款没有成功',
    lead: (plan, amount) =>
      amount
        ? `银行拒绝了你绑定的银行卡，${planOf(plan)}的续费（${amount}）没有扣款成功。`
        : `银行拒绝了你绑定的银行卡，${planOf(plan)}的续费没有扣款成功。`,
    running:
      '套餐仍然有效，智能体的功能一项都没少。重试扣款的这段时间，付费功能会一直保留，不用急着马上处理。',
    keepsFailingHeading: '如果一直扣款失败',
    keepsFailing: (windowDays) =>
      `${retryWindow(windowDays)}，我们会自动重试扣款。如果始终没有成功，订阅会关闭。`,
    fixHeading: '大约一分钟就能解决',
    fix: '更新银行卡后，下次重试会自动扣款。不需要通知我们。',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: '你 MCPEmails 账户的银行卡仍然扣款失败',
    title: '银行卡仍然扣款失败',
    lead: (plan, amount) =>
      amount
        ? `三天过去了，${planOf(plan)}的续费（${amount}）仍然没有扣款成功。`
        : `三天过去了，${planOf(plan)}的续费仍然没有扣款成功。`,
    stillRunning: (days) =>
      `套餐仍然有效。重试扣款期间，我们不会停掉你的使用权限，重试还会持续${daysLeft(days)}。`,
    fixLine: '更新银行卡就能解决，重试时会自动扣款：',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: '你的 MCPEmails 账户已连续一周扣款失败',
    title: '已连续一周扣款失败',
    lead: (plan, days) =>
      `${planOf(plan)}绑定的银行卡已经连续一周扣款失败。重试还会持续${daysLeft(days)}，之后订阅会关闭。`,
    fixLine: '更新一次银行卡就能解决：',
  },

  /** dunning_14 brought forward because Stripe already closed the subscription. */
  closed: {
    subject: '关于 MCPEmails 付款的最后一封邮件',
    title: '关于这笔付款的最后一封邮件',
    lead: (plan) =>
      `这是关于${planAfter(plan)}扣款失败的最后一封邮件。重试已经全部结束，订阅即将关闭。`,
    restartLine: '如果还想用这个套餐，可以通过这个链接重新开通，大约一分钟：',
    price: '如果是价格让你用不下去了，请在回复里告诉我们。我们规模还小，这种事可以直接聊，不用填表。',
    cta: '重新开通套餐',
  },

  cardExpiry: {
    subjectSoon: '你在 MCPEmails 绑定的银行卡下周到期',
    subject: '你 MCPEmails 账户的银行卡下个月到期',
    titleSoon: '银行卡下周到期',
    title: '银行卡下个月到期',
    cardName: (brand, last4) => `尾号 ${last4} 的 ${brand} 卡`,
    lead: (o) => {
      const card = o.card ? `你绑定的银行卡（${o.card}）` : '你账户绑定的银行卡';
      const when = o.expiryMonth ? `将在 ${o.expiryMonth}底到期` : '即将到期';
      return `一切正常。${card}${when}，${planOf(o.plan)}用这张卡续费。`;
    },
    nudgeSoon: '到期之后续费会扣款失败，我们就得为这件事再给你发邮件，那封邮件可没有这封轻松。',
    nudge: '现在换好，续费就会正常扣款，我们也不用再为这件事打扰你。',
    updateHere: '在这里更新：',
    cardLabel: '银行卡',
    expiresLabel: '到期时间',
    renewsAtLabel: '续费金额',
  },

  cancel: {
    subject: '你的 MCPEmails 订阅已确认取消',
    title: '订阅已确认取消',
    lead: (plan, endsOn) =>
      `${plan ? `你已取消 ${plan} 套餐。` : '你已取消套餐。'}${
        endsOn ? `套餐会保留到 ${endsOn}，这段时间的费用你已经付过。` : '套餐会保留到已付费的周期结束。'
      }`,
    parking: '套餐结束后，免费版会保留一个邮箱继续使用，其余邮箱会停用，但不会删除。重新订阅后，它们会恢复。',
    withdrawalMaybe: '如果首次扣款距今不到 14 天，你还可以撤回合同，我们会全额退还那笔扣款',
    withdrawalInWindow: '首次扣款距今不到 14 天，所以你还可以撤回合同，我们会全额退还那笔扣款',
    reasonLead: '如果愿意告诉我们原因，点一下就行：',
    reasonLeadReply: '如果愿意告诉我们原因，直接回复这封邮件就行。',
    replyLine: '也可以直接回复这封邮件。',
    keep: (endsOn) =>
      endsOn
        ? `如果在 ${endsOn} 之前改变主意，在账单页面点一下就能保留套餐：`
        : '如果改变主意，在账单页面点一下就能保留套餐：',
    offerPauseOrSmaller: (smallerPlan) =>
      `如果只是想停一段时间，或者换个小一点的套餐：可以在账单页面暂停最长 3 个月，或者切换到 ${smallerPlan}。选了其中任何一项，这次取消订阅就不再执行。`,
    offerPause: '如果只是想停一段时间：可以在账单页面暂停最长 3 个月。暂停之后，这次取消订阅就不再执行。',
    reasons: {
      too_expensive: '太贵',
      not_using_enough: '用得不多',
      missing_feature: '缺少需要的功能',
      reliability: '连接或稳定性有问题',
      switched_tool: '换了别的工具',
      temporary_need: '只是临时需要',
      other: '其他',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn ? `你的 MCPEmails 套餐将从 ${startsOn} 起暂停` : '你的 MCPEmails 套餐已暂停',
    title: '套餐已暂停',
    lead: (plan) => (plan ? `你已暂停 ${plan} 套餐。具体情况如下。` : '你已暂停套餐。具体情况如下。'),
    replaced: '之前预约的取消订阅不再执行，暂停结束后订阅会继续。',
    untilStart: (startsOn) =>
      startsOn
        ? `${startsOn} 之前没有任何变化，已付费的套餐照常使用。`
        : '已付费的周期结束之前，没有任何变化。',
    whileHeading: '套餐暂停期间',
    whileInbox: '你选定的那个邮箱会继续使用。其余邮箱会停用，但不会删除，恢复计费后就会回来。',
    whileAllowance: (actions) =>
      `你可以使用免费版的额度：每月 ${actions} 次邮件操作，从暂停开始当天算起。`,
    whileScheduled: '暂停之前设置的定时发送仍会按时发出。',
    whileKeys: 'API 密钥、连接和设置都原样保留。',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `${resumesOn} 会自动恢复计费，金额为 ${amount}。我们会提前 3 天发邮件通知你。`
        : resumesOn
          ? `${resumesOn} 会自动恢复计费。我们会提前 3 天发邮件通知你。`
          : '暂停结束时会自动恢复计费。我们会提前 3 天发邮件通知你。',
    options: '你随时可以在账单页面提前恢复、延长暂停或取消订阅：',
    pauseStartsLabel: '暂停开始日期',
    thenBilledLabel: '恢复后的扣款金额',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan ? `你的 MCPEmails ${plan} 套餐将于 ${renewsOn} 续费` : `你的 MCPEmails 套餐将于 ${renewsOn} 续费`,
    title: '年付套餐即将续费',
    lead: (plan, renewsOn, amount) =>
      `${planOf(plan)}按年计费，将于 ${renewsOn} 续费。当天我们会从你绑定的付款方式扣款 ${amount}。`,
    nothing: '如果想继续使用，什么都不用做。',
    cancelText: (renewsOn) =>
      `如果不想续费，请在 ${renewsOn} 之前到账单页面取消订阅。套餐会保留到那一天。`,
    monthlyText: (renewsOn) => `如果想改为按月付费，请在 ${renewsOn} 之前切换。更改生效前，你会看到确切的金额。`,
    planBilledYearly: (plan) => `${plan}（按年计费）`,
    renewsOnLabel: '续费日期',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn ? `你的 MCPEmails 套餐将于 ${resumesOn} 恢复` : '你的 MCPEmails 套餐即将恢复',
    title: '套餐即将恢复',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `暂停即将结束。${planOf(plan)}将于 ${resumesOn} 恢复计费，金额为 ${amount}。`
        : resumesOn
          ? `暂停即将结束。${planOf(plan)}将于 ${resumesOn} 恢复计费。`
          : `暂停即将结束，${planOf(plan)}会在暂停结束时恢复计费。`,
    nothing: '如果想继续使用，什么都不用做：套餐和停用的邮箱会自动恢复。',
    options: '如果暂时还不想继续，可以在那天之前到账单页面延长暂停或取消订阅：',
  },

  winback14: {
    subject: '你在 MCPEmails 的配置还在',
    title: '你的配置还在',
    lead: (plan) => `${plan ? `${plan} 套餐` : '你的套餐'}结束已经两周左右了。`,
    stillThere: '邮箱连接、API 密钥和设置都还在账户里，什么都没删。想接着用，点一下就行，不用重新配置。',
    tellMe: '如果它没能满足你的需要，比起请你回来，我更想知道原因。回复这封邮件，告诉我缺了什么。',
    cta: '接着用',
  },

  winback30: {
    subject: '来自 MCPEmails 的最后一封邮件',
    title: '来自 MCPEmails 的最后一封邮件',
    lead: '这是最后一封。之后我不会再联系你，除非你先来信，或者账户出现了需要你知道的情况。',
    stays: '你的账户和邮箱连接会原样保留在免费版，不收费，没有期限，也不需要你做什么。',
    back: '哪天想恢复付费套餐，它一直在这里。如果愿意告诉我哪里不合适，随时回复这封邮件。',
    cta: '查看套餐',
  },

  /** The 3-month Personal pass: ending in 7 days, and ended. */
  pass: {
    subjectEnding: (endsOn) => `你的 MCPEmails Personal 通行证将于 ${endsOn} 到期`,
    subjectEnded: '你的 MCPEmails Personal 通行证已到期',
    titleEnding: (endsOn) => `Personal 通行证将于 ${endsOn} 到期`,
    titleEnded: 'Personal 通行证已到期',
    leadEnding: (endsOn, free) =>
      `你的 Personal 通行证将于 ${endsOn} 到期。之后这个工作区会回到免费版：${freeAfterPass(free)}。你的邮箱、草稿和设置都会保留。`,
    leadEnded: (endsOn, free) =>
      `你的 Personal 通行证已于 ${endsOn} 到期，工作区现在是免费版：${freeAfterPass(free)}。你的邮箱、草稿和设置都会保留。`,
    askEnding: '想继续使用 Personal，请从下面选一项。不选的话，什么都不会发生。',
    askEnded: '想回到 Personal，请从下面选一项。关于这件事，我们只发这一封邮件。',
    optionMonthly: (price, firstChargeOn) =>
      `按月订阅，每月 ${price}${firstChargeOn ? `，${firstChargeOn} 首次扣款` : ''}`,
    optionYearly: (price, firstChargeOn) =>
      `按年订阅，每年 ${price}${firstChargeOn ? `，${firstChargeOn} 首次扣款` : ''}`,
    optionAgain: (price) => `再用 3 个月，${price}，一次付清`,
  },
};
