/**
 * The dated Pro price notice, in every full locale.
 *
 * Shown only while proPriceNoticeVisible() says so (pro-price-change.ts): the
 * `announce` switch is on, the new price is not live yet, and the switch
 * instant has not passed. Read by the pricing page, the dashboard's Pro upgrade
 * surfaces and the announcement email, so the three can never quote different
 * numbers or dates.
 *
 * Deliberately not a next-intl namespace: every `messages/` namespace is
 * serialised into every marketing page, and personal-price-copy.test.ts rejects
 * any amount in `messages/` that the catalogue does not sell today ($19 is not
 * sold until the switch). Every amount and date below is computed from
 * PRO_PRICE_CHANGE, never typed, so moving a number there moves every sentence.
 *
 * Wording rules: no "was", no strike-through, no "% off", no countdown, no
 * "last chance". One fact (the date and the new price) and one promise (keep
 * the current price while the subscription stays active).
 */

import { PRO_PRICE_CHANGE } from './pro-price-change.ts';

const TIME_ZONE = 'Europe/Oslo';

/** How each locale writes a dollar amount on the pricing page today. */
const MONEY = {
  en: (n) => `$${n}`,
  de: (n) => `$${n}`,
  pt: (n) => `$${n}`,
  ja: (n) => `$${n}`,
  it: (n) => `$${n.replace('.', ',')}`,
  ko: (n) => `$${n}`,
  es: (n) => `$${n.replace('.', ',')}`,
  nb: (n) => `$${n.replace('.', ',')}`,
  fr: (n) => `${n.replace('.', ',')} $`,
  zh: (n) => `$${n}`,
};

/** BCP 47 tags for the date formatter: British English writes "8 December". */
const DATE_LOCALE = { en: 'en-GB', de: 'de-DE', pt: 'pt-BR', ja: 'ja-JP', it: 'it-IT', ko: 'ko-KR', es: 'es-ES', nb: 'nb-NO', fr: 'fr-FR', zh: 'zh-CN' };

const COPY = {
  en: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `Pro goes to ${next} a month (${nextYear} a year) for new subscriptions on ${switchDate}. Subscribe by ${lastDate} and you keep ${cur} a month (${curYear} a year) for as long as your subscription stays active.`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `From ${switchDate} new Pro subscriptions cost ${next} a month. Subscribe by ${lastDate} to keep ${cur} for as long as you stay subscribed.`,
    faqQ: () => 'Is the Pro price changing?',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `Yes. From ${switchDate}, new Pro subscriptions cost ${next} a month or ${nextYear} a year. If you subscribe to Pro before then, you keep ${cur} a month (or ${curYear} a year) for as long as your subscription stays active, including if you switch between monthly and yearly billing. If you cancel and the subscription ends, or move to another plan and later come back to Pro, the price at that time applies. Existing Pro subscribers do not need to do anything.`,
  },
  es: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `Pro pasa a costar ${next} al mes (${nextYear} al año) para las suscripciones nuevas a partir del ${switchDate}. Si te suscribes hasta el ${lastDate}, mantienes ${cur} al mes (${curYear} al año) mientras tu suscripción siga activa.`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `Desde el ${switchDate}, las suscripciones nuevas a Pro cuestan ${next} al mes. Suscríbete hasta el ${lastDate} para mantener ${cur} mientras sigas suscrito.`,
    faqQ: () => '¿Va a cambiar el precio de Pro?',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `Sí. Desde el ${switchDate}, las suscripciones nuevas a Pro cuestan ${next} al mes o ${nextYear} al año. Si te suscribes a Pro antes, mantienes ${cur} al mes (o ${curYear} al año) mientras tu suscripción siga activa, también si cambias entre facturación mensual y anual. Si cancelas y la suscripción termina, o pasas a otro plan y más tarde vuelves a Pro, se aplica el precio de ese momento. Si ya tienes Pro, no tienes que hacer nada.`,
  },
  fr: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `Pro passe à ${next} par mois (${nextYear} par an) pour les nouveaux abonnements à partir du ${switchDate}. Abonnez-vous au plus tard le ${lastDate} et vous gardez ${cur} par mois (${curYear} par an) tant que votre abonnement reste actif.`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `À partir du ${switchDate}, les nouveaux abonnements Pro coûtent ${next} par mois. Abonnez-vous au plus tard le ${lastDate} pour garder ${cur} tant que vous restez abonné.`,
    faqQ: () => 'Le prix de Pro va-t-il changer ?',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `Oui. À partir du ${switchDate}, les nouveaux abonnements Pro coûtent ${next} par mois ou ${nextYear} par an. Si vous vous abonnez à Pro avant cette date, vous gardez ${cur} par mois (ou ${curYear} par an) tant que votre abonnement reste actif, y compris si vous passez de la facturation mensuelle à annuelle ou inversement. Si vous résiliez et que l'abonnement prend fin, ou si vous passez à une autre formule puis revenez à Pro, le prix en vigueur à ce moment-là s'applique. Les abonnés Pro actuels n'ont rien à faire.`,
  },
  nb: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `Pro går opp til ${next} i måneden (${nextYear} i året) for nye abonnementer fra ${switchDate}. Abonnerer du senest ${lastDate}, beholder du ${cur} i måneden (${curYear} i året) så lenge abonnementet er aktivt.`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `Fra ${switchDate} koster nye Pro-abonnementer ${next} i måneden. Abonner senest ${lastDate} for å beholde ${cur} så lenge du abonnerer.`,
    faqQ: () => 'Endres prisen på Pro?',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `Ja. Fra ${switchDate} koster nye Pro-abonnementer ${next} i måneden eller ${nextYear} i året. Abonnerer du på Pro før det, beholder du ${cur} i måneden (eller ${curYear} i året) så lenge abonnementet er aktivt, også om du bytter mellom månedlig og årlig betaling. Sier du opp og abonnementet avsluttes, eller bytter du til en annen plan og senere kommer tilbake til Pro, gjelder prisen på det tidspunktet. Har du Pro allerede, trenger du ikke gjøre noe.`,
  },
  de: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `Ab dem ${switchDate} kostet Pro für neue Abonnements ${next} pro Monat (${nextYear} pro Jahr). Wenn Sie bis zum ${lastDate} abonnieren, behalten Sie ${cur} pro Monat (${curYear} pro Jahr), solange Ihr Abonnement aktiv bleibt.`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `Ab dem ${switchDate} kosten neue Pro-Abonnements ${next} pro Monat. Abonnieren Sie bis zum ${lastDate}, um ${cur} zu behalten, solange Ihr Abonnement läuft.`,
    faqQ: () => 'Ändert sich der Preis von Pro?',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `Ja. Ab dem ${switchDate} kosten neue Pro-Abonnements ${next} pro Monat oder ${nextYear} pro Jahr. Wenn Sie Pro vorher abonnieren, behalten Sie ${cur} pro Monat (oder ${curYear} pro Jahr), solange Ihr Abonnement aktiv bleibt, auch wenn Sie zwischen monatlicher und jährlicher Zahlung wechseln. Wenn Sie kündigen und das Abonnement endet, oder in einen anderen Tarif wechseln und später zu Pro zurückkehren, gilt der Preis zu diesem Zeitpunkt. Bestehende Pro-Abonnenten müssen nichts tun.`,
  },
  pt: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `Para novas assinaturas, o Pro passa a custar ${next} por mês (${nextYear} por ano) a partir de ${switchDate}. Assine até ${lastDate} e mantenha ${cur} por mês (${curYear} por ano) enquanto sua assinatura continuar ativa.`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `A partir de ${switchDate}, novas assinaturas do Pro custam ${next} por mês. Assine até ${lastDate} para manter ${cur} enquanto continuar assinante.`,
    faqQ: () => 'O preço do Pro vai mudar?',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `Sim. A partir de ${switchDate}, novas assinaturas do Pro custam ${next} por mês ou ${nextYear} por ano. Se você assinar o Pro antes disso, mantém ${cur} por mês (ou ${curYear} por ano) enquanto sua assinatura continuar ativa, inclusive se trocar entre cobrança mensal e anual. Se você cancelar e a assinatura terminar, ou mudar para outro plano e depois voltar ao Pro, vale o preço daquele momento. Quem já assina o Pro não precisa fazer nada.`,
  },
  it: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `Dal ${switchDate} Pro passa a ${next} al mese (${nextYear} all'anno) per i nuovi abbonamenti. Abbonati entro il ${lastDate} e mantieni ${cur} al mese (${curYear} all'anno) finché il tuo abbonamento resta attivo.`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `Dal ${switchDate} i nuovi abbonamenti Pro costano ${next} al mese. Abbonati entro il ${lastDate} per mantenere ${cur} finché resti abbonato.`,
    faqQ: () => 'Il prezzo di Pro sta per cambiare?',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `Sì. Dal ${switchDate} i nuovi abbonamenti Pro costano ${next} al mese o ${nextYear} all'anno. Se ti abboni a Pro prima di quella data, mantieni ${cur} al mese (o ${curYear} all'anno) finché il tuo abbonamento resta attivo, anche se passi dalla fatturazione mensile a quella annuale o viceversa. Se disdici e l'abbonamento termina, o se passi a un altro piano e più avanti torni a Pro, vale il prezzo di quel momento. Chi è già abbonato a Pro non deve fare nulla.`,
  },
  ko: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `${switchDate}부터 Pro 신규 구독 요금이 월 ${next}(연 ${nextYear})로 바뀝니다. ${lastDate}까지 구독하면 구독을 유지하는 동안 월 ${cur}(연 ${curYear})가 그대로 적용됩니다.`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `${switchDate}부터 Pro 신규 구독은 월 ${next}입니다. ${lastDate}까지 구독하면 구독을 유지하는 동안 ${cur}가 그대로 적용됩니다.`,
    faqQ: () => 'Pro 요금이 바뀌나요?',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `네. ${switchDate}부터 Pro 신규 구독은 월 ${next} 또는 연 ${nextYear}입니다. 그 전에 Pro를 구독하면 구독을 유지하는 동안 월 ${cur}(또는 연 ${curYear})가 그대로 적용되며, 월간 결제와 연간 결제를 서로 바꿔도 마찬가지입니다. 해지해서 구독이 끝나거나 다른 요금제로 옮겼다가 나중에 Pro로 돌아오면 그 시점의 요금이 적용됩니다. 이미 Pro를 구독 중이라면 따로 할 일이 없습니다.`,
  },
  ja: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `${switchDate}から、Proの新規サブスクリプションは月額${next}（年額${nextYear}）になります。${lastDate}までにお申し込みいただくと、サブスクリプションが有効な限り月額${cur}（年額${curYear}）のままご利用いただけます。`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `${switchDate}から、Proの新規サブスクリプションは月額${next}になります。${lastDate}までにお申し込みいただくと、契約を続ける限り${cur}のままご利用いただけます。`,
    faqQ: () => 'Proの料金は変わりますか？',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `はい。${switchDate}から、Proの新規サブスクリプションは月額${next}または年額${nextYear}になります。それまでにProをお申し込みいただくと、サブスクリプションが有効な限り月額${cur}（または年額${curYear}）のままご利用いただけます。月払いと年払いを切り替えた場合も同じです。解約してサブスクリプションが終了した場合や、別のプランに変更した後にProに戻った場合は、その時点の料金が適用されます。すでにProをご利用中の方は、手続きは不要です。`,
  },
  // A Chinese date ends in 日, so the word after it joins without a space.
  zh: {
    pricing: ({ next, nextYear, cur, curYear, switchDate, lastDate }) =>
      `从 ${switchDate}起，新订阅 Pro 的价格是每月 ${next}（每年 ${nextYear}）。在 ${lastDate}或之前订阅，只要订阅一直有效，价格就保持每月 ${cur}（每年 ${curYear}）。`,
    app: ({ next, cur, switchDate, lastDate }) =>
      `从 ${switchDate}起，新订阅 Pro 的价格是每月 ${next}。在 ${lastDate}或之前订阅，订阅期间价格保持 ${cur}。`,
    faqQ: () => 'Pro 的价格会变吗？',
    faqA: ({ next, nextYear, cur, curYear, switchDate }) =>
      `会。从 ${switchDate}起，新订阅 Pro 的价格是每月 ${next} 或每年 ${nextYear}。在这之前订阅 Pro，只要订阅一直有效，价格就保持每月 ${cur}（或每年 ${curYear}），在按月付款和按年付款之间切换也一样。如果取消订阅且订阅已经结束，或者换到其他套餐后再回到 Pro，就按当时的价格计算。如果你已经订阅了 Pro，不需要做任何操作。`,
  },
};

export const PRO_PRICE_NOTICE_LOCALES = Object.freeze(Object.keys(COPY));

function resolveLocale(locale) {
  return Object.hasOwn(COPY, locale) ? locale : 'en';
}

/** "182.40" for 18240, "19" for 1900: the number before locale formatting. */
function plainAmount(cents) {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
}

/** A calendar date ("2026-12-08") in the locale's long form, read in Oslo. */
function formatDay(locale, isoDate, withYear) {
  // Noon UTC, so the Oslo calendar day is the same day whatever the offset.
  const at = new Date(`${isoDate}T12:00:00Z`);
  return new Intl.DateTimeFormat(DATE_LOCALE[locale], {
    day: 'numeric',
    month: 'long',
    ...(withYear ? { year: 'numeric' } : {}),
    timeZone: TIME_ZONE,
  }).format(at);
}

/** The values every sentence is filled from, formatted for `locale`. */
export function proPriceNoticeValues(locale, change = PRO_PRICE_CHANGE) {
  const l = resolveLocale(locale);
  const money = MONEY[l];
  return {
    next: money(plainAmount(change.next.monthlyCents)),
    nextYear: money(plainAmount(change.next.yearlyCents)),
    cur: money(plainAmount(change.current.monthlyCents)),
    curYear: money(plainAmount(change.current.yearlyCents)),
    switchDate: formatDay(l, change.switchDate, true),
    lastDate: formatDay(l, change.lastLockInDate, false),
  };
}

/**
 * Every sentence for one locale. Unknown locales read English.
 *
 * @returns {{ pricing: string, app: string, faq: { q: string, a: string } }}
 */
export function proPriceNoticeCopy(locale, change = PRO_PRICE_CHANGE) {
  const l = resolveLocale(locale);
  const values = proPriceNoticeValues(l, change);
  const c = COPY[l];
  return {
    pricing: c.pricing(values),
    app: c.app(values),
    faq: { q: c.faqQ(values), a: c.faqA(values) },
  };
}
