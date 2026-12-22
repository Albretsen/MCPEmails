/**
 * Spanish copy for the billing lifecycle emails. Tú, as the site.
 * Vocabulary follows messages/es: plan, bandeja (inbox), suscripción,
 * facturación, espacio de trabajo, acciones de correo, en espera (parked).
 * The Free plan is "Gratis", as on the pricing page.
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';

const tuPlan = (plan: string | null): string => (plan ? `tu plan ${plan}` : 'tu plan');
const TuPlan = (plan: string | null): string => (plan ? `Tu plan ${plan}` : 'Tu plan');

const days = (n: number): string =>
  n <= 1 ? 'un día más o menos' : n === 7 ? 'una semana aproximadamente' : `unos ${n} días`;

const retryWindow = (n: number): string => {
  if (n >= 28 && n <= 31) return 'durante el próximo mes';
  if (n === 21) return 'durante las próximas tres semanas';
  if (n === 14) return 'durante las próximas dos semanas';
  if (n === 7) return 'durante la próxima semana';
  return `durante los próximos ${n} días`;
};

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `${free.actions} acciones de correo al mes y ${free.inboxes === 1 ? 'una bandeja' : `${free.inboxes} bandejas`} para nuevas conexiones`;

const STOP_QUIETLY =
  'Y si tu intención era dejarlo, no tienes que hacer nada ni responder a este correo. Déjalo estar y se cerrará solo.';
const STOP_PAYING =
  'Si prefieres dejar de pagar por esto, es una respuesta totalmente válida y puedes ignorar este correo. Se cerrará solo.';
const ONE_APPROVAL = 'Una aprobación con tu banco pone fin a esto:';

export const es: BillingCopy = {
  lang: 'es',

  support: {
    footer: (address) =>
      `¿Algo no cuadra, o no es buen momento? Responde a este correo o escribe a ${address}. Respondemos en un día hábil.`,
    cancelFooter:
      'Las respuestas llegan directamente a una persona, no a una cola de tickets. Escrito por Asgeir, que desarrolla MCPEmails.',
  },

  unsubscribe: {
    reason: 'Recibes este correo porque tuviste una suscripción a MCPEmails.',
    label: 'Date de baja aquí',
    after: 'y no volverás a saber de nosotros. Los avisos de facturación y de cuenta no se ven afectados.',
    separate: 'Los avisos de facturación y de cuenta van aparte y no se ven afectados.',
  },

  common: {
    colon: ': ',
    fullStop: '.',
    nothingDeleted:
      'No se borra nada en ningún caso. Tus conexiones de bandejas, claves de API y ajustes se quedan exactamente donde están, y si vuelves, reconectar es un clic.',
    stillRunningToday: 'Tu plan sigue funcionando hoy. Todavía no se te ha quitado nada.',
    nothingStopped: 'Todo sigue funcionando',
    whenItCloses: 'Cuando se cierre la suscripción',
    updateCard: 'Actualizar la tarjeta',
    confirmPayment: 'Confirmar el pago',
    openBilling: 'Abrir facturación',
    cancelWithoutSignIn: 'También puedes cancelar sin iniciar sesión:',
    plan: 'Plan',
    amount: 'Importe',
    billingResumes: 'Se reanuda la facturación',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `Tu cuenta vuelve al plan Gratis. Tus bandejas conectadas se quedan (conservas para siempre las condiciones anteriores) y el límite de tasa baja de ${paidRpm} a ${freeRpm} solicitudes por minuto.`,
    standard: (o) => {
      const kept =
        o.freeInboxes === 1
          ? 'tu agente conserva 1 bandeja conectada'
          : `tu agente conserva ${o.freeInboxes} bandejas conectadas`;
      const instead = o.paidInboxes === null ? 'en lugar de todas las que quieras' : `en lugar de ${o.paidInboxes}`;
      const rate = o.rate ? `, y el límite de tasa baja de ${o.rate.paid} a ${o.rate.free} solicitudes por minuto` : '';
      return `Tu cuenta vuelve al plan Gratis: ${kept} ${instead}${rate}.`;
    },
  },

  decline: {
    why: 'Por qué',
    bankSaid: (reason) => `Tu banco ha dicho: ${reason}.`,
    bankStillSays: (reason) => `Tu banco sigue diciendo: ${reason}.`,
    codes: {
      insufficient_funds: {
        reason: 'no había saldo suficiente en la cuenta',
        fix: 'Normalmente basta con añadir saldo a la cuenta, y el siguiente intento se cobrará solo. Si prefieres usar otra tarjeta, puedes cambiarla aquí.',
      },
      expired_card: {
        reason: 'la tarjeta ha caducado',
        fix: 'Hay que sustituir la tarjeta por la vigente. Se tarda más o menos un minuto.',
      },
      incorrect_cvc: {
        reason: 'el código de seguridad no coincidía',
        fix: 'Se arregla volviendo a introducir la tarjeta con el CVC del reverso.',
      },
      incorrect_number: {
        reason: 'no se ha reconocido el número de la tarjeta',
        fix: 'Se arregla volviendo a introducir el número de la tarjeta.',
      },
      invalid_expiry: {
        reason: 'la fecha de caducidad de la tarjeta no coincidía',
        fix: 'Se arregla volviendo a introducir la tarjeta con la fecha de caducidad correcta.',
      },
      authentication_required: {
        reason: 'quiere que confirmes este pago personalmente',
        fix: 'Tu banco necesita que apruebes el cargo, normalmente en su app o por SMS. Si vuelves a iniciar el pago desde el enlace de abajo, te aparecerá esa solicitud.',
      },
      card_not_supported: {
        reason: 'esta tarjeta no se puede usar para una suscripción periódica',
        fix: 'Funcionará otra tarjeta, o una de otro emisor. Algunas tarjetas prepago y virtuales rechazan directamente las suscripciones.',
      },
      currency_usd: {
        reason: 'no se puede cobrar a la tarjeta en dólares estadounidenses',
        fix: 'Funcionará una tarjeta que acepte USD. La mayoría lo hace, pero algunas tarjetas regionales no.',
      },
      currency_eur: {
        reason: 'no se puede cobrar a la tarjeta en euros',
        fix: 'Funcionará una tarjeta que acepte EUR. La mayoría lo hace, pero algunas tarjetas regionales no.',
      },
      spending_limit: {
        reason: 'la tarjeta ha alcanzado un límite de gasto',
        fix: 'El límite suele restablecerse solo, y el siguiente intento se cobrará. Otra tarjeta funciona al momento.',
      },
      no_reason: {
        reason: 'ha rechazado el pago sin dar ningún motivo',
        fix: 'En este caso merece la pena llamar a tu banco, porque nosotros no vemos más que tú. Otra tarjeta también funcionará.',
      },
      try_again: {
        reason: 'hay que volver a intentarlo en un momento',
        fix: 'Esto suele resolverse solo en el siguiente intento, así que puede que no tengas que hacer nada.',
      },
      unusable_card: {
        reason: 'ya no se puede cobrar a esta tarjeta',
        fix: 'Otra tarjeta funcionará.',
      },
    },
  },

  confirm: {
    d1: {
      subject: 'Confirma tu pago de MCPEmails con tu banco',
      title: 'Confirma tu pago con tu banco',
      lead: (plan, amount) =>
        amount
          ? `Tu banco te pide que apruebes la renovación de ${tuPlan(plan)}, de ${amount}, antes de tramitarla. La tarjeta no tiene ningún problema.`
          : `Tu banco te pide que apruebes la renovación de ${tuPlan(plan)} antes de tramitarla. La tarjeta no tiene ningún problema.`,
      running:
        'Tu plan sigue funcionando y tu agente no ha perdido nada. Mantenemos el acceso de pago mientras el pago espera tu confirmación, así que no hay prisa en la próxima hora.',
      whyHeading: 'Por qué hace falta que lo hagas tú',
      why: 'Los reintentos automáticos no pueden confirmar un pago por ti, así que este necesita un toque tuyo. Tu banco suele pedirlo en su app o por SMS. Si no se confirma nunca, la suscripción se cierra.',
      howHeading: 'Confírmalo en un minuto',
      how: 'Abre el pago y apruébalo cuando tu banco te lo pida. No hace falta que nos avises.',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: 'Tu pago de MCPEmails sigue pendiente de la aprobación de tu banco',
      title: 'Tu pago sigue pendiente de tu aprobación',
      lead: (plan, amount) =>
        amount
          ? `Tres días después, el pago de ${amount} de ${tuPlan(plan)} sigue esperando a que lo apruebes con tu banco.`
          : `Tres días después, la renovación de ${tuPlan(plan)} sigue esperando a que la apruebes con tu banco.`,
      running:
        'Tu plan sigue funcionando. No cortamos el acceso mientras haya un pago pendiente, pero los reintentos automáticos no pueden aprobarlo por ti.',
      fixLine: 'Aprobarlo con tu banco lo soluciona todo:',
      stop: STOP_PAYING,
    },
    d7: {
      subject: 'Tu pago de MCPEmails sigue esperando tu aprobación',
      title: 'Tu pago sigue esperándote',
      lead: (plan) =>
        `Hace una semana que tu banco te pidió que aprobaras la renovación de ${tuPlan(plan)}. Los reintentos automáticos no pueden aprobarla por ti, y si sigue sin confirmarse, la suscripción se cierra.`,
      fixLine: ONE_APPROVAL,
    },
  },

  finalNotice: {
    subject: 'Último recordatorio sobre tu pago de MCPEmails',
    subjectConfirm: 'Último recordatorio: tu pago de MCPEmails sigue pendiente de tu aprobación',
    title: 'Último recordatorio sobre tu pago',
    lead: (plan, daysLeft) =>
      `Este es el último recordatorio sobre la tarjeta rechazada de ${tuPlan(plan)}. Los reintentos terminan en ${days(daysLeft)}, y si ninguno sale adelante, la suscripción se cierra.`,
    leadConfirm: (plan, daysLeft) =>
      `Este es el último recordatorio sobre la renovación de ${tuPlan(plan)}, que sigue pendiente de la aprobación de tu banco. Si no se aprueba, la suscripción se cierra en ${days(daysLeft)}.`,
    fix: 'Actualizar la tarjeta pone fin a esto, y el siguiente intento se cobrará solo:',
    fixConfirm: ONE_APPROVAL,
    stop: 'Si tu intención era dejarlo, no tienes que hacer nada. Déjalo estar y se cerrará solo.',
  },

  restart: {
    subject: (plan) => (plan ? `Tu plan ${plan} de MCPEmails ha terminado` : 'Tu plan de MCPEmails ha terminado'),
    title: 'Tu plan ha terminado',
    lead: (plan) =>
      `${plan ? `Tu plan ${plan}` : 'Tu plan de MCPEmails'} ha terminado porque el pago con tarjeta no salió adelante, ni siquiera tras los reintentos automáticos.`,
    free: 'Tu cuenta está ahora en el plan Gratis. Puedes seguir usándola ahí.',
    priceKept: (amount, interval) =>
      `Si quieres recuperar el plan, este enlace lo reinicia al precio que tenías, ${amount} al ${interval === 'year' ? 'año' : 'mes'}. Se tarda más o menos un minuto, y puedes usar otra tarjeta.`,
    priceKeptNoAmount:
      'Si quieres recuperar el plan, este enlace lo reinicia al precio que tenías. Se tarda más o menos un minuto, y puedes usar otra tarjeta.',
    priceShown:
      'Si quieres recuperar el plan, este enlace lo reinicia. La página de pago muestra el precio antes de que pagues, y puedes usar otra tarjeta.',
    noAction: 'Si no quieres recuperarlo, no tienes que hacer nada.',
    cta: (plan) => (plan ? `Reiniciar ${plan}` : 'Reiniciar el plan'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan ? `Tu plan ${plan} de MCPEmails termina el ${endsOn}` : `Tu plan de MCPEmails termina el ${endsOn}`,
    title: (endsOn) => `Tu plan termina el ${endsOn}`,
    lead: (plan, endsOn) =>
      `${TuPlan(plan)} termina el ${endsOn}, tal como programaste. Hasta entonces todo sigue funcionando como hoy.`,
    backToFree: 'Después, tu cuenta vuelve al plan Gratis.',
    allowance: (actions) => `El plan Gratis incluye ${actions} acciones de correo al mes.`,
    keepText: 'Para mantener tu plan, un clic en tu página de facturación anula el final programado:',
    pauseText: 'O ponlo en pausa hasta 3 meses. Después de la pausa, la facturación se reanuda sola:',
    nothingToDo: 'Si lo que quieres es que termine, no tienes que hacer nada.',
    endsOnLabel: 'Termina el',
    keepCta: 'Mantener mi plan',
    pauseLabel: 'Mejor pausarlo',
  },

  usage: {
    counted: (used, cap) => `${used} de ${cap} acciones de correo`,
    usedOf: (used, cap) => `${used} de ${cap}`,
    usedLabel: 'Usadas',
    resetsOnLabel: 'Se reinicia el',
    resumesOnLabel: 'Se reanuda el',
    automationLabel: 'Automatización',
    unnamedAutomation: 'Automatización sin nombre',
    usedLine: (used, cap, resetsOn) => `Usadas: ${used} de ${cap}. Se reinicia el ${resetsOn}.`,
    keeps: 'La lista de bandejas, el panel y tus datos no se ven afectados. No se borra nada.',
    onUsagePage: 'El recuento y la fecha de reinicio están en la página Uso:',
    openUsage: 'Abrir Uso',
    onAutomationsPage: 'La regla está en la página Automatizaciones:',
    openAutomations: 'Abrir Automatizaciones',
    upgradeLine: (monthly) => `Personal elimina el límite mensual por ${monthly} al mes.`,

    warning: {
      subject: (used, cap) => `${used} de ${cap} acciones de correo usadas este mes`,
      leadControl: (used, cap, resetsOn) =>
        `Este mes se han usado ${used} de ${cap} acciones de correo en tu espacio de trabajo Gratis. El recuento se reinicia el ${resetsOn}.`,
      whatStops: (cap) => `Qué se detiene al llegar a ${cap}`,
      stops: (cap, resetsOn) =>
        `Al llegar a ${cap}, las acciones de correo se rechazan hasta el reinicio, y las automatizaciones se pausan y se reanudan automáticamente el ${resetsOn}.`,
      whatDoesNot: 'Qué no se detiene',
      currentCount: 'El recuento actual está en la página Uso:',
      ctaControl: 'Ver el recuento actual',
      lead: (used, cap, resetsOn) =>
        `Este mes se han usado ${used} de ${cap} acciones de correo en tu espacio de trabajo Gratis. Al llegar a ${cap}, las acciones de correo se rechazan hasta que el recuento se reinicie el ${resetsOn}, y las automatizaciones se pausan hasta entonces.`,
      after: (cap, resetsOn) =>
        `Si no haces nada, todo sigue funcionando hasta llegar a ${cap}, y el recuento se reinicia el ${resetsOn}. No se borra nada.`,
    },
    limit: {
      subject: (used, cap, resetsOn) => `${used} de ${cap} acciones de correo usadas, en pausa hasta el ${resetsOn}`,
      leadControl: (used, cap, resetsOn) =>
        `Este mes se han usado ${used} de ${cap} acciones de correo en tu espacio de trabajo Gratis, así que las acciones de correo se rechazan hasta que el recuento se reinicie el ${resetsOn}. Reintentarlo antes no servirá de nada.`,
      automationsControl: (resetsOn) =>
        `Las automatizaciones están en pausa y se reanudan automáticamente el ${resetsOn}.`,
      ctaControl: 'Ver la página Uso',
      lead: (cap, resetsOn) =>
        `Las ${cap} acciones de correo de tu espacio de trabajo Gratis ya están usadas este mes, así que las acciones de correo se rechazan hasta que el recuento se reinicie el ${resetsOn}. Reintentarlo antes no servirá de nada.`,
      after: (resetsOn) =>
        `Si esperas, las acciones de correo y las automatizaciones en pausa se reanudan solas el ${resetsOn}. La lista de bandejas, el panel y tus datos no se ven afectados, y no se borra nada.`,
    },
    automation: {
      subject: (rule, resetsOn) => `Automatización «${rule}» en pausa hasta el ${resetsOn}`,
      title: (resetsOn) => `Automatización en pausa hasta el ${resetsOn}`,
      lead: (rule, used, cap, resetsOn) =>
        `La automatización «${rule}», igual que cualquier otra automatización de este espacio de trabajo, está en pausa porque el espacio de trabajo ha alcanzado su límite mensual (${used} de ${cap} acciones de correo). Se reanudan automáticamente el ${resetsOn}.`,
      keepsControl:
        'No se ha borrado nada. Tus reglas, sus ajustes y todo lo que ya hicieron siguen igual, y ninguna otra parte de la cuenta se ve afectada.',
      ctaControl: 'Ver la automatización',
      after: (resetsOn) =>
        `Si esperas, se reanudan solas el ${resetsOn}. Tus reglas, sus ajustes y todo lo que ya hicieron siguen igual.`,
    },

    promote: {
      headingWarning: (cap) => `Evita la pausa al llegar a ${cap}`,
      heading: 'Sigue hoy mismo',
      pitchWarning: (monthly, cap) =>
        `Personal elimina el límite mensual por ${monthly} al mes, así que nada se pausa al llegar a ${cap}.`,
      pitch: (monthly) => `Personal elimina el límite mensual por ${monthly} al mes.`,
      cta: (monthly) => `Mejorar a Personal, ${monthly} al mes`,
      bulletNoCap: 'Sin límite mensual de acciones de correo',
      bulletInboxes: (inboxes) => `Hasta ${inboxes} bandejas`,
      bulletCancel: 'Cancela cuando quieras desde la página de facturación',
      yearly: (price, saving) =>
        `¿Prefieres pagar al año? ${price} al año${saving ? `, un ${saving}% menos que pagando mes a mes` : ''}.`,
      payYearly: 'Pagar al año',
      unsubReason:
        'Recibes este correo porque tu espacio de trabajo Gratis está cerca de su límite mensual o lo ha alcanzado.',
      unsubLabel: 'Darte de baja de ofertas y consejos',
      unsubAfter: 'Los avisos de límite y de facturación seguirán llegando, sin ofertas.',
    },
    notice: {
      heading: 'Tus opciones',
      waitWarning: (cap, resetsOn) =>
        `No hacer nada: todo sigue funcionando hasta llegar a ${cap}, y el recuento se reinicia el ${resetsOn}.`,
      waitAutomations: (resetsOn) => `Esperar: las automatizaciones se reanudan solas el ${resetsOn}.`,
      waitActions: (resetsOn) => `Esperar: las acciones de correo se reanudan solas el ${resetsOn}.`,
      paid: (monthly) => `O eliminar ya el límite mensual con Personal, ${monthly} al mes:`,
      switchLabel: 'Cambiar a Personal',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1
        ? `Tu automatización «${rule}» se ha desactivado sola`
        : `${count} de tus automatizaciones se han desactivado solas`,
    title: (count) =>
      count === 1 ? 'Una automatización se ha desactivado sola' : `${count} automatizaciones se han desactivado solas`,
    lead: (count, rule) =>
      count === 1
        ? `La automatización «${rule}» se detuvo tras cinco ejecuciones fallidas seguidas. No está procesando el correo nuevo.`
        : `${count} automatizaciones se detuvieron, cada una tras cinco ejecuciones fallidas seguidas. No están procesando el correo nuevo.`,
    more: (count) => `y ${count} más`,
    whyHeading: 'Por qué',
    causes: {
      connection: 'La conexión de tu app de IA ha terminado. Vuelve a conectar MCPEmails en la app de IA.',
      key: 'La clave de API utilizada fue revocada o no tiene permiso para la acción o la bandeja. Elige una clave que funcione.',
      inbox: 'La bandeja de entrada utilizada ya no está disponible.',
      search: 'No se pudo buscar en el buzón. Revisa la conexión de la bandeja.',
      folder: 'No se encontró la carpeta de destino en el buzón.',
      settings: 'Los ajustes guardados ya no son válidos. Edítalos y guárdalos de nuevo.',
      unknown: 'El registro de ejecuciones de la página Automatizaciones muestra qué pasó.',
    },
    restart: (count) =>
      count === 1
        ? 'Seguirá desactivada hasta que corrijas la causa y la vuelvas a activar en la página Automatizaciones. No se ha borrado nada: la regla y sus ajustes siguen igual.'
        : 'Seguirán desactivadas hasta que corrijas la causa y las vuelvas a activar en la página Automatizaciones. No se ha borrado nada: las reglas y sus ajustes siguen igual.',
    cta: 'Abrir Automatizaciones',
  },

  dunning1: {
    subject: 'Tu pago de MCPEmails no se ha podido cobrar',
    title: 'Tu pago no se ha podido cobrar',
    lead: (plan, amount) =>
      amount
        ? `Tu banco ha rechazado la tarjeta que tenemos registrada, así que la renovación de ${tuPlan(plan)}, de ${amount}, no se ha podido cobrar.`
        : `Tu banco ha rechazado la tarjeta que tenemos registrada, así que la renovación de ${tuPlan(plan)} no se ha podido cobrar.`,
    running:
      'Tu plan sigue funcionando y tu agente no ha perdido nada. Mantenemos el acceso de pago mientras se reintenta el cobro, así que no hay prisa en la próxima hora.',
    keepsFailingHeading: 'Si sigue fallando',
    keepsFailing: (windowDays) =>
      `El cobro se reintenta automáticamente ${retryWindow(windowDays)}. Si no llega a cobrarse nunca, la suscripción se cierra.`,
    fixHeading: 'Arréglalo en un minuto',
    fix: 'Actualiza la tarjeta y el siguiente intento se cobrará solo. No hace falta que nos avises.',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: 'La tarjeta de tu cuenta de MCPEmails sigue siendo rechazada',
    title: 'La tarjeta sigue siendo rechazada',
    lead: (plan, amount) =>
      amount
        ? `Tres días después, el pago de ${amount} de ${tuPlan(plan)} sigue sin cobrarse.`
        : `Tres días después, la renovación de ${tuPlan(plan)} sigue sin cobrarse.`,
    stillRunning: (daysLeft) =>
      `Tu plan sigue funcionando. No cortamos el acceso mientras se reintenta el cobro, y quedan ${days(daysLeft)} de reintentos.`,
    fixLine: 'Actualizar la tarjeta lo soluciona todo, y el siguiente intento se cobrará automáticamente:',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: 'Una semana de pagos fallidos en tu cuenta de MCPEmails',
    title: 'Una semana de pagos fallidos',
    lead: (plan, daysLeft) =>
      `Hace una semana que se rechaza la tarjeta de ${tuPlan(plan)}, y quedan ${days(daysLeft)} de reintentos antes de que la suscripción se cierre.`,
    fixLine: 'Actualizar la tarjeta pone fin a esto:',
  },

  closed: {
    subject: 'Último aviso sobre tu pago de MCPEmails',
    title: 'Último aviso sobre tu pago',
    lead: (plan) =>
      `Este es el último correo sobre la tarjeta rechazada de ${tuPlan(plan)}. Los reintentos han terminado, así que la suscripción se cierra.`,
    restartLine: 'Si todavía quieres el plan, este enlace lo inicia de nuevo en un minuto más o menos:',
    price:
      'Y si lo que dejó de encajar fue el precio, dínoslo en una respuesta. Con nuestro tamaño, eso es una conversación y no un formulario.',
    cta: 'Iniciar el plan de nuevo',
  },

  cardExpiry: {
    subjectSoon: 'Tu tarjeta de MCPEmails caduca la semana que viene',
    subject: 'La tarjeta de tu cuenta de MCPEmails caduca el mes que viene',
    titleSoon: 'Tu tarjeta caduca la semana que viene',
    title: 'Tu tarjeta caduca el mes que viene',
    cardName: (brand, last4) => `${brand} terminada en ${last4}`,
    lead: (o) => {
      const card = o.card ? `Tu tarjeta ${o.card}` : 'La tarjeta de tu cuenta';
      const when = o.expiryMonth ? `caduca a finales de ${o.expiryMonth}` : 'está a punto de caducar';
      return `No hay ningún problema. ${card} ${when}, y ${tuPlan(o.plan)} se renueva con ella.`;
    },
    nudgeSoon:
      'Después de eso la renovación se rechazará y tendremos que escribirte por ello, y ese correo es peor que este.',
    nudge: 'Si la cambias ahora, la renovación se cobrará sin más y no tendrás noticias nuestras al respecto.',
    updateHere: 'Actualízala aquí:',
    cardLabel: 'Tarjeta',
    expiresLabel: 'Caduca',
    renewsAtLabel: 'Importe de la renovación',
  },

  cancel: {
    subject: 'Tu cancelación de MCPEmails está confirmada',
    title: 'Tu cancelación está confirmada',
    lead: (plan, endsOn) =>
      `Has cancelado ${tuPlan(plan)}. ${
        endsOn
          ? `Sigue activo hasta el ${endsOn}, un periodo que ya has pagado.`
          : 'Sigue activo hasta el final del periodo que ya has pagado.'
      }`,
    parking:
      'Cuando termine tu plan, una bandeja seguirá activa en el plan Gratis y las demás quedarán en espera, sin borrarse. Vuelven si te suscribes de nuevo.',
    withdrawalMaybe:
      'Si tu primer cargo fue hace menos de 14 días, también puedes desistir del contrato y te reembolsamos ese cargo íntegramente',
    withdrawalInWindow:
      'Tu primer cargo fue hace menos de 14 días, así que también puedes desistir del contrato y te reembolsamos ese cargo íntegramente',
    reasonLead: 'Si quieres contarnos por qué, basta con un clic:',
    reasonLeadReply: 'Si quieres contarnos por qué, responde a este correo.',
    replyLine: 'O simplemente responde a este correo.',
    keep: (endsOn) =>
      endsOn
        ? `Si cambias de idea antes del ${endsOn}, puedes mantener tu plan con un clic desde tu página de facturación:`
        : 'Si cambias de idea, puedes mantener tu plan con un clic desde tu página de facturación:',
    offerPauseOrSmaller: (smallerPlan) =>
      `Si solo necesitas un descanso o un plan más pequeño: puedes pausar hasta 3 meses, o cambiar a ${smallerPlan}, desde tu página de facturación. Cualquiera de las dos opciones sustituye a esta cancelación.`,
    offerPause:
      'Si solo necesitas un descanso: puedes pausar hasta 3 meses desde tu página de facturación. Eso sustituye a esta cancelación.',
    reasons: {
      too_expensive: 'Demasiado caro',
      not_using_enough: 'No lo uso lo suficiente',
      missing_feature: 'Falta una función',
      reliability: 'Problemas de conexión o fiabilidad',
      switched_tool: 'Me cambié a otra herramienta',
      temporary_need: 'Solo lo necesitaba por un tiempo',
      other: 'Otro',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn ? `Tu plan de MCPEmails queda en pausa desde el ${startsOn}` : 'Tu plan de MCPEmails está en pausa',
    title: 'Tu plan está en pausa',
    lead: (plan) => `Has puesto en pausa ${tuPlan(plan)}. Esto es lo que significa.`,
    replaced: 'Esta pausa sustituye a la cancelación que tenías programada, así que tu suscripción continúa después.',
    untilStart: (startsOn) =>
      startsOn
        ? `Hasta el ${startsOn} no cambia nada: conservas el plan que ya has pagado.`
        : 'Hasta el final del periodo que ya has pagado no cambia nada.',
    whileHeading: 'Mientras el plan está en pausa',
    whileInbox:
      'Una bandeja sigue activa, la que elegiste. Las demás quedan en espera, sin borrarse, y vuelven cuando se reanude la facturación.',
    whileAllowance: (actions) =>
      `Tienes el límite del plan Gratis de ${actions} acciones de correo al mes, contadas desde el día en que empieza la pausa.`,
    whileScheduled: 'Los envíos que programaste antes de la pausa salen igualmente según lo previsto.',
    whileKeys: 'Tus claves de API, conexiones y ajustes se quedan exactamente como están.',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `La facturación se reanuda automáticamente el ${resumesOn}, por ${amount}. Te escribiremos 3 días antes.`
        : resumesOn
          ? `La facturación se reanuda automáticamente el ${resumesOn}. Te escribiremos 3 días antes.`
          : 'La facturación se reanuda automáticamente al final de la pausa. Te escribiremos 3 días antes.',
    options: 'Puedes reanudar antes, ampliar la pausa o cancelar en cualquier momento desde tu página de facturación:',
    pauseStartsLabel: 'Empieza la pausa',
    thenBilledLabel: 'Importe a partir de entonces',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan ? `Tu plan ${plan} de MCPEmails se renueva el ${renewsOn}` : `Tu plan de MCPEmails se renueva el ${renewsOn}`,
    title: 'Tu plan anual se renueva pronto',
    lead: (plan, renewsOn, amount) =>
      `${TuPlan(plan)} se factura una vez al año y se renueva el ${renewsOn}. Ese día cobraremos ${amount} al método de pago registrado.`,
    nothing: 'Si quieres mantenerlo, no tienes que hacer nada.',
    cancelText: (renewsOn) =>
      `Si prefieres no renovar, cancela antes del ${renewsOn} desde tu página de facturación. Tu plan sigue activo hasta esa fecha.`,
    monthlyText: (renewsOn) =>
      `Para pagar mes a mes, cambia antes del ${renewsOn}. Verás el importe exacto antes de que cambie nada.`,
    planBilledYearly: (plan) => `${plan}, facturación anual`,
    renewsOnLabel: 'Se renueva el',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn ? `Tu plan de MCPEmails se reanuda el ${resumesOn}` : 'Tu plan de MCPEmails se reanuda pronto',
    title: 'Tu plan se reanuda pronto',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `Tu pausa termina pronto. La facturación de ${tuPlan(plan)} se reanuda el ${resumesOn}, por ${amount}.`
        : resumesOn
          ? `Tu pausa termina pronto. La facturación de ${tuPlan(plan)} se reanuda el ${resumesOn}.`
          : `Tu pausa termina pronto, y la facturación de ${tuPlan(plan)} se reanuda cuando acabe.`,
    nothing: 'Si quieres continuar, no tienes que hacer nada: tu plan y las bandejas en espera vuelven solos.',
    options:
      'Si prefieres no continuar todavía, puedes ampliar la pausa o cancelar antes de esa fecha desde tu página de facturación:',
  },

  winback14: {
    subject: 'Tu configuración de MCPEmails sigue aquí',
    title: 'Tu configuración sigue aquí',
    lead: (plan) => `Hace un par de semanas que terminó ${tuPlan(plan)}.`,
    stillThere:
      'Tus conexiones de bandejas, claves de API y ajustes siguen en la cuenta. No se borró nada, así que retomarlo es un clic y no una sesión de configuración.',
    tellMe:
      'Si no hacía lo que necesitabas, de verdad prefiero saberlo antes que recuperarte como cliente. Responde y cuéntame qué faltaba.',
    cta: 'Retomarlo',
  },

  winback30: {
    subject: 'Último correo de MCPEmails',
    title: 'Último correo de MCPEmails',
    lead: 'Este es el último. Después no volverás a saber de mí, salvo que escribas tú primero o pase algo en tu cuenta que debas saber.',
    stays:
      'Tu cuenta y tus conexiones de bandejas se quedan donde están, sin coste, en el plan Gratis. Eso no caduca y no tienes que hacer nada.',
    back: 'Si alguna vez quieres recuperar el plan de pago, está aquí, y si quieres contarme qué falló, puedes seguir respondiendo a este correo.',
    cta: 'Ver los planes',
  },

  pass: {
    subjectEnding: (endsOn) => `Tu pase Personal de MCPEmails termina el ${endsOn}`,
    subjectEnded: 'Tu pase Personal de MCPEmails ha terminado',
    titleEnding: (endsOn) => `Tu pase Personal termina el ${endsOn}`,
    titleEnded: 'Tu pase Personal ha terminado',
    leadEnding: (endsOn, free) =>
      `Tu pase Personal termina el ${endsOn}. Después, este espacio de trabajo vuelve al plan Gratis: ${freeAfterPass(free)}. Tus bandejas, borradores y ajustes se mantienen.`,
    leadEnded: (endsOn, free) =>
      `Tu pase Personal terminó el ${endsOn}, y el espacio de trabajo está en el plan Gratis: ${freeAfterPass(free)}. Tus bandejas, borradores y ajustes se mantienen.`,
    askEnding: 'Para mantener Personal, elige una de estas opciones. No ocurre nada si no eliges ninguna.',
    askEnded: 'Para volver a Personal, elige una de estas opciones. Este es el único correo al respecto.',
    optionMonthly: (price, firstChargeOn) =>
      `Suscripción mensual, ${price} al mes${firstChargeOn ? `, primer cargo el ${firstChargeOn}` : ''}`,
    optionYearly: (price, firstChargeOn) =>
      `Anual, ${price} al año${firstChargeOn ? `, primer cargo el ${firstChargeOn}` : ''}`,
    optionAgain: (price) => `Otros 3 meses, ${price}, un solo pago`,
  },
};
