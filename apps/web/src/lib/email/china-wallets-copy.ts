/**
 * What a reader in mainland China can pay the 3-month Personal pass with, for
 * the emails that link to the wallet checkout (src/lib/stripe/china-wallets.ts):
 * the two notices of an ending pass, step 3 of the paywall series and the
 * monthly Free reset.
 *
 * One text per value of STRIPE_CHINA_WALLETS, with the key endings of the
 * dashboard's texts (walletsKey): the wallet, and that no international card
 * is needed. It names the wallet only, since a card is what the reader lacks.
 * It says "the 3 months" because the pass notices list them next to two
 * subscriptions, which are card only.
 *
 * A language with no sentence here sends its emails without one, never an
 * English sentence in a translated email. email-localization.test.ts stays red
 * until every language has all three.
 *
 * No em dashes and no angle brackets in any string.
 */

import type { EmailLocale } from '@/lib/email/email-locale';
import { walletsKey, type ChinaWalletsMode } from '@/lib/stripe/china-wallets';

interface ChinaWalletsCopy {
  /** usd: Alipay. */
  walletsPay: string;
  /** wechat: WeChat Pay. Never names Alipay. */
  walletsPayWechat: string;
  /** cny: Alipay and WeChat Pay. */
  walletsPayCny: string;
}

const COPY: Partial<Record<EmailLocale, ChinaWalletsCopy>> = {
  en: {
    walletsPay: 'You can pay for the 3 months with Alipay. No international card needed.',
    walletsPayWechat: 'You can pay for the 3 months with WeChat Pay. No international card needed.',
    walletsPayCny: 'You can pay for the 3 months with Alipay or WeChat Pay. No international card needed.',
  },
  nb: {
    walletsPay: 'De 3 månedene kan du betale med Alipay. Du trenger ikke internasjonalt kort.',
    walletsPayWechat: 'De 3 månedene kan du betale med WeChat Pay. Du trenger ikke internasjonalt kort.',
    walletsPayCny: 'De 3 månedene kan du betale med Alipay eller WeChat Pay. Du trenger ikke internasjonalt kort.',
  },
  de: {
    walletsPay: 'Die 3 Monate können Sie mit Alipay bezahlen. Eine internationale Karte brauchen Sie dafür nicht.',
    walletsPayWechat: 'Die 3 Monate können Sie mit WeChat Pay bezahlen. Eine internationale Karte brauchen Sie dafür nicht.',
    walletsPayCny: 'Die 3 Monate können Sie mit Alipay oder WeChat Pay bezahlen. Eine internationale Karte brauchen Sie dafür nicht.',
  },
  pt: {
    walletsPay: 'Os 3 meses podem ser pagos com Alipay. Não é preciso cartão internacional.',
    walletsPayWechat: 'Os 3 meses podem ser pagos com WeChat Pay. Não é preciso cartão internacional.',
    walletsPayCny: 'Os 3 meses podem ser pagos com Alipay ou WeChat Pay. Não é preciso cartão internacional.',
  },
  ja: {
    walletsPay: 'この3か月分はAlipayで支払えます。国際ブランドのカードは必要ありません。',
    walletsPayWechat: 'この3か月分はWeChat Payで支払えます。国際ブランドのカードは必要ありません。',
    walletsPayCny: 'この3か月分はAlipayまたはWeChat Payで支払えます。国際ブランドのカードは必要ありません。',
  },
  es: {
    walletsPay: 'Los 3 meses se pueden pagar con Alipay. No hace falta tarjeta internacional.',
    walletsPayWechat: 'Los 3 meses se pueden pagar con WeChat Pay. No hace falta tarjeta internacional.',
    walletsPayCny: 'Los 3 meses se pueden pagar con Alipay o WeChat Pay. No hace falta tarjeta internacional.',
  },
  fr: {
    walletsPay: "Les 3 mois peuvent être payés avec Alipay. Aucune carte internationale n'est nécessaire.",
    walletsPayWechat: "Les 3 mois peuvent être payés avec WeChat Pay. Aucune carte internationale n'est nécessaire.",
    walletsPayCny: "Les 3 mois peuvent être payés avec Alipay ou WeChat Pay. Aucune carte internationale n'est nécessaire.",
  },
  it: {
    walletsPay: 'I 3 mesi si possono pagare con Alipay. Non serve una carta internazionale.',
    walletsPayWechat: 'I 3 mesi si possono pagare con WeChat Pay. Non serve una carta internazionale.',
    walletsPayCny: 'I 3 mesi si possono pagare con Alipay o WeChat Pay. Non serve una carta internazionale.',
  },
  ko: {
    walletsPay: '이 3개월은 알리페이로 결제할 수 있습니다. 해외 결제 카드는 필요하지 않습니다.',
    walletsPayWechat: '이 3개월은 위챗페이로 결제할 수 있습니다. 해외 결제 카드는 필요하지 않습니다.',
    walletsPayCny: '이 3개월은 알리페이나 위챗페이로 결제할 수 있습니다. 해외 결제 카드는 필요하지 않습니다.',
  },
  zh: {
    walletsPay: '这 3 个月可以用支付宝付款，不需要国际银行卡。',
    walletsPayWechat: '这 3 个月可以用微信支付付款，不需要国际银行卡。',
    walletsPayCny: '这 3 个月可以用支付宝或微信支付付款，不需要国际银行卡。',
  },
};

/** The sentence for this mode and language, or null: outside China there is none. */
export function walletsSentence(mode: ChinaWalletsMode | null | undefined, locale: EmailLocale): string | null {
  if (!mode) return null;
  return COPY[locale]?.[walletsKey('walletsPay', mode)] ?? null;
}
