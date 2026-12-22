/**
 * French copy for the billing lifecycle emails. Vous, as the site.
 * Vocabulary follows messages/fr: forfait (plan), boîte (inbox), abonnement,
 * facturation, espace de travail, actions e-mail, quota (allowance), en veille
 * (parked). The Free plan is "Gratuit", as on the pricing page.
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';

const votreForfait = (plan: string | null): string => (plan ? `votre forfait ${plan}` : 'votre forfait');
const VotreForfait = (plan: string | null): string => (plan ? `Votre forfait ${plan}` : 'Votre forfait');

const days = (n: number): string => (n <= 1 ? 'environ un jour' : n === 7 ? 'environ une semaine' : `environ ${n} jours`);

const retryWindow = (n: number): string => {
  if (n >= 28 && n <= 31) return 'au cours du mois qui vient';
  if (n === 21) return 'au cours des trois prochaines semaines';
  if (n === 14) return 'au cours des deux prochaines semaines';
  if (n === 7) return 'au cours de la semaine qui vient';
  return `au cours des ${n} prochains jours`;
};

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `${free.actions} actions e-mail par mois et ${free.inboxes === 1 ? 'une boîte' : `${free.inboxes} boîtes`} pour les nouvelles connexions`;

const STOP_QUIETLY =
  "Et si vous comptiez arrêter, vous n'avez rien à faire ni à répondre. Laissez les choses en l'état et l'abonnement prendra fin de lui-même.";
const STOP_PAYING =
  "Si vous préférez arrêter de payer, c'est une réponse tout à fait acceptable et vous pouvez ignorer ce message. L'abonnement prendra fin de lui-même.";
const ONE_APPROVAL = 'Un seul accord auprès de votre banque met fin à tout cela :';

export const fr: BillingCopy = {
  lang: 'fr',

  support: {
    footer: (address) =>
      `Quelque chose ne va pas, ou le moment est mal choisi ? Répondez à cet e-mail ou écrivez à ${address}. Nous répondons sous un jour ouvré.`,
    cancelFooter:
      'Les réponses arrivent directement à une personne, pas dans une file de tickets. Écrit par Asgeir, qui développe MCPEmails.',
  },

  unsubscribe: {
    reason: 'Vous recevez cet e-mail parce que vous avez eu un abonnement MCPEmails.',
    label: 'Désinscrivez-vous ici',
    after:
      'et vous ne recevrez plus de messages de notre part. Les notifications de facturation et de compte ne sont pas concernées.',
    separate: 'Les notifications de facturation et de compte sont distinctes et ne sont pas concernées.',
  },

  common: {
    colon: ' : ',
    fullStop: '.',
    nothingDeleted:
      "Dans tous les cas, rien n'est supprimé. Vos connexions de boîtes, vos clés API et vos réglages restent exactement où ils sont, et la reconnexion se fait en un clic si vous revenez.",
    stillRunningToday: "Votre forfait fonctionne toujours aujourd'hui. Rien ne vous a encore été retiré.",
    nothingStopped: 'Tout fonctionne encore',
    whenItCloses: "Quand l'abonnement prendra fin",
    updateCard: 'Mettre à jour la carte',
    confirmPayment: 'Confirmer le paiement',
    openBilling: 'Ouvrir la facturation',
    cancelWithoutSignIn: 'Vous pouvez aussi annuler sans vous connecter :',
    plan: 'Forfait',
    amount: 'Montant',
    billingResumes: 'Reprise de la facturation',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `Votre compte repasse au forfait Gratuit. Vos boîtes connectées restent (vous conservez définitivement l'ancienne allocation) et la limite de débit passe de ${paidRpm} à ${freeRpm} requêtes par minute.`,
    standard: (o) => {
      const kept =
        o.freeInboxes === 1
          ? 'votre agent garde 1 boîte connectée'
          : `votre agent garde ${o.freeInboxes} boîtes connectées`;
      const instead = o.paidInboxes === null ? "au lieu d'un nombre illimité" : `au lieu de ${o.paidInboxes}`;
      const rate = o.rate ? `, et la limite de débit passe de ${o.rate.paid} à ${o.rate.free} requêtes par minute` : '';
      return `Votre compte repasse au forfait Gratuit : ${kept} ${instead}${rate}.`;
    },
  },

  decline: {
    why: 'Pourquoi',
    bankSaid: (reason) => `Votre banque a indiqué : ${reason}.`,
    bankStillSays: (reason) => `Votre banque indique toujours : ${reason}.`,
    codes: {
      insufficient_funds: {
        reason: 'le solde du compte était insuffisant',
        fix: "Il suffit généralement d'approvisionner le compte, et la prochaine tentative passera toute seule. Si vous préférez utiliser une autre carte, vous pouvez la changer ici.",
      },
      expired_card: {
        reason: 'la carte a expiré',
        fix: 'Il faut remplacer la carte par celle en cours de validité. Cela prend environ une minute.',
      },
      incorrect_cvc: {
        reason: 'le code de sécurité ne correspondait pas',
        fix: 'Saisissez à nouveau la carte avec le code CVC inscrit au dos pour régler le problème.',
      },
      incorrect_number: {
        reason: "le numéro de carte n'a pas été reconnu",
        fix: 'Saisissez à nouveau le numéro de carte pour régler le problème.',
      },
      invalid_expiry: {
        reason: "la date d'expiration de la carte ne correspondait pas",
        fix: "Saisissez à nouveau la carte avec la bonne date d'expiration pour régler le problème.",
      },
      authentication_required: {
        reason: 'vous devez confirmer ce paiement vous-même',
        fix: 'Votre banque a besoin que vous approuviez le prélèvement, en général dans son application ou par SMS. Relancer le paiement depuis le lien ci-dessous déclenchera cette demande.',
      },
      card_not_supported: {
        reason: 'cette carte ne peut pas être utilisée pour un abonnement récurrent',
        fix: "Une autre carte, ou une carte d'un autre émetteur, fonctionnera. Certaines cartes prépayées et virtuelles refusent tout abonnement.",
      },
      currency_usd: {
        reason: 'la carte ne peut pas être débitée en dollars américains',
        fix: "Une carte qui accepte l'USD fonctionnera. C'est le cas de la plupart, mais pas de certaines cartes régionales.",
      },
      currency_eur: {
        reason: 'la carte ne peut pas être débitée en euros',
        fix: "Une carte qui accepte l'EUR fonctionnera. C'est le cas de la plupart, mais pas de certaines cartes régionales.",
      },
      spending_limit: {
        reason: 'la carte a atteint un plafond de dépenses',
        fix: 'Le plafond se réinitialise en général tout seul, et la prochaine tentative passera. Une autre carte fonctionne tout de suite.',
      },
      no_reason: {
        reason: 'le paiement a été refusé sans indication de motif',
        fix: "Cela vaut la peine d'appeler votre banque, car nous n'en voyons pas plus que vous. Une autre carte fonctionnera aussi.",
      },
      try_again: {
        reason: 'il faut réessayer dans un instant',
        fix: "Ce cas se règle souvent tout seul à la prochaine tentative, vous n'aurez donc peut-être rien à faire.",
      },
      unusable_card: {
        reason: 'cette carte ne peut plus être débitée',
        fix: 'Une autre carte fonctionnera.',
      },
    },
  },

  confirm: {
    d1: {
      subject: 'Confirmez votre paiement MCPEmails auprès de votre banque',
      title: 'Confirmez votre paiement auprès de votre banque',
      lead: (plan, amount) =>
        amount
          ? `Votre banque vous demande d'approuver le renouvellement de ${votreForfait(plan)}, d'un montant de ${amount}, avant de l'effectuer. La carte n'a aucun problème.`
          : `Votre banque vous demande d'approuver le renouvellement de ${votreForfait(plan)} avant de l'effectuer. La carte n'a aucun problème.`,
      running:
        "Votre forfait fonctionne toujours et votre agent n'a rien perdu. Nous maintenons l'accès payant tant que le paiement attend votre confirmation : il n'y a donc aucune urgence dans l'heure qui vient.",
      whyHeading: 'Pourquoi votre accord est nécessaire',
      why: "Les tentatives automatiques ne peuvent pas confirmer un paiement à votre place : celui-ci demande donc une validation de votre part. Votre banque la demande en général dans son application ou par SMS. S'il n'est jamais confirmé, l'abonnement prend fin.",
      howHeading: 'Confirmez en une minute environ',
      how: 'Ouvrez le paiement et approuvez-le quand votre banque vous le demande. Inutile de nous prévenir.',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: "Votre paiement MCPEmails nécessite encore l'accord de votre banque",
      title: 'Votre paiement nécessite encore votre accord',
      lead: (plan, amount) =>
        amount
          ? `Trois jours plus tard, le paiement de ${amount} pour ${votreForfait(plan)} attend toujours que vous l'approuviez auprès de votre banque.`
          : `Trois jours plus tard, le renouvellement de ${votreForfait(plan)} attend toujours que vous l'approuviez auprès de votre banque.`,
      running:
        "Votre forfait fonctionne toujours. Nous ne coupons pas l'accès tant qu'un paiement est en attente, mais les tentatives automatiques ne peuvent pas l'approuver à votre place.",
      fixLine: "L'approuver auprès de votre banque suffit à tout régler :",
      stop: STOP_PAYING,
    },
    d7: {
      subject: 'Votre paiement MCPEmails attend toujours votre accord',
      title: 'Votre paiement vous attend toujours',
      lead: (plan) =>
        `Cela fait une semaine que votre banque vous a demandé d'approuver le renouvellement de ${votreForfait(plan)}. Les tentatives automatiques ne peuvent pas l'approuver à votre place, et s'il reste sans confirmation, l'abonnement prend fin.`,
      fixLine: ONE_APPROVAL,
    },
  },

  finalNotice: {
    subject: 'Dernier rappel concernant votre paiement MCPEmails',
    subjectConfirm: 'Dernier rappel : votre paiement MCPEmails attend toujours votre accord',
    title: 'Dernier rappel concernant votre paiement',
    lead: (plan, daysLeft) =>
      `Ceci est le dernier rappel concernant la carte refusée pour ${votreForfait(plan)}. Les tentatives s'arrêtent dans ${days(daysLeft)}, et si aucune n'aboutit, l'abonnement prend fin.`,
    leadConfirm: (plan, daysLeft) =>
      `Ceci est le dernier rappel concernant le renouvellement de ${votreForfait(plan)}, qui attend toujours l'accord de votre banque. S'il n'est pas approuvé, l'abonnement prend fin dans ${days(daysLeft)}.`,
    fix: 'Une mise à jour de la carte met fin à tout cela, et la prochaine tentative passera toute seule :',
    fixConfirm: ONE_APPROVAL,
    stop: "Si vous comptiez arrêter, vous n'avez rien à faire. Laissez les choses en l'état et l'abonnement prendra fin de lui-même.",
  },

  restart: {
    subject: (plan) => (plan ? `Votre forfait MCPEmails ${plan} a pris fin` : 'Votre forfait MCPEmails a pris fin'),
    title: 'Votre forfait a pris fin',
    lead: (plan) =>
      `${plan ? `Votre forfait ${plan}` : 'Votre forfait MCPEmails'} a pris fin, car le paiement par carte n'a pas abouti, même après les tentatives automatiques.`,
    free: "Votre compte est maintenant sur le forfait Gratuit. Vous pouvez continuer à l'utiliser ainsi.",
    priceKept: (amount, interval) =>
      `Si vous souhaitez retrouver votre forfait, ce lien le relance au prix que vous aviez, ${amount} par ${interval === 'year' ? 'an' : 'mois'}. Cela prend environ une minute, et vous pouvez utiliser une autre carte.`,
    priceKeptNoAmount:
      'Si vous souhaitez retrouver votre forfait, ce lien le relance au prix que vous aviez. Cela prend environ une minute, et vous pouvez utiliser une autre carte.',
    priceShown:
      'Si vous souhaitez retrouver votre forfait, ce lien le relance. La page de paiement affiche le prix avant que vous payiez, et vous pouvez utiliser une autre carte.',
    noAction: "Si vous ne souhaitez pas le retrouver, il n'y a rien à faire.",
    cta: (plan) => (plan ? `Relancer ${plan}` : 'Relancer le forfait'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan ? `Votre forfait MCPEmails ${plan} prend fin le ${endsOn}` : `Votre forfait MCPEmails prend fin le ${endsOn}`,
    title: (endsOn) => `Votre forfait prend fin le ${endsOn}`,
    lead: (plan, endsOn) =>
      `${VotreForfait(plan)} prend fin le ${endsOn}, comme vous l'avez prévu. D'ici là, tout continue de fonctionner comme aujourd'hui.`,
    backToFree: 'Ensuite, votre compte repasse au forfait Gratuit.',
    allowance: (actions) => `Le forfait Gratuit comprend ${actions} actions e-mail par mois.`,
    keepText: 'Pour garder votre forfait, un clic sur votre page de facturation annule la fin programmée :',
    pauseText:
      "Ou mettez-le plutôt en pause, jusqu'à 3 mois. La facturation reprend ensuite d'elle-même après la pause :",
    nothingToDo: "Si vous souhaitez effectivement y mettre fin, il n'y a rien à faire.",
    endsOnLabel: 'Prend fin le',
    keepCta: 'Garder mon forfait',
    pauseLabel: 'Mettre plutôt en pause',
  },

  usage: {
    counted: (used, cap) => `${used} actions e-mail sur ${cap}`,
    usedOf: (used, cap) => `${used} sur ${cap}`,
    usedLabel: 'Utilisées',
    resetsOnLabel: 'Remise à zéro le',
    resumesOnLabel: 'Reprise le',
    automationLabel: 'Automatisation',
    unnamedAutomation: 'Automatisation sans nom',
    usedLine: (used, cap, resetsOn) => `Utilisées : ${used} sur ${cap}. Remise à zéro le ${resetsOn}.`,
    keeps: "La liste des boîtes, le tableau de bord et vos données ne sont pas concernés. Rien n'est supprimé.",
    onUsagePage: 'Le compteur et la date de remise à zéro se trouvent sur la page Usage :',
    openUsage: 'Ouvrir Usage',
    onAutomationsPage: 'La règle se trouve sur la page Automatisations :',
    openAutomations: 'Ouvrir Automatisations',
    upgradeLine: (monthly) => `Personal supprime le plafond mensuel pour ${monthly} par mois.`,

    warning: {
      subject: (used, cap) => `${used} actions e-mail sur ${cap} utilisées ce mois-ci`,
      leadControl: (used, cap, resetsOn) =>
        `${used} actions e-mail sur ${cap} ont été utilisées ce mois-ci dans votre espace de travail Gratuit. Le compteur est remis à zéro le ${resetsOn}.`,
      whatStops: (cap) => `Ce qui s'arrête à ${cap}`,
      stops: (cap, resetsOn) =>
        `À ${cap}, les actions e-mail sont refusées jusqu'à la remise à zéro, et les automatisations se mettent en pause puis reprennent automatiquement le ${resetsOn}.`,
      whatDoesNot: 'Ce qui continue',
      currentCount: 'Le compteur actuel se trouve sur la page Usage :',
      ctaControl: 'Voir le compteur actuel',
      lead: (used, cap, resetsOn) =>
        `${used} actions e-mail sur ${cap} ont été utilisées ce mois-ci dans votre espace de travail Gratuit. À ${cap}, les actions e-mail sont refusées jusqu'à la remise à zéro du compteur le ${resetsOn}, et les automatisations se mettent en pause jusque-là.`,
      after: (cap, resetsOn) =>
        `Si vous ne faites rien, tout continue de fonctionner jusqu'à ${cap}, et le compteur est remis à zéro le ${resetsOn}. Rien n'est supprimé.`,
    },
    limit: {
      subject: (used, cap, resetsOn) => `${used} actions e-mail sur ${cap} utilisées, en pause jusqu'au ${resetsOn}`,
      leadControl: (used, cap, resetsOn) =>
        `${used} actions e-mail sur ${cap} ont été utilisées ce mois-ci dans votre espace de travail Gratuit. Les actions e-mail sont donc refusées jusqu'à la remise à zéro du compteur le ${resetsOn}. Réessayer ne changera rien d'ici là.`,
      automationsControl: (resetsOn) =>
        `Les automatisations sont en pause et reprennent automatiquement le ${resetsOn}.`,
      ctaControl: 'Voir la page Usage',
      lead: (cap, resetsOn) =>
        `Les ${cap} actions e-mail de votre espace de travail Gratuit sont toutes utilisées pour ce mois-ci. Les actions e-mail sont donc refusées jusqu'à la remise à zéro du compteur le ${resetsOn}. Réessayer ne changera rien d'ici là.`,
      after: (resetsOn) =>
        `Si vous attendez, les actions e-mail et les automatisations en pause reprennent d'elles-mêmes le ${resetsOn}. La liste des boîtes, le tableau de bord et vos données ne sont pas concernés, et rien n'est supprimé.`,
    },
    automation: {
      subject: (rule, resetsOn) => `Automatisation « ${rule} » en pause jusqu'au ${resetsOn}`,
      title: (resetsOn) => `Automatisation en pause jusqu'au ${resetsOn}`,
      lead: (rule, used, cap, resetsOn) =>
        `L'automatisation « ${rule} », comme toutes les autres automatisations de cet espace de travail, est en pause parce que l'espace de travail a atteint son quota mensuel (${used} actions e-mail sur ${cap}). Elles reprennent automatiquement le ${resetsOn}.`,
      keepsControl:
        "Rien n'a été supprimé. Vos règles, leurs réglages et tout ce qu'elles ont déjà fait restent inchangés, et aucune autre partie du compte n'est concernée.",
      ctaControl: "Voir l'automatisation",
      after: (resetsOn) =>
        `Si vous attendez, elles reprennent d'elles-mêmes le ${resetsOn}. Vos règles, leurs réglages et tout ce qu'elles ont déjà fait restent inchangés.`,
    },

    promote: {
      headingWarning: (cap) => `Évitez la pause à ${cap}`,
      heading: "Continuez dès aujourd'hui",
      pitchWarning: (monthly, cap) =>
        `Personal supprime le plafond mensuel pour ${monthly} par mois, donc rien ne se met en pause à ${cap}.`,
      pitch: (monthly) => `Personal supprime le plafond mensuel pour ${monthly} par mois.`,
      cta: (monthly) => `Passer à Personal, ${monthly} par mois`,
      bulletNoCap: 'Aucun plafond mensuel sur les actions e-mail',
      bulletInboxes: (inboxes) => `Jusqu'à ${inboxes} boîtes`,
      bulletCancel: 'Annulation à tout moment depuis la page de facturation',
      yearly: (price, saving) =>
        `Vous préférez payer à l'année ? ${price} par an${saving ? `, soit ${saving} % de moins qu'au mois` : ''}.`,
      payYearly: "Payer à l'année",
      unsubReason:
        "Vous recevez cet e-mail parce que votre espace de travail Gratuit approche de son quota mensuel ou l'a atteint.",
      unsubLabel: 'Se désinscrire des offres et des conseils',
      unsubAfter: "Les notifications de quota et de facturation continuent d'arriver, sans offres.",
    },
    notice: {
      heading: 'Vos options',
      waitWarning: (cap, resetsOn) =>
        `Ne rien faire : tout continue de fonctionner jusqu'à ${cap}, et le compteur est remis à zéro le ${resetsOn}.`,
      waitAutomations: (resetsOn) => `Attendre : les automatisations reprennent d'elles-mêmes le ${resetsOn}.`,
      waitActions: (resetsOn) => `Attendre : les actions e-mail reprennent d'elles-mêmes le ${resetsOn}.`,
      paid: (monthly) => `Ou supprimer le plafond mensuel dès maintenant avec Personal, ${monthly} par mois :`,
      switchLabel: 'Passer à Personal',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1
        ? `Votre automatisation « ${rule} » s'est désactivée`
        : `${count} de vos automatisations se sont désactivées`,
    title: (count) =>
      count === 1 ? "Une automatisation s'est désactivée" : `${count} automatisations se sont désactivées`,
    lead: (count, rule) =>
      count === 1
        ? `L'automatisation « ${rule} » s'est arrêtée après cinq exécutions en échec d'affilée. Elle ne traite plus les nouveaux messages.`
        : `${count} automatisations se sont arrêtées, chacune après cinq exécutions en échec d'affilée. Elles ne traitent plus les nouveaux messages.`,
    more: (count) => `et ${count} de plus`,
    whyHeading: 'Pourquoi',
    causes: {
      connection: "La connexion de votre application d'IA a pris fin. Reconnectez MCPEmails dans l'application d'IA.",
      key: "La clé API utilisée a été révoquée, ou elle n'a pas l'autorisation nécessaire pour l'action ou pour la boîte. Choisissez une clé qui fonctionne.",
      inbox: "La boîte de réception visée n'est plus disponible.",
      search: 'La recherche dans la boîte a échoué. Vérifiez la connexion de la boîte.',
      folder: 'Le dossier de destination est introuvable dans la boîte.',
      settings: 'Les réglages enregistrés ne sont plus valides. Modifiez-les et enregistrez-les de nouveau.',
      unknown: "Le journal d'exécution de la page Automatisations indique ce qui s'est passé.",
    },
    restart: (count) =>
      count === 1
        ? "Elle reste désactivée jusqu'à ce que vous corrigiez la cause et la réactiviez depuis la page Automatisations. Rien n'a été supprimé : la règle et ses réglages restent inchangés."
        : "Elles restent désactivées jusqu'à ce que vous corrigiez la cause et les réactiviez depuis la page Automatisations. Rien n'a été supprimé : les règles et leurs réglages restent inchangés.",
    cta: 'Ouvrir Automatisations',
  },

  dunning1: {
    subject: "Votre paiement MCPEmails n'a pas abouti",
    title: "Votre paiement n'a pas abouti",
    lead: (plan, amount) =>
      amount
        ? `Votre banque a refusé la carte enregistrée. Le renouvellement de ${votreForfait(plan)}, d'un montant de ${amount}, n'a donc pas abouti.`
        : `Votre banque a refusé la carte enregistrée. Le renouvellement de ${votreForfait(plan)} n'a donc pas abouti.`,
    running:
      "Votre forfait fonctionne toujours et votre agent n'a rien perdu. Nous maintenons l'accès payant pendant les nouvelles tentatives sur la carte : il n'y a donc aucune urgence dans l'heure qui vient.",
    keepsFailingHeading: 'Si les échecs continuent',
    keepsFailing: (windowDays) =>
      `De nouvelles tentatives sont faites automatiquement sur la carte ${retryWindow(windowDays)}. Si le paiement n'aboutit jamais, l'abonnement prend fin.`,
    fixHeading: 'Réglez cela en une minute environ',
    fix: 'Mettez la carte à jour et la prochaine tentative passera toute seule. Inutile de nous prévenir.',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: 'La carte de votre compte MCPEmails est toujours refusée',
    title: 'La carte est toujours refusée',
    lead: (plan, amount) =>
      amount
        ? `Trois jours plus tard, le paiement de ${amount} pour ${votreForfait(plan)} n'a toujours pas abouti.`
        : `Trois jours plus tard, le renouvellement de ${votreForfait(plan)} n'a toujours pas abouti.`,
    stillRunning: (daysLeft) =>
      `Votre forfait fonctionne toujours. Nous ne coupons pas l'accès pendant les nouvelles tentatives sur la carte, et il reste ${days(daysLeft)} de tentatives.`,
    fixLine: 'Mettre la carte à jour suffit à tout régler, et la tentative suivante passera automatiquement :',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: 'Une semaine de paiements refusés sur votre compte MCPEmails',
    title: 'Une semaine de paiements refusés',
    lead: (plan, daysLeft) =>
      `Cela fait une semaine que la carte est refusée pour ${votreForfait(plan)}, et il reste ${days(daysLeft)} de tentatives avant que l'abonnement prenne fin.`,
    fixLine: 'Une mise à jour de la carte met fin à tout cela :',
  },

  closed: {
    subject: 'Dernier message concernant votre paiement MCPEmails',
    title: 'Dernier message concernant votre paiement',
    lead: (plan) =>
      `Ceci est le dernier e-mail concernant la carte refusée pour ${votreForfait(plan)}. Les tentatives sont terminées et l'abonnement prend donc fin.`,
    restartLine: 'Si vous voulez toujours ce forfait, ce lien le relance en une minute environ :',
    price:
      "Et si c'est le prix qui ne convenait plus, dites-le en réponse. À notre taille, c'est une conversation, pas un formulaire.",
    cta: 'Relancer le forfait',
  },

  cardExpiry: {
    subjectSoon: 'Votre carte MCPEmails expire la semaine prochaine',
    subject: 'La carte de votre compte MCPEmails expire le mois prochain',
    titleSoon: 'Votre carte expire la semaine prochaine',
    title: 'Votre carte expire le mois prochain',
    cardName: (brand, last4) => `${brand} se terminant par ${last4}`,
    lead: (o) => {
      const card = o.card ? `Votre carte ${o.card}` : 'La carte de votre compte';
      const when = o.expiryMonth ? `expire fin ${o.expiryMonth}` : "est sur le point d'expirer";
      return `Tout va bien. ${card} ${when}, et ${votreForfait(o.plan)} se renouvelle avec elle.`;
    },
    nudgeSoon:
      'Après cela, le renouvellement sera refusé et nous devrons vous écrire à ce sujet, un e-mail moins agréable que celui-ci.',
    nudge:
      "Si vous la remplacez maintenant, le renouvellement passera sans encombre et vous n'aurez aucun message de notre part à ce sujet.",
    updateHere: 'Mettez-la à jour ici :',
    cardLabel: 'Carte',
    expiresLabel: 'Expire',
    renewsAtLabel: 'Montant du renouvellement',
  },

  cancel: {
    subject: 'Votre annulation MCPEmails est confirmée',
    title: 'Votre annulation est confirmée',
    lead: (plan, endsOn) =>
      `Vous avez annulé ${votreForfait(plan)}. ${
        endsOn
          ? `Il reste actif jusqu'au ${endsOn}, période que vous avez déjà payée.`
          : "Il reste actif jusqu'à la fin de la période que vous avez déjà payée."
      }`,
    parking:
      'Quand votre forfait prendra fin, une boîte restera active sur le forfait Gratuit et les autres seront mises en veille, pas supprimées. Elles reviennent si vous vous réabonnez.',
    withdrawalMaybe:
      'Si votre premier prélèvement date de moins de 14 jours, vous pouvez aussi vous rétracter du contrat, et nous vous remboursons ce prélèvement en totalité',
    withdrawalInWindow:
      'Comme votre premier prélèvement date de moins de 14 jours, vous pouvez aussi vous rétracter du contrat, et nous vous remboursons ce prélèvement en totalité',
    reasonLead: 'Si vous voulez nous dire pourquoi, un clic suffit :',
    reasonLeadReply: 'Si vous voulez nous dire pourquoi, répondez simplement à cet e-mail.',
    replyLine: 'Ou répondez simplement à cet e-mail.',
    keep: (endsOn) =>
      endsOn
        ? `Si vous changez d'avis avant le ${endsOn}, vous pouvez garder votre forfait en un clic depuis votre page de facturation :`
        : "Si vous changez d'avis, vous pouvez garder votre forfait en un clic depuis votre page de facturation :",
    offerPauseOrSmaller: (smallerPlan) =>
      `Si vous avez seulement besoin d'une pause ou d'un forfait plus petit : vous pouvez mettre en pause jusqu'à 3 mois, ou passer à ${smallerPlan}, depuis votre page de facturation. L'un comme l'autre remplace cette annulation.`,
    offerPause:
      "Si vous avez seulement besoin d'une pause : vous pouvez mettre en pause jusqu'à 3 mois depuis votre page de facturation. Cela remplace cette annulation.",
    reasons: {
      too_expensive: 'Trop cher',
      not_using_enough: "Je ne l'utilise pas assez",
      missing_feature: 'Il manque une fonctionnalité',
      reliability: 'Problèmes de connexion ou de fiabilité',
      switched_tool: 'Passé à un autre outil',
      temporary_need: "Je n'en avais besoin que temporairement",
      other: 'Autre',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn ? `Votre forfait MCPEmails est en pause à partir du ${startsOn}` : 'Votre forfait MCPEmails est en pause',
    title: 'Votre forfait est en pause',
    lead: (plan) => `Vous avez mis ${votreForfait(plan)} en pause. Voici ce que cela implique.`,
    replaced: "Cette pause remplace l'annulation que vous aviez programmée : votre abonnement continue donc ensuite.",
    untilStart: (startsOn) =>
      startsOn
        ? `Jusqu'au ${startsOn}, rien ne change : vous gardez le forfait que vous avez déjà payé.`
        : "Jusqu'à la fin de la période que vous avez déjà payée, rien ne change.",
    whileHeading: 'Pendant la pause',
    whileInbox:
      'Une boîte reste active, celle que vous avez choisie. Les autres sont mises en veille, pas supprimées, et reviennent à la reprise de la facturation.',
    whileAllowance: (actions) =>
      `Vous disposez du quota Gratuit de ${actions} actions e-mail par mois, compté à partir du jour où la pause commence.`,
    whileScheduled: 'Les envois programmés avant la pause partent comme prévu.',
    whileKeys: 'Vos clés API, vos connexions et vos réglages restent exactement tels quels.',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `La facturation reprend automatiquement le ${resumesOn}, pour ${amount}. Nous vous écrirons 3 jours avant.`
        : resumesOn
          ? `La facturation reprend automatiquement le ${resumesOn}. Nous vous écrirons 3 jours avant.`
          : 'La facturation reprend automatiquement à la fin de la pause. Nous vous écrirons 3 jours avant.',
    options:
      'Vous pouvez reprendre plus tôt, prolonger la pause ou annuler à tout moment depuis votre page de facturation :',
    pauseStartsLabel: 'Début de la pause',
    thenBilledLabel: 'Montant facturé ensuite',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan
        ? `Votre forfait MCPEmails ${plan} se renouvelle le ${renewsOn}`
        : `Votre forfait MCPEmails se renouvelle le ${renewsOn}`,
    title: 'Votre forfait annuel se renouvelle bientôt',
    lead: (plan, renewsOn, amount) =>
      `${VotreForfait(plan)} est facturé une fois par an et se renouvelle le ${renewsOn}. Ce jour-là, nous débiterons ${amount} sur le moyen de paiement enregistré.`,
    nothing: "Si vous souhaitez le garder, il n'y a rien à faire.",
    cancelText: (renewsOn) =>
      `Si vous préférez ne pas renouveler, annulez avant le ${renewsOn} depuis votre page de facturation. Votre forfait reste actif jusqu'à cette date.`,
    monthlyText: (renewsOn) =>
      `Pour payer plutôt au mois, changez avant le ${renewsOn}. Vous voyez le montant exact avant tout changement.`,
    planBilledYearly: (plan) => `${plan}, facturation annuelle`,
    renewsOnLabel: 'Renouvellement le',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn ? `Votre forfait MCPEmails reprend le ${resumesOn}` : 'Votre forfait MCPEmails reprend bientôt',
    title: 'Votre forfait reprend bientôt',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `Votre pause se termine bientôt. La facturation de ${votreForfait(plan)} reprend le ${resumesOn}, pour ${amount}.`
        : resumesOn
          ? `Votre pause se termine bientôt. La facturation de ${votreForfait(plan)} reprend le ${resumesOn}.`
          : `Votre pause se termine bientôt, et la facturation de ${votreForfait(plan)} reprend à son terme.`,
    nothing:
      "Si vous souhaitez continuer, il n'y a rien à faire : votre forfait et les boîtes en veille reviennent d'eux-mêmes.",
    options:
      'Si vous préférez ne pas reprendre tout de suite, vous pouvez prolonger la pause ou annuler avant cette date depuis votre page de facturation :',
  },

  winback14: {
    subject: 'Votre configuration MCPEmails est toujours là',
    title: 'Votre configuration est toujours là',
    lead: (plan) => `Cela fait quelques semaines que ${votreForfait(plan)} a pris fin.`,
    stillThere:
      "Vos connexions de boîtes, vos clés API et vos réglages sont toujours sur le compte. Rien n'a été supprimé : il suffit donc d'un clic pour reprendre, sans tout reconfigurer.",
    tellMe:
      'Si le service ne faisait pas ce dont vous aviez besoin, je préfère sincèrement le savoir plutôt que de vous voir revenir. Répondez-moi et dites-moi ce qui manquait.',
    cta: 'Reprendre où vous en étiez',
  },

  winback30: {
    subject: 'Dernier e-mail de MCPEmails',
    title: 'Dernier e-mail de MCPEmails',
    lead: "Ceci est le dernier. Ensuite, vous n'aurez plus de mes nouvelles, sauf si vous m'écrivez en premier ou s'il se passe sur votre compte quelque chose que vous devez savoir.",
    stays:
      "Votre compte et vos connexions de boîtes restent en place, sans frais, sur le forfait Gratuit. Cela n'expire pas et vous n'avez rien à faire.",
    back: "Si vous voulez un jour retrouver le forfait payant, il est ici, et si vous voulez me dire ce qui n'a pas marché, vous pouvez toujours répondre à ce message.",
    cta: 'Voir les forfaits',
  },

  pass: {
    subjectEnding: (endsOn) => `Votre pass Personal MCPEmails se termine le ${endsOn}`,
    subjectEnded: 'Votre pass Personal MCPEmails est terminé',
    titleEnding: (endsOn) => `Votre pass Personal se termine le ${endsOn}`,
    titleEnded: 'Votre pass Personal est terminé',
    leadEnding: (endsOn, free) =>
      `Votre pass Personal se termine le ${endsOn}. Ensuite, cet espace de travail repasse au forfait Gratuit : ${freeAfterPass(free)}. Vos boîtes, brouillons et réglages restent.`,
    leadEnded: (endsOn, free) =>
      `Votre pass Personal s'est terminé le ${endsOn}, et l'espace de travail est sur le forfait Gratuit : ${freeAfterPass(free)}. Vos boîtes, brouillons et réglages restent.`,
    askEnding: "Pour garder Personal, choisissez l'une de ces options. Sans action de votre part, rien ne se passe.",
    askEnded: "Pour revenir à Personal, choisissez l'une de ces options. C'est le seul e-mail à ce sujet.",
    optionMonthly: (price, firstChargeOn) =>
      `S'abonner au mois, ${price} par mois${firstChargeOn ? `, premier prélèvement le ${firstChargeOn}` : ''}`,
    optionYearly: (price, firstChargeOn) =>
      `À l'année, ${price} par an${firstChargeOn ? `, premier prélèvement le ${firstChargeOn}` : ''}`,
    optionAgain: (price) => `3 mois de plus, ${price}, payés une seule fois`,
  },
};
