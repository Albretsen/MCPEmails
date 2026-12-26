/**
 * Copy for the paywall follow-up sequence, the paywall service notice and the
 * monthly Free reset email, in every email language
 * (src/lib/email/email-locale.ts).
 *
 * The composers (paywall-followup-templates.ts, free-reset-email-template.ts)
 * read every plan fact from plans.ts and hand it in: names, prices, inbox
 * counts, the Free allowance, the annual saving. Nothing here types a number.
 *
 * English also receives the catalogue's own feature lines (`noCap`,
 * `emailSupport`, `everythingIn`) and prints them, as it always has. The other
 * languages say the same thing in their own words, and the composer still
 * looks those lines up first, so a feature that leaves the catalogue fails
 * loudly in every language.
 *
 * STYLE. Plain, short, first person from Asgeir. German Sie, French vous,
 * Spanish tu, Chinese 你. No em dashes, no angle brackets, no urgency. Numbered steps
 * start with "1. " in every language (the composer groups them by that).
 */

import type { EmailLocale } from '@/lib/email/email-locale';
import { al, il } from '@/lib/email/italian-dates';

/** One plan as a sentence needs it. `inboxes` is null when unlimited. */
export interface PlanFacts {
  name: string;
  /** Monthly price, already formatted for the language. */
  price: string;
  inboxes: number | null;
}

export interface PaywallCopy {
  opening: Record<
    'first' | 'later',
    { inbox_cap: (freeInboxes: number) => string; action_cap: (actions: number) => string; unknown: string }
  >;
  step1: {
    subject: string;
    title: string;
    changes: string;
    prices: (personal: PlanFacts, pro: PlanFacts, noCap: string) => string;
    reply: string;
    cta: string;
  };
  step2: {
    subject: string;
    title: string;
    intro: string;
    steps: [string, string, string, string];
    coverage: (free: PlanFacts, personal: PlanFacts, pro: PlanFacts) => string;
    cta: string;
  };
  step3: {
    subject: string;
    title: string;
    intro: string;
    free: (free: PlanFacts, actions: number) => string;
    personal: (personal: PlanFacts, noCap: string, emailSupport: string) => string;
    pro: (pro: PlanFacts, everythingIn: string, personalName: string) => string;
    annual: (parts: Array<{ name: string; price: string }>, saving: number | null) => string;
    pass: (personalName: string, price: string, endsOn: string) => string;
    everyPlan: string;
    cta: string;
  };
  notice: {
    subject: string;
    title: string;
    whatAction: (actions: number) => string;
    whatInbox: (freeInboxes: number) => string;
    whatUnknown: string;
    includes: (freeInboxes: number, actions: number) => string;
    nothingDeleted: string;
    inboxesLabel: string;
    usageLabel: string;
    plansLabel: string;
    ctaUsage: string;
    ctaInboxes: string;
    footer: string;
  };
  reset: {
    subject: string;
    lead: (actions: number, resetOn: string) => string;
    lastMonth: (refusedDays: number) => string;
    usageLine: string;
    upgradeLine: (monthly: string) => string;
    cta: string;
    noticeFooter: string;
  };
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

// ── English ────────────────────────────────────────────────────────────────

const enConnected = (n: number | null): string =>
  n === null ? 'unlimited connected inboxes' : `${n} connected ${n === 1 ? 'inbox' : 'inboxes'}`;
const enCoverage = (n: number | null): string =>
  n === null ? 'as many inboxes as you run' : `${n} ${n === 1 ? 'inbox' : 'inboxes'}`;

const en: PaywallCopy = {
  opening: {
    first: {
      // Not "you tried to add an inbox": the inbox-cap row is written when the
      // upgrade panel is shown, which is not proof of an attempt.
      inbox_cap: (n) => `You recently reached the Free plan's limit of ${enConnected(n)}.`,
      action_cap: (actions) => `Your workspace recently used the Free plan's ${actions} email actions for this month.`,
      unknown: 'You recently reached a limit on the Free plan.',
    },
    later: {
      inbox_cap: (n) => `A few days ago you reached the Free plan's limit of ${enConnected(n)}.`,
      action_cap: (actions) => `A few days ago your workspace used the Free plan's ${actions} monthly email actions.`,
      unknown: 'A few days ago you reached a limit on the Free plan.',
    },
  },
  step1: {
    subject: 'What a second inbox does in MCPEmails',
    title: 'What a second inbox does',
    changes:
      'Here is what changes with more than one. Your agent reaches every inbox you connect through the same connection, so in one conversation you can ask it to check your work and personal inboxes for anything that still needs a reply, draft answers in each, and tidy both.',
    prices: (personal, pro, noCap) =>
      `${personal.name} is ${personal.price} a month for ${enConnected(personal.inboxes)}. ${pro.name} is ${pro.price} a month for ${enConnected(pro.inboxes)}. Both have ${lowerFirst(noCap)}.`,
    reply: 'If something else got in the way, reply and tell me. I read every reply.',
    cta: 'Compare plans',
  },
  step2: {
    subject: 'One way to use two inboxes with your agent',
    title: 'A two-inbox workflow',
    intro:
      'Here is one concrete way people use two inboxes. Say one is your business address and the other is your own. In a single conversation you can ask your agent to:',
    steps: [
      '1. Summarise what came into the business inbox since Friday and flag anything that needs you.',
      '2. Draft replies to the quote requests, sent from the business address.',
      '3. Schedule them for Monday at 8:00. Scheduled send is on every plan, Free included.',
      '4. Forward the invoices to your own inbox so they are in one place.',
    ],
    coverage: (free, personal, pro) =>
      `${free.name} covers ${enCoverage(free.inboxes)}. ${personal.name} (${personal.price} a month) covers ${enCoverage(personal.inboxes)}, and ${pro.name} (${pro.price} a month) covers ${enCoverage(pro.inboxes)}.`,
    cta: 'See the plans',
  },
  step3: {
    subject: 'MCPEmails plans, side by side',
    title: 'The plans, side by side',
    intro: 'This is the last email in this short series. Here is how the plans compare:',
    free: (free, actions) =>
      `${free.name}, ${free.price}: ${enConnected(free.inboxes)}, ${actions} email actions a month.`,
    personal: (personal, noCap, emailSupport) =>
      `${personal.name}, ${personal.price} a month: ${enConnected(personal.inboxes)}, ${lowerFirst(noCap)}, ${lowerFirst(emailSupport)}.`,
    pro: (pro, everythingIn) =>
      `${pro.name}, ${pro.price} a month: ${enConnected(pro.inboxes)}, ${lowerFirst(everythingIn)}.`,
    annual: (parts, saving) =>
      `If you would rather pay once a year: ${parts.map((p) => `${p.name} is ${p.price} a year`).join(' and ')}${
        saving === null ? '' : `, which saves ${saving}% against paying monthly`
      }.`,
    pass: (personalName, price, endsOn) =>
      `If you would rather not subscribe: ${personalName}, 3 months, paid once, ${price}. Nothing renews. Bought today, it runs until ${endsOn}, then your account goes back to Free.`,
    everyPlan:
      'Scheduled send and the approval hold are on every plan, Free included. Your Free account stays as it is whatever you decide.',
    cta: 'Compare plans',
  },
  notice: {
    subject: 'Your MCPEmails workspace reached a Free plan limit',
    title: 'A Free plan limit was reached',
    whatAction: (actions) =>
      `Your workspace has used the ${actions} email actions the Free plan includes this month. Email actions are refused until the count resets on the 1st of next month.`,
    whatInbox: (n) =>
      `Your workspace reached the Free plan's limit of ${enConnected(n)}, so another inbox could not be added.`,
    whatUnknown: 'Your workspace reached a limit on the Free plan.',
    includes: (n, actions) =>
      `The Free plan includes ${enConnected(n)} and ${actions} email actions a month. Scheduled send and the approval hold are included too.`,
    nothingDeleted: 'Nothing has been deleted, and everything else in your account works as before.',
    inboxesLabel: 'Your connected inboxes',
    usageLabel: "This month's usage",
    plansLabel: 'What each plan includes',
    ctaUsage: 'See your usage',
    ctaInboxes: 'Manage your inboxes',
    footer: 'This is a one-time notice about your workspace.',
  },
  reset: {
    subject: 'Your Free email actions have reset',
    lead: (actions, resetOn) =>
      `Your workspace's Free allowance of ${actions} email actions started over on ${resetOn}.`,
    lastMonth: (days) =>
      `Last month the workspace reached the limit, and email actions were refused on ${days} ${days === 1 ? 'day' : 'days'}.`,
    usageLine: "This month's count is on the usage page:",
    upgradeLine: (monthly) => `Personal removes the monthly limit for ${monthly} a month.`,
    cta: 'See the usage page',
    noticeFooter: 'This is a monthly notice about your workspace.',
  },
};

// ── German ─────────────────────────────────────────────────────────────────

/** Nominative and accusative: "3 verbundene Postfächer". */
const deConnected = (n: number | null): string =>
  n === null ? 'unbegrenzt viele verbundene Postfächer' : n === 1 ? '1 verbundenes Postfach' : `${n} verbundene Postfächer`;
/** Dative, after "von": "3 verbundenen Postfächern". */
const deConnectedDative = (n: number): string => (n === 1 ? '1 verbundenen Postfach' : `${n} verbundenen Postfächern`);
const deCoverage = (n: number | null): string =>
  n === null ? 'beliebig viele Postfächer' : n === 1 ? '1 Postfach' : `${n} Postfächer`;

const de: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `Sie haben kürzlich das Limit des Free-Tarifs von ${deConnectedDative(n)} erreicht.`,
      action_cap: (actions) =>
        `Ihr Workspace hat kürzlich die ${actions} E-Mail-Aktionen des Free-Tarifs für diesen Monat verbraucht.`,
      unknown: 'Sie haben kürzlich ein Limit des Free-Tarifs erreicht.',
    },
    later: {
      inbox_cap: (n) => `Vor ein paar Tagen haben Sie das Limit des Free-Tarifs von ${deConnectedDative(n)} erreicht.`,
      action_cap: (actions) =>
        `Vor ein paar Tagen hat Ihr Workspace die ${actions} monatlichen E-Mail-Aktionen des Free-Tarifs verbraucht.`,
      unknown: 'Vor ein paar Tagen haben Sie ein Limit des Free-Tarifs erreicht.',
    },
  },
  step1: {
    subject: 'Was ein zweites Postfach in MCPEmails bringt',
    title: 'Was ein zweites Postfach bringt',
    changes:
      'Das ändert sich mit mehr als einem Postfach: Ihr Agent erreicht jedes verbundene Postfach über dieselbe Verbindung. In einer einzigen Unterhaltung können Sie ihn also bitten, Ihr berufliches und Ihr privates Postfach auf alles durchzusehen, was noch eine Antwort braucht, in beiden Antworten zu entwerfen und beide aufzuräumen.',
    prices: (personal, pro) =>
      `${personal.name} kostet ${personal.price} pro Monat für ${deConnected(personal.inboxes)}. ${pro.name} kostet ${pro.price} pro Monat für ${deConnected(pro.inboxes)}. Beide haben kein monatliches Aktionslimit.`,
    reply: 'Falls etwas anderes im Weg stand, antworten Sie einfach und schreiben Sie es mir. Ich lese jede Antwort.',
    cta: 'Tarife vergleichen',
  },
  step2: {
    subject: 'Eine Möglichkeit, zwei Postfächer mit Ihrem Agenten zu nutzen',
    title: 'Ein Arbeitsablauf mit zwei Postfächern',
    intro:
      'Hier ist ein konkretes Beispiel dafür, wie sich zwei Postfächer nutzen lassen. Angenommen, eines ist Ihre Geschäftsadresse und das andere Ihre private. In einer einzigen Unterhaltung können Sie Ihren Agenten um Folgendes bitten:',
    steps: [
      '1. Zusammenfassen, was seit Freitag im Geschäftspostfach eingegangen ist, und alles markieren, was Ihre Aufmerksamkeit braucht.',
      '2. Antworten auf die Angebotsanfragen entwerfen, gesendet von der Geschäftsadresse.',
      '3. Diese für Montag um 8:00 Uhr planen. Geplantes Senden ist in jedem Tarif enthalten, auch in Free.',
      '4. Die Rechnungen an Ihr privates Postfach weiterleiten, damit alles an einem Ort liegt.',
    ],
    coverage: (free, personal, pro) =>
      `${free.name} deckt ${deCoverage(free.inboxes)} ab. ${personal.name} (${personal.price} pro Monat) deckt ${deCoverage(personal.inboxes)} ab, und ${pro.name} (${pro.price} pro Monat) deckt ${deCoverage(pro.inboxes)} ab.`,
    cta: 'Tarife ansehen',
  },
  step3: {
    subject: 'Die MCPEmails-Tarife im direkten Vergleich',
    title: 'Die Tarife im direkten Vergleich',
    intro: 'Dies ist die letzte E-Mail dieser kurzen Reihe. So unterscheiden sich die Tarife:',
    free: (free, actions) =>
      `${free.name}, ${free.price}: ${deConnected(free.inboxes)}, ${actions} E-Mail-Aktionen pro Monat.`,
    personal: (personal) =>
      `${personal.name}, ${personal.price} pro Monat: ${deConnected(personal.inboxes)}, kein monatliches Aktionslimit, bevorzugter E-Mail-Support.`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}, ${pro.price} pro Monat: ${deConnected(pro.inboxes)}, alles aus ${personalName}.`,
    annual: (parts, saving) =>
      `Falls Sie lieber einmal im Jahr zahlen: ${parts.map((p) => `${p.name} kostet ${p.price} pro Jahr`).join(' und ')}${
        saving === null ? '' : `, das spart ${saving} % gegenüber monatlicher Zahlung`
      }.`,
    pass: (personalName, price, endsOn) =>
      `Falls Sie lieber kein Abonnement abschließen möchten: ${personalName} für 3 Monate, einmal bezahlt, ${price}. Es verlängert sich nichts. Heute gekauft, läuft es bis zum ${endsOn}, danach wechselt Ihr Konto zurück zu Free.`,
    everyPlan:
      'Geplantes Senden und die Freigabe vor dem Versand sind in jedem Tarif enthalten, auch in Free. Ihr Free-Konto bleibt, wie es ist, wie auch immer Sie sich entscheiden.',
    cta: 'Tarife vergleichen',
  },
  notice: {
    subject: 'Ihr MCPEmails-Workspace hat ein Limit des Free-Tarifs erreicht',
    title: 'Ein Limit des Free-Tarifs wurde erreicht',
    whatAction: (actions) =>
      `Ihr Workspace hat die ${actions} E-Mail-Aktionen verbraucht, die der Free-Tarif in diesem Monat umfasst. E-Mail-Aktionen werden abgelehnt, bis der Zähler am 1. des nächsten Monats zurückgesetzt wird.`,
    whatInbox: (n) =>
      `Ihr Workspace hat das Limit des Free-Tarifs von ${deConnectedDative(n)} erreicht, daher konnte kein weiteres Postfach hinzugefügt werden.`,
    whatUnknown: 'Ihr Workspace hat ein Limit des Free-Tarifs erreicht.',
    includes: (n, actions) =>
      `Der Free-Tarif umfasst ${deConnected(n)} und ${actions} E-Mail-Aktionen pro Monat. Geplantes Senden und die Freigabe vor dem Versand sind ebenfalls enthalten.`,
    nothingDeleted: 'Es wurde nichts gelöscht, und alles andere in Ihrem Konto funktioniert wie bisher.',
    inboxesLabel: 'Ihre verbundenen Postfächer',
    usageLabel: 'Nutzung in diesem Monat',
    plansLabel: 'Was jeder Tarif enthält',
    ctaUsage: 'Nutzung ansehen',
    ctaInboxes: 'Postfächer verwalten',
    footer: 'Dies ist ein einmaliger Hinweis zu Ihrem Workspace.',
  },
  reset: {
    subject: 'Ihre Free-E-Mail-Aktionen wurden zurückgesetzt',
    lead: (actions, resetOn) =>
      `Das Free-Kontingent von ${actions} E-Mail-Aktionen in Ihrem Workspace hat am ${resetOn} neu begonnen.`,
    lastMonth: (days) =>
      `Im letzten Monat hat der Workspace das Limit erreicht, und E-Mail-Aktionen wurden an ${days} ${days === 1 ? 'Tag' : 'Tagen'} abgelehnt.`,
    usageLine: 'Den Zählerstand dieses Monats finden Sie auf der Seite Nutzung:',
    upgradeLine: (monthly) => `Mit Personal entfällt das monatliche Limit, für ${monthly} pro Monat.`,
    cta: 'Seite Nutzung ansehen',
    noticeFooter: 'Dies ist ein monatlicher Hinweis zu Ihrem Workspace.',
  },
};

// ── French ─────────────────────────────────────────────────────────────────

const frConnected = (n: number | null): string =>
  n === null ? 'un nombre illimité de boîtes connectées' : n === 1 ? '1 boîte connectée' : `${n} boîtes connectées`;
const frCoverage = (n: number | null): string =>
  n === null ? 'autant de boîtes que vous en gérez' : n === 1 ? '1 boîte' : `${n} boîtes`;

const fr: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `Vous avez récemment atteint la limite du forfait Gratuit, soit ${frConnected(n)}.`,
      action_cap: (actions) =>
        `Votre espace de travail a récemment utilisé les ${actions} actions e-mail du forfait Gratuit pour ce mois-ci.`,
      unknown: 'Vous avez récemment atteint une limite du forfait Gratuit.',
    },
    later: {
      inbox_cap: (n) => `Il y a quelques jours, vous avez atteint la limite du forfait Gratuit, soit ${frConnected(n)}.`,
      action_cap: (actions) =>
        `Il y a quelques jours, votre espace de travail a utilisé les ${actions} actions e-mail mensuelles du forfait Gratuit.`,
      unknown: 'Il y a quelques jours, vous avez atteint une limite du forfait Gratuit.',
    },
  },
  step1: {
    subject: "Ce qu'apporte une deuxième boîte dans MCPEmails",
    title: "Ce qu'apporte une deuxième boîte",
    changes:
      'Voici ce qui change avec plusieurs boîtes. Votre agent accède à chaque boîte connectée par la même connexion. Dans une seule conversation, vous pouvez donc lui demander de vérifier dans vos boîtes pro et perso ce qui attend encore une réponse, de rédiger des réponses dans chacune et de ranger les deux.',
    prices: (personal, pro) =>
      `${personal.name} coûte ${personal.price} par mois pour ${frConnected(personal.inboxes)}. ${pro.name} coûte ${pro.price} par mois pour ${frConnected(pro.inboxes)}. Aucun des deux n'a de plafond mensuel d'actions.`,
    reply: 'Si autre chose vous a freiné, répondez-moi pour me le dire. Je lis chaque réponse.',
    cta: 'Comparer les forfaits',
  },
  step2: {
    subject: "Une façon d'utiliser deux boîtes avec votre agent",
    title: 'Un exemple avec deux boîtes',
    intro:
      "Voici un exemple concret d'utilisation de deux boîtes. Disons que l'une est votre adresse professionnelle et l'autre votre adresse personnelle. Dans une seule conversation, vous pouvez demander à votre agent de :",
    steps: [
      '1. Résumer ce qui est arrivé dans la boîte professionnelle depuis vendredi et signaler ce qui demande votre attention.',
      "2. Rédiger des réponses aux demandes de devis, envoyées depuis l'adresse professionnelle.",
      "3. Les programmer pour lundi à 8 h. L'envoi programmé est inclus dans tous les forfaits, Gratuit compris.",
      '4. Transférer les factures vers votre boîte personnelle pour tout avoir au même endroit.',
    ],
    coverage: (free, personal, pro) =>
      `${free.name} couvre ${frCoverage(free.inboxes)}. ${personal.name} (${personal.price} par mois) couvre ${frCoverage(personal.inboxes)}, et ${pro.name} (${pro.price} par mois) couvre ${frCoverage(pro.inboxes)}.`,
    cta: 'Voir les forfaits',
  },
  step3: {
    subject: 'Les forfaits MCPEmails, côte à côte',
    title: 'Les forfaits, côte à côte',
    intro: 'Ceci est le dernier e-mail de cette courte série. Voici comment les forfaits se comparent :',
    free: (free, actions) =>
      `${free.name}, ${free.price} : ${frConnected(free.inboxes)}, ${actions} actions e-mail par mois.`,
    personal: (personal) =>
      `${personal.name}, ${personal.price} par mois : ${frConnected(personal.inboxes)}, pas de plafond mensuel d'actions, support prioritaire par e-mail.`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}, ${pro.price} par mois : ${frConnected(pro.inboxes)}, tout ce que contient ${personalName}.`,
    annual: (parts, saving) =>
      `Si vous préférez payer une fois par an : ${parts.map((p) => `${p.name} coûte ${p.price} par an`).join(' et ')}${
        saving === null ? '' : `, soit ${saving} % de moins qu'en payant au mois`
      }.`,
    pass: (personalName, price, endsOn) =>
      `Si vous préférez ne pas vous abonner : ${personalName} pendant 3 mois, payé une seule fois, ${price}. Rien ne se renouvelle. Acheté aujourd'hui, il court jusqu'au ${endsOn}, puis votre compte repasse au forfait Gratuit.`,
    everyPlan:
      "L'envoi programmé et la validation avant envoi sont inclus dans tous les forfaits, Gratuit compris. Votre compte Gratuit reste tel quel, quelle que soit votre décision.",
    cta: 'Comparer les forfaits',
  },
  notice: {
    subject: 'Votre espace de travail MCPEmails a atteint une limite du forfait Gratuit',
    title: 'Une limite du forfait Gratuit a été atteinte',
    whatAction: (actions) =>
      `Votre espace de travail a utilisé les ${actions} actions e-mail que le forfait Gratuit inclut ce mois-ci. Les actions e-mail sont refusées jusqu'à la remise à zéro du compteur, le 1er du mois prochain.`,
    whatInbox: (n) =>
      `Votre espace de travail a atteint la limite du forfait Gratuit, soit ${frConnected(n)}, et une autre boîte n'a donc pas pu être ajoutée.`,
    whatUnknown: 'Votre espace de travail a atteint une limite du forfait Gratuit.',
    includes: (n, actions) =>
      `Le forfait Gratuit inclut ${frConnected(n)} et ${actions} actions e-mail par mois. L'envoi programmé et la validation avant envoi sont inclus également.`,
    nothingDeleted: "Rien n'a été supprimé, et tout le reste de votre compte fonctionne comme avant.",
    inboxesLabel: 'Vos boîtes connectées',
    usageLabel: 'Usage de ce mois-ci',
    plansLabel: 'Ce que chaque forfait inclut',
    ctaUsage: 'Voir votre usage',
    ctaInboxes: 'Gérer vos boîtes',
    footer: 'Ceci est une notification ponctuelle concernant votre espace de travail.',
  },
  reset: {
    subject: 'Vos actions e-mail du forfait Gratuit ont été remises à zéro',
    lead: (actions, resetOn) =>
      `Le quota Gratuit de ${actions} actions e-mail de votre espace de travail est reparti de zéro le ${resetOn}.`,
    lastMonth: (days) =>
      `Le mois dernier, l'espace de travail a atteint la limite, et des actions e-mail ont été refusées pendant ${days} ${days === 1 ? 'jour' : 'jours'}.`,
    usageLine: 'Le compteur de ce mois-ci se trouve sur la page Usage :',
    upgradeLine: (monthly) => `Personal supprime la limite mensuelle pour ${monthly} par mois.`,
    cta: 'Voir la page Usage',
    noticeFooter: 'Ceci est une notification mensuelle concernant votre espace de travail.',
  },
};

// ── Spanish ────────────────────────────────────────────────────────────────

const esConnected = (n: number | null): string =>
  n === null ? 'bandejas conectadas ilimitadas' : n === 1 ? '1 bandeja conectada' : `${n} bandejas conectadas`;
const esCoverage = (n: number | null): string =>
  n === null ? 'todas las bandejas que gestiones' : n === 1 ? '1 bandeja' : `${n} bandejas`;

const es: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `Hace poco alcanzaste el límite del plan Gratis de ${esConnected(n)}.`,
      action_cap: (actions) =>
        `Hace poco tu espacio de trabajo usó las ${actions} acciones de correo del plan Gratis de este mes.`,
      unknown: 'Hace poco alcanzaste un límite del plan Gratis.',
    },
    later: {
      inbox_cap: (n) => `Hace unos días alcanzaste el límite del plan Gratis de ${esConnected(n)}.`,
      action_cap: (actions) =>
        `Hace unos días tu espacio de trabajo usó las ${actions} acciones de correo mensuales del plan Gratis.`,
      unknown: 'Hace unos días alcanzaste un límite del plan Gratis.',
    },
  },
  step1: {
    subject: 'Qué aporta una segunda bandeja en MCPEmails',
    title: 'Qué aporta una segunda bandeja',
    changes:
      'Esto es lo que cambia con más de una. Tu agente llega a todas las bandejas que conectes a través de la misma conexión, así que en una sola conversación puedes pedirle que revise tus bandejas del trabajo y personal para ver qué sigue pendiente de respuesta, que redacte respuestas en cada una y que ordene las dos.',
    prices: (personal, pro) =>
      `${personal.name} cuesta ${personal.price} al mes por ${esConnected(personal.inboxes)}. ${pro.name} cuesta ${pro.price} al mes por ${esConnected(pro.inboxes)}. Ninguno de los dos tiene límite mensual de acciones.`,
    reply: 'Si fue otra cosa lo que te frenó, responde y cuéntamelo. Leo todas las respuestas.',
    cta: 'Comparar planes',
  },
  step2: {
    subject: 'Una forma de usar dos bandejas con tu agente',
    title: 'Un flujo de trabajo con dos bandejas',
    intro:
      'Esta es una forma concreta de usar dos bandejas. Pongamos que una es la dirección de tu negocio y la otra es la tuya. En una sola conversación puedes pedirle a tu agente que:',
    steps: [
      '1. Resuma lo que ha llegado a la bandeja del negocio desde el viernes y marque lo que requiera tu atención.',
      '2. Redacte respuestas a las solicitudes de presupuesto, enviadas desde la dirección del negocio.',
      '3. Las programe para el lunes a las 8:00. El envío programado está en todos los planes, también en Gratis.',
      '4. Reenvíe las facturas a tu bandeja personal para tenerlas en un solo sitio.',
    ],
    coverage: (free, personal, pro) =>
      `${free.name} cubre ${esCoverage(free.inboxes)}. ${personal.name} (${personal.price} al mes) cubre ${esCoverage(personal.inboxes)}, y ${pro.name} (${pro.price} al mes) cubre ${esCoverage(pro.inboxes)}.`,
    cta: 'Ver los planes',
  },
  step3: {
    subject: 'Los planes de MCPEmails, lado a lado',
    title: 'Los planes, lado a lado',
    intro: 'Este es el último correo de esta breve serie. Así se comparan los planes:',
    free: (free, actions) =>
      `${free.name}, ${free.price}: ${esConnected(free.inboxes)}, ${actions} acciones de correo al mes.`,
    personal: (personal) =>
      `${personal.name}, ${personal.price} al mes: ${esConnected(personal.inboxes)}, sin límite mensual de acciones, soporte prioritario por correo.`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}, ${pro.price} al mes: ${esConnected(pro.inboxes)}, todo lo de ${personalName}.`,
    annual: (parts, saving) =>
      `Si prefieres pagar una vez al año: ${parts.map((p) => `${p.name} cuesta ${p.price} al año`).join(' y ')}${
        saving === null ? '' : `, lo que supone un ${saving}% menos que pagando mes a mes`
      }.`,
    pass: (personalName, price, endsOn) =>
      `Si prefieres no suscribirte: ${personalName} durante 3 meses, un solo pago, ${price}. No se renueva nada. Si lo compras hoy, dura hasta el ${endsOn} y después tu cuenta vuelve al plan Gratis.`,
    everyPlan:
      'El envío programado y la aprobación antes de enviar están en todos los planes, también en Gratis. Tu cuenta Gratis sigue como está, decidas lo que decidas.',
    cta: 'Comparar planes',
  },
  notice: {
    subject: 'Tu espacio de trabajo de MCPEmails alcanzó un límite del plan Gratis',
    title: 'Se alcanzó un límite del plan Gratis',
    whatAction: (actions) =>
      `Tu espacio de trabajo ha usado las ${actions} acciones de correo que el plan Gratis incluye este mes. Las acciones de correo se rechazan hasta que el recuento se reinicie el día 1 del mes que viene.`,
    whatInbox: (n) =>
      `Tu espacio de trabajo alcanzó el límite del plan Gratis de ${esConnected(n)}, así que no se pudo añadir otra bandeja.`,
    whatUnknown: 'Tu espacio de trabajo alcanzó un límite del plan Gratis.',
    includes: (n, actions) =>
      `El plan Gratis incluye ${esConnected(n)} y ${actions} acciones de correo al mes. El envío programado y la aprobación antes de enviar también están incluidos.`,
    nothingDeleted: 'No se ha borrado nada, y todo lo demás de tu cuenta funciona como antes.',
    inboxesLabel: 'Tus bandejas conectadas',
    usageLabel: 'Uso de este mes',
    plansLabel: 'Qué incluye cada plan',
    ctaUsage: 'Ver tu uso',
    ctaInboxes: 'Gestionar tus bandejas',
    footer: 'Este es un aviso puntual sobre tu espacio de trabajo.',
  },
  reset: {
    subject: 'Tus acciones de correo del plan Gratis se han reiniciado',
    lead: (actions, resetOn) =>
      `El límite del plan Gratis de ${actions} acciones de correo de tu espacio de trabajo volvió a empezar el ${resetOn}.`,
    lastMonth: (days) =>
      `El mes pasado el espacio de trabajo alcanzó el límite, y se rechazaron acciones de correo durante ${days} ${days === 1 ? 'día' : 'días'}.`,
    usageLine: 'El recuento de este mes está en la página Uso:',
    upgradeLine: (monthly) => `Personal elimina el límite mensual por ${monthly} al mes.`,
    cta: 'Ver la página Uso',
    noticeFooter: 'Este es un aviso mensual sobre tu espacio de trabajo.',
  },
};

// ── Brazilian Portuguese ───────────────────────────────────────────────────

const ptConnected = (n: number | null): string =>
  n === null
    ? 'caixas de entrada conectadas ilimitadas'
    : n === 1
      ? '1 caixa de entrada conectada'
      : `${n} caixas de entrada conectadas`;
const ptCoverage = (n: number | null): string =>
  n === null ? 'quantas caixas de entrada você tiver' : n === 1 ? '1 caixa de entrada' : `${n} caixas de entrada`;

const pt: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `Há pouco tempo você atingiu o limite do plano Free de ${ptConnected(n)}.`,
      action_cap: (actions) =>
        `Há pouco tempo seu espaço de trabalho usou as ${actions} ações de e-mail do plano Free deste mês.`,
      unknown: 'Há pouco tempo você atingiu um limite do plano Free.',
    },
    later: {
      inbox_cap: (n) => `Há alguns dias você atingiu o limite do plano Free de ${ptConnected(n)}.`,
      action_cap: (actions) =>
        `Há alguns dias seu espaço de trabalho usou as ${actions} ações de e-mail mensais do plano Free.`,
      unknown: 'Há alguns dias você atingiu um limite do plano Free.',
    },
  },
  step1: {
    subject: 'O que uma segunda caixa de entrada faz no MCPEmails',
    title: 'O que uma segunda caixa de entrada faz',
    changes:
      'Veja o que muda com mais de uma. Seu agente acessa todas as caixas de entrada que você conecta pela mesma conexão. Assim, em uma única conversa, você pode pedir que ele verifique nas suas caixas do trabalho e pessoal o que ainda precisa de resposta, rascunhe respostas em cada uma e organize as duas.',
    prices: (personal, pro) =>
      `O ${personal.name} custa ${personal.price} por mês para ${ptConnected(personal.inboxes)}. O ${pro.name} custa ${pro.price} por mês para ${ptConnected(pro.inboxes)}. Nenhum dos dois tem limite mensal de ações.`,
    reply: 'Se foi outra coisa que atrapalhou, responda e me conte. Eu leio todas as respostas.',
    cta: 'Comparar planos',
  },
  step2: {
    subject: 'Um jeito de usar duas caixas de entrada com o seu agente',
    title: 'Um fluxo com duas caixas de entrada',
    intro:
      'Aqui vai um exemplo concreto de uso de duas caixas de entrada. Digamos que uma é o endereço da sua empresa e a outra é o seu. Em uma única conversa, você pode pedir ao seu agente para:',
    steps: [
      '1. Resumir o que chegou à caixa da empresa desde sexta-feira e sinalizar o que precisa de você.',
      '2. Rascunhar respostas aos pedidos de orçamento, enviadas pelo endereço da empresa.',
      '3. Agendar o envio para segunda-feira às 8h. O envio agendado está em todos os planos, inclusive no Free.',
      '4. Encaminhar as faturas para a sua caixa pessoal, para ficar tudo em um só lugar.',
    ],
    coverage: (free, personal, pro) =>
      `O ${free.name} cobre ${ptCoverage(free.inboxes)}. O ${personal.name} (${personal.price} por mês) cobre ${ptCoverage(personal.inboxes)}, e o ${pro.name} (${pro.price} por mês) cobre ${ptCoverage(pro.inboxes)}.`,
    cta: 'Ver os planos',
  },
  step3: {
    subject: 'Os planos do MCPEmails, lado a lado',
    title: 'Os planos, lado a lado',
    intro: 'Este é o último e-mail desta série curta. Veja como os planos se comparam:',
    free: (free, actions) =>
      `${free.name}, ${free.price}: ${ptConnected(free.inboxes)}, ${actions} ações de e-mail por mês.`,
    personal: (personal) =>
      `${personal.name}, ${personal.price} por mês: ${ptConnected(personal.inboxes)}, sem limite mensal de ações, suporte prioritário por e-mail.`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}, ${pro.price} por mês: ${ptConnected(pro.inboxes)}, tudo do ${personalName}.`,
    annual: (parts, saving) =>
      `Se preferir pagar uma vez por ano: ${parts.map((p) => `o ${p.name} custa ${p.price} por ano`).join(' e ')}${
        saving === null ? '' : `, o que dá ${saving}% a menos que no mensal`
      }.`,
    pass: (personalName, price, endsOn) =>
      `Se preferir não assinar: ${personalName} por 3 meses, pago uma vez, ${price}. Nada é renovado. Comprado hoje, vale até ${endsOn}, e depois sua conta volta para o Free.`,
    everyPlan:
      'O envio agendado e a retenção para aprovação estão em todos os planos, inclusive no Free. Sua conta Free continua como está, seja qual for a sua decisão.',
    cta: 'Comparar planos',
  },
  notice: {
    subject: 'Seu espaço de trabalho do MCPEmails atingiu um limite do plano Free',
    title: 'Um limite do plano Free foi atingido',
    whatAction: (actions) =>
      `Seu espaço de trabalho usou as ${actions} ações de e-mail que o plano Free inclui neste mês. As ações de e-mail são recusadas até a contagem reiniciar no dia 1º do mês que vem.`,
    whatInbox: (n) =>
      `Seu espaço de trabalho atingiu o limite do plano Free de ${ptConnected(n)}, então não foi possível adicionar outra caixa de entrada.`,
    whatUnknown: 'Seu espaço de trabalho atingiu um limite do plano Free.',
    includes: (n, actions) =>
      `O plano Free inclui ${ptConnected(n)} e ${actions} ações de e-mail por mês. O envio agendado e a retenção para aprovação também estão incluídos.`,
    nothingDeleted: 'Nada foi excluído, e todo o resto da sua conta funciona como antes.',
    inboxesLabel: 'Suas caixas de entrada conectadas',
    usageLabel: 'Uso deste mês',
    plansLabel: 'O que cada plano inclui',
    ctaUsage: 'Ver seu uso',
    ctaInboxes: 'Gerenciar suas caixas de entrada',
    footer: 'Este é um aviso único sobre o seu espaço de trabalho.',
  },
  reset: {
    subject: 'Suas ações de e-mail do Free foram reiniciadas',
    lead: (actions, resetOn) =>
      `A cota do Free de ${actions} ações de e-mail do seu espaço de trabalho recomeçou em ${resetOn}.`,
    lastMonth: (days) =>
      `No mês passado o espaço de trabalho atingiu o limite, e ações de e-mail foram recusadas em ${days} ${days === 1 ? 'dia' : 'dias'} do mês.`,
    usageLine: 'A contagem deste mês está na página Uso:',
    upgradeLine: (monthly) => `O Personal remove o limite mensal por ${monthly} por mês.`,
    cta: 'Ver a página Uso',
    noticeFooter: 'Este é um aviso mensal sobre o seu espaço de trabalho.',
  },
};

// ── Norwegian Bokmål ───────────────────────────────────────────────────────

const nbConnected = (n: number | null): string =>
  n === null ? 'ubegrenset antall tilkoblede innbokser' : n === 1 ? '1 tilkoblet innboks' : `${n} tilkoblede innbokser`;
const nbCoverage = (n: number | null): string =>
  n === null ? 'så mange innbokser du har' : n === 1 ? '1 innboks' : `${n} innbokser`;

const nb: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `Du nådde nylig Gratis-planens grense på ${nbConnected(n)}.`,
      action_cap: (actions) =>
        `Arbeidsområdet ditt brukte nylig opp Gratis-planens ${actions} e-posthandlinger for denne måneden.`,
      unknown: 'Du nådde nylig en grense i Gratis-planen.',
    },
    later: {
      inbox_cap: (n) => `For noen dager siden nådde du Gratis-planens grense på ${nbConnected(n)}.`,
      action_cap: (actions) =>
        `For noen dager siden brukte arbeidsområdet ditt opp Gratis-planens ${actions} månedlige e-posthandlinger.`,
      unknown: 'For noen dager siden nådde du en grense i Gratis-planen.',
    },
  },
  step1: {
    subject: 'Hva en innboks nummer to gjør i MCPEmails',
    title: 'Hva en innboks nummer to gjør',
    changes:
      'Dette endrer seg med mer enn én. Agenten din når alle innboksene du kobler til, gjennom samme tilkobling. I én samtale kan du derfor be den sjekke jobb- og privatinnboksen for alt som fortsatt trenger svar, skrive utkast til svar i hver av dem og rydde i begge.',
    prices: (personal, pro) =>
      `${personal.name} koster ${personal.price} i måneden for ${nbConnected(personal.inboxes)}. ${pro.name} koster ${pro.price} i måneden for ${nbConnected(pro.inboxes)}. Ingen av dem har noen månedlig handlingsgrense.`,
    reply: 'Hvis det var noe annet som stoppet deg, så svar og fortell meg det. Jeg leser alle svar.',
    cta: 'Sammenlign planer',
  },
  step2: {
    subject: 'Én måte å bruke to innbokser med agenten din på',
    title: 'En arbeidsflyt med to innbokser',
    intro:
      'Her er én konkret måte å bruke to innbokser på. Si at den ene er firmaadressen din og den andre er din egen. I én samtale kan du be agenten din om å:',
    steps: [
      '1. Oppsummere det som har kommet inn i firmainnboksen siden fredag, og flagge alt som trenger deg.',
      '2. Skrive utkast til svar på tilbudsforespørslene, sendt fra firmaadressen.',
      '3. Planlegge dem til mandag klokken 08.00. Planlagt sending er med i alle planer, også Gratis.',
      '4. Videresende fakturaene til din egen innboks, så de ligger på ett sted.',
    ],
    coverage: (free, personal, pro) =>
      `${free.name} dekker ${nbCoverage(free.inboxes)}. ${personal.name} (${personal.price} i måneden) dekker ${nbCoverage(personal.inboxes)}, og ${pro.name} (${pro.price} i måneden) dekker ${nbCoverage(pro.inboxes)}.`,
    cta: 'Se planene',
  },
  step3: {
    subject: 'MCPEmails-planene, side om side',
    title: 'Planene, side om side',
    intro: 'Dette er den siste e-posten i denne korte serien. Her er planene sammenlignet:',
    free: (free, actions) =>
      `${free.name}, ${free.price}: ${nbConnected(free.inboxes)}, ${actions} e-posthandlinger i måneden.`,
    personal: (personal) =>
      `${personal.name}, ${personal.price} i måneden: ${nbConnected(personal.inboxes)}, ingen månedlig handlingsgrense, prioritert e-poststøtte.`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}, ${pro.price} i måneden: ${nbConnected(pro.inboxes)}, alt i ${personalName}.`,
    annual: (parts, saving) =>
      `Hvis du heller vil betale én gang i året: ${parts.map((p) => `${p.name} koster ${p.price} i året`).join(' og ')}${
        saving === null ? '' : `, som er ${saving} % mindre enn å betale månedlig`
      }.`,
    pass: (personalName, price, endsOn) =>
      `Hvis du helst ikke vil abonnere: ${personalName} i 3 måneder, betalt én gang, ${price}. Ingenting fornyes. Kjøpt i dag varer det til ${endsOn}, så går kontoen din tilbake til Gratis.`,
    everyPlan:
      'Planlagt sending og godkjenning før sending er med i alle planer, også Gratis. Gratis-kontoen din blir som den er, uansett hva du velger.',
    cta: 'Sammenlign planer',
  },
  notice: {
    subject: 'MCPEmails-arbeidsområdet ditt nådde en grense i Gratis-planen',
    title: 'En grense i Gratis-planen ble nådd',
    whatAction: (actions) =>
      `Arbeidsområdet ditt har brukt de ${actions} e-posthandlingene Gratis-planen inkluderer denne måneden. E-posthandlinger avvises til tellingen nullstilles den 1. i neste måned.`,
    whatInbox: (n) =>
      `Arbeidsområdet ditt nådde Gratis-planens grense på ${nbConnected(n)}, så en innboks til kunne ikke legges til.`,
    whatUnknown: 'Arbeidsområdet ditt nådde en grense i Gratis-planen.',
    includes: (n, actions) =>
      `Gratis-planen inkluderer ${nbConnected(n)} og ${actions} e-posthandlinger i måneden. Planlagt sending og godkjenning før sending er også inkludert.`,
    nothingDeleted: 'Ingenting er slettet, og alt annet på kontoen din fungerer som før.',
    inboxesLabel: 'De tilkoblede innboksene dine',
    usageLabel: 'Forbruk denne måneden',
    plansLabel: 'Hva hver plan inkluderer',
    ctaUsage: 'Se forbruket ditt',
    ctaInboxes: 'Administrer innboksene dine',
    footer: 'Dette er et engangsvarsel om arbeidsområdet ditt.',
  },
  reset: {
    subject: 'Gratis-e-posthandlingene dine er nullstilt',
    lead: (actions, resetOn) =>
      `Gratis-kvoten på ${actions} e-posthandlinger i arbeidsområdet ditt startet på nytt ${resetOn}.`,
    lastMonth: (days) =>
      `Forrige måned nådde arbeidsområdet grensen, og e-posthandlinger ble avvist på ${days === 1 ? 'én dag' : `${days} ulike dager`}.`,
    usageLine: 'Månedens telling står på Forbruk-siden:',
    upgradeLine: (monthly) => `Personal fjerner den månedlige grensen for ${monthly} i måneden.`,
    cta: 'Se Forbruk-siden',
    noticeFooter: 'Dette er et månedlig varsel om arbeidsområdet ditt.',
  },
};

// ── Japanese ───────────────────────────────────────────────────────────────

const jaConnected = (n: number | null): string =>
  n === null ? '接続できる受信トレイは無制限' : `接続できる受信トレイ${n}件`;
const jaCoverage = (n: number | null): string => (n === null ? '受信トレイ無制限' : `受信トレイ${n}件`);
/** A full clause: "受信トレイを3件まで接続できます". */
const jaCanConnect = (n: number | null): string =>
  n === null ? '受信トレイを無制限に接続できます' : `受信トレイを${n}件まで接続できます`;

const ja: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `先日、Freeプランの上限である接続済み受信トレイ${n}件に達しました。`,
      action_cap: (actions) => `先日、ワークスペースでFreeプランの今月分のメール操作${actions}件を使い切りました。`,
      unknown: '先日、Freeプランの上限に達しました。',
    },
    later: {
      inbox_cap: (n) => `数日前、Freeプランの上限である接続済み受信トレイ${n}件に達しました。`,
      action_cap: (actions) => `数日前、ワークスペースでFreeプランの月間のメール操作${actions}件を使い切りました。`,
      unknown: '数日前、Freeプランの上限に達しました。',
    },
  },
  step1: {
    subject: 'MCPEmailsで受信トレイを2つ使うとできること',
    title: '受信トレイを2つ使うとできること',
    changes:
      '受信トレイが2つ以上になると、次のように変わります。エージェントは、接続したすべての受信トレイに同じ接続からアクセスできます。そのため1つの会話の中で、仕事用と個人用の受信トレイから返信が必要なメールを探し、それぞれで返信の下書きを作り、両方を整理するよう頼めます。',
    prices: (personal, pro) =>
      `${personal.name}は月額${personal.price}で、${jaCanConnect(personal.inboxes)}。${pro.name}は月額${pro.price}で、${jaCanConnect(pro.inboxes)}。どちらもメール操作の月間上限はありません。`,
    reply: 'ほかに気になる点があれば、返信で教えてください。返信はすべて私が読んでいます。',
    cta: 'プランを比較',
  },
  step2: {
    subject: 'エージェントで2つの受信トレイを使う一例',
    title: '受信トレイ2つを使ったワークフロー',
    intro:
      '2つの受信トレイの具体的な使い方を1つご紹介します。1つは仕事用のアドレス、もう1つは個人用のアドレスだとします。1つの会話の中で、エージェントに次のことを頼めます。',
    steps: [
      '1. 金曜日以降に仕事用の受信トレイに届いたメールを要約し、対応が必要なものにフラグを付ける。',
      '2. 見積もり依頼への返信を、仕事用のアドレスから送る形で下書きする。',
      '3. それらを月曜日の8:00に送信予約する。予約送信はFreeを含むすべてのプランで使えます。',
      '4. 請求書を個人用の受信トレイに転送して、1か所にまとめる。',
    ],
    coverage: (free, personal, pro) =>
      `${free.name}は${jaCoverage(free.inboxes)}、${personal.name}（月額${personal.price}）は${jaCoverage(personal.inboxes)}、${pro.name}（月額${pro.price}）は${jaCoverage(pro.inboxes)}に対応しています。`,
    cta: 'プランを見る',
  },
  step3: {
    subject: 'MCPEmailsのプラン比較',
    title: 'プランの比較',
    intro: 'この短いシリーズのメールは、これが最後です。プランの違いは次のとおりです。',
    free: (free, actions) => `${free.name}（${free.price}）：${jaConnected(free.inboxes)}、月${actions}件のメール操作。`,
    personal: (personal) =>
      `${personal.name}（月額${personal.price}）：${jaConnected(personal.inboxes)}、メール操作の月間上限なし、優先メールサポート。`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}（月額${pro.price}）：${jaConnected(pro.inboxes)}、${personalName}のすべて。`,
    annual: (parts, saving) =>
      `年払いをご希望の場合：${parts.map((p) => `${p.name}は年額${p.price}`).join('、')}です${
        saving === null ? '' : `。月払いより${saving}%お得です`
      }。`,
    pass: (personalName, price, endsOn) =>
      `サブスクリプションを希望しない場合：${personalName}を3か月、${price}の一括払いで利用できます。自動更新はありません。今日購入すると${endsOn}まで利用でき、その後アカウントはFreeに戻ります。`,
    everyPlan:
      '予約送信と承認保留は、Freeを含むすべてのプランで使えます。どのように決めても、Freeアカウントはそのまま残ります。',
    cta: 'プランを比較',
  },
  notice: {
    subject: 'MCPEmailsのワークスペースがFreeプランの上限に達しました',
    title: 'Freeプランの上限に達しました',
    whatAction: (actions) =>
      `ワークスペースで、Freeプランに含まれる今月分のメール操作${actions}件を使い切りました。来月1日に件数がリセットされるまで、メール操作は受け付けられません。`,
    whatInbox: (n) =>
      `ワークスペースがFreeプランの上限である接続済み受信トレイ${n}件に達したため、受信トレイを追加できませんでした。`,
    whatUnknown: 'ワークスペースがFreeプランの上限に達しました。',
    includes: (n, actions) =>
      `Freeプランでは、接続できる受信トレイ${n}件と月${actions}件のメール操作をご利用いただけます。予約送信と承認保留も含まれています。`,
    nothingDeleted: '何も削除されておらず、アカウントのそのほかの機能はこれまでどおりご利用いただけます。',
    inboxesLabel: '接続済みの受信トレイ',
    usageLabel: '今月の使用状況',
    plansLabel: '各プランの内容',
    ctaUsage: '使用状況を見る',
    ctaInboxes: '受信トレイを管理する',
    footer: 'このメールは、ワークスペースに関する1回限りのお知らせです。',
  },
  reset: {
    subject: 'Freeのメール操作の件数がリセットされました',
    lead: (actions, resetOn) =>
      `ワークスペースのFreeの利用枠（メール操作${actions}件）が、${resetOn}に新しく始まりました。`,
    lastMonth: (days) => `先月はワークスペースが上限に達し、メール操作が受け付けられなかった日が${days}日ありました。`,
    usageLine: '今月の件数は使用状況ページで確認できます：',
    upgradeLine: (monthly) => `Personal（月額${monthly}）にすると、月間の上限がなくなります。`,
    cta: '使用状況ページを見る',
    noticeFooter: 'このメールは、ワークスペースに関する毎月のお知らせです。',
  },
};

// ── Italian ────────────────────────────────────────────────────────────────

const itConnected = (n: number | null): string =>
  n === null ? 'caselle collegate illimitate' : n === 1 ? '1 casella collegata' : `${n} caselle collegate`;
const itCoverage = (n: number | null): string =>
  n === null ? 'tutte le caselle che gestisci' : n === 1 ? '1 casella' : `${n} caselle`;

const it: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `Di recente hai raggiunto il limite del piano Free di ${itConnected(n)}.`,
      action_cap: (actions) =>
        `Di recente il tuo workspace ha usato le ${actions} azioni email del piano Free per questo mese.`,
      unknown: 'Di recente hai raggiunto un limite del piano Free.',
    },
    later: {
      inbox_cap: (n) => `Qualche giorno fa hai raggiunto il limite del piano Free di ${itConnected(n)}.`,
      action_cap: (actions) =>
        `Qualche giorno fa il tuo workspace ha usato le ${actions} azioni email mensili del piano Free.`,
      unknown: 'Qualche giorno fa hai raggiunto un limite del piano Free.',
    },
  },
  step1: {
    subject: 'A cosa serve una seconda casella in MCPEmails',
    title: 'A cosa serve una seconda casella',
    changes:
      "Ecco che cosa cambia con più di una. Il tuo agente raggiunge tutte le caselle che colleghi attraverso lo stesso collegamento, quindi in un'unica conversazione puoi chiedergli di controllare la casella di lavoro e quella personale per vedere che cosa aspetta ancora una risposta, di preparare le bozze di risposta in ciascuna e di mettere in ordine entrambe.",
    prices: (personal, pro) =>
      `${personal.name} costa ${personal.price} al mese per ${itConnected(personal.inboxes)}. ${pro.name} costa ${pro.price} al mese per ${itConnected(pro.inboxes)}. Nessuno dei due ha un limite mensile di azioni.`,
    reply: "Se a fermarti è stato qualcos'altro, rispondi e raccontamelo. Leggo tutte le risposte.",
    cta: 'Confronta i piani',
  },
  step2: {
    subject: 'Un modo di usare due caselle con il tuo agente',
    title: 'Un flusso di lavoro con due caselle',
    intro:
      "Ecco un modo concreto di usare due caselle. Mettiamo che una sia l'indirizzo della tua attività e l'altra sia la tua. In un'unica conversazione puoi chiedere al tuo agente di:",
    steps: [
      "1. Riassumere ciò che è arrivato nella casella dell'attività da venerdì e segnalare ciò che richiede la tua attenzione.",
      "2. Preparare le bozze di risposta alle richieste di preventivo, da inviare dall'indirizzo dell'attività.",
      "3. Programmarle per lunedì alle 8:00. L'invio programmato è incluso in tutti i piani, anche in Free.",
      '4. Inoltrare le fatture alla tua casella personale, così le hai tutte in un unico posto.',
    ],
    coverage: (free, personal, pro) =>
      `${free.name} copre ${itCoverage(free.inboxes)}. ${personal.name} (${personal.price} al mese) copre ${itCoverage(personal.inboxes)}, e ${pro.name} (${pro.price} al mese) copre ${itCoverage(pro.inboxes)}.`,
    cta: 'Vedi i piani',
  },
  step3: {
    subject: 'I piani di MCPEmails, fianco a fianco',
    title: 'I piani, fianco a fianco',
    intro: "Questa è l'ultima email di questa breve serie. Ecco i piani a confronto:",
    free: (free, actions) =>
      `${free.name}, ${free.price}: ${itConnected(free.inboxes)}, ${actions} azioni email al mese.`,
    personal: (personal) =>
      `${personal.name}, ${personal.price} al mese: ${itConnected(personal.inboxes)}, nessun limite mensile di azioni, assistenza prioritaria via email.`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}, ${pro.price} al mese: ${itConnected(pro.inboxes)}, tutto ciò che offre ${personalName}.`,
    annual: (parts, saving) =>
      `Se preferisci pagare una volta all'anno: ${parts.map((p) => `${p.name} costa ${p.price} all'anno`).join(' e ')}${
        saving === null ? '' : `, cioè il ${saving}% in meno rispetto al pagamento mensile`
      }.`,
    pass: (personalName, price, endsOn) =>
      `Se preferisci non abbonarti: ${personalName} per 3 mesi, un solo pagamento, ${price}. Nessun rinnovo. Se lo acquisti oggi, dura fino ${al(endsOn)}, poi il tuo account torna al piano Free.`,
    everyPlan:
      "L'invio programmato e l'attesa di approvazione sono inclusi in tutti i piani, anche in Free. Il tuo account Free resta com'è, qualunque cosa tu decida.",
    cta: 'Confronta i piani',
  },
  notice: {
    subject: 'Il tuo workspace MCPEmails ha raggiunto un limite del piano Free',
    title: 'È stato raggiunto un limite del piano Free',
    whatAction: (actions) =>
      `Il tuo workspace ha usato le ${actions} azioni email che il piano Free include questo mese. Le azioni email vengono rifiutate finché il conteggio non si azzera il 1º del mese prossimo.`,
    whatInbox: (n) =>
      `Il tuo workspace ha raggiunto il limite del piano Free di ${itConnected(n)}, quindi non è stato possibile aggiungere un'altra casella.`,
    whatUnknown: 'Il tuo workspace ha raggiunto un limite del piano Free.',
    includes: (n, actions) =>
      `Il piano Free include ${itConnected(n)} e ${actions} azioni email al mese. Sono inclusi anche l'invio programmato e l'attesa di approvazione.`,
    nothingDeleted: 'Non è stato eliminato nulla, e tutto il resto del tuo account funziona come prima.',
    inboxesLabel: 'Le tue caselle collegate',
    usageLabel: 'Utilizzo di questo mese',
    plansLabel: 'Che cosa include ogni piano',
    ctaUsage: 'Vedi il tuo utilizzo',
    ctaInboxes: 'Gestisci le tue caselle',
    footer: 'Questo è un avviso una tantum sul tuo workspace.',
  },
  reset: {
    subject: 'Le tue azioni email del piano Free si sono azzerate',
    lead: (actions, resetOn) =>
      `Il conteggio delle ${actions} azioni email del piano Free del tuo workspace è ripartito da zero ${il(resetOn)}.`,
    lastMonth: (days) =>
      `Il mese scorso il workspace ha raggiunto il limite, e le azioni email sono state rifiutate per ${days} ${days === 1 ? 'giorno' : 'giorni'}.`,
    usageLine: 'Il conteggio di questo mese è nella pagina Utilizzo:',
    upgradeLine: (monthly) => `Personal rimuove il limite mensile per ${monthly} al mese.`,
    cta: 'Vedi la pagina Utilizzo',
    noticeFooter: 'Questo è un avviso mensile sul tuo workspace.',
  },
};

// ── Korean ─────────────────────────────────────────────────────────────────
// A count is never followed by a particle that changes with the last sound
// ("3개를" but "무제한을"): plan lines are written as a name, a colon and a list.

const koConnected = (n: number | null): string => (n === null ? '연결 메일함 무제한' : `연결 메일함 ${n}개`);
const koCoverage = (n: number | null): string => (n === null ? '메일함 무제한' : `메일함 ${n}개`);

const ko: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `최근 Free 요금제의 한도인 ${koConnected(n)}에 도달하셨습니다.`,
      action_cap: (actions) =>
        `최근 워크스페이스에서 Free 요금제의 이번 달 이메일 작업 ${actions}회를 모두 사용하셨습니다.`,
      unknown: '최근 Free 요금제의 한도에 도달하셨습니다.',
    },
    later: {
      inbox_cap: (n) => `며칠 전 Free 요금제의 한도인 ${koConnected(n)}에 도달하셨습니다.`,
      action_cap: (actions) =>
        `며칠 전 워크스페이스에서 Free 요금제의 월간 이메일 작업 ${actions}회를 모두 사용하셨습니다.`,
      unknown: '며칠 전 Free 요금제의 한도에 도달하셨습니다.',
    },
  },
  step1: {
    subject: 'MCPEmails에서 두 번째 메일함으로 할 수 있는 일',
    title: '두 번째 메일함으로 할 수 있는 일',
    changes:
      '메일함이 둘 이상이면 이렇게 달라집니다. 에이전트는 연결한 모든 메일함에 같은 연결로 접근합니다. 그래서 대화 한 번으로 업무용 메일함과 개인 메일함에서 답장이 필요한 메일을 찾고, 각각 답장 초안을 작성하고, 두 메일함을 모두 정리해 달라고 요청할 수 있습니다.',
    prices: (personal, pro) =>
      `${personal.name}: 월 ${personal.price}, ${koConnected(personal.inboxes)}. ${pro.name}: 월 ${pro.price}, ${koConnected(pro.inboxes)}. 두 요금제 모두 이메일 작업의 월간 한도가 없습니다.`,
    reply: '다른 이유로 망설이셨다면 답장으로 알려 주세요. 답장은 제가 모두 읽습니다.',
    cta: '요금제 비교',
  },
  step2: {
    subject: '에이전트와 메일함 두 개를 함께 쓰는 방법',
    title: '메일함 두 개를 활용하는 작업 흐름',
    intro:
      '메일함 두 개를 쓰는 구체적인 방법을 하나 소개합니다. 하나는 사업용 주소이고 다른 하나는 개인 주소라고 해 보겠습니다. 대화 한 번으로 에이전트에게 다음을 요청할 수 있습니다.',
    steps: [
      '1. 금요일 이후 사업용 메일함에 들어온 메일을 요약하고, 확인이 필요한 메일을 표시하기.',
      '2. 견적 요청에 대한 답장 초안을 사업용 주소에서 보내도록 작성하기.',
      '3. 초안을 월요일 오전 8시에 발송하도록 예약하기. 예약 발송은 Free를 포함한 모든 요금제에 포함되어 있습니다.',
      '4. 청구서를 개인 메일함으로 전달해 한곳에 모으기.',
    ],
    coverage: (free, personal, pro) =>
      `${free.name}: ${koCoverage(free.inboxes)}. ${personal.name}(월 ${personal.price}): ${koCoverage(personal.inboxes)}. ${pro.name}(월 ${pro.price}): ${koCoverage(pro.inboxes)}.`,
    cta: '요금제 보기',
  },
  step3: {
    subject: 'MCPEmails 요금제 한눈에 비교하기',
    title: '요금제 한눈에 비교하기',
    intro: '이 짧은 시리즈의 마지막 메일입니다. 요금제를 비교하면 다음과 같습니다.',
    free: (free, actions) => `${free.name}(${free.price}): ${koConnected(free.inboxes)}, 월 ${actions}회의 이메일 작업.`,
    personal: (personal) =>
      `${personal.name}(월 ${personal.price}): ${koConnected(personal.inboxes)}, 이메일 작업 월간 한도 없음, 우선 이메일 지원.`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}(월 ${pro.price}): ${koConnected(pro.inboxes)}, ${personalName}의 모든 기능.`,
    annual: (parts, saving) =>
      `1년에 한 번 결제하는 편이 좋으시다면 ${parts.map((p) => `${p.name} 요금제는 연 ${p.price}`).join(', ')}입니다${
        saving === null ? '' : `. 월간 결제보다 ${saving}% 저렴합니다`
      }.`,
    pass: (personalName, price, endsOn) =>
      `구독을 원하지 않으시면 ${personalName} 요금제를 3개월 동안 ${price} 한 번 결제로 이용하실 수 있습니다. 자동 갱신은 없습니다. 오늘 구매하시면 ${endsOn}까지 이용할 수 있고, 그 이후 계정은 Free로 돌아갑니다.`,
    everyPlan:
      '예약 발송과 발송 승인 대기는 Free를 포함한 모든 요금제에 포함되어 있습니다. 어떤 결정을 하시든 Free 계정은 그대로 유지됩니다.',
    cta: '요금제 비교',
  },
  notice: {
    subject: 'MCPEmails 워크스페이스가 Free 요금제의 한도에 도달했습니다',
    title: 'Free 요금제의 한도에 도달했습니다',
    whatAction: (actions) =>
      `워크스페이스에서 Free 요금제에 포함된 이번 달 이메일 작업 ${actions}회를 모두 사용했습니다. 다음 달 1일에 사용 횟수가 초기화될 때까지 이메일 작업은 거부됩니다.`,
    whatInbox: (n) =>
      `워크스페이스가 Free 요금제의 한도인 ${koConnected(n)}에 도달하여 메일함을 추가할 수 없었습니다.`,
    whatUnknown: '워크스페이스가 Free 요금제의 한도에 도달했습니다.',
    includes: (n, actions) =>
      `Free 요금제의 제공 내용: ${koConnected(n)}, 월 ${actions}회의 이메일 작업. 예약 발송과 발송 승인 대기도 포함됩니다.`,
    nothingDeleted: '삭제된 것은 없으며, 계정의 다른 기능은 이전처럼 그대로 작동합니다.',
    inboxesLabel: '연결된 메일함',
    usageLabel: '이번 달 사용량',
    plansLabel: '요금제별 제공 내용',
    ctaUsage: '사용량 보기',
    ctaInboxes: '메일함 관리',
    footer: '이 메일은 워크스페이스에 관한 일회성 안내입니다.',
  },
  reset: {
    subject: 'Free 이메일 작업 횟수가 초기화되었습니다',
    lead: (actions, resetOn) =>
      `워크스페이스의 Free 이메일 작업 ${actions}회에 대한 사용 횟수가 ${resetOn}에 0부터 다시 시작되었습니다.`,
    lastMonth: (days) =>
      `지난달에는 워크스페이스가 한도에 도달하여 ${days}일 동안 이메일 작업이 거부되었습니다.`,
    usageLine: '이번 달 사용 횟수는 사용량 페이지에서 확인하실 수 있습니다:',
    upgradeLine: (monthly) => `Personal 요금제(월 ${monthly})에서는 월간 한도가 없습니다.`,
    cta: '사용량 페이지 보기',
    noticeFooter: '이 메일은 워크스페이스에 관한 월간 안내입니다.',
  },
};

// ── Simplified Chinese ─────────────────────────────────────────────────────

/** "可连接 3 个邮箱", "连接的邮箱数量不限". Reads after a plan name, a colon or a comma. */
const zhConnected = (n: number | null): string => (n === null ? '连接的邮箱数量不限' : `可连接 ${n} 个邮箱`);
/** A plan name in front of Chinese text: "免费版可连接", "Pro 可连接". */
const zhLead = (name: string): string => (/[\u4e00-\u9fff]$/.test(name) ? name : `${name} `);

const zh: PaywallCopy = {
  opening: {
    first: {
      inbox_cap: (n) => `你最近达到了免费版的邮箱数量上限（${n} 个）。`,
      action_cap: (actions) => `你的工作区最近用完了免费版本月的 ${actions} 次邮件操作。`,
      unknown: '你最近达到了免费版的一项上限。',
    },
    later: {
      inbox_cap: (n) => `几天前，你达到了免费版的邮箱数量上限（${n} 个）。`,
      action_cap: (actions) => `几天前，你的工作区用完了免费版每月的 ${actions} 次邮件操作。`,
      unknown: '几天前，你达到了免费版的一项上限。',
    },
  },
  step1: {
    subject: '在 MCPEmails 连接第二个邮箱后能做什么',
    title: '连接第二个邮箱后能做什么',
    changes:
      '连接的邮箱不止一个时，用法会有这些变化：你的智能体用同一个连接就能访问你连接的每个邮箱。所以在一次对话里，你可以让它检查工作邮箱和个人邮箱里还有哪些邮件没回复，分别起草回复，再把两个邮箱都整理好。',
    prices: (personal, pro) =>
      `${personal.name} 每月 ${personal.price}，${zhConnected(personal.inboxes)}。${pro.name} 每月 ${pro.price}，${zhConnected(pro.inboxes)}。两个套餐都没有每月邮件操作次数上限。`,
    reply: '如果是别的原因让你停了下来，直接回复这封邮件告诉我。每封回复我都会看。',
    cta: '对比套餐',
  },
  step2: {
    subject: '让智能体同时处理两个邮箱的一种用法',
    title: '两个邮箱的用法示例',
    intro:
      '下面是两个邮箱的一种具体用法。假设一个是公司邮箱，另一个是你自己的邮箱。在一次对话里，你可以让智能体：',
    steps: [
      '1. 总结公司邮箱从周五到现在收到的邮件，标出需要你处理的。',
      '2. 给询价邮件起草回复，用公司地址发出。',
      '3. 把这些回复定时在周一 8:00 发送。所有套餐都支持定时发送，免费版也一样。',
      '4. 把发票转发到你自己的邮箱，集中放在一处。',
    ],
    coverage: (free, personal, pro) =>
      `${zhLead(free.name)}${zhConnected(free.inboxes)}，${personal.name}（每月 ${personal.price}）${zhConnected(personal.inboxes)}，${pro.name}（每月 ${pro.price}）${zhConnected(pro.inboxes)}。`,
    cta: '查看套餐',
  },
  step3: {
    subject: 'MCPEmails 各套餐对比',
    title: '各套餐对比',
    intro: '这是这组邮件的最后一封。各套餐的区别如下：',
    free: (free, actions) =>
      `${free.name}，${free.price}：${zhConnected(free.inboxes)}，每月 ${actions} 次邮件操作。`,
    personal: (personal) =>
      `${personal.name}，每月 ${personal.price}：${zhConnected(personal.inboxes)}，没有每月邮件操作次数上限，优先邮件支持。`,
    pro: (pro, _everythingIn, personalName) =>
      `${pro.name}，每月 ${pro.price}：${zhConnected(pro.inboxes)}，包含 ${personalName} 的全部功能。`,
    annual: (parts, saving) =>
      `如果想按年付款：${parts.map((p) => `${p.name} 每年 ${p.price}`).join('，')}${
        saving === null ? '' : `，比按月付款省 ${saving}%`
      }。`,
    pass: (personalName, price, endsOn) =>
      `如果不想订阅：${personalName} 3 个月，一次付清 ${price}，不会续费。今天购买可以用到 ${endsOn}，之后账户回到免费版。`,
    everyPlan: '所有套餐都包含定时发送和发送前审批，免费版也一样。无论怎么选，你的免费账户都保持原样。',
    cta: '对比套餐',
  },
  notice: {
    subject: '你的 MCPEmails 工作区已达到免费版上限',
    title: '已达到免费版上限',
    whatAction: (actions) =>
      `你的工作区已用完免费版本月包含的 ${actions} 次邮件操作。下月 1 日次数重置之前，邮件操作无法执行。`,
    whatInbox: (n) => `你的工作区已达到免费版的邮箱数量上限（${n} 个），所以没能再添加邮箱。`,
    whatUnknown: '你的工作区已达到免费版的一项上限。',
    includes: (n, actions) =>
      `免费版${zhConnected(n)}，每月包含 ${actions} 次邮件操作，也包含定时发送和发送前审批。`,
    nothingDeleted: '没有删除任何内容，账户里的其他功能照常可用。',
    inboxesLabel: '已连接的邮箱',
    usageLabel: '本月用量',
    plansLabel: '各套餐包含的内容',
    ctaUsage: '查看用量',
    ctaInboxes: '管理邮箱',
    footer: '这是一封关于你工作区的一次性通知。',
  },
  reset: {
    subject: '免费版的邮件操作次数已重置',
    lead: (actions, resetOn) => `你的工作区的免费版额度（${actions} 次邮件操作）已从 ${resetOn}起重新计算。`,
    lastMonth: (days) => `上个月工作区达到了上限，有 ${days} 天无法执行邮件操作。`,
    usageLine: '本月的次数可以在用量页面查看：',
    upgradeLine: (monthly) => `升级到 Personal 后没有每月上限，每月 ${monthly}。`,
    cta: '查看用量页面',
    noticeFooter: '这是一封关于你工作区的每月通知。',
  },
};

const COPY: Record<EmailLocale, PaywallCopy> = { en, nb, de, pt, ja, es, fr, it, ko, zh };

export function paywallCopy(locale: EmailLocale): PaywallCopy {
  return COPY[locale] ?? en;
}
