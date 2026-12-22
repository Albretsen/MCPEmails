/**
 * Norwegian Bokmål copy for the billing lifecycle emails. Du, as the site.
 * Vocabulary follows messages/nb: abonnement (the paid plan, as on the billing
 * page), innboks, fakturering, arbeidsområde, e-posthandlinger, kvote
 * (allowance), parkert (parked). The Free plan is "Gratis", as on the pricing
 * page.
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';

/** "Personal-abonnementet ditt" / "abonnementet ditt". */
const abb = (plan: string | null): string => (plan ? `${plan}-abonnementet ditt` : 'abonnementet ditt');
const Abb = (plan: string | null): string => (plan ? `${plan}-abonnementet ditt` : 'Abonnementet ditt');

const days = (n: number): string => (n <= 1 ? 'omtrent én dag' : n === 7 ? 'omtrent en uke' : `omtrent ${n} dager`);

const retryWindow = (n: number): string => {
  if (n >= 28 && n <= 31) return 'i løpet av den neste måneden';
  if (n === 21) return 'i løpet av de neste tre ukene';
  if (n === 14) return 'i løpet av de neste to ukene';
  if (n === 7) return 'i løpet av den neste uken';
  return `i løpet av de neste ${n} dagene`;
};

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `${free.actions} e-posthandlinger i måneden og ${free.inboxes === 1 ? 'én innboks' : `${free.inboxes} innbokser`} for nye tilkoblinger`;

const STOP_QUIETLY =
  'Og hvis du egentlig ville slutte, trenger du verken å gjøre noe eller svare på denne e-posten. La det være, så avsluttes abonnementet av seg selv.';
const STOP_PAYING =
  'Hvis du heller vil slutte å betale for dette, er det et helt greit svar, og da kan du se bort fra denne e-posten. Abonnementet avsluttes av seg selv.';
const ONE_APPROVAL = 'Én godkjenning hos banken løser dette:';

export const nb: BillingCopy = {
  lang: 'nb',

  support: {
    footer: (address) =>
      `Ser noe feil ut, eller passer det dårlig akkurat nå? Svar på denne e-posten eller skriv til ${address}. Vi svarer innen én virkedag.`,
    cancelFooter: 'Svar går rett til et menneske, ikke til en sakskø. Skrevet av Asgeir, som lager MCPEmails.',
  },

  unsubscribe: {
    reason: 'Du får denne e-posten fordi du har hatt et MCPEmails-abonnement.',
    label: 'Meld deg av her',
    after: 'så hører du ikke fra oss igjen. Varsler om fakturering og konto påvirkes ikke.',
    separate: 'Varsler om fakturering og konto er adskilt og påvirkes ikke.',
  },

  common: {
    colon: ': ',
    fullStop: '.',
    nothingDeleted:
      'Ingenting slettes uansett. Innbokstilkoblingene, API-nøklene og innstillingene dine blir liggende akkurat der de er, og det tar ett klikk å koble til igjen hvis du kommer tilbake.',
    stillRunningToday: 'Abonnementet ditt er fortsatt aktivt i dag. Ingenting er tatt fra deg ennå.',
    nothingStopped: 'Alt fungerer fortsatt',
    whenItCloses: 'Når abonnementet avsluttes',
    updateCard: 'Oppdater kortet',
    confirmPayment: 'Bekreft betalingen',
    openBilling: 'Åpne fakturering',
    cancelWithoutSignIn: 'Du kan også si opp uten å logge inn:',
    plan: 'Abonnement',
    amount: 'Beløp',
    billingResumes: 'Faktureringen starter igjen',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `Kontoen din går tilbake til Gratis. De tilkoblede innboksene dine blir værende (du beholder de gamle vilkårene permanent), og hastighetsgrensen går ned fra ${paidRpm} til ${freeRpm} forespørsler i minuttet.`,
    standard: (o) => {
      const kept =
        o.freeInboxes === 1
          ? 'agenten din beholder 1 tilkoblet innboks'
          : `agenten din beholder ${o.freeInboxes} tilkoblede innbokser`;
      const instead = o.paidInboxes === null ? 'i stedet for så mange du vil' : `i stedet for ${o.paidInboxes}`;
      const rate = o.rate
        ? `, og hastighetsgrensen går ned fra ${o.rate.paid} til ${o.rate.free} forespørsler i minuttet`
        : '';
      return `Kontoen din går tilbake til Gratis: ${kept} ${instead}${rate}.`;
    },
  },

  decline: {
    why: 'Hvorfor',
    bankSaid: (reason) => `Banken din oppga: ${reason}.`,
    bankStillSays: (reason) => `Banken din oppgir fortsatt: ${reason}.`,
    codes: {
      insufficient_funds: {
        reason: 'det var ikke nok penger på kontoen',
        fix: 'Som regel holder det å fylle på kontoen, så går neste forsøk gjennom av seg selv. Hvis du heller vil bruke et annet kort, kan du bytte her.',
      },
      expired_card: {
        reason: 'kortet er utløpt',
        fix: 'Kortet må byttes ut med det gjeldende. Det tar omtrent ett minutt.',
      },
      incorrect_cvc: {
        reason: 'sikkerhetskoden stemte ikke',
        fix: 'Legg inn kortet på nytt med CVC-koden på baksiden, så er det løst.',
      },
      incorrect_number: {
        reason: 'kortnummeret ble ikke gjenkjent',
        fix: 'Legg inn kortnummeret på nytt, så er det løst.',
      },
      invalid_expiry: {
        reason: 'utløpsdatoen på kortet stemte ikke',
        fix: 'Legg inn kortet på nytt med riktig utløpsdato, så er det løst.',
      },
      authentication_required: {
        reason: 'du må bekrefte denne betalingen selv',
        fix: 'Banken din trenger at du godkjenner trekket, vanligvis i appen deres eller på SMS. Start betalingen på nytt fra lenken under, så får du den forespørselen.',
      },
      card_not_supported: {
        reason: 'dette kortet kan ikke brukes til et løpende abonnement',
        fix: 'Et annet kort, eller et kort fra en annen utsteder, vil fungere. Noen forhåndsbetalte og virtuelle kort avviser abonnementer helt.',
      },
      currency_usd: {
        reason: 'kortet kan ikke belastes i amerikanske dollar',
        fix: 'Et kort som godtar USD, vil fungere. De fleste gjør det, men enkelte regionale kort gjør det ikke.',
      },
      currency_eur: {
        reason: 'kortet kan ikke belastes i euro',
        fix: 'Et kort som godtar EUR, vil fungere. De fleste gjør det, men enkelte regionale kort gjør det ikke.',
      },
      spending_limit: {
        reason: 'kortet har nådd en beløpsgrense',
        fix: 'Grensen nullstilles som regel av seg selv, og da går neste forsøk gjennom. Et annet kort fungerer med en gang.',
      },
      no_reason: {
        reason: 'betalingen ble avvist uten begrunnelse',
        fix: 'Her lønner det seg å ringe banken, for vi ser ikke mer enn du gjør. Et annet kort vil også fungere.',
      },
      try_again: {
        reason: 'betalingen må prøves igjen om litt',
        fix: 'Dette løser seg ofte av seg selv ved neste forsøk, så det kan hende du ikke trenger å gjøre noe.',
      },
      unusable_card: {
        reason: 'dette kortet kan ikke lenger belastes',
        fix: 'Et annet kort vil fungere.',
      },
    },
  },

  confirm: {
    d1: {
      subject: 'Bekreft MCPEmails-betalingen din hos banken',
      title: 'Bekreft betalingen hos banken din',
      lead: (plan, amount) =>
        amount
          ? `Banken din ber deg godkjenne fornyelsen av ${abb(plan)} på ${amount} før den går gjennom. Det er ingenting galt med kortet.`
          : `Banken din ber deg godkjenne fornyelsen av ${abb(plan)} før den går gjennom. Det er ingenting galt med kortet.`,
      running:
        'Abonnementet ditt er fortsatt aktivt, og agenten din har ikke mistet noe. Vi holder den betalte tilgangen åpen mens betalingen venter på deg, så det haster ikke den neste timen.',
      whyHeading: 'Hvorfor du må gjøre det selv',
      why: 'Automatiske forsøk kan ikke bekrefte en betaling for deg, så denne trenger ett trykk fra deg. Banken spør vanligvis i appen sin eller på SMS. Hvis den aldri blir bekreftet, avsluttes abonnementet.',
      howHeading: 'Bekreft på omtrent ett minutt',
      how: 'Åpne betalingen og godkjenn den når banken spør. Du trenger ikke å si fra til oss.',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: 'MCPEmails-betalingen din må fortsatt godkjennes av banken',
      title: 'Betalingen må fortsatt godkjennes av deg',
      lead: (plan, amount) =>
        amount
          ? `Tre dager senere venter betalingen på ${amount} for ${abb(plan)} fortsatt på at du godkjenner den hos banken.`
          : `Tre dager senere venter fornyelsen av ${abb(plan)} fortsatt på at du godkjenner den hos banken.`,
      running:
        'Abonnementet ditt er fortsatt aktivt. Vi stenger ikke tilgangen mens en betaling venter, men de automatiske forsøkene kan ikke godkjenne den for deg.',
      fixLine: 'Å godkjenne den hos banken er alt som skal til:',
      stop: STOP_PAYING,
    },
    d7: {
      subject: 'MCPEmails-betalingen din venter fortsatt på godkjenning',
      title: 'Betalingen venter fortsatt på deg',
      lead: (plan) =>
        `Det er en uke siden banken ba deg godkjenne fornyelsen av ${abb(plan)}. De automatiske forsøkene kan ikke godkjenne den for deg, og hvis den forblir ubekreftet, avsluttes abonnementet.`,
      fixLine: ONE_APPROVAL,
    },
  },

  finalNotice: {
    subject: 'Siste påminnelse om MCPEmails-betalingen din',
    subjectConfirm: 'Siste påminnelse: MCPEmails-betalingen din må fortsatt godkjennes',
    title: 'Siste påminnelse om betalingen din',
    lead: (plan, daysLeft) =>
      `Dette er den siste påminnelsen om det avviste kortet for ${abb(plan)}. Forsøkene tar slutt om ${days(daysLeft)}, og hvis ingen av dem går gjennom, avsluttes abonnementet.`,
    leadConfirm: (plan, daysLeft) =>
      `Dette er den siste påminnelsen om fornyelsen av ${abb(plan)}, som fortsatt venter på godkjenning hos banken. Hvis den ikke godkjennes, avsluttes abonnementet om ${days(daysLeft)}.`,
    fix: 'Ett oppdatert kort løser dette, og neste forsøk går gjennom av seg selv:',
    fixConfirm: ONE_APPROVAL,
    stop: 'Hvis du egentlig ville slutte, trenger du ikke å gjøre noe. La det være, så avsluttes abonnementet av seg selv.',
  },

  restart: {
    subject: (plan) =>
      plan ? `MCPEmails-abonnementet ditt på ${plan} er avsluttet` : 'MCPEmails-abonnementet ditt er avsluttet',
    title: 'Abonnementet ditt er avsluttet',
    lead: (plan) =>
      `${plan ? `${plan}-abonnementet ditt` : 'MCPEmails-abonnementet ditt'} er avsluttet fordi kortbetalingen ikke gikk gjennom, selv etter de automatiske forsøkene.`,
    free: 'Kontoen din er nå på Gratis. Du kan fortsette å bruke den der.',
    priceKept: (amount, interval) =>
      `Hvis du vil ha abonnementet tilbake, starter denne lenken det på nytt til prisen du hadde, ${amount} i ${interval === 'year' ? 'året' : 'måneden'}. Det tar omtrent ett minutt, og du kan bruke et annet kort.`,
    priceKeptNoAmount:
      'Hvis du vil ha abonnementet tilbake, starter denne lenken det på nytt til prisen du hadde. Det tar omtrent ett minutt, og du kan bruke et annet kort.',
    priceShown:
      'Hvis du vil ha abonnementet tilbake, starter denne lenken det på nytt. Betalingssiden viser prisen før du betaler, og du kan bruke et annet kort.',
    noAction: 'Hvis du ikke vil ha det tilbake, trenger du ikke å gjøre noe.',
    cta: (plan) => (plan ? `Start ${plan} på nytt` : 'Start abonnementet på nytt'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan
        ? `MCPEmails-abonnementet ditt på ${plan} avsluttes ${endsOn}`
        : `MCPEmails-abonnementet ditt avsluttes ${endsOn}`,
    title: (endsOn) => `Abonnementet ditt avsluttes ${endsOn}`,
    lead: (plan, endsOn) =>
      `${Abb(plan)} avsluttes ${endsOn}, slik du har planlagt. Fram til da fungerer alt som i dag.`,
    backToFree: 'Etter det går kontoen din tilbake til Gratis.',
    allowance: (actions) => `Gratis inkluderer ${actions} e-posthandlinger i måneden.`,
    keepText: 'Hvis du vil beholde abonnementet, fjerner ett klikk på faktureringssiden den planlagte avslutningen:',
    pauseText:
      'Eller sett det på pause i opptil 3 måneder i stedet. Etter pausen starter faktureringen igjen av seg selv:',
    nothingToDo: 'Hvis du vil at det skal avsluttes, trenger du ikke å gjøre noe.',
    endsOnLabel: 'Avsluttes',
    keepCta: 'Behold abonnementet',
    pauseLabel: 'Sett på pause i stedet',
  },

  usage: {
    counted: (used, cap) => `${used} av ${cap} e-posthandlinger`,
    usedOf: (used, cap) => `${used} av ${cap}`,
    usedLabel: 'Brukt',
    resetsOnLabel: 'Nullstilles',
    resumesOnLabel: 'Fortsetter',
    automationLabel: 'Automatisering',
    unnamedAutomation: 'Automatisering uten navn',
    usedLine: (used, cap, resetsOn) => `Brukt: ${used} av ${cap}. Nullstilles ${resetsOn}.`,
    keeps: 'Innbokslisten, dashbordet og dataene dine påvirkes ikke. Ingenting slettes.',
    onUsagePage: 'Tellingen og datoen for nullstilling står på Forbruk-siden:',
    openUsage: 'Åpne Forbruk',
    onAutomationsPage: 'Regelen står på siden Automatiseringer:',
    openAutomations: 'Åpne Automatiseringer',
    upgradeLine: (monthly) => `Personal fjerner den månedlige grensen for ${monthly} i måneden.`,

    warning: {
      subject: (used, cap) => `${used} av ${cap} e-posthandlinger brukt denne måneden`,
      leadControl: (used, cap, resetsOn) =>
        `${used} av ${cap} e-posthandlinger er brukt i Gratis-arbeidsområdet ditt denne måneden. Tellingen nullstilles ${resetsOn}.`,
      whatStops: (cap) => `Hva som stopper ved ${cap}`,
      stops: (cap, resetsOn) =>
        `Ved ${cap} avvises e-posthandlinger fram til nullstillingen, og automatiseringer settes på pause og fortsetter automatisk ${resetsOn}.`,
      whatDoesNot: 'Hva som ikke stopper',
      currentCount: 'Den gjeldende tellingen står på Forbruk-siden:',
      ctaControl: 'Se gjeldende telling',
      lead: (used, cap, resetsOn) =>
        `${used} av ${cap} e-posthandlinger er brukt i Gratis-arbeidsområdet ditt denne måneden. Ved ${cap} avvises e-posthandlinger til tellingen nullstilles ${resetsOn}, og automatiseringer står på pause til da.`,
      after: (cap, resetsOn) =>
        `Hvis du ikke gjør noe, fungerer alt som før fram til ${cap}, og tellingen nullstilles ${resetsOn}. Ingenting slettes.`,
    },
    limit: {
      subject: (used, cap, resetsOn) => `${used} av ${cap} e-posthandlinger brukt, på pause til ${resetsOn}`,
      leadControl: (used, cap, resetsOn) =>
        `${used} av ${cap} e-posthandlinger er brukt i Gratis-arbeidsområdet ditt denne måneden, så e-posthandlinger avvises til tellingen nullstilles ${resetsOn}. Det hjelper ikke å prøve på nytt før det.`,
      automationsControl: (resetsOn) => `Automatiseringer står på pause og fortsetter automatisk ${resetsOn}.`,
      ctaControl: 'Se Forbruk-siden',
      lead: (cap, resetsOn) =>
        `Alle de ${cap} e-posthandlingene i Gratis-arbeidsområdet ditt er brukt for denne måneden, så e-posthandlinger avvises til tellingen nullstilles ${resetsOn}. Det hjelper ikke å prøve på nytt før det.`,
      after: (resetsOn) =>
        `Hvis du venter, fortsetter e-posthandlinger og automatiseringer på pause av seg selv ${resetsOn}. Innbokslisten, dashbordet og dataene dine påvirkes ikke, og ingenting slettes.`,
    },
    automation: {
      subject: (rule, resetsOn) => `Automatiseringen «${rule}» er satt på pause til ${resetsOn}`,
      title: (resetsOn) => `Automatisering på pause til ${resetsOn}`,
      lead: (rule, used, cap, resetsOn) =>
        `Automatiseringen «${rule}», og alle andre automatiseringer i dette arbeidsområdet, er satt på pause fordi arbeidsområdet har nådd den månedlige kvoten (${used} av ${cap} e-posthandlinger). De fortsetter automatisk ${resetsOn}.`,
      keepsControl:
        'Ingenting er slettet. Reglene dine, innstillingene deres og alt de allerede har gjort, er uendret, og ingen andre deler av kontoen påvirkes.',
      ctaControl: 'Se automatiseringen',
      after: (resetsOn) =>
        `Hvis du venter, fortsetter de av seg selv ${resetsOn}. Reglene dine, innstillingene deres og alt de allerede har gjort, er uendret.`,
    },

    promote: {
      headingWarning: (cap) => `Unngå pausen ved ${cap}`,
      heading: 'Fortsett i dag',
      pitchWarning: (monthly, cap) =>
        `Personal fjerner den månedlige grensen for ${monthly} i måneden, så ingenting settes på pause ved ${cap}.`,
      pitch: (monthly) => `Personal fjerner den månedlige grensen for ${monthly} i måneden.`,
      cta: (monthly) => `Oppgrader til Personal, ${monthly} i måneden`,
      bulletNoCap: 'Ingen månedlig grense for e-posthandlinger',
      bulletInboxes: (inboxes) => `Opptil ${inboxes} innbokser`,
      bulletCancel: 'Si opp når som helst fra faktureringssiden',
      yearly: (price, saving) =>
        `Vil du heller betale årlig? ${price} i året${saving ? `, ${saving} % mindre enn månedlig` : ''}.`,
      payYearly: 'Betal årlig',
      unsubReason:
        'Du får denne e-posten fordi Gratis-arbeidsområdet ditt nærmer seg eller har nådd den månedlige kvoten.',
      unsubLabel: 'Meld deg av tilbud og tips',
      unsubAfter: 'Varsler om kvote og fakturering kommer fortsatt, uten tilbud.',
    },
    notice: {
      heading: 'Valgene dine',
      waitWarning: (cap, resetsOn) =>
        `Ikke gjøre noe: alt fungerer som før fram til ${cap}, og tellingen nullstilles ${resetsOn}.`,
      waitAutomations: (resetsOn) => `Vente: automatiseringer fortsetter av seg selv ${resetsOn}.`,
      waitActions: (resetsOn) => `Vente: e-posthandlinger fortsetter av seg selv ${resetsOn}.`,
      paid: (monthly) => `Eller fjerne den månedlige grensen nå med Personal, ${monthly} i måneden:`,
      switchLabel: 'Bytt til Personal',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1
        ? `Automatiseringen «${rule}» har slått seg av`
        : `${count} av automatiseringene dine har slått seg av`,
    title: (count) =>
      count === 1 ? 'En automatisering har slått seg av' : `${count} automatiseringer har slått seg av`,
    lead: (count, rule) =>
      count === 1
        ? `Automatiseringen «${rule}» stoppet etter fem mislykkede kjøringer på rad. Den behandler ikke ny e-post.`
        : `${count} automatiseringer stoppet, hver etter fem mislykkede kjøringer på rad. De behandler ikke ny e-post.`,
    more: (count) => `og ${count} til`,
    whyHeading: 'Hvorfor',
    causes: {
      connection: 'Tilkoblingen fra AI-appen din er avsluttet. Koble til MCPEmails på nytt i AI-appen.',
      key: 'API-nøkkelen som ble brukt, er trukket tilbake, eller den mangler tillatelse til handlingen eller innboksen. Velg en nøkkel som fungerer.',
      inbox: 'Innboksen det gjelder, er ikke lenger tilgjengelig.',
      search: 'Kunne ikke søke i postkassen. Sjekk tilkoblingen til innboksen.',
      folder: 'Målmappen ble ikke funnet i postkassen.',
      settings: 'De lagrede innstillingene er ikke lenger gyldige. Rediger og lagre på nytt.',
      unknown: 'Kjøreloggen på siden Automatiseringer viser hva som skjedde.',
    },
    restart: (count) =>
      count === 1
        ? 'Den er av til du har rettet årsaken og slått den på igjen fra siden Automatiseringer. Ingenting er slettet: regelen og innstillingene er uendret.'
        : 'De er av til du har rettet årsaken og slått dem på igjen fra siden Automatiseringer. Ingenting er slettet: reglene og innstillingene er uendret.',
    cta: 'Åpne Automatiseringer',
  },

  dunning1: {
    subject: 'MCPEmails-betalingen din gikk ikke gjennom',
    title: 'Betalingen din gikk ikke gjennom',
    lead: (plan, amount) =>
      amount
        ? `Banken din avviste kortet vi har registrert, så fornyelsen av ${abb(plan)} på ${amount} gikk ikke gjennom.`
        : `Banken din avviste kortet vi har registrert, så fornyelsen av ${abb(plan)} gikk ikke gjennom.`,
    running:
      'Abonnementet ditt er fortsatt aktivt, og agenten din har ikke mistet noe. Vi holder den betalte tilgangen åpen mens vi prøver kortet på nytt, så det haster ikke den neste timen.',
    keepsFailingHeading: 'Hvis det fortsetter å feile',
    keepsFailing: (windowDays) =>
      `Kortet prøves automatisk på nytt ${retryWindow(windowDays)}. Hvis betalingen aldri går gjennom, avsluttes abonnementet.`,
    fixHeading: 'Løs det på omtrent ett minutt',
    fix: 'Oppdater kortet, så går neste forsøk gjennom av seg selv. Du trenger ikke å si fra til oss.',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: 'Kortet på MCPEmails-kontoen din blir fortsatt avvist',
    title: 'Kortet blir fortsatt avvist',
    lead: (plan, amount) =>
      amount
        ? `Tre dager senere har betalingen på ${amount} for ${abb(plan)} fortsatt ikke gått gjennom.`
        : `Tre dager senere har fornyelsen av ${abb(plan)} fortsatt ikke gått gjennom.`,
    stillRunning: (daysLeft) =>
      `Abonnementet ditt er fortsatt aktivt. Vi stenger ikke tilgangen mens vi prøver kortet på nytt, og det er ${days(daysLeft)} igjen med forsøk.`,
    fixLine: 'Å oppdatere kortet er alt som skal til, og neste forsøk går gjennom automatisk:',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: 'En uke med mislykkede betalinger på MCPEmails-kontoen din',
    title: 'En uke med mislykkede betalinger',
    lead: (plan, daysLeft) =>
      `Kortet for ${abb(plan)} har blitt avvist i en uke, og det er ${days(daysLeft)} igjen med forsøk før abonnementet avsluttes.`,
    fixLine: 'Ett oppdatert kort løser dette:',
  },

  closed: {
    subject: 'Siste melding om MCPEmails-betalingen din',
    title: 'Siste melding om betalingen din',
    lead: (plan) =>
      `Dette er den siste e-posten om det avviste kortet for ${abb(plan)}. Forsøkene er over, så abonnementet avsluttes.`,
    restartLine: 'Hvis du fortsatt vil ha abonnementet, starter denne lenken det på nytt på omtrent ett minutt:',
    price:
      'Og hvis det var prisen som ikke lenger passet, så si det i et svar. Så små som vi er, blir det en samtale og ikke et skjema.',
    cta: 'Start abonnementet på nytt',
  },

  cardExpiry: {
    subjectSoon: 'Kortet ditt hos MCPEmails utløper neste uke',
    subject: 'Kortet på MCPEmails-kontoen din utløper neste måned',
    titleSoon: 'Kortet ditt utløper neste uke',
    title: 'Kortet ditt utløper neste måned',
    cardName: (brand, last4) => `${brand} som slutter på ${last4}`,
    lead: (o) => {
      const card = o.card ? `Kortet ditt (${o.card})` : 'Kortet på kontoen din';
      const when = o.expiryMonth ? `utløper i slutten av ${o.expiryMonth}` : 'utløper snart';
      return `Ingenting er galt. ${card} ${when}, og ${abb(o.plan)} fornyes på det.`;
    },
    nudgeSoon:
      'Etter det blir fornyelsen avvist, og da må vi sende deg en e-post om det. Den e-posten er verre enn denne.',
    nudge: 'Bytter du det nå, går fornyelsen bare gjennom, og du hører aldri noe fra oss om det.',
    updateHere: 'Oppdater det her:',
    cardLabel: 'Kort',
    expiresLabel: 'Utløper',
    renewsAtLabel: 'Fornyes for',
  },

  cancel: {
    subject: 'Oppsigelsen din av MCPEmails er bekreftet',
    title: 'Oppsigelsen din er bekreftet',
    lead: (plan, endsOn) =>
      `Du har sagt opp ${abb(plan)}. ${
        endsOn
          ? `Det er aktivt til ${endsOn}, en periode du allerede har betalt for.`
          : 'Det er aktivt ut perioden du allerede har betalt for.'
      }`,
    parking:
      'Når abonnementet avsluttes, forblir én innboks aktiv på Gratis, og de andre blir parkert, ikke slettet. De kommer tilbake hvis du abonnerer igjen.',
    withdrawalMaybe:
      'Hvis det første trekket var for mindre enn 14 dager siden, kan du også gå fra avtalen, og da refunderer vi hele det trekket',
    withdrawalInWindow:
      'Det første trekket var for mindre enn 14 dager siden, så du kan også gå fra avtalen, og da refunderer vi hele det trekket',
    reasonLead: 'Hvis du vil fortelle oss hvorfor, holder det med ett trykk:',
    reasonLeadReply: 'Hvis du vil fortelle oss hvorfor, kan du bare svare på denne e-posten.',
    replyLine: 'Eller bare svar på denne e-posten.',
    keep: (endsOn) =>
      endsOn
        ? `Hvis du ombestemmer deg før ${endsOn}, kan du beholde abonnementet med ett klikk fra faktureringssiden:`
        : 'Hvis du ombestemmer deg, kan du beholde abonnementet med ett klikk fra faktureringssiden:',
    offerPauseOrSmaller: (smallerPlan) =>
      `Hvis du bare trenger en pause eller et mindre abonnement: du kan sette abonnementet på pause i opptil 3 måneder, eller bytte til ${smallerPlan}, fra faktureringssiden. Begge deler erstatter denne oppsigelsen.`,
    offerPause:
      'Hvis du bare trenger en pause: du kan sette abonnementet på pause i opptil 3 måneder fra faktureringssiden. Det erstatter denne oppsigelsen.',
    reasons: {
      too_expensive: 'For dyrt',
      not_using_enough: 'Bruker det for lite',
      missing_feature: 'Mangler en funksjon',
      reliability: 'Problemer med tilkobling eller stabilitet',
      switched_tool: 'Byttet til et annet verktøy',
      temporary_need: 'Trengte det bare en periode',
      other: 'Annet',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn
        ? `MCPEmails-abonnementet ditt er satt på pause fra ${startsOn}`
        : 'MCPEmails-abonnementet ditt er satt på pause',
    title: 'Abonnementet ditt er satt på pause',
    lead: (plan) => `Du har satt ${abb(plan)} på pause. Her er hva det betyr.`,
    replaced: 'Denne pausen erstatter oppsigelsen du hadde planlagt, så abonnementet fortsetter etter pausen.',
    untilStart: (startsOn) =>
      startsOn
        ? `Fram til ${startsOn} endres ingenting: du beholder abonnementet du allerede har betalt for.`
        : 'Ut perioden du allerede har betalt for, endres ingenting.',
    whileHeading: 'Mens abonnementet er på pause',
    whileInbox:
      'Én innboks forblir aktiv, den du valgte. Eventuelle andre blir parkert, ikke slettet, og kommer tilbake når faktureringen starter igjen.',
    whileAllowance: (actions) =>
      `Du har Gratis-kvoten på ${actions} e-posthandlinger i måneden, regnet fra dagen pausen starter.`,
    whileScheduled: 'Planlagte sendinger du la inn før pausen, går ut som planlagt.',
    whileKeys: 'API-nøklene, tilkoblingene og innstillingene dine blir akkurat som de er.',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `Faktureringen starter igjen automatisk ${resumesOn}, og beløpet er ${amount}. Vi sender deg en e-post 3 dager før.`
        : resumesOn
          ? `Faktureringen starter igjen automatisk ${resumesOn}. Vi sender deg en e-post 3 dager før.`
          : 'Faktureringen starter igjen automatisk når pausen er over. Vi sender deg en e-post 3 dager før.',
    options: 'Du kan fortsette tidligere, forlenge pausen eller si opp når som helst fra faktureringssiden:',
    pauseStartsLabel: 'Pausen starter',
    thenBilledLabel: 'Deretter faktureres',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan
        ? `MCPEmails-abonnementet ditt på ${plan} fornyes ${renewsOn}`
        : `MCPEmails-abonnementet ditt fornyes ${renewsOn}`,
    title: 'Årsabonnementet ditt fornyes snart',
    lead: (plan, renewsOn, amount) =>
      `${Abb(plan)} faktureres én gang i året og fornyes ${renewsOn}. Den dagen trekker vi ${amount} fra den registrerte betalingsmetoden.`,
    nothing: 'Du trenger ikke å gjøre noe hvis du vil beholde det.',
    cancelText: (renewsOn) =>
      `Hvis du ikke vil fornye, kan du si opp før ${renewsOn} fra faktureringssiden. Abonnementet er aktivt fram til den datoen.`,
    monthlyText: (renewsOn) =>
      `Hvis du heller vil betale månedlig, bytter du før ${renewsOn}. Du ser det nøyaktige beløpet før noe endres.`,
    planBilledYearly: (plan) => `${plan}, faktureres årlig`,
    renewsOnLabel: 'Fornyes',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn
        ? `MCPEmails-abonnementet ditt fortsetter ${resumesOn}`
        : 'MCPEmails-abonnementet ditt fortsetter snart',
    title: 'Abonnementet ditt fortsetter snart',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `Pausen din er snart over. Faktureringen for ${abb(plan)} starter igjen ${resumesOn}, og beløpet er ${amount}.`
        : resumesOn
          ? `Pausen din er snart over. Faktureringen for ${abb(plan)} starter igjen ${resumesOn}.`
          : `Pausen din er snart over, og faktureringen for ${abb(plan)} starter igjen når den er slutt.`,
    nothing:
      'Du trenger ikke å gjøre noe hvis du vil fortsette: abonnementet og eventuelle parkerte innbokser kommer tilbake av seg selv.',
    options:
      'Hvis du ikke vil fortsette ennå, kan du forlenge pausen eller si opp før den datoen fra faktureringssiden:',
  },

  winback14: {
    subject: 'MCPEmails-oppsettet ditt er her fortsatt',
    title: 'Oppsettet ditt er her fortsatt',
    lead: (plan) => `Det er et par uker siden ${abb(plan)} ble avsluttet.`,
    stillThere:
      'Innbokstilkoblingene, API-nøklene og innstillingene dine ligger fortsatt på kontoen. Ingenting ble slettet, så det tar ett klikk å fortsette, ikke et nytt oppsett.',
    tellMe:
      'Hvis det ikke gjorde det du trengte, vil jeg oppriktig talt heller høre det enn å få deg tilbake. Svar og fortell meg hva som manglet.',
    cta: 'Fortsett der du slapp',
  },

  winback30: {
    subject: 'Siste e-post fra MCPEmails',
    title: 'Siste e-post fra MCPEmails',
    lead: 'Dette er den siste. Etter dette hører du ikke fra meg igjen med mindre du skriver først, eller det skjer noe på kontoen din som du må vite om.',
    stays:
      'Kontoen din og innbokstilkoblingene dine blir der de er, uten kostnad, på Gratis-planen. Det utløper ikke, og du trenger ikke å gjøre noe.',
    back: 'Hvis du en gang vil ha det betalte abonnementet tilbake, finner du det her, og hvis du vil fortelle meg hva som gikk galt, kan du fortsatt bare svare.',
    cta: 'Se planene',
  },

  pass: {
    subjectEnding: (endsOn) => `Personal-passet ditt hos MCPEmails slutter ${endsOn}`,
    subjectEnded: 'Personal-passet ditt hos MCPEmails er slutt',
    titleEnding: (endsOn) => `Personal-passet ditt slutter ${endsOn}`,
    titleEnded: 'Personal-passet ditt er slutt',
    leadEnding: (endsOn, free) =>
      `Personal-passet ditt slutter ${endsOn}. Etter det går dette arbeidsområdet tilbake til Gratis: ${freeAfterPass(free)}. Innboksene, utkastene og innstillingene dine blir værende.`,
    leadEnded: (endsOn, free) =>
      `Personal-passet ditt sluttet ${endsOn}, og arbeidsområdet er på Gratis: ${freeAfterPass(free)}. Innboksene, utkastene og innstillingene dine blir værende.`,
    askEnding: 'Hvis du vil beholde Personal, velger du ett av disse. Ingenting skjer med mindre du gjør det.',
    askEnded: 'Hvis du vil tilbake til Personal, velger du ett av disse. Dette er den eneste e-posten om det.',
    optionMonthly: (price, firstChargeOn) =>
      `Abonner månedlig, ${price} i måneden${firstChargeOn ? `, første trekk ${firstChargeOn}` : ''}`,
    optionYearly: (price, firstChargeOn) =>
      `Årlig, ${price} i året${firstChargeOn ? `, første trekk ${firstChargeOn}` : ''}`,
    optionAgain: (price) => `3 måneder til, ${price}, betalt én gang`,
  },
};
