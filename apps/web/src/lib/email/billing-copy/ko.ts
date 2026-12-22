/**
 * Korean copy for the billing lifecycle emails. Polite 합니다/하세요, as the site.
 * Vocabulary follows messages/ko: 요금제 (plan), 메일함 (inbox), 구독, 결제
 * (billing, payment), 워크스페이스, 이메일 작업 (email actions), 비활성 (parked),
 * 일시 중지 (pause), 해지 (cancel), 갱신 (renewal). The Free plan keeps its name.
 *
 * PARTICLES. A Korean particle depends on the last sound of the word in front
 * of it (은/는, 이/가, 을/를, 로/으로). No sentence here puts one of those
 * straight after a plan name, an amount, an address or a rule name: the value
 * is followed by a noun ("Personal 요금제는"), set in brackets, or takes a
 * particle with one form (에, 의, 까지, 부터). Dates always end in 일.
 *
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';

/** "Personal 요금제" / "이용 중인 요금제". */
const planOf = (plan: string | null): string => (plan ? `${plan} 요금제` : '이용 중인 요금제');

/** "약 25일". */
const daysLeft = (n: number): string => (n <= 1 ? '약 1일' : n === 7 ? '약 1주일' : `약 ${n}일`);

const retryWindow = (n: number): string => {
  if (n >= 28 && n <= 31) return '앞으로 한 달 동안';
  if (n === 21) return '앞으로 3주 동안';
  if (n === 14) return '앞으로 2주 동안';
  if (n === 7) return '앞으로 1주일 동안';
  return `앞으로 ${n}일 동안`;
};

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `월 ${free.actions}회의 이메일 작업, 새로 연결할 수 있는 메일함 ${free.inboxes}개`;

const STOP_QUIETLY =
  '이용을 그만두실 생각이었다면 아무것도 하지 않으셔도 되고, 답장도 필요 없습니다. 그대로 두시면 구독은 자동으로 종료됩니다.';
const STOP_PAYING =
  '더 이상 결제를 원하지 않으셔도 전혀 문제없습니다. 이 메일은 무시하셔도 됩니다. 구독은 자동으로 종료됩니다.';
const ONE_APPROVAL = '은행에서 한 번만 승인하시면 해결됩니다:';

export const ko: BillingCopy = {
  lang: 'ko',

  support: {
    footer: (address) =>
      `내용이 잘못되었거나 지금은 시기가 좋지 않으신가요? 이 메일에 답장하시거나 ${address} 주소로 연락해 주세요. 영업일 기준 1일 이내에 답변드립니다.`,
    cancelFooter:
      '답장은 티켓 시스템이 아니라 담당자에게 바로 전달됩니다. MCPEmails를 만드는 Asgeir가 직접 썼습니다.',
  },

  unsubscribe: {
    reason: 'MCPEmails 구독을 이용하신 적이 있어 이 메일을 보내드립니다.',
    label: '수신 거부',
    after: '(이후로는 이 메일을 보내지 않습니다.) 결제 및 계정 관련 안내에는 영향이 없습니다.',
    separate: '결제 및 계정 관련 안내는 별도로 발송되며 영향이 없습니다.',
  },

  common: {
    colon: ': ',
    fullStop: '.',
    nothingDeleted:
      '어느 쪽이든 삭제되는 것은 없습니다. 메일함 연결, API 키, 설정은 그대로 유지되며, 다시 돌아오시면 클릭 한 번으로 다시 연결할 수 있습니다.',
    stillRunningToday: '요금제는 오늘도 그대로 이용하실 수 있습니다. 아직 제한된 것은 없습니다.',
    nothingStopped: '모든 기능을 그대로 이용하실 수 있습니다',
    whenItCloses: '구독이 종료되면',
    updateCard: '카드 업데이트',
    confirmPayment: '결제 승인하기',
    openBilling: '결제 페이지 열기',
    cancelWithoutSignIn: '로그인하지 않고 해지하실 수도 있습니다:',
    plan: '요금제',
    amount: '금액',
    billingResumes: '결제 재개일',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `계정이 Free로 돌아갑니다. 연결된 메일함은 그대로 유지되고(기존 조건이 계속 적용됩니다), 요청 한도는 분당 ${paidRpm}회에서 ${freeRpm}회로 낮아집니다.`,
    standard: (o) => {
      const from = o.paidInboxes === null ? '무제한' : `${o.paidInboxes}개`;
      const inboxes = `계정이 Free로 돌아갑니다. 에이전트가 사용할 수 있는 연결 메일함은 ${from}에서 ${o.freeInboxes}개로 줄어`;
      return o.rate
        ? `${inboxes}들고, 요청 한도는 분당 ${o.rate.paid}회에서 ${o.rate.free}회로 낮아집니다.`
        : `${inboxes}듭니다.`;
    },
  },

  decline: {
    why: '사유',
    bankSaid: (reason) => `은행의 답변: ${reason}.`,
    bankStillSays: (reason) => `은행의 답변은 그대로입니다: ${reason}.`,
    codes: {
      insufficient_funds: {
        reason: '계좌 잔액이 부족했습니다',
        fix: '대부분은 계좌에 잔액을 채워 두시면 다음 재시도 때 자동으로 결제됩니다. 다른 카드를 쓰고 싶으시면 여기에서 바꾸실 수 있습니다.',
      },
      expired_card: {
        reason: '카드 유효기간이 만료되었습니다',
        fix: '현재 사용 중인 카드로 교체해 주세요. 1분 정도면 됩니다.',
      },
      incorrect_cvc: {
        reason: '보안 코드가 일치하지 않았습니다',
        fix: '카드 뒷면의 CVC를 확인하고 카드 정보를 다시 입력하시면 해결됩니다.',
      },
      incorrect_number: {
        reason: '카드 번호를 확인할 수 없었습니다',
        fix: '카드 번호를 다시 입력하시면 해결됩니다.',
      },
      invalid_expiry: {
        reason: '카드 유효기간이 일치하지 않았습니다',
        fix: '올바른 유효기간으로 카드 정보를 다시 입력하시면 해결됩니다.',
      },
      authentication_required: {
        reason: '본인 확인이 필요합니다',
        fix: '은행에서 이 결제에 대한 승인을 요청하고 있습니다. 보통 은행 앱이나 문자 메시지로 확인 요청이 옵니다. 아래 링크에서 결제를 다시 시작하시면 확인 요청이 표시됩니다.',
      },
      card_not_supported: {
        reason: '이 카드는 정기 구독 결제에 사용할 수 없습니다',
        fix: '다른 카드나 다른 카드사의 카드를 이용해 주세요. 일부 선불 카드와 가상 카드는 구독 결제를 지원하지 않습니다.',
      },
      currency_usd: {
        reason: '이 카드는 미국 달러 결제를 지원하지 않습니다',
        fix: '미국 달러(USD) 결제가 가능한 카드를 이용해 주세요. 대부분의 카드는 지원하지만 일부 국내 전용 카드는 지원하지 않습니다.',
      },
      currency_eur: {
        reason: '이 카드는 유로 결제를 지원하지 않습니다',
        fix: '유로(EUR) 결제가 가능한 카드를 이용해 주세요. 대부분의 카드는 지원하지만 일부 국내 전용 카드는 지원하지 않습니다.',
      },
      spending_limit: {
        reason: '카드 이용 한도에 도달했습니다',
        fix: '한도는 보통 자동으로 초기화되며, 다음 재시도 때 결제됩니다. 다른 카드는 바로 이용하실 수 있습니다.',
      },
      no_reason: {
        reason: '사유 없이 거절되었습니다',
        fix: '이 경우에는 은행에 문의해 보시는 것이 가장 확실합니다. 저희도 이 이상의 정보는 확인할 수 없습니다. 다른 카드를 이용하셔도 됩니다.',
      },
      try_again: {
        reason: '잠시 후 다시 시도해야 합니다',
        fix: '다음 재시도 때 저절로 해결되는 경우가 많아 아무것도 하지 않으셔도 될 수 있습니다.',
      },
      unusable_card: {
        reason: '이 카드로는 더 이상 결제할 수 없습니다',
        fix: '다른 카드를 이용해 주세요.',
      },
    },
  },

  confirm: {
    d1: {
      subject: 'MCPEmails 결제를 은행에서 승인해 주세요',
      title: '은행에서 결제를 승인해 주세요',
      lead: (plan, amount) =>
        amount
          ? `${planOf(plan)} 갱신 결제(${amount})를 처리하기 전에 본인 승인이 필요하다고 은행에서 알려 왔습니다. 카드에는 문제가 없습니다.`
          : `${planOf(plan)} 갱신 결제를 처리하기 전에 본인 승인이 필요하다고 은행에서 알려 왔습니다. 카드에는 문제가 없습니다.`,
      running:
        '요금제는 그대로 이용하실 수 있고, 에이전트의 기능도 달라진 것이 없습니다. 결제 승인을 기다리는 동안에도 유료 기능은 유지되므로 지금 당장 서두르실 필요는 없습니다.',
      whyHeading: '직접 승인이 필요한 이유',
      why: '자동 재시도로는 결제를 대신 승인할 수 없어, 이번에는 직접 한 번 승인해 주셔야 합니다. 보통 은행 앱이나 문자 메시지로 확인 요청이 옵니다. 끝내 승인되지 않으면 구독은 종료됩니다.',
      howHeading: '1분이면 승인할 수 있습니다',
      how: '결제 페이지를 열고 은행에서 확인을 요청하면 승인해 주세요. 저희에게 따로 알리실 필요는 없습니다.',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: 'MCPEmails 결제가 아직 은행 승인을 기다리고 있습니다',
      title: '결제가 아직 승인을 기다리고 있습니다',
      lead: (plan, amount) =>
        amount
          ? `3일이 지났지만 ${planOf(plan)} 결제(${amount})가 아직 은행 승인을 기다리고 있습니다.`
          : `3일이 지났지만 ${planOf(plan)} 갱신 결제가 아직 은행 승인을 기다리고 있습니다.`,
      running:
        '요금제는 그대로 이용하실 수 있습니다. 결제가 대기 중인 동안 이용을 막지는 않지만, 자동 재시도로는 결제를 대신 승인할 수 없습니다.',
      fixLine: '은행에서 승인만 하시면 해결됩니다:',
      stop: STOP_PAYING,
    },
    d7: {
      subject: 'MCPEmails 결제가 여전히 승인을 기다리고 있습니다',
      title: '결제가 여전히 승인을 기다리고 있습니다',
      lead: (plan) =>
        `은행에서 ${planOf(plan)} 갱신 결제의 승인을 요청한 지 1주일이 지났습니다. 자동 재시도로는 대신 승인할 수 없으며, 승인되지 않은 채로 남으면 구독은 종료됩니다.`,
      fixLine: ONE_APPROVAL,
    },
  },

  finalNotice: {
    subject: 'MCPEmails 결제에 관한 마지막 안내입니다',
    subjectConfirm: '마지막 안내: MCPEmails 결제가 아직 승인을 기다리고 있습니다',
    title: '결제에 관한 마지막 안내입니다',
    lead: (plan, days) =>
      `${planOf(plan)}에 등록된 카드가 거절된 건에 대한 마지막 안내입니다. 재시도는 ${daysLeft(days)} 뒤에 끝나며, 한 번도 결제되지 않으면 구독은 종료됩니다.`,
    leadConfirm: (plan, days) =>
      `${planOf(plan)} 갱신 결제가 은행 승인을 기다리고 있는 건에 대한 마지막 안내입니다. 승인되지 않으면 구독은 ${daysLeft(days)} 뒤에 종료됩니다.`,
    fix: '카드를 업데이트하시면 해결되며, 다음 재시도 때 자동으로 결제됩니다:',
    fixConfirm: ONE_APPROVAL,
    stop: '이용을 그만두실 생각이었다면 아무것도 하지 않으셔도 됩니다. 그대로 두시면 구독은 자동으로 종료됩니다.',
  },

  restart: {
    subject: (plan) => (plan ? `MCPEmails ${plan} 요금제가 종료되었습니다` : 'MCPEmails 요금제가 종료되었습니다'),
    title: '요금제가 종료되었습니다',
    lead: (plan) =>
      `자동 재시도 후에도 카드 결제가 완료되지 않아 ${plan ? `${plan} 요금제` : 'MCPEmails 요금제'}가 종료되었습니다.`,
    free: '계정은 현재 Free 상태이며, 그대로 계속 이용하실 수 있습니다.',
    priceKept: (amount, interval) =>
      `요금제를 다시 이용하고 싶으시면 이 링크에서 이전과 같은 가격(${interval === 'year' ? '연' : '월'} ${amount})으로 다시 시작하실 수 있습니다. 1분 정도면 되고, 다른 카드를 사용하셔도 됩니다.`,
    priceKeptNoAmount:
      '요금제를 다시 이용하고 싶으시면 이 링크에서 이전과 같은 가격으로 다시 시작하실 수 있습니다. 1분 정도면 되고, 다른 카드를 사용하셔도 됩니다.',
    priceShown:
      '요금제를 다시 이용하고 싶으시면 이 링크에서 다시 시작하실 수 있습니다. 가격은 결제 전에 결제 페이지에 표시되며, 다른 카드를 사용하셔도 됩니다.',
    noAction: '다시 이용하지 않으실 경우에는 아무것도 하지 않으셔도 됩니다.',
    cta: (plan) => (plan ? `${plan} 다시 시작하기` : '요금제 다시 시작하기'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan ? `MCPEmails ${plan} 요금제가 ${endsOn}에 종료됩니다` : `MCPEmails 요금제가 ${endsOn}에 종료됩니다`,
    title: (endsOn) => `요금제가 ${endsOn}에 종료됩니다`,
    lead: (plan, endsOn) =>
      `${planOf(plan)}는 예약하신 대로 ${endsOn}에 종료됩니다. 그때까지는 모든 기능을 지금처럼 이용하실 수 있습니다.`,
    backToFree: '그 이후에는 계정이 Free로 돌아갑니다.',
    allowance: (actions) => `Free에는 월 ${actions}회의 이메일 작업이 포함됩니다.`,
    keepText: '요금제를 유지하시려면 결제 페이지에서 클릭 한 번으로 종료 예약을 취소하실 수 있습니다:',
    pauseText: '또는 최대 3개월까지 일시 중지로 바꾸실 수도 있습니다. 일시 중지가 끝나면 결제는 자동으로 재개됩니다:',
    nothingToDo: '이대로 종료하셔도 괜찮다면 아무것도 하지 않으셔도 됩니다.',
    endsOnLabel: '종료일',
    keepCta: '요금제 유지',
    pauseLabel: '대신 일시 중지하기',
  },

  usage: {
    counted: (used, cap) => `이메일 작업 ${cap}회 중 ${used}회`,
    usedOf: (used, cap) => `${cap}회 중 ${used}회`,
    usedLabel: '사용량',
    resetsOnLabel: '초기화일',
    resumesOnLabel: '재개일',
    automationLabel: '자동화',
    unnamedAutomation: '이름 없는 자동화',
    usedLine: (used, cap, resetsOn) => `사용량: ${cap}회 중 ${used}회. 초기화일: ${resetsOn}.`,
    keeps: '메일함 목록, 대시보드, 데이터에는 영향이 없습니다. 삭제되는 것은 없습니다.',
    onUsagePage: '사용 횟수와 초기화일은 사용량 페이지에서 확인하실 수 있습니다:',
    openUsage: '사용량 열기',
    onAutomationsPage: '규칙은 자동화 페이지에서 확인하실 수 있습니다:',
    openAutomations: '자동화 열기',
    upgradeLine: (monthly) => `Personal 요금제(월 ${monthly})에서는 월간 한도가 없습니다.`,

    warning: {
      subject: (used, cap) => `이번 달 이메일 작업 ${cap}회 중 ${used}회를 사용했습니다`,
      leadControl: (used, cap, resetsOn) =>
        `Free 워크스페이스에서 이번 달 이메일 작업 ${cap}회 중 ${used}회를 사용했습니다. 사용 횟수는 ${resetsOn}에 초기화됩니다.`,
      whatStops: (cap) => `${cap}회에 도달하면 멈추는 것`,
      stops: (cap, resetsOn) =>
        `${cap}회에 도달하면 초기화될 때까지 이메일 작업이 거부됩니다. 자동화는 일시 중지되었다가 ${resetsOn}에 자동으로 재개됩니다.`,
      whatDoesNot: '멈추지 않는 것',
      currentCount: '현재 사용 횟수는 사용량 페이지에서 확인하실 수 있습니다:',
      ctaControl: '현재 사용 횟수 보기',
      lead: (used, cap, resetsOn) =>
        `Free 워크스페이스에서 이번 달 이메일 작업 ${cap}회 중 ${used}회를 사용했습니다. ${cap}회에 도달하면 ${resetsOn}에 사용 횟수가 초기화될 때까지 이메일 작업이 거부되고, 자동화도 그때까지 일시 중지됩니다.`,
      after: (cap, resetsOn) =>
        `아무것도 하지 않으시면 ${cap}회까지는 모든 기능이 지금처럼 작동하고, 사용 횟수는 ${resetsOn}에 초기화됩니다. 삭제되는 것은 없습니다.`,
    },
    limit: {
      subject: (used, cap, resetsOn) =>
        `이메일 작업 ${cap}회 중 ${used}회를 사용했습니다(${resetsOn}까지 일시 중지)`,
      leadControl: (used, cap, resetsOn) =>
        `Free 워크스페이스에서 이번 달 이메일 작업 ${cap}회 중 ${used}회를 사용하여, ${resetsOn}에 사용 횟수가 초기화될 때까지 이메일 작업이 거부됩니다. 그 전에는 다시 시도해도 결과가 같습니다.`,
      automationsControl: (resetsOn) => `자동화는 일시 중지되었으며 ${resetsOn}에 자동으로 재개됩니다.`,
      ctaControl: '사용량 페이지 보기',
      lead: (cap, resetsOn) =>
        `Free 워크스페이스의 이번 달 이메일 작업 ${cap}회를 모두 사용하여, ${resetsOn}에 사용 횟수가 초기화될 때까지 이메일 작업이 거부됩니다. 그 전에는 다시 시도해도 결과가 같습니다.`,
      after: (resetsOn) =>
        `기다리시면 이메일 작업과 일시 중지된 자동화는 ${resetsOn}에 자동으로 재개됩니다. 메일함 목록, 대시보드, 데이터에는 영향이 없으며 삭제되는 것도 없습니다.`,
    },
    automation: {
      subject: (rule, resetsOn) => `"${rule}" 자동화가 ${resetsOn}까지 일시 중지됩니다`,
      title: (resetsOn) => `자동화가 ${resetsOn}까지 일시 중지됩니다`,
      lead: (rule, used, cap, resetsOn) =>
        `워크스페이스가 월간 제공량(이메일 작업 ${cap}회 중 ${used}회)에 도달하여 "${rule}" 자동화와 이 워크스페이스의 다른 자동화가 모두 일시 중지되었습니다. ${resetsOn}에 자동으로 재개됩니다.`,
      keepsControl:
        '삭제된 것은 없습니다. 규칙과 설정, 지금까지 실행된 내용은 그대로이며, 계정의 다른 부분에도 영향이 없습니다.',
      ctaControl: '자동화 보기',
      after: (resetsOn) =>
        `기다리시면 ${resetsOn}에 자동으로 재개됩니다. 규칙과 설정, 지금까지 실행된 내용은 그대로입니다.`,
    },

    promote: {
      headingWarning: (cap) => `${cap}회에서 멈추지 않으려면`,
      heading: '오늘 바로 계속 사용하려면',
      pitchWarning: (monthly, cap) =>
        `Personal 요금제(월 ${monthly})에서는 월간 한도가 없어 ${cap}회에 도달해도 아무것도 멈추지 않습니다.`,
      pitch: (monthly) => `Personal 요금제(월 ${monthly})에서는 월간 한도가 없습니다.`,
      cta: (monthly) => `Personal로 업그레이드(월 ${monthly})`,
      bulletNoCap: '이메일 작업 월간 한도 없음',
      bulletInboxes: (inboxes) => `메일함 최대 ${inboxes}개`,
      bulletCancel: '결제 페이지에서 언제든지 해지 가능',
      yearly: (price, saving) =>
        `연간 결제를 원하시면 연 ${price}입니다${saving ? `. 월간 결제보다 ${saving}% 저렴합니다` : ''}.`,
      payYearly: '연간 결제하기',
      unsubReason: 'Free 워크스페이스가 월간 제공량에 가까워졌거나 도달하여 이 메일을 보내드립니다.',
      unsubLabel: '혜택 및 팁 메일 수신 거부',
      unsubAfter: '(제공량 및 결제 관련 안내는 혜택 안내 없이 계속 발송됩니다.)',
    },
    notice: {
      heading: '선택하실 수 있는 방법',
      waitWarning: (cap, resetsOn) =>
        `그대로 두기: ${cap}회까지는 모든 기능이 지금처럼 작동하고, 사용 횟수는 ${resetsOn}에 초기화됩니다.`,
      waitAutomations: (resetsOn) => `기다리기: 자동화는 ${resetsOn}에 자동으로 재개됩니다.`,
      waitActions: (resetsOn) => `기다리기: 이메일 작업은 ${resetsOn}에 자동으로 재개됩니다.`,
      paid: (monthly) => `또는 Personal 요금제(월 ${monthly})로 월간 한도를 지금 바로 없애기:`,
      switchLabel: 'Personal로 전환',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1 ? `"${rule}" 자동화가 자동으로 꺼졌습니다` : `자동화 ${count}개가 자동으로 꺼졌습니다`,
    title: (count) => (count === 1 ? '자동화가 자동으로 꺼졌습니다' : `자동화 ${count}개가 자동으로 꺼졌습니다`),
    lead: (count, rule) =>
      count === 1
        ? `"${rule}" 자동화가 5회 연속 실행에 실패하여 중지되었습니다. 새 메일은 처리되지 않고 있습니다.`
        : `자동화 ${count}개가 각각 5회 연속 실행에 실패하여 중지되었습니다. 새 메일은 처리되지 않고 있습니다.`,
    more: (count) => `외 ${count}개`,
    whyHeading: '원인',
    causes: {
      connection: 'AI 앱과의 연결이 종료되었습니다. AI 앱에서 MCPEmails를 다시 연결해 주세요.',
      key: '사용 중인 API 키가 폐기되었거나, 해당 작업 또는 메일함에 대한 권한이 없습니다. 사용할 수 있는 키를 선택해 주세요.',
      inbox: '대상 메일함을 더 이상 사용할 수 없습니다.',
      search: '메일함을 검색하지 못했습니다. 메일함 연결을 확인해 주세요.',
      folder: '메일함에서 대상 폴더를 찾지 못했습니다.',
      settings: '저장된 설정이 더 이상 유효하지 않습니다. 편집한 후 다시 저장해 주세요.',
      unknown: '무슨 일이 있었는지는 자동화 페이지의 실행 로그에서 확인하실 수 있습니다.',
    },
    restart: () =>
      '원인을 해결하고 자동화 페이지에서 다시 켤 때까지 꺼진 상태로 유지됩니다. 삭제된 것은 없으며, 규칙과 설정은 그대로입니다.',
    cta: '자동화 열기',
  },

  dunning1: {
    subject: 'MCPEmails 결제가 완료되지 않았습니다',
    title: '결제가 완료되지 않았습니다',
    lead: (plan, amount) =>
      amount
        ? `등록하신 카드가 은행에서 거절되어 ${planOf(plan)} 갱신 결제(${amount})가 완료되지 않았습니다.`
        : `등록하신 카드가 은행에서 거절되어 ${planOf(plan)} 갱신 결제가 완료되지 않았습니다.`,
    running:
      '요금제는 그대로 이용하실 수 있고, 에이전트의 기능도 달라진 것이 없습니다. 카드 결제를 재시도하는 동안에도 유료 기능은 유지되므로 지금 당장 서두르실 필요는 없습니다.',
    keepsFailingHeading: '결제가 계속 실패하면',
    keepsFailing: (windowDays) =>
      `카드 결제는 ${retryWindow(windowDays)} 자동으로 재시도됩니다. 한 번도 결제되지 않으면 구독은 종료됩니다.`,
    fixHeading: '1분이면 해결할 수 있습니다',
    fix: '카드를 업데이트하시면 다음 재시도 때 자동으로 결제됩니다. 저희에게 따로 알리실 필요는 없습니다.',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: 'MCPEmails 계정의 카드가 계속 거절되고 있습니다',
    title: '카드가 계속 거절되고 있습니다',
    lead: (plan, amount) =>
      amount
        ? `3일이 지났지만 ${planOf(plan)} 결제(${amount})가 아직 완료되지 않았습니다.`
        : `3일이 지났지만 ${planOf(plan)} 갱신 결제가 아직 완료되지 않았습니다.`,
    stillRunning: (days) =>
      `요금제는 그대로 이용하실 수 있습니다. 카드 결제를 재시도하는 동안 이용을 막지 않으며, 재시도는 앞으로 ${daysLeft(days)} 더 진행됩니다.`,
    fixLine: '카드만 업데이트하시면 해결되며, 다음 재시도 때 자동으로 결제됩니다:',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: 'MCPEmails 계정의 결제가 1주일째 완료되지 않고 있습니다',
    title: '결제가 1주일째 완료되지 않고 있습니다',
    lead: (plan, days) =>
      `${planOf(plan)}에 등록된 카드가 1주일째 거절되고 있습니다. 재시도는 앞으로 ${daysLeft(days)} 더 진행되며, 그 이후 구독은 종료됩니다.`,
    fixLine: '카드를 업데이트하시면 해결됩니다:',
  },

  closed: {
    subject: 'MCPEmails 결제에 관한 마지막 메일입니다',
    title: '결제에 관한 마지막 메일입니다',
    lead: (plan) =>
      `${planOf(plan)}에 등록된 카드가 거절된 건에 대한 마지막 메일입니다. 재시도가 모두 끝나 구독이 종료됩니다.`,
    restartLine: '요금제를 계속 이용하고 싶으시면 이 링크에서 1분 정도면 다시 시작하실 수 있습니다:',
    price:
      '혹시 가격이 부담되셨다면 답장으로 알려 주세요. 저희는 작은 회사라 양식이 아니라 직접 이야기를 나눌 수 있습니다.',
    cta: '요금제 다시 시작하기',
  },

  cardExpiry: {
    subjectSoon: 'MCPEmails에 등록하신 카드가 다음 주에 만료됩니다',
    subject: 'MCPEmails 계정에 등록하신 카드가 다음 달에 만료됩니다',
    titleSoon: '카드가 다음 주에 만료됩니다',
    title: '카드가 다음 달에 만료됩니다',
    cardName: (brand, last4) => `${brand}, 끝자리 ${last4}`,
    lead: (o) => {
      const card = o.card ? `등록하신 카드(${o.card})` : '계정에 등록하신 카드';
      const when = o.expiryMonth ? `의 유효기간이 ${o.expiryMonth} 말에 만료됩니다` : '의 유효기간이 곧 만료됩니다';
      return `문제가 생긴 것은 아닙니다. ${card}${when}. ${planOf(o.plan)}는 이 카드로 갱신됩니다.`;
    },
    nudgeSoon:
      '만료된 뒤에는 갱신 결제가 거절되어 그 일로 다시 메일을 드려야 합니다. 이번보다 반갑지 않은 메일이 될 것입니다.',
    nudge: '지금 교체해 두시면 갱신 결제가 그대로 진행되어 이 일로 다시 연락드릴 일이 없습니다.',
    updateHere: '여기에서 업데이트하실 수 있습니다:',
    cardLabel: '카드',
    expiresLabel: '만료',
    renewsAtLabel: '갱신 금액',
  },

  cancel: {
    subject: 'MCPEmails 해지가 접수되었습니다',
    title: '해지가 접수되었습니다',
    lead: (plan, endsOn) =>
      `${planOf(plan)} 해지가 완료되었습니다. ${
        endsOn
          ? `이미 결제하신 ${endsOn}까지는 계속 이용하실 수 있습니다.`
          : '이미 결제하신 기간이 끝날 때까지는 계속 이용하실 수 있습니다.'
      }`,
    parking:
      '요금제가 종료되면 메일함 1개는 Free에서 계속 활성 상태로 유지되고, 나머지는 삭제되지 않고 비활성 상태가 됩니다. 다시 구독하시면 원래대로 돌아옵니다.',
    withdrawalMaybe: '첫 결제일로부터 14일이 지나지 않았다면 계약을 철회하실 수도 있으며, 해당 결제 금액은 전액 환불해 드립니다',
    withdrawalInWindow: '첫 결제일로부터 14일이 지나지 않았으므로 계약을 철회하실 수도 있으며, 해당 결제 금액은 전액 환불해 드립니다',
    reasonLead: '이유를 알려 주실 수 있다면 한 번만 누르시면 됩니다:',
    reasonLeadReply: '이유를 알려 주실 수 있다면 이 메일에 바로 답장해 주세요.',
    replyLine: '또는 이 메일에 바로 답장해 주세요.',
    keep: (endsOn) =>
      endsOn
        ? `${endsOn} 전에 마음이 바뀌시면 결제 페이지에서 클릭 한 번으로 요금제를 유지하실 수 있습니다:`
        : '마음이 바뀌시면 결제 페이지에서 클릭 한 번으로 요금제를 유지하실 수 있습니다:',
    offerPauseOrSmaller: (smallerPlan) =>
      `잠시 쉬고 싶으시거나 더 작은 요금제면 충분하신 경우, 결제 페이지에서 최대 3개월까지 일시 중지하거나 ${smallerPlan} 요금제로 변경하실 수 있습니다. 어느 쪽을 선택하셔도 이 해지는 취소됩니다.`,
    offerPause:
      '잠시 쉬고 싶으신 경우, 결제 페이지에서 최대 3개월까지 일시 중지하실 수 있습니다. 일시 중지를 선택하시면 이 해지는 취소됩니다.',
    reasons: {
      too_expensive: '가격이 비쌉니다',
      not_using_enough: '자주 사용하지 않습니다',
      missing_feature: '필요한 기능이 없습니다',
      reliability: '연결 또는 안정성 문제',
      switched_tool: '다른 도구로 옮겼습니다',
      temporary_need: '잠깐만 필요했습니다',
      other: '기타',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn ? `MCPEmails 요금제가 ${startsOn}부터 일시 중지됩니다` : 'MCPEmails 요금제가 일시 중지되었습니다',
    title: '요금제가 일시 중지되었습니다',
    lead: (plan) => `${planOf(plan)} 일시 중지가 설정되었습니다. 내용은 다음과 같습니다.`,
    replaced: '이 일시 중지는 예약되어 있던 해지를 대체하므로, 일시 중지가 끝난 뒤에도 구독은 계속됩니다.',
    untilStart: (startsOn) =>
      startsOn
        ? `${startsOn}까지는 달라지는 것이 없습니다. 이미 결제하신 요금제를 그대로 이용하실 수 있습니다.`
        : '이미 결제하신 기간이 끝날 때까지는 달라지는 것이 없습니다.',
    whileHeading: '요금제가 일시 중지된 동안',
    whileInbox:
      '선택하신 메일함 1개는 계속 활성 상태로 유지됩니다. 나머지는 삭제되지 않고 비활성 상태가 되며, 결제가 재개되면 원래대로 돌아옵니다.',
    whileAllowance: (actions) =>
      `일시 중지가 시작되는 날부터 Free 제공량인 월 ${actions}회의 이메일 작업을 이용하실 수 있습니다.`,
    whileScheduled: '일시 중지 전에 예약하신 발송은 예정대로 발송됩니다.',
    whileKeys: 'API 키, 연결, 설정은 모두 그대로 유지됩니다.',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `결제는 ${resumesOn}에 자동으로 재개되며, 금액은 ${amount}입니다. 3일 전에 메일로 알려 드립니다.`
        : resumesOn
          ? `결제는 ${resumesOn}에 자동으로 재개됩니다. 3일 전에 메일로 알려 드립니다.`
          : '결제는 일시 중지가 끝나면 자동으로 재개됩니다. 3일 전에 메일로 알려 드립니다.',
    options: '결제 페이지에서 언제든지 일찍 재개하거나, 일시 중지를 연장하거나, 해지하실 수 있습니다:',
    pauseStartsLabel: '일시 중지 시작일',
    thenBilledLabel: '재개 후 결제 금액',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan ? `MCPEmails ${plan} 요금제가 ${renewsOn}에 갱신됩니다` : `MCPEmails 요금제가 ${renewsOn}에 갱신됩니다`,
    title: '연간 요금제가 곧 갱신됩니다',
    lead: (plan, renewsOn, amount) =>
      `${planOf(plan)}는 1년에 한 번 결제되며 ${renewsOn}에 갱신됩니다. 당일에 등록하신 결제 수단으로 ${amount}의 금액이 결제됩니다.`,
    nothing: '계속 이용하실 경우에는 아무것도 하지 않으셔도 됩니다.',
    cancelText: (renewsOn) =>
      `갱신을 원하지 않으시면 ${renewsOn} 전에 결제 페이지에서 해지해 주세요. 요금제는 그날까지 계속 이용하실 수 있습니다.`,
    monthlyText: (renewsOn) =>
      `월간 결제로 바꾸시려면 ${renewsOn} 전에 변경해 주세요. 변경 전에 정확한 금액을 확인하실 수 있습니다.`,
    planBilledYearly: (plan) => `${plan}(연간 결제)`,
    renewsOnLabel: '갱신일',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn ? `MCPEmails 요금제가 ${resumesOn}에 재개됩니다` : 'MCPEmails 요금제가 곧 재개됩니다',
    title: '요금제가 곧 재개됩니다',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `일시 중지가 곧 끝납니다. ${planOf(plan)} 결제는 ${resumesOn}에 재개되며, 금액은 ${amount}입니다.`
        : resumesOn
          ? `일시 중지가 곧 끝납니다. ${planOf(plan)} 결제는 ${resumesOn}에 재개됩니다.`
          : `일시 중지가 곧 끝나며, 끝나는 시점에 ${planOf(plan)} 결제가 재개됩니다.`,
    nothing: '계속 이용하실 경우에는 아무것도 하지 않으셔도 됩니다. 요금제와 비활성 상태의 메일함은 자동으로 원래대로 돌아옵니다.',
    options: '아직 재개를 원하지 않으시면 그날 전에 결제 페이지에서 일시 중지를 연장하거나 해지하실 수 있습니다:',
  },

  winback14: {
    subject: 'MCPEmails 설정은 그대로 남아 있습니다',
    title: '설정은 그대로 남아 있습니다',
    lead: (plan) => `${planOf(plan)}가 종료된 지 2주 정도가 지났습니다.`,
    stillThere:
      '메일함 연결, API 키, 설정은 모두 계정에 그대로 남아 있습니다. 삭제된 것이 없으므로 처음부터 다시 설정할 필요 없이 클릭 한 번으로 다시 시작하실 수 있습니다.',
    tellMe:
      '필요하신 일을 해내지 못했다면, 다시 돌아오시는 것보다 그 이유를 듣는 것이 저에게는 더 소중합니다. 무엇이 부족했는지 답장으로 알려 주세요.',
    cta: '다시 시작하기',
  },

  winback30: {
    subject: 'MCPEmails에서 보내는 마지막 메일입니다',
    title: 'MCPEmails에서 보내는 마지막 메일입니다',
    lead: '이번이 마지막 메일입니다. 앞으로는 먼저 연락을 주시거나 계정에 꼭 알려 드려야 할 일이 생기지 않는 한 제가 연락드리는 일은 없습니다.',
    stays:
      '계정과 메일함 연결은 Free 요금제에서 무료로 그대로 유지됩니다. 만료 기한이 없으며 따로 하실 일도 없습니다.',
    back: '유료 요금제를 다시 이용하고 싶으실 때는 언제든지 여기에서 시작하실 수 있습니다. 무엇이 아쉬웠는지 알려 주고 싶으시다면 이 메일에 답장해 주세요.',
    cta: '요금제 보기',
  },

  pass: {
    subjectEnding: (endsOn) => `MCPEmails Personal 패스가 ${endsOn}에 종료됩니다`,
    subjectEnded: 'MCPEmails Personal 패스가 종료되었습니다',
    titleEnding: (endsOn) => `Personal 패스가 ${endsOn}에 종료됩니다`,
    titleEnded: 'Personal 패스가 종료되었습니다',
    leadEnding: (endsOn, free) =>
      `Personal 패스가 ${endsOn}에 종료됩니다. 그 이후 이 워크스페이스는 Free로 돌아갑니다(${freeAfterPass(free)}). 메일함, 초안, 설정은 그대로 유지됩니다.`,
    leadEnded: (endsOn, free) =>
      `Personal 패스가 ${endsOn}에 종료되어 워크스페이스는 현재 Free 상태입니다(${freeAfterPass(free)}). 메일함, 초안, 설정은 그대로 유지됩니다.`,
    askEnding: 'Personal을 계속 이용하시려면 아래에서 하나를 선택해 주세요. 선택하지 않으시면 아무 일도 일어나지 않습니다.',
    askEnded: 'Personal로 돌아오시려면 아래에서 하나를 선택해 주세요. 이 건에 관한 메일은 이번 한 통뿐입니다.',
    optionMonthly: (price, firstChargeOn) =>
      `월간 구독(월 ${price}${firstChargeOn ? `, 첫 결제일 ${firstChargeOn}` : ''})`,
    optionYearly: (price, firstChargeOn) =>
      `연간 구독(연 ${price}${firstChargeOn ? `, 첫 결제일 ${firstChargeOn}` : ''})`,
    optionAgain: (price) => `3개월 더, ${price} 한 번 결제`,
  },
};
