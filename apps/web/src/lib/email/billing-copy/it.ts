/**
 * Italian copy for the billing lifecycle emails. Informal tu, as the site.
 * Vocabulary follows messages/it: piano, casella (inbox), abbonamento,
 * fatturazione, workspace, azioni email, sospese (parked), disdire (cancel).
 * The Free plan keeps its English name, as on the pricing page.
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';
import { al, dal, del, il } from '@/lib/email/italian-dates';

const tuoPiano = (plan: string | null): string => (plan ? `il tuo piano ${plan}` : 'il tuo piano');
const TuoPiano = (plan: string | null): string => (plan ? `Il tuo piano ${plan}` : 'Il tuo piano');
const delTuoPiano = (plan: string | null): string => (plan ? `del tuo piano ${plan}` : 'del tuo piano');

/** After "tra" ("tra circa 3 giorni") and before "di tentativi" ("restano circa 3 giorni di tentativi"). */
const days = (n: number): string => (n <= 1 ? 'circa un giorno' : n === 7 ? 'circa una settimana' : `circa ${n} giorni`);

const retryWindow = (n: number): string => {
  if (n >= 28 && n <= 31) return 'nel corso del prossimo mese';
  if (n === 21) return 'nel corso delle prossime tre settimane';
  if (n === 14) return 'nel corso delle prossime due settimane';
  if (n === 7) return 'nel corso della prossima settimana';
  return `nel corso dei prossimi ${n} giorni`;
};

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `${free.actions} azioni email al mese e ${free.inboxes === 1 ? 'una casella' : `${free.inboxes} caselle`} per i nuovi collegamenti`;

const STOP_QUIETLY =
  "E se la tua intenzione era smettere, non devi fare nulla né rispondere a questa email. Lascia tutto com'è e l'abbonamento si chiuderà da solo.";
const STOP_PAYING =
  "Se preferisci smettere di pagare, è una scelta più che legittima e puoi ignorare questa email. L'abbonamento si chiuderà da solo.";
const ONE_APPROVAL = 'Basta una sola approvazione con la tua banca per chiudere la questione:';

export const it: BillingCopy = {
  lang: 'it',

  support: {
    footer: (address) =>
      `Qualcosa non torna, o non è un buon momento? Rispondi a questa email o scrivi a ${address}. Rispondiamo entro un giorno lavorativo.`,
    cancelFooter:
      'Le risposte arrivano direttamente a una persona, non a una coda di ticket. Scritto da Asgeir, che sviluppa MCPEmails.',
  },

  unsubscribe: {
    reason: 'Ricevi questa email perché avevi un abbonamento a MCPEmails.',
    label: "Annulla qui l'iscrizione",
    after: "e non ti scriveremo più. Gli avvisi di fatturazione e sull'account non cambiano.",
    separate: "Gli avvisi di fatturazione e sull'account sono a parte e non cambiano.",
  },

  common: {
    colon: ': ',
    fullStop: '.',
    nothingDeleted:
      'In ogni caso non viene eliminato nulla. I collegamenti alle caselle, le chiavi API e le impostazioni restano esattamente dove sono e, se torni, per ricollegare tutto basta un clic.',
    stillRunningToday: 'Oggi il tuo piano è ancora attivo. Non ti è stato tolto nulla.',
    nothingStopped: 'Tutto continua a funzionare',
    whenItCloses: "Quando l'abbonamento si chiude",
    updateCard: 'Aggiorna la carta',
    confirmPayment: 'Conferma il pagamento',
    openBilling: 'Apri la fatturazione',
    cancelWithoutSignIn: 'Puoi anche disdire senza accedere:',
    plan: 'Piano',
    amount: 'Importo',
    billingResumes: 'La fatturazione riprende',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `Il tuo account torna al piano Free. Le caselle collegate restano (mantieni per sempre le condizioni precedenti) e il limite di picco scende da ${paidRpm} a ${freeRpm} richieste al minuto.`,
    standard: (o) => {
      const kept =
        o.freeInboxes === 1
          ? 'il tuo agente mantiene 1 casella collegata'
          : `il tuo agente mantiene ${o.freeInboxes} caselle collegate`;
      const instead = o.paidInboxes === null ? 'invece di tutte quelle che vuoi' : `invece di ${o.paidInboxes}`;
      const rate = o.rate ? `, e il limite di picco scende da ${o.rate.paid} a ${o.rate.free} richieste al minuto` : '';
      return `Il tuo account torna al piano Free: ${kept} ${instead}${rate}.`;
    },
  },

  decline: {
    why: 'Perché',
    bankSaid: (reason) => `La tua banca ha risposto: ${reason}.`,
    bankStillSays: (reason) => `La tua banca continua a rispondere: ${reason}.`,
    codes: {
      insufficient_funds: {
        reason: "sul conto non c'erano fondi sufficienti",
        fix: "Di solito basta ricaricare il conto, e il prossimo tentativo andrà a buon fine da solo. Se preferisci usare un'altra carta, puoi cambiarla qui.",
      },
      expired_card: {
        reason: 'la carta è scaduta',
        fix: 'La carta va sostituita con quella in corso di validità. Ci vuole circa un minuto.',
      },
      incorrect_cvc: {
        reason: 'il codice di sicurezza non corrispondeva',
        fix: 'Si risolve inserendo di nuovo la carta con il CVC che trovi sul retro.',
      },
      incorrect_number: {
        reason: 'il numero della carta non è stato riconosciuto',
        fix: 'Si risolve inserendo di nuovo il numero della carta.',
      },
      invalid_expiry: {
        reason: 'la data di scadenza della carta non corrispondeva',
        fix: 'Si risolve inserendo di nuovo la carta con la data di scadenza corretta.',
      },
      authentication_required: {
        reason: 'questo pagamento devi confermarlo tu di persona',
        fix: "La tua banca ha bisogno che approvi l'addebito, di solito nella sua app o via SMS. Se riavvii il pagamento dal link qui sotto, ti arriverà la richiesta.",
      },
      card_not_supported: {
        reason: 'questa carta non può essere usata per un abbonamento ricorrente',
        fix: "Funzionerà un'altra carta, o una di un altro emittente. Alcune carte prepagate e virtuali rifiutano del tutto gli abbonamenti.",
      },
      currency_usd: {
        reason: 'sulla carta non si possono fare addebiti in dollari statunitensi',
        fix: 'Funzionerà una carta che accetta USD. Quasi tutte lo fanno, ma alcune carte regionali no.',
      },
      currency_eur: {
        reason: 'sulla carta non si possono fare addebiti in euro',
        fix: 'Funzionerà una carta che accetta EUR. Quasi tutte lo fanno, ma alcune carte regionali no.',
      },
      spending_limit: {
        reason: 'la carta ha raggiunto un limite di spesa',
        fix: "Di solito il limite si azzera da solo, e il prossimo tentativo andrà a buon fine. Un'altra carta funziona subito.",
      },
      no_reason: {
        reason: 'il pagamento è stato rifiutato senza indicare un motivo',
        fix: "In questo caso conviene chiamare la tua banca, perché noi non vediamo più di quello che vedi tu. Funzionerà anche un'altra carta.",
      },
      try_again: {
        reason: 'bisogna riprovare tra poco',
        fix: 'Spesso si risolve da solo al tentativo successivo, quindi potresti non dover fare nulla.',
      },
      unusable_card: {
        reason: 'su questa carta non si possono più fare addebiti',
        fix: "Funzionerà un'altra carta.",
      },
    },
  },

  confirm: {
    d1: {
      subject: 'Conferma il tuo pagamento MCPEmails con la tua banca',
      title: 'Conferma il pagamento con la tua banca',
      lead: (plan, amount) =>
        amount
          ? `La tua banca ti chiede di approvare il rinnovo ${delTuoPiano(plan)}, di ${amount}, prima di eseguirlo. La carta non ha alcun problema.`
          : `La tua banca ti chiede di approvare il rinnovo ${delTuoPiano(plan)} prima di eseguirlo. La carta non ha alcun problema.`,
      running:
        "Il tuo piano è ancora attivo e il tuo agente non ha perso nulla. Manteniamo l'accesso a pagamento mentre il pagamento aspetta la tua conferma, quindi non c'è fretta di farlo subito.",
      whyHeading: 'Perché serve il tuo intervento',
      why: "I tentativi automatici non possono confermare un pagamento al posto tuo, quindi questo devi confermarlo tu: basta un tocco. Di solito la banca lo chiede nella sua app o via SMS. Se non viene mai confermato, l'abbonamento si chiude.",
      howHeading: 'Confermalo in circa un minuto',
      how: 'Apri il pagamento e approvalo quando la banca te lo chiede. Non serve avvisarci.',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: "Il tuo pagamento MCPEmails aspetta ancora l'approvazione della tua banca",
      title: 'Il tuo pagamento aspetta ancora la tua approvazione',
      lead: (plan, amount) =>
        amount
          ? `Dopo tre giorni, il pagamento di ${amount} ${delTuoPiano(plan)} aspetta ancora che tu lo approvi con la tua banca.`
          : `Dopo tre giorni, il rinnovo ${delTuoPiano(plan)} aspetta ancora che tu lo approvi con la tua banca.`,
      running:
        "Il tuo piano è ancora attivo. Non togliamo l'accesso mentre un pagamento è in attesa, ma i tentativi automatici non possono approvarlo al posto tuo.",
      fixLine: 'Per risolvere basta approvarlo con la tua banca:',
      stop: STOP_PAYING,
    },
    d7: {
      subject: 'Il tuo pagamento MCPEmails aspetta ancora la tua approvazione',
      title: 'Il tuo pagamento ti sta ancora aspettando',
      lead: (plan) =>
        `È passata una settimana da quando la tua banca ti ha chiesto di approvare il rinnovo ${delTuoPiano(plan)}. I tentativi automatici non possono approvarlo al posto tuo e, se non viene confermato, l'abbonamento si chiude.`,
      fixLine: ONE_APPROVAL,
    },
  },

  finalNotice: {
    subject: 'Ultimo promemoria sul tuo pagamento MCPEmails',
    subjectConfirm: 'Ultimo promemoria: il tuo pagamento MCPEmails aspetta ancora la tua approvazione',
    title: 'Ultimo promemoria sul tuo pagamento',
    lead: (plan, daysLeft) =>
      `Questo è l'ultimo promemoria sulla carta rifiutata ${delTuoPiano(plan)}. I tentativi finiscono tra ${days(daysLeft)} e, se nessuno va a buon fine, l'abbonamento si chiude.`,
    leadConfirm: (plan, daysLeft) =>
      `Questo è l'ultimo promemoria sul rinnovo ${delTuoPiano(plan)}, che aspetta ancora l'approvazione della tua banca. Se non viene approvato, l'abbonamento si chiude tra ${days(daysLeft)}.`,
    fix: 'Basta aggiornare la carta per chiudere la questione, e il prossimo tentativo andrà a buon fine da solo:',
    fixConfirm: ONE_APPROVAL,
    stop: "Se la tua intenzione era smettere, non devi fare nulla. Lascia tutto com'è e l'abbonamento si chiuderà da solo.",
  },

  restart: {
    subject: (plan) => (plan ? `Il tuo piano ${plan} di MCPEmails è terminato` : 'Il tuo piano MCPEmails è terminato'),
    title: 'Il tuo piano è terminato',
    lead: (plan) =>
      `${plan ? `Il tuo piano ${plan}` : 'Il tuo piano MCPEmails'} è terminato perché il pagamento con carta non è andato a buon fine, nemmeno dopo i tentativi automatici.`,
    free: 'Ora il tuo account è sul piano Free. Puoi continuare a usarlo così.',
    priceKept: (amount, interval) =>
      `Se rivuoi il piano, questo link lo riattiva al prezzo che avevi, ${amount} ${interval === 'year' ? "all'anno" : 'al mese'}. Ci vuole circa un minuto e puoi usare un'altra carta.`,
    priceKeptNoAmount:
      "Se rivuoi il piano, questo link lo riattiva al prezzo che avevi. Ci vuole circa un minuto e puoi usare un'altra carta.",
    priceShown:
      "Se rivuoi il piano, questo link lo riattiva. La pagina di pagamento mostra il prezzo prima che tu paghi, e puoi usare un'altra carta.",
    noAction: 'Se non lo rivuoi, non devi fare nulla.',
    cta: (plan) => (plan ? `Riattiva ${plan}` : 'Riattiva il piano'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan ? `Il tuo piano ${plan} di MCPEmails termina ${il(endsOn)}` : `Il tuo piano MCPEmails termina ${il(endsOn)}`,
    title: (endsOn) => `Il tuo piano termina ${il(endsOn)}`,
    lead: (plan, endsOn) =>
      `${TuoPiano(plan)} termina ${il(endsOn)}, come avevi programmato. Fino ad allora tutto continua a funzionare come oggi.`,
    backToFree: 'Dopo, il tuo account torna al piano Free.',
    allowance: (actions) => `Il piano Free include ${actions} azioni email al mese.`,
    keepText: 'Per mantenere il piano, basta un clic nella tua pagina di fatturazione per annullare la fine programmata:',
    pauseText: 'Oppure mettilo in pausa per un massimo di 3 mesi. Dopo la pausa la fatturazione riprende da sola:',
    nothingToDo: 'Se vuoi che termini, non devi fare nulla.',
    endsOnLabel: 'Data di fine',
    keepCta: 'Mantieni il mio piano',
    pauseLabel: 'Meglio metterlo in pausa',
  },

  usage: {
    counted: (used, cap) => `${used} azioni email su ${cap}`,
    usedOf: (used, cap) => `${used} su ${cap}`,
    usedLabel: 'Usate',
    resetsOnLabel: 'Azzeramento',
    resumesOnLabel: 'Ripresa',
    automationLabel: 'Automazione',
    unnamedAutomation: 'Automazione senza nome',
    usedLine: (used, cap, resetsOn) => `Usate: ${used} su ${cap}. Il conteggio si azzera ${il(resetsOn)}.`,
    keeps: "L'elenco delle caselle, la dashboard e i tuoi dati non cambiano. Non viene eliminato nulla.",
    onUsagePage: 'Il conteggio e la data di azzeramento sono nella pagina Utilizzo:',
    openUsage: 'Apri Utilizzo',
    onAutomationsPage: 'La regola è nella pagina Automazioni:',
    openAutomations: 'Apri Automazioni',
    upgradeLine: (monthly) => `Personal rimuove il limite mensile per ${monthly} al mese.`,

    warning: {
      subject: (used, cap) => `${used} azioni email su ${cap} usate questo mese`,
      leadControl: (used, cap, resetsOn) =>
        `Questo mese nel tuo workspace Free sono state usate ${used} azioni email su ${cap}. Il conteggio si azzera ${il(resetsOn)}.`,
      whatStops: (cap) => `Che cosa si ferma a ${cap}`,
      stops: (cap, resetsOn) =>
        `A ${cap}, le azioni email vengono rifiutate fino all'azzeramento, e le automazioni vanno in pausa e riprendono automaticamente ${il(resetsOn)}.`,
      whatDoesNot: 'Che cosa non si ferma',
      currentCount: 'Il conteggio attuale è nella pagina Utilizzo:',
      ctaControl: 'Vedi il conteggio attuale',
      lead: (used, cap, resetsOn) =>
        `Questo mese nel tuo workspace Free sono state usate ${used} azioni email su ${cap}. A ${cap}, le azioni email vengono rifiutate finché il conteggio non si azzera ${il(resetsOn)}, e le automazioni restano in pausa fino ad allora.`,
      after: (cap, resetsOn) =>
        `Se non fai nulla, tutto continua a funzionare fino a ${cap}, e il conteggio si azzera ${il(resetsOn)}. Non viene eliminato nulla.`,
    },
    limit: {
      subject: (used, cap, resetsOn) => `${used} azioni email su ${cap} usate, in pausa fino ${al(resetsOn)}`,
      leadControl: (used, cap, resetsOn) =>
        `Questo mese nel tuo workspace Free sono state usate ${used} azioni email su ${cap}, quindi le azioni email vengono rifiutate finché il conteggio non si azzera ${il(resetsOn)}. Riprovare prima non serve.`,
      automationsControl: (resetsOn) => `Le automazioni sono in pausa e riprendono automaticamente ${il(resetsOn)}.`,
      ctaControl: 'Vedi la pagina Utilizzo',
      lead: (cap, resetsOn) =>
        `Tutte le ${cap} azioni email del tuo workspace Free sono state usate per questo mese, quindi le azioni email vengono rifiutate finché il conteggio non si azzera ${il(resetsOn)}. Riprovare prima non serve.`,
      after: (resetsOn) =>
        `Se aspetti, le azioni email e le automazioni in pausa riprendono da sole ${il(resetsOn)}. L'elenco delle caselle, la dashboard e i tuoi dati non cambiano, e non viene eliminato nulla.`,
    },
    automation: {
      subject: (rule, resetsOn) => `Automazione «${rule}» in pausa fino ${al(resetsOn)}`,
      title: (resetsOn) => `Automazione in pausa fino ${al(resetsOn)}`,
      lead: (rule, used, cap, resetsOn) =>
        `L'automazione «${rule}», come ogni altra automazione di questo workspace, è in pausa perché il workspace ha raggiunto il limite mensile (${used} azioni email su ${cap}). Riprendono automaticamente ${il(resetsOn)}.`,
      keepsControl:
        "Non è stato eliminato nulla. Le tue regole, le loro impostazioni e tutto ciò che hanno già fatto restano invariati, e il resto dell'account non cambia.",
      ctaControl: "Vedi l'automazione",
      after: (resetsOn) =>
        `Se aspetti, riprendono da sole ${il(resetsOn)}. Le tue regole, le loro impostazioni e tutto ciò che hanno già fatto restano invariati.`,
    },

    promote: {
      headingWarning: (cap) => `Evita la pausa a ${cap}`,
      heading: 'Riparti oggi stesso',
      pitchWarning: (monthly, cap) =>
        `Personal rimuove il limite mensile per ${monthly} al mese, così a ${cap} non si ferma nulla.`,
      pitch: (monthly) => `Personal rimuove il limite mensile per ${monthly} al mese.`,
      cta: (monthly) => `Passa a Personal, ${monthly} al mese`,
      bulletNoCap: 'Nessun limite mensile di azioni email',
      bulletInboxes: (inboxes) => `Fino a ${inboxes} caselle`,
      bulletCancel: 'Disdici quando vuoi dalla pagina di fatturazione',
      yearly: (price, saving) =>
        `Preferisci pagare una volta all'anno? ${price} all'anno${saving ? `, il ${saving}% in meno rispetto al mensile` : ''}.`,
      payYearly: 'Paga annualmente',
      unsubReason: 'Ricevi questa email perché il tuo workspace Free è vicino al limite mensile o lo ha raggiunto.',
      unsubLabel: "Annulla l'iscrizione a offerte e consigli",
      unsubAfter: 'Gli avvisi sul limite e sulla fatturazione continueranno ad arrivare, senza offerte.',
    },
    notice: {
      heading: 'Le tue opzioni',
      waitWarning: (cap, resetsOn) =>
        `Non fare nulla: tutto continua a funzionare fino a ${cap}, e il conteggio si azzera ${il(resetsOn)}.`,
      waitAutomations: (resetsOn) => `Aspettare: le automazioni riprendono da sole ${il(resetsOn)}.`,
      waitActions: (resetsOn) => `Aspettare: le azioni email riprendono da sole ${il(resetsOn)}.`,
      paid: (monthly) => `Oppure rimuovere subito il limite mensile con Personal, ${monthly} al mese:`,
      switchLabel: 'Passa a Personal',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1
        ? `La tua automazione «${rule}» si è disattivata`
        : `${count} delle tue automazioni si sono disattivate`,
    title: (count) =>
      count === 1 ? "Un'automazione si è disattivata" : `${count} automazioni si sono disattivate`,
    lead: (count, rule) =>
      count === 1
        ? `L'automazione «${rule}» si è fermata dopo cinque esecuzioni fallite di fila. Non sta elaborando la nuova posta.`
        : `${count} automazioni si sono fermate, ciascuna dopo cinque esecuzioni fallite di fila. Non stanno elaborando la nuova posta.`,
    more: (count) => (count === 1 ? "e un'altra" : `e altre ${count}`),
    whyHeading: 'Perché',
    causes: {
      connection: "La connessione della tua app di IA è terminata. Ricollega MCPEmails nell'app di IA.",
      key: "La chiave API utilizzata è stata revocata oppure non ha il permesso per l'azione o per la casella. Scegli una chiave che funzioni.",
      inbox: 'La casella utilizzata non è più disponibile.',
      search: 'Non è stato possibile cercare nella casella di posta. Controlla il collegamento della casella.',
      folder: 'La cartella di destinazione non è stata trovata nella casella di posta.',
      settings: 'Le impostazioni salvate non sono più valide. Modificale e salvale di nuovo.',
      unknown: "Il registro delle esecuzioni nella pagina Automazioni mostra cos'è successo.",
    },
    restart: (count) =>
      count === 1
        ? 'Resta disattivata finché non correggi la causa e la riattivi dalla pagina Automazioni. Non è stato eliminato nulla: la regola e le sue impostazioni restano invariate.'
        : 'Restano disattivate finché non correggi la causa e le riattivi dalla pagina Automazioni. Non è stato eliminato nulla: le regole e le loro impostazioni restano invariate.',
    cta: 'Apri Automazioni',
  },

  dunning1: {
    subject: 'Il tuo pagamento MCPEmails non è andato a buon fine',
    title: 'Il tuo pagamento non è andato a buon fine',
    lead: (plan, amount) =>
      amount
        ? `La tua banca ha rifiutato la carta registrata, quindi il rinnovo ${delTuoPiano(plan)}, di ${amount}, non è andato a buon fine.`
        : `La tua banca ha rifiutato la carta registrata, quindi il rinnovo ${delTuoPiano(plan)} non è andato a buon fine.`,
    running:
      "Il tuo piano è ancora attivo e il tuo agente non ha perso nulla. Manteniamo l'accesso a pagamento mentre riproviamo l'addebito, quindi non c'è fretta di farlo subito.",
    keepsFailingHeading: 'Se continua a non riuscire',
    keepsFailing: (windowDays) =>
      `Riproviamo l'addebito in automatico ${retryWindow(windowDays)}. Se non va mai a buon fine, l'abbonamento si chiude.`,
    fixHeading: 'Risolvi in circa un minuto',
    fix: 'Aggiorna la carta e il prossimo tentativo andrà a buon fine da solo. Non serve avvisarci.',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: 'La carta del tuo account MCPEmails viene ancora rifiutata',
    title: 'La carta viene ancora rifiutata',
    lead: (plan, amount) =>
      amount
        ? `Dopo tre giorni, il pagamento di ${amount} ${delTuoPiano(plan)} non è ancora andato a buon fine.`
        : `Dopo tre giorni, il rinnovo ${delTuoPiano(plan)} non è ancora andato a buon fine.`,
    stillRunning: (daysLeft) =>
      `Il tuo piano è ancora attivo. Non togliamo l'accesso mentre riproviamo l'addebito, e restano ${days(daysLeft)} di tentativi.`,
    fixLine: 'Per risolvere basta aggiornare la carta, e il prossimo tentativo andrà a buon fine in automatico:',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: 'Una settimana di pagamenti non riusciti sul tuo account MCPEmails',
    title: 'Una settimana di pagamenti non riusciti',
    lead: (plan, daysLeft) =>
      `È da una settimana che la carta ${delTuoPiano(plan)} viene rifiutata, e restano ${days(daysLeft)} di tentativi prima che l'abbonamento si chiuda.`,
    fixLine: 'Basta aggiornare la carta per chiudere la questione:',
  },

  closed: {
    subject: 'Ultimo avviso sul tuo pagamento MCPEmails',
    title: 'Ultimo avviso sul tuo pagamento',
    lead: (plan) =>
      `Questa è l'ultima email sulla carta rifiutata ${delTuoPiano(plan)}. I tentativi sono finiti, quindi l'abbonamento si chiude.`,
    restartLine: 'Se vuoi ancora il piano, questo link lo riattiva in circa un minuto:',
    price:
      'E se a non andare più bene era il prezzo, diccelo rispondendo a questa email. Siamo una realtà piccola: per noi è una conversazione, non un modulo da compilare.',
    cta: 'Riattiva il piano',
  },

  cardExpiry: {
    subjectSoon: 'La tua carta su MCPEmails scade la prossima settimana',
    subject: 'La carta del tuo account MCPEmails scade il mese prossimo',
    titleSoon: 'La tua carta scade la prossima settimana',
    title: 'La tua carta scade il mese prossimo',
    cardName: (brand, last4) => `${brand} che termina con ${last4}`,
    lead: (o) => {
      const card = o.card ? `La tua carta ${o.card}` : 'La carta del tuo account';
      const when = o.expiryMonth ? `scade alla fine di ${o.expiryMonth}` : 'sta per scadere';
      return `Non c'è alcun problema. ${card} ${when}, e ${tuoPiano(o.plan)} si rinnova su quella carta.`;
    },
    nudgeSoon:
      "Dopo quella data il rinnovo verrà rifiutato e dovremo scriverti per questo, e sarà un'email peggiore di questa.",
    nudge: 'Se la sostituisci ora, il rinnovo andrà a buon fine senza intoppi e non dovremo scriverti.',
    updateHere: 'Aggiornala qui:',
    cardLabel: 'Carta',
    expiresLabel: 'Scadenza',
    renewsAtLabel: 'Importo del rinnovo',
  },

  cancel: {
    subject: 'La tua disdetta di MCPEmails è confermata',
    title: 'La tua disdetta è confermata',
    lead: (plan, endsOn) =>
      `Hai disdetto ${tuoPiano(plan)}. ${
        endsOn
          ? `Resta attivo fino ${al(endsOn)}, un periodo che hai già pagato.`
          : 'Resta attivo fino alla fine del periodo che hai già pagato.'
      }`,
    parking:
      'Quando il piano termina, una casella resta attiva sul piano Free e le altre vengono sospese, non eliminate. Tornano se ti abboni di nuovo.',
    withdrawalMaybe:
      "Se il tuo primo addebito risale a meno di 14 giorni fa, puoi anche recedere dal contratto e ti rimborsiamo per intero quell'addebito",
    withdrawalInWindow:
      "Il tuo primo addebito risale a meno di 14 giorni fa, quindi puoi anche recedere dal contratto e ti rimborsiamo per intero quell'addebito",
    reasonLead: 'Se vuoi dirci perché, basta un clic:',
    reasonLeadReply: 'Se vuoi dirci perché, rispondi a questa email.',
    replyLine: 'Oppure rispondi semplicemente a questa email.',
    keep: (endsOn) =>
      endsOn
        ? `Se cambi idea prima ${del(endsOn)}, puoi mantenere il piano con un clic dalla tua pagina di fatturazione:`
        : 'Se cambi idea, puoi mantenere il piano con un clic dalla tua pagina di fatturazione:',
    offerPauseOrSmaller: (smallerPlan) =>
      `Se ti serve solo una pausa o un piano più piccolo: dalla tua pagina di fatturazione puoi mettere in pausa per un massimo di 3 mesi, oppure passare a ${smallerPlan}. Entrambe le opzioni sostituiscono questa disdetta.`,
    offerPause:
      'Se ti serve solo una pausa: dalla tua pagina di fatturazione puoi mettere in pausa per un massimo di 3 mesi. La pausa sostituisce questa disdetta.',
    reasons: {
      too_expensive: 'Troppo caro',
      not_using_enough: 'Non lo uso abbastanza',
      missing_feature: 'Manca una funzionalità',
      reliability: 'Problemi di collegamento o di affidabilità',
      switched_tool: 'Ho scelto un altro strumento',
      temporary_need: 'Mi serviva solo per un periodo',
      other: 'Altro',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn ? `Il tuo piano MCPEmails va in pausa ${dal(startsOn)}` : 'Il tuo piano MCPEmails è in pausa',
    title: 'Il tuo piano è in pausa',
    lead: (plan) => `Hai messo in pausa ${tuoPiano(plan)}. Ecco che cosa significa.`,
    replaced: 'Questa pausa sostituisce la disdetta che avevi programmato, quindi dopo la pausa il tuo abbonamento continua.',
    untilStart: (startsOn) =>
      startsOn
        ? `Fino ${al(startsOn)} non cambia nulla: mantieni il piano che hai già pagato.`
        : 'Fino alla fine del periodo che hai già pagato non cambia nulla.',
    whileHeading: 'Mentre il piano è in pausa',
    whileInbox:
      'Una casella resta attiva, quella che hai scelto. Le altre vengono sospese, non eliminate, e tornano quando riprende la fatturazione.',
    whileAllowance: (actions) =>
      `Hai il limite del piano Free di ${actions} azioni email al mese, contate dal giorno in cui inizia la pausa.`,
    whileScheduled: 'Gli invii che hai programmato prima della pausa partono comunque come previsto.',
    whileKeys: 'Le tue chiavi API, i collegamenti e le impostazioni restano esattamente come sono.',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `La fatturazione riprende automaticamente ${il(resumesOn)}, a ${amount}. Ti scriveremo 3 giorni prima.`
        : resumesOn
          ? `La fatturazione riprende automaticamente ${il(resumesOn)}. Ti scriveremo 3 giorni prima.`
          : 'La fatturazione riprende automaticamente alla fine della pausa. Ti scriveremo 3 giorni prima.',
    options: 'Puoi riprendere prima, prolungare la pausa o disdire in qualsiasi momento dalla tua pagina di fatturazione:',
    pauseStartsLabel: 'Inizio della pausa',
    thenBilledLabel: 'Importo dopo la pausa',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan ? `Il tuo piano ${plan} di MCPEmails si rinnova ${il(renewsOn)}` : `Il tuo piano MCPEmails si rinnova ${il(renewsOn)}`,
    title: 'Il tuo piano annuale si rinnova a breve',
    lead: (plan, renewsOn, amount) =>
      `${TuoPiano(plan)} viene fatturato una volta all'anno e si rinnova ${il(renewsOn)}. Quel giorno addebiteremo ${amount} sul metodo di pagamento registrato.`,
    nothing: 'Se vuoi mantenerlo, non devi fare nulla.',
    cancelText: (renewsOn) =>
      `Se preferisci non rinnovare, disdici prima ${del(renewsOn)} dalla tua pagina di fatturazione. Il piano resta attivo fino a quella data.`,
    monthlyText: (renewsOn) =>
      `Per pagare ogni mese, cambia prima ${del(renewsOn)}. Vedrai l'importo esatto prima che cambi qualcosa.`,
    planBilledYearly: (plan) => `${plan}, fatturazione annuale`,
    renewsOnLabel: 'Data di rinnovo',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn ? `Il tuo piano MCPEmails riprende ${il(resumesOn)}` : 'Il tuo piano MCPEmails riprende a breve',
    title: 'Il tuo piano riprende a breve',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `La tua pausa sta per finire. La fatturazione ${delTuoPiano(plan)} riprende ${il(resumesOn)}, a ${amount}.`
        : resumesOn
          ? `La tua pausa sta per finire. La fatturazione ${delTuoPiano(plan)} riprende ${il(resumesOn)}.`
          : `La tua pausa sta per finire, e la fatturazione ${delTuoPiano(plan)} riprende al termine.`,
    nothing: 'Se vuoi continuare, non devi fare nulla: il tuo piano e le caselle sospese tornano da soli.',
    options:
      'Se preferisci non riprendere ancora, puoi prolungare la pausa o disdire prima di quella data dalla tua pagina di fatturazione:',
  },

  winback14: {
    subject: 'La tua configurazione di MCPEmails è ancora qui',
    title: 'La tua configurazione è ancora qui',
    lead: (plan) => `Sono passate un paio di settimane da quando è terminato ${tuoPiano(plan)}.`,
    stillThere:
      "I collegamenti alle caselle, le chiavi API e le impostazioni sono ancora nell'account. Non è stato eliminato nulla, quindi per ripartire basta un clic, senza rifare la configurazione.",
    tellMe:
      'Se non faceva quello che ti serviva, preferisco davvero saperlo piuttosto che riaverti come cliente. Rispondi e dimmi che cosa mancava.',
    cta: 'Riparti da qui',
  },

  winback30: {
    subject: 'Ultima email da MCPEmails',
    title: 'Ultima email da MCPEmails',
    lead: "Questa è l'ultima. Dopo non ti scriverò più, a meno che non mi scriva prima tu o che sul tuo account succeda qualcosa che devi sapere.",
    stays:
      "Il tuo account e i collegamenti alle caselle restano dove sono, senza costi, sul piano Free. Non c'è una scadenza e non devi fare nulla.",
    back: 'Se un giorno rivorrai il piano a pagamento, è qui, e se vuoi dirmi che cosa non ha funzionato, puoi sempre rispondere a questa email.',
    cta: 'Vedi i piani',
  },

  pass: {
    subjectEnding: (endsOn) => `Il tuo pass Personal di MCPEmails scade ${il(endsOn)}`,
    subjectEnded: 'Il tuo pass Personal di MCPEmails è scaduto',
    titleEnding: (endsOn) => `Il tuo pass Personal scade ${il(endsOn)}`,
    titleEnded: 'Il tuo pass Personal è scaduto',
    leadEnding: (endsOn, free) =>
      `Il tuo pass Personal scade ${il(endsOn)}. Dopo, questo workspace torna al piano Free: ${freeAfterPass(free)}. Caselle, bozze e impostazioni restano.`,
    leadEnded: (endsOn, free) =>
      `Il tuo pass Personal è scaduto ${il(endsOn)}, e il workspace è sul piano Free: ${freeAfterPass(free)}. Caselle, bozze e impostazioni restano.`,
    askEnding: 'Per mantenere Personal, scegli una di queste opzioni. Se non ne scegli nessuna, non succede nulla.',
    askEnded: "Per tornare a Personal, scegli una di queste opzioni. Questa è l'unica email sull'argomento.",
    optionMonthly: (price, firstChargeOn) =>
      `Abbonamento mensile, ${price} al mese${firstChargeOn ? `, primo addebito ${il(firstChargeOn)}` : ''}`,
    optionYearly: (price, firstChargeOn) =>
      `Annuale, ${price} all'anno${firstChargeOn ? `, primo addebito ${il(firstChargeOn)}` : ''}`,
    optionAgain: (price) => `Altri 3 mesi, ${price}, un solo pagamento`,
  },
};
