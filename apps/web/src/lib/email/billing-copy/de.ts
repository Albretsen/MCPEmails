/**
 * German copy for the billing lifecycle emails. Formal Sie, as the site.
 * Vocabulary follows messages/de: Tarif (plan), Postfach (inbox), Abonnement,
 * Abrechnung, Workspace, E-Mail-Aktionen, Kontingent (allowance).
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';

/** "Personal-Tarif" / "Tarif": nominative, accusative and dative share the form. */
const tarif = (plan: string | null): string => (plan ? `${plan}-Tarif` : 'Tarif');
/** Genitive: "Ihres Personal-Tarifs". */
const tarifs = (plan: string | null): string => `${tarif(plan)}s`;

/** "in etwa 7 Tagen": dative, after "in". */
const inDays = (days: number): string =>
  days <= 1 ? 'etwa einem Tag' : days === 7 ? 'etwa einer Woche' : `etwa ${days} Tagen`;
/** "noch etwa 25 Tage lang": accusative of duration. */
const forDays = (days: number): string =>
  days <= 1 ? 'etwa einen Tag' : days === 7 ? 'etwa eine Woche' : `etwa ${days} Tage`;

const retryWindow = (days: number): string => {
  if (days >= 28 && days <= 31) return 'im Laufe des nächsten Monats';
  if (days === 21) return 'in den nächsten drei Wochen';
  if (days === 14) return 'in den nächsten zwei Wochen';
  if (days === 7) return 'in der nächsten Woche';
  return `in den nächsten ${days} Tagen`;
};

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `${free.actions} E-Mail-Aktionen pro Monat und ${free.inboxes === 1 ? 'ein Postfach' : `${free.inboxes} Postfächer`} für neue Verbindungen`;

const STOP_QUIETLY =
  'Und falls Sie ohnehin aufhören wollten, müssen Sie nichts tun und auch nicht antworten. Lassen Sie es einfach, dann endet das Abonnement von selbst.';
const STOP_PAYING =
  'Wenn Sie lieber nicht mehr dafür zahlen möchten, ist das völlig in Ordnung, und Sie können diese E-Mail ignorieren. Das Abonnement endet dann von selbst.';

export const de: BillingCopy = {
  lang: 'de',

  support: {
    footer: (address) =>
      `Stimmt etwas nicht, oder passt es gerade schlecht? Antworten Sie auf diese E-Mail oder schreiben Sie an ${address}. Wir antworten innerhalb eines Werktags.`,
    cancelFooter:
      'Antworten landen direkt bei einem Menschen, nicht in einem Ticketsystem. Geschrieben von Asgeir, der MCPEmails entwickelt.',
  },

  unsubscribe: {
    reason: 'Sie erhalten diese E-Mail, weil Sie ein MCPEmails-Abonnement hatten.',
    label: 'Melden Sie sich hier ab',
    after: 'und Sie hören nicht mehr von uns. Hinweise zu Abrechnung und Konto sind davon nicht betroffen.',
    separate: 'Hinweise zu Abrechnung und Konto laufen getrennt und sind davon nicht betroffen.',
  },

  common: {
    colon: ': ',
    fullStop: '.',
    nothingDeleted:
      'Gelöscht wird in keinem Fall etwas. Ihre Postfachverbindungen, API-Schlüssel und Einstellungen bleiben genau dort, wo sie sind, und falls Sie zurückkommen, ist alles mit einem Klick wieder verbunden.',
    stillRunningToday: 'Ihr Tarif läuft heute noch. Bisher ist nichts weggefallen.',
    nothingStopped: 'Es funktioniert weiterhin alles',
    whenItCloses: 'Wenn das Abonnement endet',
    updateCard: 'Karte aktualisieren',
    confirmPayment: 'Zahlung bestätigen',
    openBilling: 'Abrechnung öffnen',
    cancelWithoutSignIn: 'Sie können auch ohne Anmeldung kündigen:',
    plan: 'Tarif',
    amount: 'Betrag',
    billingResumes: 'Abrechnung beginnt wieder',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `Ihr Konto wechselt zurück zu Free. Ihre verbundenen Postfächer bleiben (für Sie gilt dauerhaft die Bestandsregelung), und das Ratenlimit sinkt von ${paidRpm} auf ${freeRpm} Anfragen pro Minute.`,
    standard: (o) => {
      const kept =
        o.freeInboxes === 1
          ? 'Ihr Agent behält 1 verbundenes Postfach'
          : `Ihr Agent behält ${o.freeInboxes} verbundene Postfächer`;
      const instead = o.paidInboxes === null ? 'statt beliebig vieler' : `statt ${o.paidInboxes}`;
      const rate = o.rate
        ? `, und das Ratenlimit sinkt von ${o.rate.paid} auf ${o.rate.free} Anfragen pro Minute`
        : '';
      return `Ihr Konto wechselt zurück zu Free: ${kept} ${instead}${rate}.`;
    },
  },

  decline: {
    why: 'Warum',
    bankSaid: (reason) => `Ihre Bank hat mitgeteilt: ${reason}.`,
    bankStillSays: (reason) => `Ihre Bank meldet weiterhin: ${reason}.`,
    codes: {
      insufficient_funds: {
        reason: 'Das Konto war nicht ausreichend gedeckt',
        fix: 'Meist genügt es, das Konto aufzufüllen. Der nächste Abbuchungsversuch klappt dann von selbst. Wenn Sie lieber eine andere Karte verwenden möchten, können Sie sie hier wechseln.',
      },
      expired_card: {
        reason: 'Die Karte ist abgelaufen',
        fix: 'Die Karte muss durch die aktuelle ersetzt werden. Das dauert etwa eine Minute.',
      },
      incorrect_cvc: {
        reason: 'Der Sicherheitscode stimmte nicht',
        fix: 'Geben Sie die Karte noch einmal mit der Prüfziffer (CVC) von der Rückseite ein, dann ist das behoben.',
      },
      incorrect_number: {
        reason: 'Die Kartennummer wurde nicht erkannt',
        fix: 'Geben Sie die Kartennummer noch einmal ein, dann ist das behoben.',
      },
      invalid_expiry: {
        reason: 'Das Ablaufdatum der Karte stimmte nicht',
        fix: 'Geben Sie die Karte noch einmal mit dem richtigen Ablaufdatum ein, dann ist das behoben.',
      },
      authentication_required: {
        reason: 'Diese Zahlung müssen Sie persönlich bestätigen',
        fix: 'Ihre Bank braucht Ihre Freigabe für die Abbuchung, meist in ihrer App oder per SMS. Wenn Sie die Zahlung über den Link unten neu starten, erhalten Sie diese Aufforderung.',
      },
      card_not_supported: {
        reason: 'Diese Karte kann nicht für ein laufendes Abonnement verwendet werden',
        fix: 'Mit einer anderen Karte oder der Karte eines anderen Anbieters funktioniert es. Manche Prepaid- und virtuellen Karten lehnen Abonnements grundsätzlich ab.',
      },
      currency_usd: {
        reason: 'Die Karte kann nicht in US-Dollar belastet werden',
        fix: 'Mit einer Karte, die USD akzeptiert, funktioniert es. Das tun die meisten, manche regionalen Karten aber nicht.',
      },
      currency_eur: {
        reason: 'Die Karte kann nicht in Euro belastet werden',
        fix: 'Mit einer Karte, die EUR akzeptiert, funktioniert es. Das tun die meisten, manche regionalen Karten aber nicht.',
      },
      spending_limit: {
        reason: 'Die Karte hat ein Ausgabenlimit erreicht',
        fix: 'Das Limit setzt sich meist von selbst zurück, und der nächste Versuch klappt dann. Mit einer anderen Karte geht es sofort.',
      },
      no_reason: {
        reason: 'Die Zahlung wurde ohne Angabe von Gründen abgelehnt',
        fix: 'Hier lohnt sich ein Anruf bei Ihrer Bank, denn wir sehen nicht mehr als Sie. Mit einer anderen Karte funktioniert es ebenfalls.',
      },
      try_again: {
        reason: 'Die Zahlung soll in Kürze erneut versucht werden',
        fix: 'Das erledigt sich oft beim nächsten Versuch von selbst, vielleicht müssen Sie also gar nichts tun.',
      },
      unusable_card: {
        reason: 'Diese Karte kann nicht mehr belastet werden',
        fix: 'Mit einer anderen Karte funktioniert es.',
      },
    },
  },

  confirm: {
    d1: {
      subject: 'Bitte bestätigen Sie Ihre MCPEmails-Zahlung bei Ihrer Bank',
      title: 'Bestätigen Sie Ihre Zahlung bei Ihrer Bank',
      lead: (plan, amount) =>
        amount
          ? `Ihre Bank möchte, dass Sie die Verlängerung Ihres ${tarifs(plan)} über ${amount} freigeben, bevor sie ausgeführt wird. Mit der Karte ist alles in Ordnung.`
          : `Ihre Bank möchte, dass Sie die Verlängerung Ihres ${tarifs(plan)} freigeben, bevor sie ausgeführt wird. Mit der Karte ist alles in Ordnung.`,
      running:
        'Ihr Tarif läuft weiter, und Ihrem Agenten fehlt nichts. Solange die Zahlung auf Sie wartet, bleibt der bezahlte Zugang aktiv. Es kommt also nicht auf die nächste Stunde an.',
      whyHeading: 'Warum es auf Sie ankommt',
      why: 'Automatische Abbuchungsversuche können eine Zahlung nicht für Sie bestätigen, deshalb braucht es hier einmal Ihre Freigabe. Ihre Bank fragt meist in ihrer App oder per SMS nach. Wird die Zahlung nie bestätigt, endet das Abonnement.',
      howHeading: 'In etwa einer Minute bestätigt',
      how: 'Öffnen Sie die Zahlung und geben Sie sie frei, wenn Ihre Bank nachfragt. Sie müssen uns nicht Bescheid geben.',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: 'Ihre MCPEmails-Zahlung braucht noch die Freigabe Ihrer Bank',
      title: 'Ihre Zahlung braucht noch Ihre Freigabe',
      lead: (plan, amount) =>
        amount
          ? `Drei Tage später wartet die Zahlung über ${amount} für Ihren ${tarif(plan)} noch immer auf Ihre Freigabe bei Ihrer Bank.`
          : `Drei Tage später wartet die Verlängerung Ihres ${tarifs(plan)} noch immer auf Ihre Freigabe bei Ihrer Bank.`,
      running:
        'Ihr Tarif läuft weiter. Solange eine Zahlung aussteht, sperren wir den Zugang nicht, aber die automatischen Versuche können sie nicht für Sie freigeben.',
      fixLine: 'Die Freigabe bei Ihrer Bank ist alles, was es braucht:',
      stop: STOP_PAYING,
    },
    d7: {
      subject: 'Ihre MCPEmails-Zahlung wartet noch auf Ihre Freigabe',
      title: 'Ihre Zahlung wartet noch auf Sie',
      lead: (plan) =>
        `Vor einer Woche hat Ihre Bank Sie gebeten, die Verlängerung Ihres ${tarifs(plan)} freizugeben. Die automatischen Versuche können das nicht für Sie tun, und ohne Bestätigung endet das Abonnement.`,
      fixLine: 'Eine Freigabe bei Ihrer Bank erledigt das:',
    },
  },

  finalNotice: {
    subject: 'Letzte Erinnerung zu Ihrer MCPEmails-Zahlung',
    subjectConfirm: 'Letzte Erinnerung: Ihre MCPEmails-Zahlung braucht noch Ihre Freigabe',
    title: 'Letzte Erinnerung zu Ihrer Zahlung',
    lead: (plan, daysLeft) =>
      `Dies ist die letzte Erinnerung zur abgelehnten Karte für Ihren ${tarif(plan)}. Die Abbuchungsversuche enden in ${inDays(daysLeft)}, und wenn keiner gelingt, endet das Abonnement.`,
    leadConfirm: (plan, daysLeft) =>
      `Dies ist die letzte Erinnerung zur Verlängerung Ihres ${tarifs(plan)}, die noch auf die Freigabe bei Ihrer Bank wartet. Wird sie nicht freigegeben, endet das Abonnement in ${inDays(daysLeft)}.`,
    fix: 'Eine aktualisierte Karte erledigt das, und der nächste Versuch klappt dann von selbst:',
    fixConfirm: 'Eine Freigabe bei Ihrer Bank erledigt das:',
    stop: 'Falls Sie ohnehin aufhören wollten, müssen Sie nichts tun. Lassen Sie es einfach, dann endet das Abonnement von selbst.',
  },

  restart: {
    subject: (plan) => (plan ? `Ihr MCPEmails-Tarif ${plan} ist beendet` : 'Ihr MCPEmails-Tarif ist beendet'),
    title: 'Ihr Tarif ist beendet',
    lead: (plan) =>
      `${plan ? `Ihr ${plan}-Tarif` : 'Ihr MCPEmails-Tarif'} ist beendet, weil die Kartenzahlung dafür auch nach den automatischen Versuchen nicht geklappt hat.`,
    free: 'Ihr Konto läuft jetzt im Tarif Free. Sie können es dort weiter nutzen.',
    priceKept: (amount, interval) =>
      `Wenn Sie den Tarif zurückhaben möchten, startet dieser Link ihn zu Ihrem bisherigen Preis neu, ${amount} pro ${interval === 'year' ? 'Jahr' : 'Monat'}. Das dauert etwa eine Minute, und Sie können eine andere Karte verwenden.`,
    priceKeptNoAmount:
      'Wenn Sie den Tarif zurückhaben möchten, startet dieser Link ihn zu Ihrem bisherigen Preis neu. Das dauert etwa eine Minute, und Sie können eine andere Karte verwenden.',
    priceShown:
      'Wenn Sie den Tarif zurückhaben möchten, startet dieser Link ihn neu. Die Bezahlseite zeigt den Preis an, bevor Sie zahlen, und Sie können eine andere Karte verwenden.',
    noAction: 'Wenn Sie ihn nicht zurückhaben möchten, müssen Sie nichts tun.',
    cta: (plan) => (plan ? `${plan} neu starten` : 'Tarif neu starten'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan ? `Ihr MCPEmails-Tarif ${plan} endet am ${endsOn}` : `Ihr MCPEmails-Tarif endet am ${endsOn}`,
    title: (endsOn) => `Ihr Tarif endet am ${endsOn}`,
    lead: (plan, endsOn) =>
      `Ihr ${tarif(plan)} endet am ${endsOn}, wie von Ihnen geplant. Bis dahin funktioniert alles wie heute.`,
    backToFree: 'Danach wechselt Ihr Konto zurück zu Free.',
    allowance: (actions) => `Free umfasst ${actions} E-Mail-Aktionen pro Monat.`,
    keepText:
      'Wenn Sie Ihren Tarif behalten möchten, hebt ein Klick auf Ihrer Abrechnungsseite das geplante Ende auf:',
    pauseText:
      'Oder pausieren Sie ihn stattdessen für bis zu 3 Monate. Nach der Pause beginnt die Abrechnung von selbst wieder:',
    nothingToDo: 'Wenn Sie ihn tatsächlich beenden möchten, müssen Sie nichts tun.',
    endsOnLabel: 'Endet am',
    keepCta: 'Tarif behalten',
    pauseLabel: 'Stattdessen pausieren',
  },

  usage: {
    counted: (used, cap) => `${used} von ${cap} E-Mail-Aktionen`,
    usedOf: (used, cap) => `${used} von ${cap}`,
    usedLabel: 'Verbraucht',
    resetsOnLabel: 'Zurückgesetzt am',
    resumesOnLabel: 'Läuft weiter am',
    automationLabel: 'Automatisierung',
    unnamedAutomation: 'Unbenannte Automatisierung',
    usedLine: (used, cap, resetsOn) => `Verbraucht: ${used} von ${cap}. Zurückgesetzt wird am ${resetsOn}.`,
    keeps: 'Die Postfachliste, das Dashboard und Ihre Daten sind nicht betroffen. Es wird nichts gelöscht.',
    onUsagePage: 'Den Zählerstand und das Datum der Zurücksetzung finden Sie auf der Seite Nutzung:',
    openUsage: 'Nutzung öffnen',
    onAutomationsPage: 'Die Regel finden Sie auf der Seite Automatisierungen:',
    openAutomations: 'Automatisierungen öffnen',
    upgradeLine: (monthly) => `Mit Personal entfällt das monatliche Limit, für ${monthly} pro Monat.`,

    warning: {
      subject: (used, cap) => `${used} von ${cap} E-Mail-Aktionen in diesem Monat verbraucht`,
      leadControl: (used, cap, resetsOn) =>
        `In Ihrem Free-Workspace wurden in diesem Monat ${used} von ${cap} E-Mail-Aktionen verbraucht. Der Zähler wird am ${resetsOn} zurückgesetzt.`,
      whatStops: (cap) => `Was bei ${cap} stoppt`,
      stops: (cap, resetsOn) =>
        `Ab ${cap} werden E-Mail-Aktionen bis zur Zurücksetzung abgelehnt. Automatisierungen pausieren und laufen am ${resetsOn} automatisch weiter.`,
      whatDoesNot: 'Was weiterläuft',
      currentCount: 'Den aktuellen Zählerstand finden Sie auf der Seite Nutzung:',
      ctaControl: 'Aktuellen Stand ansehen',
      lead: (used, cap, resetsOn) =>
        `In Ihrem Free-Workspace wurden in diesem Monat ${used} von ${cap} E-Mail-Aktionen verbraucht. Ab ${cap} werden E-Mail-Aktionen abgelehnt, bis der Zähler am ${resetsOn} zurückgesetzt wird, und Automatisierungen pausieren bis dahin.`,
      after: (cap, resetsOn) =>
        `Wenn Sie nichts tun, funktioniert bis ${cap} alles weiter, und der Zähler wird am ${resetsOn} zurückgesetzt. Es wird nichts gelöscht.`,
    },
    limit: {
      subject: (used, cap, resetsOn) => `${used} von ${cap} E-Mail-Aktionen verbraucht, pausiert bis zum ${resetsOn}`,
      leadControl: (used, cap, resetsOn) =>
        `In Ihrem Free-Workspace wurden in diesem Monat ${used} von ${cap} E-Mail-Aktionen verbraucht. Deshalb werden E-Mail-Aktionen abgelehnt, bis der Zähler am ${resetsOn} zurückgesetzt wird. Erneute Versuche helfen bis dahin nicht.`,
      automationsControl: (resetsOn) =>
        `Automatisierungen sind pausiert und laufen am ${resetsOn} automatisch weiter.`,
      ctaControl: 'Seite Nutzung ansehen',
      lead: (cap, resetsOn) =>
        `Alle ${cap} E-Mail-Aktionen in Ihrem Free-Workspace sind für diesen Monat verbraucht. Deshalb werden E-Mail-Aktionen abgelehnt, bis der Zähler am ${resetsOn} zurückgesetzt wird. Erneute Versuche helfen bis dahin nicht.`,
      after: (resetsOn) =>
        `Wenn Sie warten, laufen E-Mail-Aktionen und pausierte Automatisierungen am ${resetsOn} von selbst weiter. Die Postfachliste, das Dashboard und Ihre Daten sind nicht betroffen, und es wird nichts gelöscht.`,
    },
    automation: {
      subject: (rule, resetsOn) => `Automatisierung „${rule}“ pausiert bis zum ${resetsOn}`,
      title: (resetsOn) => `Automatisierung pausiert bis zum ${resetsOn}`,
      lead: (rule, used, cap, resetsOn) =>
        `Die Automatisierung „${rule}“ und alle weiteren Automatisierungen in diesem Workspace sind pausiert, weil der Workspace sein monatliches Kontingent erreicht hat (${used} von ${cap} E-Mail-Aktionen). Sie laufen am ${resetsOn} automatisch weiter.`,
      keepsControl:
        'Es wurde nichts gelöscht. Ihre Regeln, deren Einstellungen und alles, was sie bereits erledigt haben, bleiben unverändert, und kein anderer Teil des Kontos ist betroffen.',
      ctaControl: 'Automatisierung ansehen',
      after: (resetsOn) =>
        `Wenn Sie warten, laufen sie am ${resetsOn} von selbst weiter. Ihre Regeln, deren Einstellungen und alles, was sie bereits erledigt haben, bleiben unverändert.`,
    },

    promote: {
      headingWarning: (cap) => `Die Pause bei ${cap} vermeiden`,
      heading: 'Heute weitermachen',
      pitchWarning: (monthly, cap) =>
        `Mit Personal entfällt das monatliche Limit, für ${monthly} pro Monat. Bei ${cap} pausiert dann nichts.`,
      pitch: (monthly) => `Mit Personal entfällt das monatliche Limit, für ${monthly} pro Monat.`,
      cta: (monthly) => `Auf Personal upgraden, ${monthly} pro Monat`,
      bulletNoCap: 'Kein monatliches Limit für E-Mail-Aktionen',
      bulletInboxes: (inboxes) => `Bis zu ${inboxes} Postfächer`,
      bulletCancel: 'Jederzeit auf der Abrechnungsseite kündbar',
      yearly: (price, saving) =>
        `Lieber jährlich zahlen? ${price} pro Jahr${saving ? `, ${saving} % weniger als bei monatlicher Zahlung` : ''}.`,
      payYearly: 'Jährlich zahlen',
      unsubReason:
        'Sie erhalten diese E-Mail, weil Ihr Free-Workspace sein monatliches Kontingent fast oder ganz verbraucht hat.',
      unsubLabel: 'Angebote und Tipps abbestellen',
      unsubAfter: 'Hinweise zu Kontingent und Abrechnung kommen weiterhin, ohne Angebote.',
    },
    notice: {
      heading: 'Ihre Möglichkeiten',
      waitWarning: (cap, resetsOn) =>
        `Nichts tun: Bis ${cap} funktioniert alles weiter, und der Zähler wird am ${resetsOn} zurückgesetzt.`,
      waitAutomations: (resetsOn) => `Warten: Automatisierungen laufen am ${resetsOn} von selbst weiter.`,
      waitActions: (resetsOn) => `Warten: E-Mail-Aktionen laufen am ${resetsOn} von selbst weiter.`,
      paid: (monthly) => `Oder das monatliche Limit jetzt mit Personal aufheben, ${monthly} pro Monat:`,
      switchLabel: 'Zu Personal wechseln',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1
        ? `Ihre Automatisierung „${rule}“ hat sich abgeschaltet`
        : `${count} Ihrer Automatisierungen haben sich abgeschaltet`,
    title: (count) =>
      count === 1 ? 'Eine Automatisierung hat sich abgeschaltet' : `${count} Automatisierungen haben sich abgeschaltet`,
    lead: (count, rule) =>
      count === 1
        ? `Die Automatisierung „${rule}“ wurde nach fünf fehlgeschlagenen Läufen in Folge gestoppt. Sie verarbeitet keine neuen E-Mails.`
        : `${count} Automatisierungen wurden nach jeweils fünf fehlgeschlagenen Läufen in Folge gestoppt. Sie verarbeiten keine neuen E-Mails.`,
    more: (count) => `und ${count} weitere`,
    whyHeading: 'Warum',
    causes: {
      connection: 'Die Verbindung Ihrer KI-App ist beendet. Verbinden Sie MCPEmails in der KI-App neu.',
      key: 'Der verwendete API-Schlüssel wurde widerrufen oder hat keine Berechtigung für die Aktion oder das Postfach. Wählen Sie einen Schlüssel, der funktioniert.',
      inbox: 'Das Zielpostfach ist nicht mehr verfügbar.',
      search: 'Das Postfach konnte nicht durchsucht werden. Prüfen Sie die Verbindung des Postfachs.',
      folder: 'Der Zielordner wurde im Postfach nicht gefunden.',
      settings: 'Die gespeicherten Einstellungen sind nicht mehr gültig. Bearbeiten und speichern Sie sie erneut.',
      unknown: 'Das Ausführungsprotokoll auf der Seite Automatisierungen zeigt, was passiert ist.',
    },
    restart: (count) =>
      count === 1
        ? 'Sie bleibt aus, bis Sie die Ursache behoben und sie auf der Seite Automatisierungen wieder eingeschaltet haben. Es wurde nichts gelöscht: Die Regel und ihre Einstellungen sind unverändert.'
        : 'Sie bleiben aus, bis Sie die Ursache behoben und sie auf der Seite Automatisierungen wieder eingeschaltet haben. Es wurde nichts gelöscht: Die Regeln und ihre Einstellungen sind unverändert.',
    cta: 'Automatisierungen öffnen',
  },

  dunning1: {
    subject: 'Ihre MCPEmails-Zahlung ist fehlgeschlagen',
    title: 'Ihre Zahlung ist fehlgeschlagen',
    lead: (plan, amount) =>
      amount
        ? `Ihre Bank hat die bei uns hinterlegte Karte abgelehnt. Die Verlängerung Ihres ${tarifs(plan)} über ${amount} ist deshalb nicht durchgegangen.`
        : `Ihre Bank hat die bei uns hinterlegte Karte abgelehnt. Die Verlängerung Ihres ${tarifs(plan)} ist deshalb nicht durchgegangen.`,
    running:
      'Ihr Tarif läuft weiter, und Ihrem Agenten fehlt nichts. Solange wir die Abbuchung erneut versuchen, bleibt der bezahlte Zugang aktiv. Es kommt also nicht auf die nächste Stunde an.',
    keepsFailingHeading: 'Wenn es weiter fehlschlägt',
    keepsFailing: (windowDays) =>
      `Die Abbuchung wird ${retryWindow(windowDays)} automatisch erneut versucht. Gelingt sie nie, endet das Abonnement.`,
    fixHeading: 'In etwa einer Minute behoben',
    fix: 'Aktualisieren Sie die Karte, dann klappt der nächste Abbuchungsversuch von selbst. Sie müssen uns nicht Bescheid geben.',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: 'Die Karte in Ihrem MCPEmails-Konto wird weiterhin abgelehnt',
    title: 'Die Karte wird weiterhin abgelehnt',
    lead: (plan, amount) =>
      amount
        ? `Drei Tage später ist die Zahlung über ${amount} für Ihren ${tarif(plan)} noch immer nicht durchgegangen.`
        : `Drei Tage später ist die Verlängerung Ihres ${tarifs(plan)} noch immer nicht durchgegangen.`,
    stillRunning: (daysLeft) =>
      `Ihr Tarif läuft weiter. Solange wir die Abbuchung erneut versuchen, sperren wir den Zugang nicht, und wir versuchen es noch ${forDays(daysLeft)} lang.`,
    fixLine: 'Es genügt, die Karte zu aktualisieren. Der nächste Versuch klappt dann automatisch:',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: 'Seit einer Woche schlagen die Zahlungen in Ihrem MCPEmails-Konto fehl',
    title: 'Eine Woche fehlgeschlagener Zahlungen',
    lead: (plan, daysLeft) =>
      `Seit einer Woche wird die Karte für Ihren ${tarif(plan)} abgelehnt. Wir versuchen es noch ${forDays(daysLeft)} lang, danach endet das Abonnement.`,
    fixLine: 'Eine aktualisierte Karte erledigt das:',
  },

  closed: {
    subject: 'Letzte Nachricht zu Ihrer MCPEmails-Zahlung',
    title: 'Letzte Nachricht zu Ihrer Zahlung',
    lead: (plan) =>
      `Dies ist die letzte E-Mail zur abgelehnten Karte für Ihren ${tarif(plan)}. Die Abbuchungsversuche sind beendet, das Abonnement wird daher geschlossen.`,
    restartLine: 'Wenn Sie den Tarif weiterhin möchten, startet dieser Link ihn in etwa einer Minute neu:',
    price:
      'Und falls es am Preis lag, schreiben Sie uns das gern als Antwort. Bei unserer Größe ist das ein Gespräch und kein Formular.',
    cta: 'Tarif neu starten',
  },

  cardExpiry: {
    subjectSoon: 'Ihre Karte bei MCPEmails läuft nächste Woche ab',
    subject: 'Die Karte in Ihrem MCPEmails-Konto läuft nächsten Monat ab',
    titleSoon: 'Ihre Karte läuft nächste Woche ab',
    title: 'Ihre Karte läuft nächsten Monat ab',
    cardName: (brand, last4) => `${brand} mit den Endziffern ${last4}`,
    lead: (o) => {
      const card = o.card ? `Ihre Karte (${o.card})` : 'Die Karte in Ihrem Konto';
      const when = o.expiryMonth ? `läuft Ende ${o.expiryMonth} ab` : 'läuft bald ab';
      return `Es ist alles in Ordnung. ${card} ${when}, und Ihr ${tarif(o.plan)} verlängert sich über diese Karte.`;
    },
    nudgeSoon:
      'Danach würde die Verlängerung abgelehnt, und wir müssten Ihnen deswegen schreiben. Das wäre eine unangenehmere E-Mail als diese.',
    nudge:
      'Wenn Sie sie jetzt ersetzen, geht die Verlängerung einfach durch, und Sie hören dazu nichts mehr von uns.',
    updateHere: 'Hier aktualisieren:',
    cardLabel: 'Karte',
    expiresLabel: 'Gültig bis',
    renewsAtLabel: 'Verlängerungsbetrag',
  },

  cancel: {
    subject: 'Ihre MCPEmails-Kündigung ist bestätigt',
    title: 'Ihre Kündigung ist bestätigt',
    lead: (plan, endsOn) =>
      `Sie haben Ihren ${tarif(plan)} gekündigt. ${
        endsOn
          ? `Er bleibt bis zum ${endsOn} aktiv. Diesen Zeitraum haben Sie bereits bezahlt.`
          : 'Er bleibt bis zum Ende des Zeitraums aktiv, den Sie bereits bezahlt haben.'
      }`,
    parking:
      'Wenn Ihr Tarif endet, bleibt ein Postfach in Free aktiv. Die übrigen werden geparkt, nicht gelöscht, und sind wieder da, wenn Sie erneut abonnieren.',
    withdrawalMaybe:
      'Wenn Ihre erste Abbuchung weniger als 14 Tage zurückliegt, können Sie den Vertrag auch widerrufen, und wir erstatten diese Abbuchung vollständig',
    withdrawalInWindow:
      'Ihre erste Abbuchung liegt weniger als 14 Tage zurück. Sie können den Vertrag daher auch widerrufen, und wir erstatten diese Abbuchung vollständig',
    reasonLead: 'Wenn Sie uns den Grund nennen möchten, genügt ein Klick:',
    reasonLeadReply: 'Wenn Sie uns den Grund nennen möchten, antworten Sie einfach auf diese E-Mail.',
    replyLine: 'Oder antworten Sie einfach auf diese E-Mail.',
    keep: (endsOn) =>
      endsOn
        ? `Falls Sie es sich vor dem ${endsOn} anders überlegen, können Sie Ihren Tarif mit einem Klick auf Ihrer Abrechnungsseite behalten:`
        : 'Falls Sie es sich anders überlegen, können Sie Ihren Tarif mit einem Klick auf Ihrer Abrechnungsseite behalten:',
    offerPauseOrSmaller: (smallerPlan) =>
      `Falls Sie nur eine Pause oder einen kleineren Tarif brauchen: Auf Ihrer Abrechnungsseite können Sie für bis zu 3 Monate pausieren oder zu ${smallerPlan} wechseln. Beides ersetzt diese Kündigung.`,
    offerPause:
      'Falls Sie nur eine Pause brauchen: Auf Ihrer Abrechnungsseite können Sie für bis zu 3 Monate pausieren. Das ersetzt diese Kündigung.',
    reasons: {
      too_expensive: 'Zu teuer',
      not_using_enough: 'Zu selten genutzt',
      missing_feature: 'Eine Funktion fehlt',
      reliability: 'Verbindungs- oder Zuverlässigkeitsprobleme',
      switched_tool: 'Zu einem anderen Tool gewechselt',
      temporary_need: 'Nur vorübergehend benötigt',
      other: 'Anderes',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn ? `Ihr MCPEmails-Tarif pausiert ab dem ${startsOn}` : 'Ihr MCPEmails-Tarif ist pausiert',
    title: 'Ihr Tarif ist pausiert',
    lead: (plan) => `Sie haben Ihren ${tarif(plan)} pausiert. Das bedeutet Folgendes.`,
    replaced: 'Diese Pause ersetzt die geplante Kündigung. Ihr Abonnement läuft danach also weiter.',
    untilStart: (startsOn) =>
      startsOn
        ? `Bis zum ${startsOn} ändert sich nichts: Sie behalten den Tarif, den Sie bereits bezahlt haben.`
        : 'Bis zum Ende des bereits bezahlten Zeitraums ändert sich nichts.',
    whileHeading: 'Während der Tarif pausiert ist',
    whileInbox:
      'Ein Postfach bleibt aktiv, nämlich das von Ihnen gewählte. Alle weiteren werden geparkt, nicht gelöscht, und sind wieder da, sobald die Abrechnung wieder beginnt.',
    whileAllowance: (actions) =>
      `Sie haben das Free-Kontingent von ${actions} E-Mail-Aktionen pro Monat, gezählt ab dem Tag, an dem die Pause beginnt.`,
    whileScheduled: 'Geplante Sendungen, die Sie vor der Pause angelegt haben, werden wie vorgesehen versendet.',
    whileKeys: 'Ihre API-Schlüssel, Verbindungen und Einstellungen bleiben genau so, wie sie sind.',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `Die Abrechnung beginnt am ${resumesOn} automatisch wieder, mit ${amount}. Wir schreiben Ihnen 3 Tage vorher.`
        : resumesOn
          ? `Die Abrechnung beginnt am ${resumesOn} automatisch wieder. Wir schreiben Ihnen 3 Tage vorher.`
          : 'Die Abrechnung beginnt am Ende der Pause automatisch wieder. Wir schreiben Ihnen 3 Tage vorher.',
    options:
      'Auf Ihrer Abrechnungsseite können Sie jederzeit früher fortsetzen, die Pause verlängern oder kündigen:',
    pauseStartsLabel: 'Pause beginnt',
    thenBilledLabel: 'Danach berechnet',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan
        ? `Ihr MCPEmails-Tarif ${plan} verlängert sich am ${renewsOn}`
        : `Ihr MCPEmails-Tarif verlängert sich am ${renewsOn}`,
    title: 'Ihr Jahrestarif verlängert sich bald',
    lead: (plan, renewsOn, amount) =>
      `Ihr ${tarif(plan)} wird einmal pro Jahr abgerechnet und verlängert sich am ${renewsOn}. An diesem Tag belasten wir die hinterlegte Zahlungsmethode mit ${amount}.`,
    nothing: 'Wenn Sie ihn behalten möchten, müssen Sie nichts tun.',
    cancelText: (renewsOn) =>
      `Wenn Sie nicht verlängern möchten, kündigen Sie vor dem ${renewsOn} auf Ihrer Abrechnungsseite. Ihr Tarif bleibt bis zu diesem Datum aktiv.`,
    monthlyText: (renewsOn) =>
      `Wenn Sie stattdessen monatlich zahlen möchten, wechseln Sie vor dem ${renewsOn}. Sie sehen den genauen Betrag, bevor sich etwas ändert.`,
    planBilledYearly: (plan) => `${plan}, jährliche Abrechnung`,
    renewsOnLabel: 'Verlängert sich am',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn ? `Ihr MCPEmails-Tarif läuft am ${resumesOn} weiter` : 'Ihr MCPEmails-Tarif läuft bald weiter',
    title: 'Ihr Tarif läuft bald weiter',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `Ihre Pause endet bald. Die Abrechnung für Ihren ${tarif(plan)} beginnt am ${resumesOn} wieder, mit ${amount}.`
        : resumesOn
          ? `Ihre Pause endet bald. Die Abrechnung für Ihren ${tarif(plan)} beginnt am ${resumesOn} wieder.`
          : `Ihre Pause endet bald, und die Abrechnung für Ihren ${tarif(plan)} beginnt an ihrem Ende wieder.`,
    nothing:
      'Wenn Sie weitermachen möchten, müssen Sie nichts tun: Ihr Tarif und alle geparkten Postfächer sind von selbst wieder da.',
    options:
      'Wenn Sie noch nicht weitermachen möchten, können Sie auf Ihrer Abrechnungsseite vor diesem Datum die Pause verlängern oder kündigen:',
  },

  winback14: {
    subject: 'Ihre MCPEmails-Einrichtung ist noch da',
    title: 'Ihre Einrichtung ist noch da',
    lead: (plan) => `Ihr ${tarif(plan)} ist vor ein paar Wochen ausgelaufen.`,
    stillThere:
      'Ihre Postfachverbindungen, API-Schlüssel und Einstellungen liegen alle noch im Konto. Es wurde nichts gelöscht. Sie können also mit einem Klick weitermachen, statt alles neu einzurichten.',
    tellMe:
      'Falls es nicht das getan hat, was Sie brauchten, würde ich das ehrlich gesagt lieber erfahren, als Sie zurückzugewinnen. Antworten Sie einfach und schreiben Sie mir, was gefehlt hat.',
    cta: 'Wieder einsteigen',
  },

  winback30: {
    subject: 'Letzte E-Mail von MCPEmails',
    title: 'Letzte E-Mail von MCPEmails',
    lead: 'Dies ist die letzte. Danach hören Sie nicht mehr von mir, es sei denn, Sie schreiben zuerst oder in Ihrem Konto passiert etwas, das Sie wissen müssen.',
    stays:
      'Ihr Konto und Ihre Postfachverbindungen bleiben, wo sie sind, kostenlos im Tarif Free. Das läuft nicht ab, und Sie müssen nichts dafür tun.',
    back: 'Wenn Sie den bezahlten Tarif irgendwann zurückhaben möchten, finden Sie ihn hier. Und wenn Sie mir schreiben möchten, was nicht gepasst hat, können Sie weiterhin einfach antworten.',
    cta: 'Tarife ansehen',
  },

  pass: {
    subjectEnding: (endsOn) => `Ihr Personal-Pass bei MCPEmails endet am ${endsOn}`,
    subjectEnded: 'Ihr Personal-Pass bei MCPEmails ist abgelaufen',
    titleEnding: (endsOn) => `Ihr Personal-Pass endet am ${endsOn}`,
    titleEnded: 'Ihr Personal-Pass ist abgelaufen',
    leadEnding: (endsOn, free) =>
      `Ihr Personal-Pass endet am ${endsOn}. Danach ist dieser Workspace wieder auf Free: ${freeAfterPass(free)}. Ihre Postfächer, Entwürfe und Einstellungen bleiben.`,
    leadEnded: (endsOn, free) =>
      `Ihr Personal-Pass ist am ${endsOn} abgelaufen, und der Workspace ist auf Free: ${freeAfterPass(free)}. Ihre Postfächer, Entwürfe und Einstellungen bleiben.`,
    askEnding:
      'Wenn Sie Personal behalten möchten, wählen Sie eine dieser Möglichkeiten. Ohne Ihr Zutun passiert nichts.',
    askEnded:
      'Wenn Sie zu Personal zurückkehren möchten, wählen Sie eine dieser Möglichkeiten. Dies ist die einzige E-Mail dazu.',
    optionMonthly: (price, firstChargeOn) =>
      `Monatlich abonnieren, ${price} pro Monat${firstChargeOn ? `, erste Abbuchung am ${firstChargeOn}` : ''}`,
    optionYearly: (price, firstChargeOn) =>
      `Jährlich, ${price} pro Jahr${firstChargeOn ? `, erste Abbuchung am ${firstChargeOn}` : ''}`,
    optionAgain: (price) => `Weitere 3 Monate, ${price}, einmal bezahlt`,
  },
};
