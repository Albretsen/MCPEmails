/**
 * Copy for the purchase confirmation email, in every email language
 * (src/lib/email/email-locale.ts). The composer is purchase-confirmation.ts.
 *
 * FEATURES. The English email prints the catalogue's own feature lines
 * (plans.ts) and the per-person Business list. `features` maps each of those
 * English lines to the language's wording, which follows
 * messages/<locale>/pricing.json wherever the pricing page has the same line.
 * A line with no entry prints in English, and purchase-confirmation.test.ts
 * fails until it has one, so a new catalogue feature cannot ship half
 * translated without anyone noticing.
 *
 * RULES. Never the monthly tool-call ceiling. The withdrawal window is 14
 * days. No em dashes, no angle brackets.
 */

import type { EmailLocale } from '@/lib/email/email-locale';

export interface PurchaseCopy {
  lang: string;
  /** Between a label and its value or link, with its spacing. */
  colon: string;
  subject: (plan: string) => string;
  title: (plan: string) => string;
  lead: (plan: string) => string;
  leadProcessing: (plan: string) => string;
  htmlLead: string;
  htmlLeadProcessing: string;
  boughtHeading: string;
  planLabel: string;
  priceLabel: string;
  chargedToday: string;
  beingDebited: string;
  pricePer: (amount: string, interval: 'month' | 'year') => string;
  /** `paid` and `base` are ISO currency codes. */
  localNote: (paid: string, base: string) => string;
  getHeading: string;
  headline: {
    /** `max` is null when unlimited. */
    standard: (max: number | null, free: number) => string;
    business: (included: number, free: number, extraPrice: string) => string;
    seat: (minSeats: number, included: number, extraPrice: string) => string;
  };
  connectHeading: string;
  connectBody: string;
  /** Plain text only: the sentence before the link. */
  connectHere: string;
  connectCta: string;
  referralHeading: string;
  referral: (qualifyDays: number) => string;
  manageHeading: string;
  /** Plain text: the whole paragraph, ending before the link. */
  manageText: string;
  /** HTML: `<manageBefore> <a>manageLink</a><manageStop> <manageAfter>`. */
  manageBefore: string;
  manageLink: string;
  manageStop: string;
  manageAfter: string;
  withdraw: string;
  /** Plain text label before the withdrawal link. */
  howItWorks: string;
  /** HTML link label, followed by `stop`. */
  howWithdrawalWorks: string;
  stop: string;
  /** Plain text footer. */
  footerText: (address: string) => string;
  /** HTML footer: `<footerBefore> <a>address</a><footerAfter>`. */
  footerBefore: string;
  footerAfter: string;
  /** English catalogue feature line to this language. Empty for English. */
  features: Record<string, string>;
  /**
   * Plain-text paragraphs that differ from the sentences above: the hard line
   * wraps the English email has always had. Other languages leave it out.
   */
  text?: { connect: string; manage: string; footer: (address: string) => string };
}

const en: PurchaseCopy = {
  lang: 'en',
  colon: ': ',
  subject: (plan) => `Your MCPEmails ${plan} subscription is active`,
  title: (plan) => `Your ${plan} plan is active`,
  lead: (plan) => `Thanks for subscribing. Your ${plan} plan is active now, so there is nothing to wait for.`,
  leadProcessing: (plan) =>
    `Thanks for subscribing. Your ${plan} plan is active now. Your bank debit is processing, which can take a few business days, and you have full access in the meantime.`,
  htmlLead: 'Thanks for subscribing. It is live on your account now, so there is nothing to wait for.',
  htmlLeadProcessing:
    'Thanks for subscribing. It is live on your account now. Your bank debit is processing, which can take a few business days, and you have full access in the meantime.',
  boughtHeading: 'What you bought',
  planLabel: 'Plan',
  priceLabel: 'Price',
  chargedToday: 'Charged today',
  beingDebited: 'Being debited',
  pricePer: (amount, interval) => `${amount} per ${interval === 'year' ? 'year' : 'month'}`,
  localNote: (paid, base) =>
    `You paid in ${paid}. Each renewal is the ${base} price above, converted at the exchange rate on the day it renews.`,
  getHeading: 'What you get',
  headline: {
    standard: (max, free) =>
      `${max === null ? 'Unlimited connected inboxes' : `${max} connected inboxes`}, up from ${free} on Free.`,
    // Business is uncapped because it bills past the included mailboxes, not
    // because they are free. "Unlimited" here would contradict the invoice.
    business: (included, free, extraPrice) =>
      `${included} connected inboxes included, up from ${free} on Free. Each extra mailbox is ${extraPrice} a month.`,
    seat: (minSeats, included, extraPrice) =>
      `Billed per person who connects a mailbox, ${minSeats} people minimum; anyone without one of their own is free, whatever their role. ${included} company-wide mailboxes are included, and each extra one is ${extraPrice} a month.`,
  },
  connectHeading: 'Connect your next inbox',
  connectBody: 'Your agent can only reach the mailboxes you connect, so the plan is worth what you plug into it.',
  connectHere: 'Add the next one here:',
  connectCta: 'Connect an inbox',
  referralHeading: 'Give a month, get a month',
  referral: (qualifyDays) =>
    `Know someone who would use MCPEmails? Share your link. When they pay and their first payment is ${qualifyDays} days old, you both get a free month.`,
  manageHeading: 'Manage your subscription',
  manageText:
    'Change plan, update your card, or cancel at any time. No email to us needed, and cancelling takes effect at the end of the period you have already paid for:',
  manageBefore: 'Change plan, update your card, or cancel at any time from',
  manageLink: 'your dashboard',
  manageStop: '.',
  manageAfter: 'Cancelling takes effect at the end of the period you have already paid for.',
  withdraw:
    'You can withdraw from this contract within 14 days without giving a reason, and we refund the first charge in full.',
  howItWorks: 'How it works',
  howWithdrawalWorks: 'How withdrawal works',
  stop: '.',
  footerText: (address) =>
    `Questions, or something looks wrong? Reply to this email or write to ${address}. We reply within one business day.`,
  footerBefore: 'Questions, or something looks wrong? Reply to this email or write to',
  footerAfter: '. We reply within one business day.',
  features: {},
  text: {
    connect:
      'Your agent can only reach the mailboxes you connect, so the plan is worth\nwhat you plug into it. Add the next one here:',
    manage:
      'Change plan, update your card, or cancel at any time. No email to us needed,\nand cancelling takes effect at the end of the period you have already paid for:',
    footer: (address) =>
      `Questions, or something looks wrong? Reply to this email or write to ${address}.\nWe reply within one business day.`,
  },
};

const de: PurchaseCopy = {
  lang: 'de',
  colon: ': ',
  subject: (plan) => `Ihr MCPEmails-Abonnement ${plan} ist aktiv`,
  title: (plan) => `Ihr ${plan}-Tarif ist aktiv`,
  lead: (plan) =>
    `Vielen Dank für Ihr Abonnement. Ihr ${plan}-Tarif ist jetzt aktiv. Sie müssen also auf nichts warten.`,
  leadProcessing: (plan) =>
    `Vielen Dank für Ihr Abonnement. Ihr ${plan}-Tarif ist jetzt aktiv. Ihre Lastschrift wird noch verarbeitet. Das kann einige Werktage dauern, und Sie haben in der Zwischenzeit vollen Zugriff.`,
  htmlLead:
    'Vielen Dank für Ihr Abonnement. Der Tarif ist jetzt in Ihrem Konto aktiv. Sie müssen also auf nichts warten.',
  htmlLeadProcessing:
    'Vielen Dank für Ihr Abonnement. Der Tarif ist jetzt in Ihrem Konto aktiv. Ihre Lastschrift wird noch verarbeitet. Das kann einige Werktage dauern, und Sie haben in der Zwischenzeit vollen Zugriff.',
  boughtHeading: 'Ihr Kauf',
  planLabel: 'Tarif',
  priceLabel: 'Preis',
  chargedToday: 'Heute berechnet',
  beingDebited: 'Wird abgebucht',
  pricePer: (amount, interval) => `${amount} pro ${interval === 'year' ? 'Jahr' : 'Monat'}`,
  localNote: (paid, base) =>
    `Sie haben in ${paid} bezahlt. Jede Verlängerung entspricht dem oben genannten ${base}-Preis, umgerechnet zum Wechselkurs am Tag der Verlängerung.`,
  getHeading: 'Das ist enthalten',
  headline: {
    standard: (max, free) =>
      `${max === null ? 'Unbegrenzt viele verbundene Postfächer' : `${max} verbundene Postfächer`} statt ${free} in Free.`,
    business: (included, free, extraPrice) =>
      `${included} verbundene Postfächer inklusive statt ${free} in Free. Jedes weitere Postfach kostet ${extraPrice} pro Monat.`,
    seat: (minSeats, included, extraPrice) =>
      `Abgerechnet wird pro Person, die ein Postfach verbindet, mindestens jedoch für ${minSeats} Personen. Wer kein eigenes Postfach hat, ist kostenlos, unabhängig von der Rolle. ${included} unternehmensweite Postfächer sind inklusive, jedes weitere kostet ${extraPrice} pro Monat.`,
  },
  connectHeading: 'Verbinden Sie Ihr nächstes Postfach',
  connectBody:
    'Ihr Agent erreicht nur die Postfächer, die Sie verbinden. Der Tarif ist also so viel wert wie das, was Sie anschließen.',
  connectHere: 'Fügen Sie das nächste hier hinzu:',
  connectCta: 'Postfach verbinden',
  referralHeading: 'Einen Monat schenken, einen Monat bekommen',
  referral: (qualifyDays) =>
    `Kennen Sie jemanden, der MCPEmails gebrauchen könnte? Teilen Sie Ihren Link. Wenn die Person zahlt und ihre erste Zahlung ${qualifyDays} Tage alt ist, bekommen Sie beide einen Monat gratis.`,
  manageHeading: 'Abonnement verwalten',
  manageText:
    'Tarif wechseln, Karte aktualisieren oder kündigen können Sie jederzeit selbst. Eine E-Mail an uns ist nicht nötig, und eine Kündigung wird zum Ende des bereits bezahlten Zeitraums wirksam:',
  manageBefore: 'Tarif wechseln, Karte aktualisieren oder kündigen können Sie jederzeit in',
  manageLink: 'Ihrem Dashboard',
  manageStop: '.',
  manageAfter: 'Eine Kündigung wird zum Ende des bereits bezahlten Zeitraums wirksam.',
  withdraw:
    'Sie können diesen Vertrag innerhalb von 14 Tagen ohne Angabe von Gründen widerrufen, und wir erstatten die erste Abbuchung vollständig.',
  howItWorks: 'So funktioniert es',
  howWithdrawalWorks: 'So funktioniert der Widerruf',
  stop: '.',
  footerText: (address) =>
    `Fragen, oder stimmt etwas nicht? Antworten Sie auf diese E-Mail oder schreiben Sie an ${address}. Wir antworten innerhalb eines Werktags.`,
  footerBefore: 'Fragen, oder stimmt etwas nicht? Antworten Sie auf diese E-Mail oder schreiben Sie an',
  footerAfter: '. Wir antworten innerhalb eines Werktags.',
  features: {
    'Everything in Free': 'Alles aus Free',
    '3 connected inboxes': '3 verbundene Postfächer',
    'No monthly action cap': 'Kein monatliches Aktionslimit',
    '2x higher burst rate limit': '2x höheres Burst-Ratenlimit',
    'Priority email support': 'Bevorzugter E-Mail-Support',
    'Everything in Personal': 'Alles aus Personal',
    '10 connected inboxes': '10 verbundene Postfächer',
    '5x higher burst rate limit': '5x höheres Burst-Ratenlimit',
    'Longer analytics history': 'Längerer Analyseverlauf',
    'Follow-up reminders when nobody replies to mail you sent':
      'Erinnerungen, wenn niemand auf Ihre gesendete E-Mail antwortet',
    'Snooze: mail leaves the inbox and comes back when you choose':
      'Zurückstellen: Die E-Mail verlässt den Posteingang und kommt zur gewählten Zeit zurück',
    'A daily morning brief, placed straight in your inbox': 'Ein tägliches Morgen-Briefing, direkt in Ihrem Posteingang',
    'Search every connected inbox at once': 'Alle verbundenen Postfächer auf einmal durchsuchen',
    'Instructions for your AI, per inbox': 'Anweisungen für Ihre KI, pro Postfach',
    'Webhooks for new mail': 'Webhooks für neue E-Mails',
    'Everything in Pro': 'Alles aus Pro',
    '10 connected inboxes included, $3 a month for each extra mailbox':
      '10 verbundene Postfächer inklusive, $3 pro Monat für jedes weitere Postfach',
    'Unlimited members at no extra cost, each with private mailboxes': 'Unbegrenzt viele Mitglieder ohne Aufpreis, jedes mit privaten Postfächern',
    'Admins approve held sends': 'Admins geben zurückgehaltene Sendungen frei',
    'Several workspaces on one subscription': 'Mehrere Workspaces in einem Abonnement',
    'Private mailboxes for each person, up to 10 each': 'Private Postfächer für jede Person, bis zu 10 pro Person',
    'Choose who can read or send from each company mailbox': 'Für jedes Firmenpostfach wählen, wer lesen oder senden kann',
    'Recipient rules for outgoing mail': 'Empfängerregeln für ausgehende E-Mails',
    'Audit log with CSV export': 'Audit-Log mit CSV-Export',
  },
};

const fr: PurchaseCopy = {
  lang: 'fr',
  colon: ' : ',
  subject: (plan) => `Votre abonnement MCPEmails ${plan} est actif`,
  title: (plan) => `Votre forfait ${plan} est actif`,
  lead: (plan) =>
    `Merci pour votre abonnement. Votre forfait ${plan} est actif dès maintenant : vous n'avez donc rien à attendre.`,
  leadProcessing: (plan) =>
    `Merci pour votre abonnement. Votre forfait ${plan} est actif dès maintenant. Votre prélèvement bancaire est en cours de traitement, ce qui peut prendre quelques jours ouvrés, et vous avez un accès complet en attendant.`,
  htmlLead:
    "Merci pour votre abonnement. Il est actif sur votre compte dès maintenant : vous n'avez donc rien à attendre.",
  htmlLeadProcessing:
    'Merci pour votre abonnement. Il est actif sur votre compte dès maintenant. Votre prélèvement bancaire est en cours de traitement, ce qui peut prendre quelques jours ouvrés, et vous avez un accès complet en attendant.',
  boughtHeading: 'Votre achat',
  planLabel: 'Forfait',
  priceLabel: 'Prix',
  chargedToday: "Débité aujourd'hui",
  beingDebited: 'Prélèvement en cours',
  pricePer: (amount, interval) => `${amount} par ${interval === 'year' ? 'an' : 'mois'}`,
  localNote: (paid, base) =>
    `Vous avez payé en ${paid}. Chaque renouvellement correspond au prix en ${base} ci-dessus, converti au taux de change du jour du renouvellement.`,
  getHeading: 'Ce que vous obtenez',
  headline: {
    standard: (max, free) =>
      `${max === null ? 'Boîtes connectées illimitées' : `${max} boîtes connectées`}, contre ${free} avec le forfait Gratuit.`,
    business: (included, free, extraPrice) =>
      `${included} boîtes connectées incluses, contre ${free} avec le forfait Gratuit. Chaque boîte supplémentaire coûte ${extraPrice} par mois.`,
    seat: (minSeats, included, extraPrice) =>
      `Facturation par personne qui connecte une boîte, avec un minimum de ${minSeats} personnes. Les personnes qui n'ont pas de boîte à elles ne sont pas facturées, quel que soit leur rôle. ${included} boîtes communes à l'entreprise sont incluses, et chaque boîte supplémentaire coûte ${extraPrice} par mois.`,
  },
  connectHeading: 'Connectez votre prochaine boîte',
  connectBody: "Votre agent n'accède qu'aux boîtes que vous connectez : le forfait vaut donc ce que vous y branchez.",
  connectHere: 'Ajoutez la suivante ici :',
  connectCta: 'Connecter une boîte',
  referralHeading: 'Offrez un mois, recevez un mois',
  referral: (qualifyDays) =>
    `Vous connaissez quelqu'un à qui MCPEmails serait utile ? Partagez votre lien. Quand cette personne paie et que son premier paiement date de ${qualifyDays} jours, vous recevez chacun un mois gratuit.`,
  manageHeading: 'Gérer votre abonnement',
  manageText:
    "Changez de forfait, mettez à jour votre carte ou annulez à tout moment, sans avoir à nous écrire. L'annulation prend effet à la fin de la période que vous avez déjà payée :",
  manageBefore: 'Changez de forfait, mettez à jour votre carte ou annulez à tout moment depuis',
  manageLink: 'votre tableau de bord',
  manageStop: '.',
  manageAfter: "L'annulation prend effet à la fin de la période que vous avez déjà payée.",
  withdraw:
    'Vous pouvez vous rétracter de ce contrat dans un délai de 14 jours sans donner de motif, et nous remboursons le premier prélèvement en totalité.',
  howItWorks: 'Comment cela fonctionne',
  howWithdrawalWorks: 'Comment fonctionne la rétractation',
  stop: '.',
  footerText: (address) =>
    `Des questions, ou quelque chose ne va pas ? Répondez à cet e-mail ou écrivez à ${address}. Nous répondons sous un jour ouvré.`,
  footerBefore: 'Des questions, ou quelque chose ne va pas ? Répondez à cet e-mail ou écrivez à',
  footerAfter: '. Nous répondons sous un jour ouvré.',
  features: {
    'Everything in Free': "Tout ce que contient l'offre Gratuit",
    '3 connected inboxes': '3 boîtes connectées',
    'No monthly action cap': "Pas de plafond mensuel d'actions",
    '2x higher burst rate limit': 'Limite de pointe 2x plus élevée',
    'Priority email support': 'Support prioritaire par e-mail',
    'Everything in Personal': 'Tout ce que contient Personal',
    '10 connected inboxes': '10 boîtes connectées',
    '5x higher burst rate limit': 'Limite de pointe 5x plus élevée',
    'Longer analytics history': "Historique d'analytique plus long",
    'Follow-up reminders when nobody replies to mail you sent':
      'Des relances quand personne ne répond à un e-mail que vous avez envoyé',
    'Snooze: mail leaves the inbox and comes back when you choose':
      "Mise en attente : l'e-mail quitte la boîte de réception et revient au moment choisi",
    'A daily morning brief, placed straight in your inbox':
      'Un récapitulatif chaque matin, déposé directement dans votre boîte de réception',
    'Search every connected inbox at once': 'Recherche dans toutes vos boîtes connectées à la fois',
    'Instructions for your AI, per inbox': 'Des instructions pour votre IA, boîte par boîte',
    'Webhooks for new mail': 'Webhooks pour les nouveaux e-mails',
    'Everything in Pro': 'Tout ce que contient Pro',
    '10 connected inboxes included, $3 a month for each extra mailbox':
      '10 boîtes connectées incluses, 3 $ par mois pour chaque boîte en plus',
    'Unlimited members at no extra cost, each with private mailboxes': 'Membres illimités sans surcoût, chacun avec ses boîtes privées',
    'Admins approve held sends': 'Les administrateurs valident les envois en attente',
    'Several workspaces on one subscription': 'Plusieurs espaces de travail sur un seul abonnement',
    'Private mailboxes for each person, up to 10 each': "Des boîtes privées pour chaque personne, jusqu'à 10 par personne",
    'Choose who can read or send from each company mailbox': "Choisissez qui peut lire ou envoyer depuis chaque boîte d'entreprise",
    'Recipient rules for outgoing mail': 'Règles de destinataires pour les e-mails sortants',
    'Audit log with CSV export': "Journal d'audit avec export CSV",
  },
};

const es: PurchaseCopy = {
  lang: 'es',
  colon: ': ',
  subject: (plan) => `Tu suscripción ${plan} de MCPEmails está activa`,
  title: (plan) => `Tu plan ${plan} está activo`,
  lead: (plan) => `Gracias por suscribirte. Tu plan ${plan} ya está activo, así que no tienes que esperar a nada.`,
  leadProcessing: (plan) =>
    `Gracias por suscribirte. Tu plan ${plan} ya está activo. El cargo en tu cuenta bancaria se está procesando, lo que puede tardar unos días hábiles, y mientras tanto tienes acceso completo.`,
  htmlLead: 'Gracias por suscribirte. Ya está activo en tu cuenta, así que no tienes que esperar a nada.',
  htmlLeadProcessing:
    'Gracias por suscribirte. Ya está activo en tu cuenta. El cargo en tu cuenta bancaria se está procesando, lo que puede tardar unos días hábiles, y mientras tanto tienes acceso completo.',
  boughtHeading: 'Lo que has comprado',
  planLabel: 'Plan',
  priceLabel: 'Precio',
  chargedToday: 'Cobrado hoy',
  beingDebited: 'Cargo en curso',
  pricePer: (amount, interval) => `${amount} al ${interval === 'year' ? 'año' : 'mes'}`,
  localNote: (paid, base) =>
    `Has pagado en ${paid}. Cada renovación será el precio en ${base} indicado arriba, convertido al tipo de cambio del día en que se renueve.`,
  getHeading: 'Lo que obtienes',
  headline: {
    standard: (max, free) =>
      `${max === null ? 'Bandejas conectadas ilimitadas' : `${max} bandejas conectadas`}, frente a ${free} en Gratis.`,
    business: (included, free, extraPrice) =>
      `${included} bandejas conectadas incluidas, frente a ${free} en Gratis. Cada buzón extra cuesta ${extraPrice} al mes.`,
    seat: (minSeats, included, extraPrice) =>
      `Se factura por cada persona que conecta un buzón, con un mínimo de ${minSeats} personas. Quien no tenga uno propio no paga, sea cual sea su rol. Se incluyen ${included} buzones de toda la empresa, y cada uno extra cuesta ${extraPrice} al mes.`,
  },
  connectHeading: 'Conecta tu siguiente bandeja',
  connectBody: 'Tu agente solo llega a los buzones que conectas, así que el plan vale lo que le conectes.',
  connectHere: 'Añade el siguiente aquí:',
  connectCta: 'Conectar una bandeja',
  referralHeading: 'Regala un mes, consigue un mes',
  referral: (qualifyDays) =>
    `¿Conoces a alguien a quien le vendría bien MCPEmails? Comparte tu enlace. Cuando pague y su primer pago tenga ${qualifyDays} días, cada uno recibirá un mes gratis.`,
  manageHeading: 'Gestiona tu suscripción',
  manageText:
    'Cambia de plan, actualiza tu tarjeta o cancela cuando quieras, sin necesidad de escribirnos. La cancelación se hace efectiva al final del periodo que ya has pagado:',
  manageBefore: 'Cambia de plan, actualiza tu tarjeta o cancela cuando quieras desde',
  manageLink: 'tu panel',
  manageStop: '.',
  manageAfter: 'La cancelación se hace efectiva al final del periodo que ya has pagado.',
  withdraw:
    'Puedes desistir de este contrato en un plazo de 14 días sin dar ningún motivo, y te reembolsamos el primer cargo íntegramente.',
  howItWorks: 'Cómo funciona',
  howWithdrawalWorks: 'Cómo funciona el desistimiento',
  stop: '.',
  footerText: (address) =>
    `¿Tienes preguntas o algo no cuadra? Responde a este correo o escribe a ${address}. Respondemos en un día hábil.`,
  footerBefore: '¿Tienes preguntas o algo no cuadra? Responde a este correo o escribe a',
  footerAfter: '. Respondemos en un día hábil.',
  features: {
    'Everything in Free': 'Todo lo del plan Gratis',
    '3 connected inboxes': '3 bandejas conectadas',
    'No monthly action cap': 'Sin límite mensual de acciones',
    '2x higher burst rate limit': 'Límite de ráfaga 2x más alto',
    'Priority email support': 'Soporte prioritario por correo',
    'Everything in Personal': 'Todo lo de Personal',
    '10 connected inboxes': '10 bandejas conectadas',
    '5x higher burst rate limit': 'Límite de ráfaga 5x más alto',
    'Longer analytics history': 'Más historial de analíticas',
    'Follow-up reminders when nobody replies to mail you sent':
      'Recordatorios cuando nadie responde a un correo que enviaste',
    'Snooze: mail leaves the inbox and comes back when you choose':
      'Posponer: el correo sale de la bandeja de entrada y vuelve cuando tú elijas',
    'A daily morning brief, placed straight in your inbox':
      'Un resumen cada mañana, directamente en tu bandeja de entrada',
    'Search every connected inbox at once': 'Busca en todas tus bandejas conectadas a la vez',
    'Instructions for your AI, per inbox': 'Instrucciones para tu IA, por bandeja',
    'Webhooks for new mail': 'Webhooks para el correo nuevo',
    'Everything in Pro': 'Todo lo de Pro',
    '10 connected inboxes included, $3 a month for each extra mailbox':
      '10 bandejas conectadas incluidas, $3 al mes por cada buzón extra',
    'Unlimited members at no extra cost, each with private mailboxes': 'Miembros ilimitados sin coste extra, cada uno con sus buzones privados',
    'Admins approve held sends': 'Los administradores aprueban los envíos en espera',
    'Several workspaces on one subscription': 'Varios espacios de trabajo en una sola suscripción',
    'Private mailboxes for each person, up to 10 each': 'Buzones privados para cada persona, hasta 10 por persona',
    'Choose who can read or send from each company mailbox': 'Elige quién puede leer o enviar desde cada buzón de empresa',
    'Recipient rules for outgoing mail': 'Reglas de destinatarios para el correo saliente',
    'Audit log with CSV export': 'Registro de auditoría con exportación a CSV',
  },
};

const pt: PurchaseCopy = {
  lang: 'pt-BR',
  colon: ': ',
  subject: (plan) => `Sua assinatura ${plan} do MCPEmails está ativa`,
  title: (plan) => `Seu plano ${plan} está ativo`,
  lead: (plan) => `Obrigado por assinar. Seu plano ${plan} já está ativo, então não precisa esperar por nada.`,
  leadProcessing: (plan) =>
    `Obrigado por assinar. Seu plano ${plan} já está ativo. Seu débito bancário está sendo processado, o que pode levar alguns dias úteis, e você tem acesso completo enquanto isso.`,
  htmlLead: 'Obrigado por assinar. Ele já está ativo na sua conta, então não precisa esperar por nada.',
  htmlLeadProcessing:
    'Obrigado por assinar. Ele já está ativo na sua conta. Seu débito bancário está sendo processado, o que pode levar alguns dias úteis, e você tem acesso completo enquanto isso.',
  boughtHeading: 'O que você comprou',
  planLabel: 'Plano',
  priceLabel: 'Preço',
  chargedToday: 'Cobrado hoje',
  beingDebited: 'Débito em andamento',
  pricePer: (amount, interval) => `${amount} por ${interval === 'year' ? 'ano' : 'mês'}`,
  localNote: (paid, base) =>
    `Você pagou em ${paid}. Cada renovação será o preço em ${base} acima, convertido pela taxa de câmbio do dia da renovação.`,
  getHeading: 'O que você recebe',
  headline: {
    standard: (max, free) =>
      `${max === null ? 'Caixas de entrada conectadas ilimitadas' : `${max} caixas de entrada conectadas`}, contra ${free} no Free.`,
    business: (included, free, extraPrice) =>
      `${included} caixas de entrada conectadas incluídas, contra ${free} no Free. Cada caixa de correio extra custa ${extraPrice} por mês.`,
    seat: (minSeats, included, extraPrice) =>
      `A cobrança é por pessoa que conecta uma caixa de correio, com mínimo de ${minSeats} pessoas. Quem não tem uma própria não paga, seja qual for a função. ${included} caixas de correio da empresa estão incluídas, e cada uma extra custa ${extraPrice} por mês.`,
  },
  connectHeading: 'Conecte sua próxima caixa de entrada',
  connectBody: 'Seu agente só alcança as caixas de correio que você conecta, então o plano vale o que você conecta a ele.',
  connectHere: 'Adicione a próxima aqui:',
  connectCta: 'Conectar uma caixa de entrada',
  referralHeading: 'Dê um mês, ganhe um mês',
  referral: (qualifyDays) =>
    `Conhece alguém que usaria o MCPEmails? Compartilhe seu link. Quando a pessoa pagar e o primeiro pagamento dela completar ${qualifyDays} dias, vocês dois ganham um mês grátis.`,
  manageHeading: 'Gerencie sua assinatura',
  manageText:
    'Mude de plano, atualize o cartão ou cancele quando quiser, sem precisar nos escrever. O cancelamento vale a partir do fim do período que você já pagou:',
  manageBefore: 'Mude de plano, atualize o cartão ou cancele quando quiser pelo',
  manageLink: 'seu painel',
  manageStop: '.',
  manageAfter: 'O cancelamento vale a partir do fim do período que você já pagou.',
  withdraw:
    'Você pode desistir deste contrato em até 14 dias sem informar o motivo, e nós reembolsamos a primeira cobrança integralmente.',
  howItWorks: 'Como funciona',
  howWithdrawalWorks: 'Como funciona a desistência',
  stop: '.',
  footerText: (address) =>
    `Tem dúvidas, ou algo parece errado? Responda a este e-mail ou escreva para ${address}. Respondemos em até um dia útil.`,
  footerBefore: 'Tem dúvidas, ou algo parece errado? Responda a este e-mail ou escreva para',
  footerAfter: '. Respondemos em até um dia útil.',
  features: {
    'Everything in Free': 'Tudo do Free',
    '3 connected inboxes': '3 caixas de entrada conectadas',
    'No monthly action cap': 'Sem limite mensal de ações',
    '2x higher burst rate limit': 'Limite de pico 2x maior',
    'Priority email support': 'Suporte prioritário por e-mail',
    'Everything in Personal': 'Tudo do Personal',
    '10 connected inboxes': '10 caixas de entrada conectadas',
    '5x higher burst rate limit': 'Limite de pico 5x maior',
    'Longer analytics history': 'Histórico de análise mais longo',
    'Follow-up reminders when nobody replies to mail you sent':
      'Lembretes de acompanhamento quando ninguém responde ao e-mail que você enviou',
    'Snooze: mail leaves the inbox and comes back when you choose':
      'Adiar: o e-mail sai da caixa de entrada e volta quando você escolher',
    'A daily morning brief, placed straight in your inbox':
      'Um resumo matinal diário, colocado direto na sua caixa de entrada',
    'Search every connected inbox at once': 'Pesquisa em todas as caixas de entrada conectadas de uma vez',
    'Instructions for your AI, per inbox': 'Instruções para a sua IA, por caixa de entrada',
    'Webhooks for new mail': 'Webhooks para e-mails novos',
    'Everything in Pro': 'Tudo do Pro',
    '10 connected inboxes included, $3 a month for each extra mailbox':
      '10 caixas de entrada conectadas incluídas, $3 por mês por cada caixa de correio extra',
    'Unlimited members at no extra cost, each with private mailboxes': 'Membros ilimitados sem custo extra, cada um com suas caixas privadas',
    'Admins approve held sends': 'Administradores aprovam envios retidos',
    'Several workspaces on one subscription': 'Vários espaços de trabalho em uma assinatura',
    'Private mailboxes for each person, up to 10 each': 'Caixas de correio privadas para cada pessoa, até 10 por pessoa',
    'Choose who can read or send from each company mailbox': 'Escolha quem pode ler ou enviar de cada caixa da empresa',
    'Recipient rules for outgoing mail': 'Regras de destinatários para e-mails enviados',
    'Audit log with CSV export': 'Registro de auditoria com exportação em CSV',
  },
};

const nb: PurchaseCopy = {
  lang: 'nb',
  colon: ': ',
  subject: (plan) => `MCPEmails-abonnementet ditt på ${plan} er aktivt`,
  title: (plan) => `${plan}-abonnementet ditt er aktivt`,
  lead: (plan) =>
    `Takk for at du abonnerer. ${plan}-abonnementet ditt er aktivt nå, så det er ingenting å vente på.`,
  leadProcessing: (plan) =>
    `Takk for at du abonnerer. ${plan}-abonnementet ditt er aktivt nå. Banktrekket ditt behandles, noe som kan ta noen virkedager, og du har full tilgang i mellomtiden.`,
  htmlLead: 'Takk for at du abonnerer. Det er aktivt på kontoen din nå, så det er ingenting å vente på.',
  htmlLeadProcessing:
    'Takk for at du abonnerer. Det er aktivt på kontoen din nå. Banktrekket ditt behandles, noe som kan ta noen virkedager, og du har full tilgang i mellomtiden.',
  boughtHeading: 'Dette har du kjøpt',
  planLabel: 'Abonnement',
  priceLabel: 'Pris',
  chargedToday: 'Belastet i dag',
  beingDebited: 'Trekkes nå',
  pricePer: (amount, interval) => `${amount} per ${interval === 'year' ? 'år' : 'måned'}`,
  localNote: (paid, base) =>
    `Du betalte i ${paid}. Hver fornyelse er ${base}-prisen over, omregnet til valutakursen den dagen abonnementet fornyes.`,
  getHeading: 'Dette får du',
  headline: {
    standard: (max, free) =>
      `${max === null ? 'Ubegrenset antall tilkoblede innbokser' : `${max} tilkoblede innbokser`}, opp fra ${free} på Gratis.`,
    business: (included, free, extraPrice) =>
      `${included} tilkoblede innbokser inkludert, opp fra ${free} på Gratis. Hver ekstra postkasse koster ${extraPrice} i måneden.`,
    seat: (minSeats, included, extraPrice) =>
      `Faktureres per person som kobler til en postkasse, minst ${minSeats} personer. De som ikke har en egen, er gratis, uansett rolle. ${included} felles postkasser for bedriften er inkludert, og hver ekstra koster ${extraPrice} i måneden.`,
  },
  connectHeading: 'Koble til den neste innboksen',
  connectBody: 'Agenten din når bare postkassene du kobler til, så abonnementet er verdt det du kobler til det.',
  connectHere: 'Legg til den neste her:',
  connectCta: 'Koble til en innboks',
  referralHeading: 'Gi en måned, få en måned',
  referral: (qualifyDays) =>
    `Kjenner du noen som ville hatt nytte av MCPEmails? Del lenken din. Når de betaler og den første betalingen deres er ${qualifyDays} dager gammel, får dere begge en gratis måned.`,
  manageHeading: 'Administrer abonnementet',
  manageText:
    'Bytt abonnement, oppdater kortet eller si opp når som helst. Du trenger ikke å sende oss e-post, og en oppsigelse gjelder fra slutten av perioden du allerede har betalt for:',
  manageBefore: 'Bytt abonnement, oppdater kortet eller si opp når som helst fra',
  manageLink: 'dashbordet ditt',
  manageStop: '.',
  manageAfter: 'En oppsigelse gjelder fra slutten av perioden du allerede har betalt for.',
  withdraw:
    'Du kan gå fra denne avtalen innen 14 dager uten å oppgi noen grunn, og vi refunderer hele det første trekket.',
  howItWorks: 'Slik fungerer det',
  howWithdrawalWorks: 'Slik fungerer angreretten',
  stop: '.',
  footerText: (address) =>
    `Har du spørsmål, eller ser noe feil ut? Svar på denne e-posten eller skriv til ${address}. Vi svarer innen én virkedag.`,
  footerBefore: 'Har du spørsmål, eller ser noe feil ut? Svar på denne e-posten eller skriv til',
  footerAfter: '. Vi svarer innen én virkedag.',
  features: {
    'Everything in Free': 'Alt i Gratis',
    '3 connected inboxes': '3 tilkoblede innbokser',
    'No monthly action cap': 'Ingen månedlig handlingsgrense',
    '2x higher burst rate limit': '2x høyere burst-grense',
    'Priority email support': 'Prioritert e-poststøtte',
    'Everything in Personal': 'Alt i Personal',
    '10 connected inboxes': '10 tilkoblede innbokser',
    '5x higher burst rate limit': '5x høyere burst-grense',
    'Longer analytics history': 'Lengre analysehistorikk',
    'Follow-up reminders when nobody replies to mail you sent': 'Påminnelser når ingen svarer på e-post du har sendt',
    'Snooze: mail leaves the inbox and comes back when you choose':
      'Utsett: e-post forsvinner fra innboksen og kommer tilbake når du vil',
    'A daily morning brief, placed straight in your inbox': 'En daglig morgenoppsummering, lagt rett i innboksen din',
    'Search every connected inbox at once': 'Søk i alle tilkoblede innbokser samtidig',
    'Instructions for your AI, per inbox': 'Instruksjoner til AI-en din, per innboks',
    'Webhooks for new mail': 'Webhooks for ny e-post',
    'Everything in Pro': 'Alt i Pro',
    '10 connected inboxes included, $3 a month for each extra mailbox':
      '10 tilkoblede innbokser inkludert, $3 i måneden for hver ekstra postkasse',
    'Unlimited members at no extra cost, each with private mailboxes': 'Ubegrenset antall medlemmer uten ekstra kostnad, hver med private postkasser',
    'Admins approve held sends': 'Administratorer godkjenner sendinger som venter',
    'Several workspaces on one subscription': 'Flere arbeidsområder på ett abonnement',
    'Private mailboxes for each person, up to 10 each': 'Private postkasser for hver person, opptil 10 per person',
    'Choose who can read or send from each company mailbox': 'Velg hvem som kan lese eller sende fra hver firmapostkasse',
    'Recipient rules for outgoing mail': 'Mottakerregler for utgående e-post',
    'Audit log with CSV export': 'Revisjonslogg med CSV-eksport',
  },
};

const ja: PurchaseCopy = {
  lang: 'ja',
  colon: '：',
  subject: (plan) => `MCPEmailsの${plan}プランが有効になりました`,
  title: (plan) => `${plan}プランが有効になりました`,
  lead: (plan) =>
    `ご登録ありがとうございます。${plan}プランはすでに有効になっており、お待ちいただく必要はありません。`,
  leadProcessing: (plan) =>
    `ご登録ありがとうございます。${plan}プランはすでに有効になっています。口座振替は現在処理中で、完了まで数営業日かかる場合がありますが、その間もすべての機能をご利用いただけます。`,
  htmlLead:
    'ご登録ありがとうございます。プランはアカウントですでに有効になっており、お待ちいただく必要はありません。',
  htmlLeadProcessing:
    'ご登録ありがとうございます。プランはアカウントですでに有効になっています。口座振替は現在処理中で、完了まで数営業日かかる場合がありますが、その間もすべての機能をご利用いただけます。',
  boughtHeading: 'ご購入内容',
  planLabel: 'プラン',
  priceLabel: '料金',
  chargedToday: '本日の請求額',
  beingDebited: '振替処理中の金額',
  pricePer: (amount, interval) => `${interval === 'year' ? '年額' : '月額'}${amount}`,
  localNote: (paid, base) =>
    `お支払いは${paid}で行われました。更新時の金額は、上記の${base}建ての料金を更新日の為替レートで換算した額になります。`,
  getHeading: 'ご利用いただける内容',
  headline: {
    standard: (max, free) =>
      max === null
        ? `接続できる受信トレイは無制限です（Freeでは${free}件）。`
        : `接続できる受信トレイは${max}件です（Freeでは${free}件）。`,
    business: (included, free, extraPrice) =>
      `接続できる受信トレイが${included}件含まれます（Freeでは${free}件）。追加のメールボックスは1件につき月額${extraPrice}です。`,
    seat: (minSeats, included, extraPrice) =>
      `メールボックスを接続する人数に応じた請求で、最少${minSeats}名からです。自分のメールボックスを持たない人は、役割にかかわらず無料です。会社全体で使うメールボックスが${included}件含まれ、追加は1件につき月額${extraPrice}です。`,
  },
  connectHeading: '次の受信トレイを接続しましょう',
  connectBody: 'エージェントが利用できるのは、接続したメールボックスだけです。接続するほど、プランを活かせます。',
  connectHere: '次の受信トレイはこちらから追加できます：',
  connectCta: '受信トレイを接続する',
  referralHeading: '1か月贈って、1か月もらう',
  referral: (qualifyDays) =>
    `MCPEmailsを使いそうな方をご存じですか。リンクを共有してください。その方が支払いを行い、最初の支払いから${qualifyDays}日が経つと、お二人とも1か月分が無料になります。`,
  manageHeading: 'サブスクリプションの管理',
  manageText:
    'プランの変更、カードの更新、解約はいつでもご自身で行えます。こちらへのメールは不要で、解約はお支払い済みの期間の終了時に有効になります：',
  manageBefore: 'プランの変更、カードの更新、解約は、いつでも',
  manageLink: 'ダッシュボード',
  manageStop: 'から行えます。',
  manageAfter: '解約は、お支払い済みの期間の終了時に有効になります。',
  withdraw: 'この契約は、14日以内であれば理由を問わず撤回でき、初回の請求額を全額返金します。',
  howItWorks: '手続きの方法',
  howWithdrawalWorks: '撤回の手続きについて',
  stop: '。',
  footerText: (address) =>
    `ご質問がある場合や、内容に誤りがある場合は、このメールに返信するか、${address} までご連絡ください。1営業日以内に返信します。`,
  footerBefore: 'ご質問がある場合や、内容に誤りがある場合は、このメールに返信するか、',
  footerAfter: ' までご連絡ください。1営業日以内に返信します。',
  features: {
    'Everything in Free': 'Freeのすべて',
    '3 connected inboxes': '接続済み受信トレイ3件',
    'No monthly action cap': 'メール操作の月間上限なし',
    '2x higher burst rate limit': 'バースト制限2倍',
    'Priority email support': '優先メールサポート',
    'Everything in Personal': 'Personalのすべて',
    '10 connected inboxes': '接続済み受信トレイ10件',
    '5x higher burst rate limit': 'バースト制限5倍',
    'Longer analytics history': 'より長い分析履歴',
    'Follow-up reminders when nobody replies to mail you sent': '送ったメールに返信がないときのフォローアップ通知',
    'Snooze: mail leaves the inbox and comes back when you choose':
      'スヌーズ：メールを受信トレイから外し、指定した時刻に戻す',
    'A daily morning brief, placed straight in your inbox': '毎朝のブリーフを受信トレイに直接配信',
    'Search every connected inbox at once': '接続済みのすべての受信トレイを一度に検索',
    'Instructions for your AI, per inbox': '受信トレイごとのAIへの指示',
    'Webhooks for new mail': '新着メールのWebhook',
    'Everything in Pro': 'Proのすべて',
    '10 connected inboxes included, $3 a month for each extra mailbox':
      '接続済み受信トレイ10件を含み、追加のメールボックスは1件につき月$3',
    'Unlimited members at no extra cost, each with private mailboxes': 'メンバー無制限、追加料金なし。各自のメールボックスは非公開',
    'Admins approve held sends': '保留中の送信を管理者が承認',
    'Several workspaces on one subscription': '1つのサブスクリプションで複数のワークスペース',
    'Private mailboxes for each person, up to 10 each': '1人あたり最大10件のプライベートメールボックス',
    'Choose who can read or send from each company mailbox': '会社のメールボックスごとに、閲覧可・送信可の相手を選択',
    'Recipient rules for outgoing mail': '送信メールの宛先ルール',
    'Audit log with CSV export': 'CSVエクスポート付きの監査ログ',
  },
};

const it: PurchaseCopy = {
  lang: 'it',
  colon: ': ',
  subject: (plan) => `Il tuo abbonamento ${plan} a MCPEmails è attivo`,
  title: (plan) => `Il tuo piano ${plan} è attivo`,
  lead: (plan) => `Grazie per il tuo abbonamento. Il tuo piano ${plan} è già attivo, quindi non devi aspettare nulla.`,
  leadProcessing: (plan) =>
    `Grazie per il tuo abbonamento. Il tuo piano ${plan} è già attivo. Il tuo addebito diretto è in elaborazione e può richiedere qualche giorno lavorativo. Nel frattempo hai accesso completo.`,
  htmlLead: 'Grazie per il tuo abbonamento. È già attivo sul tuo account, quindi non devi aspettare nulla.',
  htmlLeadProcessing:
    'Grazie per il tuo abbonamento. È già attivo sul tuo account. Il tuo addebito diretto è in elaborazione e può richiedere qualche giorno lavorativo. Nel frattempo hai accesso completo.',
  boughtHeading: 'Che cosa hai acquistato',
  planLabel: 'Piano',
  priceLabel: 'Prezzo',
  chargedToday: 'Addebitato oggi',
  beingDebited: 'Addebito in corso',
  pricePer: (amount, interval) => `${amount} ${interval === 'year' ? "all'anno" : 'al mese'}`,
  localNote: (paid, base) =>
    `Hai pagato in ${paid}. Ogni rinnovo corrisponde al prezzo in ${base} indicato sopra, convertito al tasso di cambio del giorno del rinnovo.`,
  getHeading: 'Che cosa ottieni',
  headline: {
    standard: (max, free) =>
      `${max === null ? 'Caselle collegate illimitate' : `${max} caselle collegate`}, invece di ${free} con Free.`,
    business: (included, free, extraPrice) =>
      `${included} caselle collegate incluse, invece di ${free} con Free. Ogni casella in più costa ${extraPrice} al mese.`,
    seat: (minSeats, included, extraPrice) =>
      `Si paga per ogni persona che collega una casella, con un minimo di ${minSeats} persone. Chi non ne ha una propria non paga, qualunque sia il suo ruolo. Sono incluse ${included} caselle condivise con tutta l'azienda, e ogni casella in più costa ${extraPrice} al mese.`,
  },
  connectHeading: 'Collega la tua prossima casella',
  connectBody: 'Il tuo agente raggiunge solo le caselle che colleghi, quindi più caselle colleghi, più il piano ti rende.',
  connectHere: 'Aggiungi qui la prossima:',
  connectCta: 'Collega una casella',
  referralHeading: 'Regala un mese, ricevi un mese',
  referral: (qualifyDays) =>
    `Conosci qualcuno a cui farebbe comodo MCPEmails? Condividi il tuo link. Quando paga e sono passati ${qualifyDays} giorni dal suo primo pagamento, ricevete entrambi un mese gratis.`,
  manageHeading: 'Gestisci il tuo abbonamento',
  manageText:
    'Cambia piano, aggiorna la carta o disdici quando vuoi, senza bisogno di scriverci. La disdetta ha effetto alla fine del periodo che hai già pagato:',
  manageBefore: 'Cambia piano, aggiorna la carta o disdici quando vuoi dalla',
  manageLink: 'tua dashboard',
  manageStop: '.',
  manageAfter: 'La disdetta ha effetto alla fine del periodo che hai già pagato.',
  withdraw:
    'Puoi recedere da questo contratto entro 14 giorni senza indicare un motivo, e ti rimborsiamo per intero il primo addebito.',
  howItWorks: 'Come funziona',
  howWithdrawalWorks: 'Come funziona il recesso',
  stop: '.',
  footerText: (address) =>
    `Hai domande o qualcosa non torna? Rispondi a questa email o scrivi a ${address}. Rispondiamo entro un giorno lavorativo.`,
  footerBefore: 'Hai domande o qualcosa non torna? Rispondi a questa email o scrivi a',
  footerAfter: '. Rispondiamo entro un giorno lavorativo.',
  features: {
    'Everything in Free': 'Tutto ciò che offre Free',
    '3 connected inboxes': '3 caselle collegate',
    'No monthly action cap': 'Nessun limite mensile di azioni',
    '2x higher burst rate limit': 'Limite di picco 2 volte più alto',
    'Priority email support': 'Assistenza prioritaria via email',
    'Everything in Personal': 'Tutto ciò che offre Personal',
    '10 connected inboxes': '10 caselle collegate',
    '5x higher burst rate limit': 'Limite di picco 5 volte più alto',
    'Longer analytics history': 'Storico delle statistiche più lungo',
    'Follow-up reminders when nobody replies to mail you sent':
      "Promemoria di follow-up quando nessuno risponde a un'email che hai inviato",
    'Snooze: mail leaves the inbox and comes back when you choose':
      "Posticipo: l'email esce dalla Posta in arrivo e torna quando decidi tu",
    'A daily morning brief, placed straight in your inbox':
      'Un riepilogo del mattino ogni giorno, direttamente nella tua casella',
    'Search every connected inbox at once': 'Ricerca in tutte le caselle collegate in una volta sola',
    'Instructions for your AI, per inbox': 'Istruzioni per la tua AI, casella per casella',
    'Webhooks for new mail': 'Webhook per la nuova posta',
    'Everything in Pro': 'Tutto ciò che offre Pro',
    '10 connected inboxes included, $3 a month for each extra mailbox':
      '10 caselle collegate incluse, $3 al mese per ogni casella in più',
    'Unlimited members at no extra cost, each with private mailboxes': 'Membri illimitati senza costi aggiuntivi, ognuno con le sue caselle private',
    'Admins approve held sends': 'Gli amministratori approvano gli invii in attesa di revisione',
    'Several workspaces on one subscription': 'Più workspace con un solo abbonamento',
    'Private mailboxes for each person, up to 10 each': 'Caselle private per ogni persona, fino a 10 ciascuna',
    'Choose who can read or send from each company mailbox': 'Scegli chi può leggere o inviare da ogni casella aziendale',
    'Recipient rules for outgoing mail': 'Regole sui destinatari per la posta in uscita',
    'Audit log with CSV export': 'Registro di audit con esportazione CSV',
  },
};

const ko: PurchaseCopy = {
  lang: 'ko',
  colon: ': ',
  subject: (plan) => `MCPEmails ${plan} 요금제가 활성화되었습니다`,
  title: (plan) => `${plan} 요금제가 활성화되었습니다`,
  lead: (plan) => `구독해 주셔서 감사합니다. ${plan} 요금제가 이미 활성화되어 있어 기다리실 필요가 없습니다.`,
  leadProcessing: (plan) =>
    `구독해 주셔서 감사합니다. ${plan} 요금제가 이미 활성화되어 있습니다. 계좌 자동이체는 현재 처리 중이며 영업일 기준으로 며칠이 걸릴 수 있습니다. 그동안에도 모든 기능을 이용하실 수 있습니다.`,
  htmlLead: '구독해 주셔서 감사합니다. 요금제가 계정에 이미 활성화되어 있어 기다리실 필요가 없습니다.',
  htmlLeadProcessing:
    '구독해 주셔서 감사합니다. 요금제가 계정에 이미 활성화되어 있습니다. 계좌 자동이체는 현재 처리 중이며 영업일 기준으로 며칠이 걸릴 수 있습니다. 그동안에도 모든 기능을 이용하실 수 있습니다.',
  boughtHeading: '구매 내역',
  planLabel: '요금제',
  priceLabel: '가격',
  chargedToday: '오늘 결제된 금액',
  beingDebited: '이체 처리 중인 금액',
  pricePer: (amount, interval) => `${interval === 'year' ? '연' : '월'} ${amount}`,
  localNote: (paid, base) =>
    `결제는 ${paid} 통화로 이루어졌습니다. 갱신할 때마다 위에 표시된 ${base} 기준 가격을 갱신일의 환율로 환산한 금액이 결제됩니다.`,
  getHeading: '이용하실 수 있는 내용',
  headline: {
    standard: (max, free) =>
      max === null ? `연결 메일함 무제한(Free에서는 ${free}개).` : `연결 메일함 ${max}개(Free에서는 ${free}개).`,
    business: (included, free, extraPrice) =>
      `연결 메일함 ${included}개 포함(Free에서는 ${free}개). 추가 메일함은 개당 월 ${extraPrice}입니다.`,
    seat: (minSeats, included, extraPrice) =>
      `메일함을 연결하는 사람 수만큼 결제하며, 최소 ${minSeats}명부터입니다. 자기 메일함이 없는 사람은 역할과 관계없이 무료입니다. 회사 전체가 함께 쓰는 메일함 ${included}개가 포함되고, 추가 메일함은 개당 월 ${extraPrice}입니다.`,
  },
  connectHeading: '다음 메일함을 연결해 보세요',
  connectBody: '에이전트는 연결한 메일함에만 접근할 수 있습니다. 메일함을 많이 연결할수록 요금제를 더 알차게 활용할 수 있습니다.',
  connectHere: '다음 메일함은 여기에서 추가하세요:',
  connectCta: '메일함 연결',
  referralHeading: '한 달을 선물하고, 한 달을 받으세요',
  referral: (qualifyDays) =>
    `MCPEmails가 도움이 될 만한 분을 알고 계신가요? 링크를 공유해 보세요. 그분이 결제하고 첫 결제일로부터 ${qualifyDays}일이 지나면 두 분 모두 한 달을 무료로 받습니다.`,
  manageHeading: '구독 관리',
  manageText:
    '요금제 변경, 카드 업데이트, 해지는 언제든지 직접 하실 수 있으며 저희에게 메일을 보내실 필요가 없습니다. 해지는 이미 결제하신 기간이 끝날 때 적용됩니다:',
  manageBefore: '요금제 변경, 카드 업데이트, 해지는 언제든지',
  manageLink: '대시보드',
  manageStop: '에서 하실 수 있습니다.',
  manageAfter: '해지는 이미 결제하신 기간이 끝날 때 적용됩니다.',
  withdraw: '이 계약은 14일 이내에 사유 없이 철회하실 수 있으며, 첫 결제 금액은 전액 환불해 드립니다.',
  howItWorks: '진행 방법',
  howWithdrawalWorks: '철회 절차 안내',
  stop: '.',
  footerText: (address) =>
    `궁금한 점이 있거나 내용이 잘못되었나요? 이 메일에 답장하시거나 ${address} 주소로 연락해 주세요. 영업일 기준 1일 이내에 답변드립니다.`,
  footerBefore: '궁금한 점이 있거나 내용이 잘못되었나요? 이 메일에 답장하시거나',
  footerAfter: ' 주소로 연락해 주세요. 영업일 기준 1일 이내에 답변드립니다.',
  features: {
    'Everything in Free': 'Free의 모든 기능',
    '3 connected inboxes': '연결 메일함 3개',
    'No monthly action cap': '이메일 작업 월간 한도 없음',
    '2x higher burst rate limit': '버스트 요청 한도 2배',
    'Priority email support': '우선 이메일 지원',
    'Everything in Personal': 'Personal의 모든 기능',
    '10 connected inboxes': '연결 메일함 10개',
    '5x higher burst rate limit': '버스트 요청 한도 5배',
    'Longer analytics history': '더 긴 분석 기록 보관',
    'Follow-up reminders when nobody replies to mail you sent':
      '보낸 메일에 답이 없으면 알려 주는 후속 확인 리마인더',
    'Snooze: mail leaves the inbox and comes back when you choose':
      '다시 알림: 메일이 받은편지함에서 사라졌다가 지정한 때에 돌아옵니다',
    'A daily morning brief, placed straight in your inbox': '매일 아침 받은편지함으로 도착하는 모닝 브리핑',
    'Search every connected inbox at once': '연결된 모든 메일함 한 번에 검색',
    'Instructions for your AI, per inbox': '메일함별 AI 지침',
    'Webhooks for new mail': '새 메일 웹훅',
    'Everything in Pro': 'Pro의 모든 기능',
    '10 connected inboxes included, $3 a month for each extra mailbox': '메일함 10개 포함, 추가 메일함은 개당 월 $3',
    'Unlimited members at no extra cost, each with private mailboxes': '추가 비용 없는 무제한 멤버, 멤버별 비공개 메일함',
    'Admins approve held sends': '검토 대기 중인 발송을 관리자가 승인',
    'Several workspaces on one subscription': '구독 하나로 여러 워크스페이스',
    'Private mailboxes for each person, up to 10 each': '멤버별 비공개 메일함, 1인당 최대 10개',
    'Choose who can read or send from each company mailbox': '회사 메일함마다 읽거나 보낼 수 있는 사람 지정',
    'Recipient rules for outgoing mail': '발신 메일의 수신자 규칙',
    'Audit log with CSV export': '감사 로그 및 CSV 내보내기',
  },
};

const zh: PurchaseCopy = {
  lang: 'zh-CN',
  colon: '：',
  subject: (plan) => `你的 MCPEmails ${plan} 订阅已生效`,
  title: (plan) => `${plan} 套餐已生效`,
  lead: (plan) => `感谢订阅。${plan} 套餐已经生效，不用等待。`,
  leadProcessing: (plan) =>
    `感谢订阅。${plan} 套餐已经生效。银行扣款还在处理，可能需要几个工作日，这期间所有功能都可以正常使用。`,
  htmlLead: '感谢订阅。套餐已经在你的账户生效，不用等待。',
  htmlLeadProcessing:
    '感谢订阅。套餐已经在你的账户生效。银行扣款还在处理，可能需要几个工作日，这期间所有功能都可以正常使用。',
  boughtHeading: '购买内容',
  planLabel: '套餐',
  priceLabel: '价格',
  chargedToday: '今日扣款',
  beingDebited: '扣款处理中',
  pricePer: (amount, interval) => `${interval === 'year' ? '每年' : '每月'} ${amount}`,
  localNote: (paid, base) =>
    `这次付款使用的货币是 ${paid}。以后每次续费都按上面的 ${base} 价格，以续费当天的汇率换算。`,
  getHeading: '套餐包含',
  headline: {
    standard: (max, free) =>
      max === null ? `可连接的邮箱数量不限（免费版为 ${free} 个）。` : `可连接 ${max} 个邮箱（免费版为 ${free} 个）。`,
    // Business bills past the included mailboxes, so never 不限量 here.
    business: (included, free, extraPrice) =>
      `含 ${included} 个邮箱（免费版为 ${free} 个）。超出后每个邮箱每月 ${extraPrice}。`,
    seat: (minSeats, included, extraPrice) =>
      `按连接了邮箱的人数计费，最少 ${minSeats} 人。没有连接自己邮箱的人不收费，不论角色。含 ${included} 个全公司共用的邮箱，超出后每个邮箱每月 ${extraPrice}。`,
  },
  connectHeading: '连接下一个邮箱',
  connectBody: '智能体只能访问你连接的邮箱，连接得越多，这个套餐越值。',
  connectHere: '在这里添加下一个：',
  connectCta: '连接邮箱',
  referralHeading: '送一个月，得一个月',
  referral: (qualifyDays) =>
    `身边有人用得上 MCPEmails？把你的链接发给对方。对方付款并且首次付款满 ${qualifyDays} 天后，你们各得一个月免费。`,
  manageHeading: '管理订阅',
  manageText:
    '更改套餐、更新银行卡或取消订阅，随时都可以自己操作，不需要给我们发邮件。取消订阅会在已付费的周期结束时生效：',
  manageBefore: '更改套餐、更新银行卡或取消订阅，随时都可以在',
  manageLink: '控制台',
  manageStop: '中操作。',
  manageAfter: '取消订阅会在已付费的周期结束时生效。',
  withdraw: '14 天内可以无理由撤回本合同，我们会全额退还首次扣款。',
  howItWorks: '撤回方法',
  howWithdrawalWorks: '查看如何撤回合同',
  stop: '。',
  footerText: (address) =>
    `有疑问，或者发现哪里不对？请回复这封邮件，或写信至 ${address}。我们会在一个工作日内回复。`,
  footerBefore: '有疑问，或者发现哪里不对？请回复这封邮件，或写信至',
  footerAfter: '。我们会在一个工作日内回复。',
  features: {
    'Everything in Free': '包含免费版的全部功能',
    '3 connected inboxes': '可连接 3 个邮箱',
    'No monthly action cap': '邮件操作没有月度上限',
    '2x higher burst rate limit': '突发请求速率上限提高到 2 倍',
    'Priority email support': '优先邮件支持',
    'Everything in Personal': '包含 Personal 的全部功能',
    '10 connected inboxes': '可连接 10 个邮箱',
    '5x higher burst rate limit': '突发请求速率上限提高到 5 倍',
    'Longer analytics history': '更长的用量分析历史',
    'Follow-up reminders when nobody replies to mail you sent': '发出的邮件没人回复时，提醒你跟进',
    'Snooze: mail leaves the inbox and comes back when you choose': '延后：邮件先移出收件箱，到你选的时间再回来',
    'A daily morning brief, placed straight in your inbox': '每天一份早间简报，直接送到收件箱',
    'Search every connected inbox at once': '一次搜索所有已连接的邮箱',
    'Instructions for your AI, per inbox': '为每个邮箱单独设置给 AI 的指令',
    'Webhooks for new mail': '新邮件 Webhook',
    'Everything in Pro': '包含 Pro 的全部功能',
    '10 connected inboxes included, $3 a month for each extra mailbox': '包含 10 个邮箱，每增加一个每月 $3',
    'Unlimited members at no extra cost, each with private mailboxes': '成员人数不限，不另收费，每人都有私人邮箱',
    'Admins approve held sends': '待审批的邮件由管理员批准',
    'Several workspaces on one subscription': '一份订阅可用于多个工作区',
    'Private mailboxes for each person, up to 10 each': '每人都有私人邮箱，最多 10 个',
    'Choose who can read or send from each company mailbox': '为每个公司邮箱指定谁可以读信、谁可以发信',
    'Recipient rules for outgoing mail': '外发邮件的收件人规则',
    'Audit log with CSV export': '审计日志，可导出 CSV',
  },
};

const COPY: Record<EmailLocale, PurchaseCopy> = { en, nb, de, pt, ja, es, fr, it, ko, zh };

export function purchaseCopy(locale: EmailLocale): PurchaseCopy {
  return COPY[locale] ?? en;
}
