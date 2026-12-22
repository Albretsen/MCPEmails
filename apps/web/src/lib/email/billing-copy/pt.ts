/**
 * Brazilian Portuguese copy for the billing lifecycle emails. Você, as the site.
 * Vocabulary follows messages/pt: plano, caixa de entrada (inbox), assinatura,
 * cobrança (billing), espaço de trabalho, ações de e-mail, cota (allowance),
 * pausada (a parked inbox). The Free plan keeps its name.
 * Same keys as ./en.ts; see the rules there.
 */

import type { BillingCopy } from '@/lib/email/billing-copy/index';

const seuPlano = (plan: string | null): string => (plan ? `seu plano ${plan}` : 'seu plano');
const SeuPlano = (plan: string | null): string => (plan ? `Seu plano ${plan}` : 'Seu plano');

const days = (n: number): string => (n <= 1 ? 'cerca de um dia' : n === 7 ? 'cerca de uma semana' : `cerca de ${n} dias`);

const retryWindow = (n: number): string => {
  if (n >= 28 && n <= 31) return 'ao longo do próximo mês';
  if (n === 21) return 'ao longo das próximas três semanas';
  if (n === 14) return 'ao longo das próximas duas semanas';
  if (n === 7) return 'ao longo da próxima semana';
  return `ao longo dos próximos ${n} dias`;
};

const freeAfterPass = (free: { actions: number; inboxes: number }): string =>
  `${free.actions} ações de e-mail por mês e ${free.inboxes === 1 ? 'uma caixa de entrada' : `${free.inboxes} caixas de entrada`} para novas conexões`;

const STOP_QUIETLY =
  'E se a sua intenção era parar, você não precisa fazer nada nem responder a este e-mail. Deixe como está e a assinatura se encerra sozinha.';
const STOP_PAYING =
  'Se você prefere parar de pagar por isto, é uma resposta perfeitamente válida e você pode ignorar este e-mail. A assinatura se encerra sozinha.';
const ONE_APPROVAL = 'Uma aprovação com o seu banco encerra o assunto:';

export const pt: BillingCopy = {
  lang: 'pt-BR',

  support: {
    footer: (address) =>
      `Algo parece errado, ou não é um bom momento? Responda a este e-mail ou escreva para ${address}. Respondemos em até um dia útil.`,
    cancelFooter:
      'As respostas chegam direto a uma pessoa, não a uma fila de tickets. Escrito por Asgeir, que desenvolve o MCPEmails.',
  },

  unsubscribe: {
    reason: 'Você está recebendo este e-mail porque teve uma assinatura do MCPEmails.',
    label: 'Cancele a inscrição aqui',
    after: 'e você não receberá mais mensagens nossas. Os avisos de cobrança e de conta não são afetados.',
    separate: 'Os avisos de cobrança e de conta são separados e não são afetados.',
  },

  common: {
    colon: ': ',
    fullStop: '.',
    nothingDeleted:
      'Nada é excluído em nenhum dos casos. Suas conexões de caixas de entrada, chaves de API e configurações continuam exatamente onde estão, e reconectar leva um clique se você voltar.',
    stillRunningToday: 'Seu plano continua funcionando hoje. Nada foi retirado ainda.',
    nothingStopped: 'Tudo continua funcionando',
    whenItCloses: 'Quando a assinatura for encerrada',
    updateCard: 'Atualizar o cartão',
    confirmPayment: 'Confirmar o pagamento',
    openBilling: 'Abrir cobrança',
    cancelWithoutSignIn: 'Você também pode cancelar sem entrar na conta:',
    plan: 'Plano',
    amount: 'Valor',
    billingResumes: 'Volta da cobrança',
  },

  consequence: {
    grandfathered: (paidRpm, freeRpm) =>
      `Sua conta volta para o Free. Suas caixas de entrada conectadas continuam (você mantém de forma permanente as condições antigas) e o limite de taxa cai de ${paidRpm} para ${freeRpm} requisições por minuto.`,
    standard: (o) => {
      const kept =
        o.freeInboxes === 1
          ? 'seu agente fica com 1 caixa de entrada conectada'
          : `seu agente fica com ${o.freeInboxes} caixas de entrada conectadas`;
      const instead = o.paidInboxes === null ? 'em vez de quantas você quiser' : `em vez de ${o.paidInboxes}`;
      const rate = o.rate
        ? `, e o limite de taxa cai de ${o.rate.paid} para ${o.rate.free} requisições por minuto`
        : '';
      return `Sua conta volta para o Free: ${kept} ${instead}${rate}.`;
    },
  },

  decline: {
    why: 'Por quê',
    bankSaid: (reason) => `Seu banco informou: ${reason}.`,
    bankStillSays: (reason) => `Seu banco continua informando: ${reason}.`,
    codes: {
      insufficient_funds: {
        reason: 'não havia saldo suficiente na conta',
        fix: 'Normalmente basta colocar saldo na conta, e a próxima tentativa passa sozinha. Se preferir usar outro cartão, você pode trocá-lo aqui.',
      },
      expired_card: {
        reason: 'o cartão venceu',
        fix: 'É preciso substituir o cartão pelo atual. Leva cerca de um minuto.',
      },
      incorrect_cvc: {
        reason: 'o código de segurança não conferiu',
        fix: 'Informar o cartão de novo, com o CVC do verso, resolve.',
      },
      incorrect_number: {
        reason: 'o número do cartão não foi reconhecido',
        fix: 'Informar o número do cartão de novo resolve.',
      },
      invalid_expiry: {
        reason: 'a data de validade do cartão não conferiu',
        fix: 'Informar o cartão de novo, com a validade correta, resolve.',
      },
      authentication_required: {
        reason: 'você precisa confirmar este pagamento pessoalmente',
        fix: 'Seu banco precisa que você aprove a cobrança, geralmente no aplicativo dele ou por SMS. Iniciar o pagamento de novo pelo link abaixo vai gerar esse pedido.',
      },
      card_not_supported: {
        reason: 'este cartão não pode ser usado em uma assinatura recorrente',
        fix: 'Outro cartão, ou um cartão de outro emissor, vai funcionar. Alguns cartões pré-pagos e virtuais recusam assinaturas de cara.',
      },
      currency_usd: {
        reason: 'o cartão não pode ser cobrado em dólares americanos',
        fix: 'Um cartão que aceite USD vai funcionar. A maioria aceita, mas alguns cartões regionais não.',
      },
      currency_eur: {
        reason: 'o cartão não pode ser cobrado em euros',
        fix: 'Um cartão que aceite EUR vai funcionar. A maioria aceita, mas alguns cartões regionais não.',
      },
      spending_limit: {
        reason: 'o cartão atingiu um limite de gastos',
        fix: 'O limite costuma se renovar sozinho, e a próxima tentativa passa. Outro cartão funciona na hora.',
      },
      no_reason: {
        reason: 'o pagamento foi recusado sem informar o motivo',
        fix: 'Neste caso vale ligar para o seu banco, porque não conseguimos ver nada além do que você vê. Outro cartão também vai funcionar.',
      },
      try_again: {
        reason: 'é para tentar de novo em instantes',
        fix: 'Isso costuma se resolver sozinho na próxima tentativa, então talvez você não precise fazer nada.',
      },
      unusable_card: {
        reason: 'este cartão não pode mais ser cobrado',
        fix: 'Outro cartão vai funcionar.',
      },
    },
  },

  confirm: {
    d1: {
      subject: 'Confirme seu pagamento do MCPEmails com o seu banco',
      title: 'Confirme seu pagamento com o seu banco',
      lead: (plan, amount) =>
        amount
          ? `Seu banco pediu que você aprove a renovação do ${seuPlano(plan)}, de ${amount}, antes de concluí-la. Não há nada de errado com o cartão.`
          : `Seu banco pediu que você aprove a renovação do ${seuPlano(plan)} antes de concluí-la. Não há nada de errado com o cartão.`,
      running:
        'Seu plano continua funcionando e seu agente não perdeu nada. Mantemos o acesso pago enquanto o pagamento espera por você, então não há pressa na próxima hora.',
      whyHeading: 'Por que precisa de você',
      why: 'As tentativas automáticas não conseguem confirmar um pagamento por você, então este precisa de um toque seu. Seu banco costuma pedir isso no aplicativo ou por SMS. Se nunca for confirmado, a assinatura é encerrada.',
      howHeading: 'Confirme em cerca de um minuto',
      how: 'Abra o pagamento e aprove quando o seu banco pedir. Você não precisa nos avisar.',
      stop: STOP_QUIETLY,
    },
    d3: {
      subject: 'Seu pagamento do MCPEmails ainda precisa da aprovação do seu banco',
      title: 'Seu pagamento ainda precisa da sua aprovação',
      lead: (plan, amount) =>
        amount
          ? `Três dias depois, o pagamento de ${amount} do ${seuPlano(plan)} ainda espera que você o aprove com o seu banco.`
          : `Três dias depois, a renovação do ${seuPlano(plan)} ainda espera que você a aprove com o seu banco.`,
      running:
        'Seu plano continua funcionando. Não cortamos o acesso enquanto há um pagamento pendente, mas as tentativas automáticas não conseguem aprová-lo por você.',
      fixLine: 'Aprovar com o seu banco resolve tudo:',
      stop: STOP_PAYING,
    },
    d7: {
      subject: 'Seu pagamento do MCPEmails ainda espera a sua aprovação',
      title: 'Seu pagamento ainda espera por você',
      lead: (plan) =>
        `Faz uma semana que o seu banco pediu que você aprovasse a renovação do ${seuPlano(plan)}. As tentativas automáticas não conseguem aprová-la por você, e se continuar sem confirmação, a assinatura é encerrada.`,
      fixLine: ONE_APPROVAL,
    },
  },

  finalNotice: {
    subject: 'Último lembrete sobre o seu pagamento do MCPEmails',
    subjectConfirm: 'Último lembrete: seu pagamento do MCPEmails ainda precisa da sua aprovação',
    title: 'Último lembrete sobre o seu pagamento',
    lead: (plan, daysLeft) =>
      `Este é o último lembrete sobre o cartão recusado do ${seuPlano(plan)}. As tentativas terminam em ${days(daysLeft)}, e se nenhuma passar, a assinatura é encerrada.`,
    leadConfirm: (plan, daysLeft) =>
      `Este é o último lembrete sobre a renovação do ${seuPlano(plan)}, que ainda espera a aprovação do seu banco. Se não for aprovada, a assinatura é encerrada em ${days(daysLeft)}.`,
    fix: 'Atualizar o cartão encerra o assunto, e a próxima tentativa passa sozinha:',
    fixConfirm: ONE_APPROVAL,
    stop: 'Se a sua intenção era parar, você não precisa fazer nada. Deixe como está e a assinatura se encerra sozinha.',
  },

  restart: {
    subject: (plan) => (plan ? `Seu plano ${plan} do MCPEmails terminou` : 'Seu plano do MCPEmails terminou'),
    title: 'Seu plano terminou',
    lead: (plan) =>
      `${plan ? `Seu plano ${plan}` : 'Seu plano do MCPEmails'} terminou porque o pagamento com cartão não passou, mesmo depois das tentativas automáticas.`,
    free: 'Sua conta agora está no Free. Você pode continuar usando assim.',
    priceKept: (amount, interval) =>
      `Se quiser o plano de volta, este link o reinicia pelo preço que você tinha, ${amount} por ${interval === 'year' ? 'ano' : 'mês'}. Leva cerca de um minuto, e você pode usar outro cartão.`,
    priceKeptNoAmount:
      'Se quiser o plano de volta, este link o reinicia pelo preço que você tinha. Leva cerca de um minuto, e você pode usar outro cartão.',
    priceShown:
      'Se quiser o plano de volta, este link o reinicia. A página de pagamento mostra o preço antes de você pagar, e você pode usar outro cartão.',
    noAction: 'Se não quiser o plano de volta, não precisa fazer nada.',
    cta: (plan) => (plan ? `Reiniciar o ${plan}` : 'Reiniciar o plano'),
  },

  planEnding: {
    subject: (plan, endsOn) =>
      plan ? `Seu plano ${plan} do MCPEmails termina em ${endsOn}` : `Seu plano do MCPEmails termina em ${endsOn}`,
    title: (endsOn) => `Seu plano termina em ${endsOn}`,
    lead: (plan, endsOn) =>
      `${SeuPlano(plan)} termina em ${endsOn}, como você programou. Até lá, tudo continua funcionando como hoje.`,
    backToFree: 'Depois disso, sua conta volta para o Free.',
    allowance: (actions) => `O Free inclui ${actions} ações de e-mail por mês.`,
    keepText: 'Para manter seu plano, um clique na sua página de cobrança remove o término programado:',
    pauseText: 'Ou pause por até 3 meses. Depois da pausa, a cobrança volta sozinha:',
    nothingToDo: 'Se encerrar é mesmo o que você quer, não precisa fazer nada.',
    endsOnLabel: 'Termina em',
    keepCta: 'Manter meu plano',
    pauseLabel: 'Pausar em vez disso',
  },

  usage: {
    counted: (used, cap) => `${used} de ${cap} ações de e-mail`,
    usedOf: (used, cap) => `${used} de ${cap}`,
    usedLabel: 'Usadas',
    resetsOnLabel: 'Reinicia em',
    resumesOnLabel: 'Volta em',
    automationLabel: 'Automação',
    unnamedAutomation: 'Automação sem nome',
    usedLine: (used, cap, resetsOn) => `Usadas: ${used} de ${cap}. Reinicia em ${resetsOn}.`,
    keeps: 'A lista de caixas de entrada, o painel e os seus dados não são afetados. Nada é excluído.',
    onUsagePage: 'A contagem e a data de reinício estão na página Uso:',
    openUsage: 'Abrir Uso',
    onAutomationsPage: 'A regra está na página Automações:',
    openAutomations: 'Abrir Automações',
    upgradeLine: (monthly) => `O Personal remove o limite mensal por ${monthly} por mês.`,

    warning: {
      subject: (used, cap) => `${used} de ${cap} ações de e-mail usadas neste mês`,
      leadControl: (used, cap, resetsOn) =>
        `${used} de ${cap} ações de e-mail foram usadas neste mês no seu espaço de trabalho Free. A contagem reinicia em ${resetsOn}.`,
      whatStops: (cap) => `O que para ao chegar a ${cap}`,
      stops: (cap, resetsOn) =>
        `Ao chegar a ${cap}, as ações de e-mail são recusadas até o reinício, e as automações pausam e voltam automaticamente em ${resetsOn}.`,
      whatDoesNot: 'O que não para',
      currentCount: 'A contagem atual está na página Uso:',
      ctaControl: 'Ver a contagem atual',
      lead: (used, cap, resetsOn) =>
        `${used} de ${cap} ações de e-mail foram usadas neste mês no seu espaço de trabalho Free. Ao chegar a ${cap}, as ações de e-mail são recusadas até a contagem reiniciar em ${resetsOn}, e as automações ficam pausadas até lá.`,
      after: (cap, resetsOn) =>
        `Se você não fizer nada, tudo continua funcionando até ${cap}, e a contagem reinicia em ${resetsOn}. Nada é excluído.`,
    },
    limit: {
      subject: (used, cap, resetsOn) => `${used} de ${cap} ações de e-mail usadas, em pausa até ${resetsOn}`,
      leadControl: (used, cap, resetsOn) =>
        `${used} de ${cap} ações de e-mail foram usadas neste mês no seu espaço de trabalho Free, então as ações de e-mail são recusadas até a contagem reiniciar em ${resetsOn}. Tentar de novo antes disso não adianta.`,
      automationsControl: (resetsOn) => `As automações estão pausadas e voltam automaticamente em ${resetsOn}.`,
      ctaControl: 'Ver a página Uso',
      lead: (cap, resetsOn) =>
        `Todas as ${cap} ações de e-mail do seu espaço de trabalho Free já foram usadas neste mês, então as ações de e-mail são recusadas até a contagem reiniciar em ${resetsOn}. Tentar de novo antes disso não adianta.`,
      after: (resetsOn) =>
        `Se você esperar, as ações de e-mail e as automações pausadas voltam sozinhas em ${resetsOn}. A lista de caixas de entrada, o painel e os seus dados não são afetados, e nada é excluído.`,
    },
    automation: {
      subject: (rule, resetsOn) => `Automação "${rule}" pausada até ${resetsOn}`,
      title: (resetsOn) => `Automação pausada até ${resetsOn}`,
      lead: (rule, used, cap, resetsOn) =>
        `A automação "${rule}", assim como qualquer outra automação deste espaço de trabalho, está pausada porque o espaço de trabalho atingiu a cota mensal (${used} de ${cap} ações de e-mail). Elas voltam automaticamente em ${resetsOn}.`,
      keepsControl:
        'Nada foi excluído. Suas regras, as configurações delas e tudo o que já fizeram continuam iguais, e nenhuma outra parte da conta é afetada.',
      ctaControl: 'Ver a automação',
      after: (resetsOn) =>
        `Se você esperar, elas voltam sozinhas em ${resetsOn}. Suas regras, as configurações delas e tudo o que já fizeram continuam iguais.`,
    },

    promote: {
      headingWarning: (cap) => `Evite a pausa ao chegar a ${cap}`,
      heading: 'Continue hoje mesmo',
      pitchWarning: (monthly, cap) =>
        `O Personal remove o limite mensal por ${monthly} por mês, então nada é pausado ao chegar a ${cap}.`,
      pitch: (monthly) => `O Personal remove o limite mensal por ${monthly} por mês.`,
      cta: (monthly) => `Fazer upgrade para o Personal, ${monthly} por mês`,
      bulletNoCap: 'Sem limite mensal de ações de e-mail',
      bulletInboxes: (inboxes) => `Até ${inboxes} caixas de entrada`,
      bulletCancel: 'Cancele quando quiser na página de cobrança',
      yearly: (price, saving) =>
        `Prefere pagar por ano? ${price} por ano${saving ? `, ${saving}% a menos que no mensal` : ''}.`,
      payYearly: 'Pagar por ano',
      unsubReason:
        'Você está recebendo este e-mail porque seu espaço de trabalho Free está perto da cota mensal ou já a atingiu.',
      unsubLabel: 'Cancelar o recebimento de ofertas e dicas',
      unsubAfter: 'Os avisos de cota e de cobrança continuam chegando, sem ofertas.',
    },
    notice: {
      heading: 'Suas opções',
      waitWarning: (cap, resetsOn) =>
        `Não fazer nada: tudo continua funcionando até ${cap}, e a contagem reinicia em ${resetsOn}.`,
      waitAutomations: (resetsOn) => `Esperar: as automações voltam sozinhas em ${resetsOn}.`,
      waitActions: (resetsOn) => `Esperar: as ações de e-mail voltam sozinhas em ${resetsOn}.`,
      paid: (monthly) => `Ou remover o limite mensal agora com o Personal, ${monthly} por mês:`,
      switchLabel: 'Mudar para o Personal',
    },
  },

  /** Automations that switched themselves off after repeated failures. */
  automationOff: {
    subject: (count, rule) =>
      count === 1
        ? `A automação "${rule}" foi desativada automaticamente`
        : `${count} das suas automações foram desativadas automaticamente`,
    title: (count) =>
      count === 1
        ? 'Uma automação foi desativada automaticamente'
        : `${count} automações foram desativadas automaticamente`,
    lead: (count, rule) =>
      count === 1
        ? `A automação "${rule}" parou depois de cinco execuções com falha seguidas. Ela não está processando novos e-mails.`
        : `${count} automações pararam, cada uma depois de cinco execuções com falha seguidas. Elas não estão processando novos e-mails.`,
    more: (count) => `e mais ${count}`,
    whyHeading: 'Por quê',
    causes: {
      connection: 'A conexão do seu app de IA foi encerrada. Reconecte o MCPEmails no app de IA.',
      key: 'A chave de API usada foi revogada ou não tem permissão para a ação ou para a caixa de entrada. Escolha uma chave que funcione.',
      inbox: 'A caixa de entrada usada não está mais disponível.',
      search: 'Não foi possível pesquisar na caixa de correio. Verifique a conexão da caixa de entrada.',
      folder: 'A pasta de destino não foi encontrada na caixa de correio.',
      settings: 'As configurações salvas não são mais válidas. Edite e salve de novo.',
      unknown: 'O histórico de execuções na página Automações mostra o que aconteceu.',
    },
    restart: (count) =>
      count === 1
        ? 'Ela fica desativada até você corrigir a causa e ativá-la de novo na página Automações. Nada foi excluído: a regra e as configurações dela continuam iguais.'
        : 'Elas ficam desativadas até você corrigir a causa e ativá-las de novo na página Automações. Nada foi excluído: as regras e as configurações delas continuam iguais.',
    cta: 'Abrir Automações',
  },

  dunning1: {
    subject: 'Seu pagamento do MCPEmails não foi concluído',
    title: 'Seu pagamento não foi concluído',
    lead: (plan, amount) =>
      amount
        ? `Seu banco recusou o cartão que temos cadastrado, então a renovação do ${seuPlano(plan)}, de ${amount}, não foi concluída.`
        : `Seu banco recusou o cartão que temos cadastrado, então a renovação do ${seuPlano(plan)} não foi concluída.`,
    running:
      'Seu plano continua funcionando e seu agente não perdeu nada. Mantemos o acesso pago enquanto tentamos o cartão de novo, então não há pressa na próxima hora.',
    keepsFailingHeading: 'Se continuar falhando',
    keepsFailing: (windowDays) =>
      `Tentamos cobrar o cartão de novo automaticamente ${retryWindow(windowDays)}. Se a cobrança nunca passar, a assinatura é encerrada.`,
    fixHeading: 'Resolva em cerca de um minuto',
    fix: 'Atualize o cartão e a próxima tentativa passa sozinha. Você não precisa nos avisar.',
    stop: STOP_QUIETLY,
  },

  dunning3: {
    subject: 'O cartão da sua conta do MCPEmails continua sendo recusado',
    title: 'O cartão continua sendo recusado',
    lead: (plan, amount) =>
      amount
        ? `Três dias depois, o pagamento de ${amount} do ${seuPlano(plan)} ainda não passou.`
        : `Três dias depois, a renovação do ${seuPlano(plan)} ainda não passou.`,
    stillRunning: (daysLeft) =>
      `Seu plano continua funcionando. Não cortamos o acesso enquanto tentamos o cartão de novo, e ainda restam ${days(daysLeft)} de tentativas.`,
    fixLine: 'Atualizar o cartão resolve tudo, e a próxima tentativa passa automaticamente:',
    stop: STOP_PAYING,
  },

  dunning7: {
    subject: 'Uma semana de pagamentos recusados na sua conta do MCPEmails',
    title: 'Uma semana de pagamentos recusados',
    lead: (plan, daysLeft) =>
      `Faz uma semana que o cartão do ${seuPlano(plan)} é recusado, e restam ${days(daysLeft)} de tentativas antes de a assinatura ser encerrada.`,
    fixLine: 'Atualizar o cartão encerra o assunto:',
  },

  closed: {
    subject: 'Último aviso sobre o seu pagamento do MCPEmails',
    title: 'Último aviso sobre o seu pagamento',
    lead: (plan) =>
      `Este é o último e-mail sobre o cartão recusado do ${seuPlano(plan)}. As tentativas terminaram, então a assinatura está sendo encerrada.`,
    restartLine: 'Se você ainda quer o plano, este link o inicia de novo em cerca de um minuto:',
    price:
      'E se foi o preço que deixou de fazer sentido, diga isso em uma resposta. Do tamanho que somos, isso é uma conversa, não um formulário.',
    cta: 'Iniciar o plano de novo',
  },

  cardExpiry: {
    subjectSoon: 'Seu cartão no MCPEmails vence na semana que vem',
    subject: 'O cartão da sua conta do MCPEmails vence no mês que vem',
    titleSoon: 'Seu cartão vence na semana que vem',
    title: 'Seu cartão vence no mês que vem',
    cardName: (brand, last4) => `${brand} com final ${last4}`,
    lead: (o) => {
      const card = o.card ? `Seu cartão ${o.card}` : 'O cartão da sua conta';
      const when = o.expiryMonth ? `vence no fim de ${o.expiryMonth}` : 'está prestes a vencer';
      return `Não há nada de errado. ${card} ${when}, e o ${seuPlano(o.plan)} é renovado nele.`;
    },
    nudgeSoon:
      'Depois disso, a renovação será recusada e teremos de escrever para você sobre isso, um e-mail pior do que este.',
    nudge: 'Se você trocar agora, a renovação simplesmente passa e você não recebe nenhum aviso nosso sobre isso.',
    updateHere: 'Atualize aqui:',
    cardLabel: 'Cartão',
    expiresLabel: 'Validade',
    renewsAtLabel: 'Valor da renovação',
  },

  cancel: {
    subject: 'Seu cancelamento do MCPEmails está confirmado',
    title: 'Seu cancelamento está confirmado',
    lead: (plan, endsOn) =>
      `Você cancelou o ${seuPlano(plan)}. ${
        endsOn
          ? `Ele continua ativo até ${endsOn}, período que você já pagou.`
          : 'Ele continua ativo até o fim do período que você já pagou.'
      }`,
    parking:
      'Quando seu plano terminar, uma caixa de entrada continua ativa no Free e as outras ficam pausadas, não excluídas. Elas voltam se você assinar de novo.',
    withdrawalMaybe:
      'Se a sua primeira cobrança foi há menos de 14 dias, você também pode desistir do contrato e nós reembolsamos essa cobrança integralmente',
    withdrawalInWindow:
      'Sua primeira cobrança foi há menos de 14 dias, então você também pode desistir do contrato e nós reembolsamos essa cobrança integralmente',
    reasonLead: 'Se quiser nos contar o motivo, um clique basta:',
    reasonLeadReply: 'Se quiser nos contar o motivo, é só responder a este e-mail.',
    replyLine: 'Ou é só responder a este e-mail.',
    keep: (endsOn) =>
      endsOn
        ? `Se mudar de ideia antes de ${endsOn}, você pode manter seu plano com um clique na sua página de cobrança:`
        : 'Se mudar de ideia, você pode manter seu plano com um clique na sua página de cobrança:',
    offerPauseOrSmaller: (smallerPlan) =>
      `Se você só precisa de uma pausa ou de um plano menor: dá para pausar por até 3 meses, ou mudar para o ${smallerPlan}, na sua página de cobrança. Qualquer uma das opções substitui este cancelamento.`,
    offerPause:
      'Se você só precisa de uma pausa: dá para pausar por até 3 meses na sua página de cobrança. Isso substitui este cancelamento.',
    reasons: {
      too_expensive: 'Caro demais',
      not_using_enough: 'Não uso o suficiente',
      missing_feature: 'Falta um recurso',
      reliability: 'Problemas de conexão ou confiabilidade',
      switched_tool: 'Mudei para outra ferramenta',
      temporary_need: 'Só precisei por um tempo',
      other: 'Outro',
    },
  },

  pauseStarted: {
    subject: (startsOn) =>
      startsOn ? `Seu plano do MCPEmails fica pausado a partir de ${startsOn}` : 'Seu plano do MCPEmails está pausado',
    title: 'Seu plano está pausado',
    lead: (plan) => `Você pausou o ${seuPlano(plan)}. Veja o que isso significa.`,
    replaced:
      'Esta pausa substitui o cancelamento que você tinha programado, então sua assinatura continua depois dela.',
    untilStart: (startsOn) =>
      startsOn
        ? `Até ${startsOn} nada muda: você mantém o plano que já pagou.`
        : 'Até o fim do período que você já pagou, nada muda.',
    whileHeading: 'Enquanto o plano está pausado',
    whileInbox:
      'Uma caixa de entrada continua ativa, a que você escolheu. As outras ficam pausadas, não excluídas, e voltam quando a cobrança for retomada.',
    whileAllowance: (actions) =>
      `Você tem a cota do Free de ${actions} ações de e-mail por mês, contadas a partir do dia em que a pausa começa.`,
    whileScheduled: 'Os envios que você agendou antes da pausa saem normalmente, como planejado.',
    whileKeys: 'Suas chaves de API, conexões e configurações continuam exatamente como estão.',
    resumes: (resumesOn, amount) =>
      resumesOn && amount
        ? `A cobrança volta automaticamente em ${resumesOn}, no valor de ${amount}. Enviaremos um e-mail 3 dias antes.`
        : resumesOn
          ? `A cobrança volta automaticamente em ${resumesOn}. Enviaremos um e-mail 3 dias antes.`
          : 'A cobrança volta automaticamente no fim da pausa. Enviaremos um e-mail 3 dias antes.',
    options: 'Você pode retomar antes, estender a pausa ou cancelar quando quiser na sua página de cobrança:',
    pauseStartsLabel: 'Início da pausa',
    thenBilledLabel: 'Valor cobrado depois',
  },

  annualRenewal: {
    subject: (plan, renewsOn) =>
      plan
        ? `Seu plano ${plan} do MCPEmails será renovado em ${renewsOn}`
        : `Seu plano do MCPEmails será renovado em ${renewsOn}`,
    title: 'Seu plano anual será renovado em breve',
    lead: (plan, renewsOn, amount) =>
      `${SeuPlano(plan)} é cobrado uma vez por ano e será renovado em ${renewsOn}. Nesse dia, cobraremos ${amount} na forma de pagamento cadastrada.`,
    nothing: 'Se quiser mantê-lo, não precisa fazer nada.',
    cancelText: (renewsOn) =>
      `Se preferir não renovar, cancele antes de ${renewsOn} na sua página de cobrança. Seu plano continua ativo até essa data.`,
    monthlyText: (renewsOn) =>
      `Para pagar por mês, mude antes de ${renewsOn}. Você vê o valor exato antes de qualquer alteração.`,
    planBilledYearly: (plan) => `${plan}, cobrança anual`,
    renewsOnLabel: 'Renovação em',
  },

  pauseEnding: {
    subject: (resumesOn) =>
      resumesOn ? `Seu plano do MCPEmails volta em ${resumesOn}` : 'Seu plano do MCPEmails volta em breve',
    title: 'Seu plano volta em breve',
    lead: (plan, resumesOn, amount) =>
      resumesOn && amount
        ? `Sua pausa termina em breve. A cobrança do ${seuPlano(plan)} volta em ${resumesOn}, no valor de ${amount}.`
        : resumesOn
          ? `Sua pausa termina em breve. A cobrança do ${seuPlano(plan)} volta em ${resumesOn}.`
          : `Sua pausa termina em breve, e a cobrança do ${seuPlano(plan)} volta quando ela acabar.`,
    nothing:
      'Se quiser continuar, não precisa fazer nada: seu plano e as caixas de entrada pausadas voltam sozinhos.',
    options:
      'Se preferir não continuar ainda, você pode estender a pausa ou cancelar antes dessa data na sua página de cobrança:',
  },

  winback14: {
    subject: 'Sua configuração do MCPEmails continua aqui',
    title: 'Sua configuração continua aqui',
    lead: (plan) => `Faz umas duas semanas que o ${seuPlano(plan)} terminou.`,
    stillThere:
      'Suas conexões de caixas de entrada, chaves de API e configurações continuam todas na conta. Nada foi excluído, então retomar leva um clique, e não uma nova configuração.',
    tellMe:
      'Se o produto não fazia o que você precisava, eu sinceramente prefiro saber disso a ter você de volta. Responda e me conte o que faltou.',
    cta: 'Retomar de onde parou',
  },

  winback30: {
    subject: 'Último e-mail do MCPEmails',
    title: 'Último e-mail do MCPEmails',
    lead: 'Este é o último. Depois dele, você não terá mais notícias minhas, a menos que escreva primeiro ou que aconteça algo na sua conta que você precise saber.',
    stays:
      'Sua conta e suas conexões de caixas de entrada continuam onde estão, sem custo, no plano Free. Isso não expira, e você não precisa fazer nada.',
    back: 'Se um dia quiser o plano pago de volta, ele está aqui, e se quiser me contar o que deu errado, é só responder a este e-mail.',
    cta: 'Ver os planos',
  },

  pass: {
    subjectEnding: (endsOn) => `Seu passe Personal do MCPEmails termina em ${endsOn}`,
    subjectEnded: 'Seu passe Personal do MCPEmails terminou',
    titleEnding: (endsOn) => `Seu passe Personal termina em ${endsOn}`,
    titleEnded: 'Seu passe Personal terminou',
    leadEnding: (endsOn, free) =>
      `Seu passe Personal termina em ${endsOn}. Depois disso, este espaço de trabalho volta para o Free: ${freeAfterPass(free)}. Suas caixas de entrada, rascunhos e configurações continuam.`,
    leadEnded: (endsOn, free) =>
      `Seu passe Personal terminou em ${endsOn}, e o espaço de trabalho está no Free: ${freeAfterPass(free)}. Suas caixas de entrada, rascunhos e configurações continuam.`,
    askEnding: 'Para manter o Personal, escolha uma destas opções. Nada acontece se você não escolher.',
    askEnded: 'Para voltar ao Personal, escolha uma destas opções. Este é o único e-mail sobre isso.',
    optionMonthly: (price, firstChargeOn) =>
      `Assinar mensal, ${price} por mês${firstChargeOn ? `, primeira cobrança em ${firstChargeOn}` : ''}`,
    optionYearly: (price, firstChargeOn) =>
      `Anual, ${price} por ano${firstChargeOn ? `, primeira cobrança em ${firstChargeOn}` : ''}`,
    optionAgain: (price) => `Mais 3 meses, ${price}, pago uma vez`,
  },
};
