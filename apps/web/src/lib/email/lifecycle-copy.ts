/**
 * The small strings every lifecycle email shares (the paywall follow-up, the
 * paywall notice and the monthly Free reset): the greeting, the footer note,
 * the opt-out link and why the reader is getting the email.
 *
 * One table per language (src/lib/email/email-locale.ts). English is exactly
 * what these emails said before they were translated. The opt-out wording
 * matches the activation help emails, so a reader sees the same link in every
 * email we send them.
 *
 * No em dashes and no angle brackets in any string.
 */

import type { EmailLocale } from '@/lib/email/email-locale';
import type { LifecycleArm } from '@/lib/email/lifecycle-region';

export interface LifecycleCopy {
  /** The `lang` attribute of the HTML document. */
  lang: string;
  hi: string;
  /** Footer note of the emails signed by Asgeir. */
  repliesToMe: string;
  /** The opt-out link in the HTML footer, followed by `stop` and `notAffected`. */
  unsubscribeLabel: string;
  stop: string;
  notAffected: string;
  /** Plain text: `<reason> <textUnsubscribe><colon><url>`, then `separate` on its own line. */
  textUnsubscribe: string;
  /** Between a label and a link or value, including its spacing. */
  colon: string;
  separate: string;
  /** Mirrors the signup checkbox (messages/<locale>/auth.json, marketingConsent). */
  reasonConsented: string;
  reasonPaywall: string;
  reasonReset: string;
}

const COPY: Record<EmailLocale, LifecycleCopy> = {
  en: {
    lang: 'en',
    hi: 'Hi,',
    repliesToMe: 'Replies come straight to me, not a ticket queue.',
    unsubscribeLabel: 'Unsubscribe from these',
    stop: '.',
    notAffected: 'Billing and account notices are not affected.',
    textUnsubscribe: 'Unsubscribe',
    colon: ': ',
    separate: 'Billing and account notices are separate and are not affected.',
    reasonConsented: 'You are getting this because you asked for product tips and offers when you signed up.',
    reasonPaywall: 'You are getting this because your MCPEmails workspace reached a Free plan limit.',
    reasonReset: 'You are getting this because your MCPEmails workspace reached its Free monthly limit last month.',
  },
  nb: {
    lang: 'nb',
    hi: 'Hei,',
    repliesToMe: 'Svar kommer rett til meg, ikke til en sakskø.',
    unsubscribeLabel: 'Meld deg av disse',
    stop: '.',
    notAffected: 'Varsler om fakturering og konto påvirkes ikke.',
    textUnsubscribe: 'Meld deg av',
    colon: ': ',
    separate: 'Varsler om fakturering og konto er adskilt og påvirkes ikke.',
    reasonConsented: 'Du får denne e-posten fordi du ba om produkttips og tilbud da du registrerte deg.',
    reasonPaywall: 'Du får denne e-posten fordi MCPEmails-arbeidsområdet ditt nådde en grense i Gratis-planen.',
    reasonReset:
      'Du får denne e-posten fordi MCPEmails-arbeidsområdet ditt nådde den månedlige Gratis-grensen forrige måned.',
  },
  de: {
    lang: 'de',
    hi: 'Hallo,',
    repliesToMe: 'Antworten kommen direkt bei mir an, nicht in einem Ticketsystem.',
    unsubscribeLabel: 'Diese E-Mails abbestellen',
    stop: '.',
    notAffected: 'Hinweise zu Abrechnung und Konto sind davon nicht betroffen.',
    textUnsubscribe: 'Abbestellen',
    colon: ': ',
    separate: 'Hinweise zu Abrechnung und Konto laufen getrennt und sind davon nicht betroffen.',
    reasonConsented:
      'Sie erhalten diese E-Mail, weil Sie bei der Registrierung Produkttipps und Angebote gewünscht haben.',
    reasonPaywall: 'Sie erhalten diese E-Mail, weil Ihr MCPEmails-Workspace ein Limit des Free-Tarifs erreicht hat.',
    reasonReset:
      'Sie erhalten diese E-Mail, weil Ihr MCPEmails-Workspace im letzten Monat sein monatliches Free-Limit erreicht hat.',
  },
  pt: {
    lang: 'pt-BR',
    hi: 'Olá,',
    repliesToMe: 'As respostas chegam direto para mim, não para uma fila de tickets.',
    unsubscribeLabel: 'Cancelar a inscrição destes e-mails',
    stop: '.',
    notAffected: 'Os avisos de cobrança e de conta não são afetados.',
    textUnsubscribe: 'Cancelar inscrição',
    colon: ': ',
    separate: 'Os avisos de cobrança e de conta são separados e não são afetados.',
    reasonConsented: 'Você está recebendo este e-mail porque pediu dicas do produto e ofertas ao se cadastrar.',
    reasonPaywall:
      'Você está recebendo este e-mail porque seu espaço de trabalho do MCPEmails atingiu um limite do plano Free.',
    reasonReset:
      'Você está recebendo este e-mail porque seu espaço de trabalho do MCPEmails atingiu o limite mensal do plano Free no mês passado.',
  },
  ja: {
    lang: 'ja',
    hi: 'こんにちは。',
    repliesToMe: '返信はチケット管理の窓口ではなく、私に直接届きます。',
    unsubscribeLabel: 'このメールの配信を停止する',
    stop: '。',
    notAffected: '請求やアカウントに関するお知らせには影響しません。',
    textUnsubscribe: '配信停止',
    colon: '：',
    separate: '請求やアカウントに関するお知らせは別扱いのため、影響しません。',
    reasonConsented: 'ご登録時に製品のヒントやお得な情報の受け取りを希望されたため、このメールをお送りしています。',
    reasonPaywall: 'MCPEmailsのワークスペースがFreeプランの上限に達したため、このメールをお送りしています。',
    reasonReset: 'MCPEmailsのワークスペースが先月、Freeプランの月間上限に達したため、このメールをお送りしています。',
  },
  es: {
    lang: 'es',
    hi: 'Hola:',
    repliesToMe: 'Las respuestas me llegan directamente a mí, no a una cola de tickets.',
    unsubscribeLabel: 'Darte de baja de estos correos',
    stop: '.',
    notAffected: 'Los avisos de facturación y de cuenta no se ven afectados.',
    textUnsubscribe: 'Darte de baja',
    colon: ': ',
    separate: 'Los avisos de facturación y de cuenta van aparte y no se ven afectados.',
    reasonConsented: 'Recibes este correo porque pediste consejos sobre el producto y ofertas al registrarte.',
    reasonPaywall: 'Recibes este correo porque tu espacio de trabajo de MCPEmails alcanzó un límite del plan Gratis.',
    reasonReset:
      'Recibes este correo porque tu espacio de trabajo de MCPEmails alcanzó su límite mensual del plan Gratis el mes pasado.',
  },
  fr: {
    lang: 'fr',
    hi: 'Bonjour,',
    repliesToMe: "Les réponses m'arrivent directement, pas dans une file de tickets.",
    unsubscribeLabel: 'Se désinscrire de ces e-mails',
    stop: '.',
    notAffected: 'Les notifications de facturation et de compte ne sont pas concernées.',
    textUnsubscribe: 'Se désinscrire',
    colon: ' : ',
    separate: 'Les notifications de facturation et de compte sont distinctes et ne sont pas concernées.',
    reasonConsented:
      'Vous recevez cet e-mail parce que vous avez demandé des conseils sur le produit et des offres lors de votre inscription.',
    reasonPaywall:
      'Vous recevez cet e-mail parce que votre espace de travail MCPEmails a atteint une limite du forfait Gratuit.',
    reasonReset:
      'Vous recevez cet e-mail parce que votre espace de travail MCPEmails a atteint sa limite mensuelle du forfait Gratuit le mois dernier.',
  },
  it: {
    lang: 'it',
    hi: 'Ciao,',
    repliesToMe: 'Le risposte arrivano direttamente a me, non a una coda di ticket.',
    unsubscribeLabel: "Annulla l'iscrizione a queste email",
    stop: '.',
    notAffected: "Gli avvisi di fatturazione e sull'account non cambiano.",
    textUnsubscribe: "Annulla l'iscrizione",
    colon: ': ',
    separate: "Gli avvisi di fatturazione e sull'account sono a parte e non cambiano.",
    reasonConsented:
      'Ricevi questa email perché al momento della registrazione hai chiesto consigli sul prodotto e offerte.',
    reasonPaywall: 'Ricevi questa email perché il tuo workspace MCPEmails ha raggiunto un limite del piano Free.',
    reasonReset:
      'Ricevi questa email perché il mese scorso il tuo workspace MCPEmails ha raggiunto il limite mensile del piano Free.',
  },
  ko: {
    lang: 'ko',
    hi: '안녕하세요,',
    repliesToMe: '답장은 티켓 시스템이 아니라 저에게 바로 전달됩니다.',
    unsubscribeLabel: '이 메일 수신 거부',
    stop: '.',
    notAffected: '결제 및 계정 관련 안내에는 영향이 없습니다.',
    textUnsubscribe: '수신 거부',
    colon: ': ',
    separate: '결제 및 계정 관련 안내는 별도로 발송되며 영향이 없습니다.',
    reasonConsented: '가입하실 때 제품 팁과 혜택 안내를 받겠다고 선택하셔서 이 메일을 보내드립니다.',
    reasonPaywall: 'MCPEmails 워크스페이스가 Free 요금제의 한도에 도달하여 이 메일을 보내드립니다.',
    reasonReset: '지난달 MCPEmails 워크스페이스가 Free 요금제의 월간 한도에 도달하여 이 메일을 보내드립니다.',
  },
  zh: {
    lang: 'zh-CN',
    hi: '你好，',
    repliesToMe: '回复会直接发到我这里，不进工单系统。',
    unsubscribeLabel: '退订这类邮件',
    stop: '。',
    notAffected: '账单和账户通知不受影响。',
    textUnsubscribe: '退订',
    colon: '：',
    separate: '账单和账户通知单独发送，不受影响。',
    reasonConsented: '你在注册时选择了接收产品技巧和优惠信息，所以收到这封邮件。',
    reasonPaywall: '你的 MCPEmails 工作区达到了免费版的上限，所以收到这封邮件。',
    reasonReset: '你的 MCPEmails 工作区上个月达到了免费版的月度上限，所以收到这封邮件。',
  },
};

export function lifecycleCopy(locale: EmailLocale): LifecycleCopy {
  return COPY[locale] ?? COPY.en;
}

/** The unsubscribe footer reason per arm and trigger, in the reader's language. */
export function lifecycleReason(locale: EmailLocale, arm: LifecycleArm, trigger: 'paywall' | 'reset'): string {
  const c = lifecycleCopy(locale);
  if (arm === 'consented') return c.reasonConsented;
  return trigger === 'paywall' ? c.reasonPaywall : c.reasonReset;
}
