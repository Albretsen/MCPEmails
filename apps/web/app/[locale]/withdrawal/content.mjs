// Copy for /withdrawal, in every locale.
//
// Kept next to the page rather than in messages/: a messages/ namespace is
// serialised into every marketing page, and this copy is only read here.
//
// What this page is: the withdrawal notice and the model withdrawal form of
// Directive 2011/83/EU Annex I (A) and (B), adapted to a service that starts
// at checkout and is bought either as a subscription or as the non-renewing
// 3-month Personal pass (one payment). The refund promise matches sections
// 5.4 and 5.8 of the terms (messages/<locale>/terms.json,
// plansAndPayment.p54b and p58): a subscription's first charge, or the whole
// pass payment, is refunded in full, so the "proportionate amount" clause of
// the model notice is deliberately left out. Change them together.
//
// Tokens, filled by the page: {entity} {address} {email} {cancelLink} {terms}.
// In `form.lines` they are filled as plain text, because the form is meant to
// be copied.

const en = {
  meta: {
    title: 'Right of withdrawal',
    description:
      'How to withdraw from an MCPEmails subscription or 3-month pass within 14 days, the refund you get, and a model withdrawal form.',
  },
  eyebrow: 'Legal',
  title: 'Right of withdrawal',
  lead:
    'If you are a consumer, you can withdraw from a new MCPEmails subscription or 3-month pass within 14 days without giving a reason. Below is the formal notice, followed by a form you can copy.',
  notice: {
    h: 'Withdrawal notice',
    paras: [
      'You have the right to withdraw from this contract within 14 days without giving any reason.',
      'The withdrawal period expires 14 days after the day the contract was concluded, which is the day you completed checkout.',
      'To exercise the right of withdrawal, you must inform us ({entity}, {address}, {email}) of your decision to withdraw from this contract by a clear statement, for example an email. You can use the online form at {cancelLink} or the model withdrawal form below, but you do not have to.',
      'To meet the withdrawal deadline, it is sufficient for you to send your notice before the withdrawal period has expired.',
    ],
  },
  effects: {
    h: 'Effects of withdrawal',
    paras: [
      'If you withdraw from this contract, we will reimburse all payments received from you without undue delay, and in any event no later than 14 days from the day we are informed of your decision. We use the same means of payment you used for the original transaction, unless you have expressly agreed otherwise. You will not be charged any fees for the reimbursement.',
      'Your plan starts as soon as checkout completes, so the service begins during the withdrawal period. We still refund in full, as sections 5.4 and 5.8 of our {terms} promise: the first charge of a subscription, or the whole payment for a 3-month pass. We do not charge for the days you used.',
    ],
  },
  form: {
    h: 'Model withdrawal form',
    intro: 'Complete and return this form only if you wish to withdraw from the contract.',
    lines: [
      'To: {entity}, {address}, {email}',
      'I hereby give notice that I withdraw from my contract for the provision of the following service: MCPEmails subscription (plan: ______) or MCPEmails 3-month pass (delete as appropriate)',
      'Ordered on: ______',
      'Name of consumer: ______',
      'Address of consumer: ______',
      'Email address of the MCPEmails account: ______',
      'Signature of consumer (only if this form is sent on paper): ______',
      'Date: ______',
    ],
  },
  cancelling: {
    h: 'Cancelling at any other time',
    para:
      'You can cancel at any time, inside or outside the 14 days. Cancelling stops the next renewal, and your plan stays active until the end of the period you have paid for. Cancel from your dashboard, or without logging in at {cancelLink}. A 3-month pass does not renew, so there is nothing to cancel: it ends on the date shown at checkout, and your workspace returns to the Free plan.',
  },
  cta: 'Withdraw online',
  termsLabel: 'terms of service',
};

const nb = {
  meta: {
    title: 'Angrerett',
    description:
      'Slik går du fra et MCPEmails-abonnement eller et 3-månederspass innen 14 dager, hva du får tilbake, og et standardskjema for angrerett.',
  },
  eyebrow: 'Juridisk',
  title: 'Angrerett',
  lead:
    'Er du forbruker, kan du gå fra et nytt MCPEmails-abonnement eller et 3-månederspass innen 14 dager uten å oppgi grunn. Under finner du angrerettsinformasjonen og et skjema du kan kopiere.',
  notice: {
    h: 'Angrerettsinformasjon',
    paras: [
      'Du har rett til å gå fra denne avtalen innen 14 dager uten å oppgi noen grunn.',
      'Angrefristen utløper 14 dager etter den dagen avtalen ble inngått, altså dagen du fullførte betalingen.',
      'For å bruke angreretten må du gi oss ({entity}, {address}, {email}) en utvetydig melding om at du vil gå fra avtalen, for eksempel en e-post. Du kan bruke nettskjemaet på {cancelLink} eller standardskjemaet for angrerett nedenfor, men du må ikke.',
      'Det er nok at du sender meldingen før angrefristen har gått ut.',
    ],
  },
  effects: {
    h: 'Virkninger av å gå fra avtalen',
    paras: [
      'Går du fra avtalen, betaler vi tilbake alt du har betalt oss uten unødig opphold, og senest 14 dager etter at vi fikk beskjed om at du går fra avtalen. Vi bruker samme betalingsmiddel som du brukte da du betalte, med mindre du uttrykkelig har avtalt noe annet. Tilbakebetalingen koster deg ingenting.',
      'Planen starter så snart betalingen er fullført, så tjenesten begynner i angrefristen. Vi betaler likevel tilbake alt, slik punkt 5.4 og 5.8 i {terms} lover: den første belastningen for et abonnement, eller hele betalingen for et 3-månederspass. Vi tar ikke betalt for dagene du brukte.',
    ],
  },
  form: {
    h: 'Standardskjema for angrerett',
    intro: 'Fyll ut og send dette skjemaet bare hvis du vil gå fra avtalen.',
    lines: [
      'Til: {entity}, {address}, {email}',
      'Jeg meddeler herved at jeg ønsker å gå fra min avtale om levering av følgende tjeneste: MCPEmails-abonnement (plan: ______) eller MCPEmails 3-månederspass (stryk det som ikke passer)',
      'Bestilt den: ______',
      'Forbrukerens navn: ______',
      'Forbrukerens adresse: ______',
      'E-postadressen til MCPEmails-kontoen: ______',
      'Forbrukerens underskrift (bare hvis skjemaet sendes på papir): ______',
      'Dato: ______',
    ],
  },
  cancelling: {
    h: 'Oppsigelse ellers',
    para:
      'Du kan si opp når som helst, innenfor eller utenfor de 14 dagene. Oppsigelsen stopper neste fornyelse, og planen er aktiv ut perioden du har betalt for. Si opp fra dashbordet, eller uten å logge inn på {cancelLink}. Et 3-månederspass fornyes ikke, så det er ingenting å si opp: det slutter på datoen som ble vist ved kjøpet, og arbeidsområdet går tilbake til gratisplanen.',
  },
  cta: 'Gå fra avtalen på nett',
  termsLabel: 'vilkårene',
};

const es = {
  meta: {
    title: 'Derecho de desistimiento',
    description:
      'Cómo desistir de una suscripción a MCPEmails o de un pase de 3 meses en 14 días, el reembolso que recibes y un modelo de formulario de desistimiento.',
  },
  eyebrow: 'Legal',
  title: 'Derecho de desistimiento',
  lead:
    'Si eres consumidor, puedes desistir de una nueva suscripción a MCPEmails o de un pase de 3 meses en un plazo de 14 días sin dar ninguna razón. Abajo tienes la información formal y un formulario que puedes copiar.',
  notice: {
    h: 'Información sobre el desistimiento',
    paras: [
      'Tienes derecho a desistir del presente contrato en un plazo de 14 días sin necesidad de justificación.',
      'El plazo de desistimiento expira a los 14 días del día de la celebración del contrato, es decir, el día en que completaste el pago.',
      'Para ejercer el derecho de desistimiento, debes notificarnos ({entity}, {address}, {email}) tu decisión de desistir del contrato mediante una declaración inequívoca, por ejemplo un correo electrónico. Puedes usar el formulario en línea de {cancelLink} o el modelo de formulario de desistimiento que figura a continuación, aunque su uso no es obligatorio.',
      'Para cumplir el plazo de desistimiento, basta con que envíes tu comunicación antes de que venza el plazo.',
    ],
  },
  effects: {
    h: 'Consecuencias del desistimiento',
    paras: [
      'En caso de desistimiento, te devolveremos todos los pagos recibidos de ti sin ninguna demora indebida y, en todo caso, a más tardar 14 días a partir de la fecha en que se nos informe de tu decisión. Utilizaremos el mismo medio de pago que empleaste para la transacción inicial, salvo que hayas dispuesto expresamente lo contrario, y no incurrirás en ningún gasto como consecuencia del reembolso.',
      'Tu plan empieza en cuanto se completa el pago, así que el servicio comienza durante el plazo de desistimiento. Aun así, reembolsamos el importe completo, como prometen las secciones 5.4 y 5.8 de nuestros {terms}: el primer cargo de una suscripción o el pago completo de un pase de 3 meses. No cobramos los días que usaste.',
    ],
  },
  form: {
    h: 'Modelo de formulario de desistimiento',
    intro: 'Cumplimenta y envía este formulario solo si deseas desistir del contrato.',
    lines: [
      'A la atención de: {entity}, {address}, {email}',
      'Por la presente les comunico que desisto de mi contrato de prestación del siguiente servicio: suscripción a MCPEmails (plan: ______) o pase de 3 meses de MCPEmails (táchese lo que no proceda)',
      'Pedido el: ______',
      'Nombre del consumidor: ______',
      'Domicilio del consumidor: ______',
      'Correo electrónico de la cuenta de MCPEmails: ______',
      'Firma del consumidor (solo si el formulario se presenta en papel): ______',
      'Fecha: ______',
    ],
  },
  cancelling: {
    h: 'Cancelar en cualquier otro momento',
    para:
      'Puedes cancelar en cualquier momento, dentro o fuera de los 14 días. La cancelación detiene la próxima renovación y tu plan sigue activo hasta el final del periodo que ya has pagado. Cancela desde tu panel o sin iniciar sesión en {cancelLink}. Un pase de 3 meses no se renueva, así que no hay nada que cancelar: termina en la fecha que se mostró al pagar y tu espacio de trabajo vuelve al plan Gratis.',
  },
  cta: 'Desistir en línea',
  termsLabel: 'términos del servicio',
};

const fr = {
  meta: {
    title: 'Droit de rétractation',
    description:
      "Comment vous rétracter d'un abonnement MCPEmails ou d'un pass de 3 mois sous 14 jours, le remboursement prévu et un modèle de formulaire.",
  },
  eyebrow: 'Juridique',
  title: 'Droit de rétractation',
  lead:
    "Si vous êtes un consommateur, vous pouvez vous rétracter d'un nouvel abonnement MCPEmails ou d'un pass de 3 mois sous 14 jours sans avoir à vous justifier. Vous trouverez ci-dessous l'information officielle, puis un formulaire à copier.",
  notice: {
    h: "Informations concernant l'exercice du droit de rétractation",
    paras: [
      'Vous avez le droit de vous rétracter du présent contrat sans donner de motif dans un délai de 14 jours.',
      "Le délai de rétractation expire 14 jours après le jour de la conclusion du contrat, c'est-à-dire le jour où vous avez finalisé le paiement.",
      "Pour exercer le droit de rétractation, vous devez nous notifier ({entity}, {address}, {email}) votre décision de rétractation du présent contrat au moyen d'une déclaration dénuée d'ambiguïté, par exemple un e-mail. Vous pouvez utiliser le formulaire en ligne sur {cancelLink} ou le modèle de formulaire de rétractation ci-dessous, mais ce n'est pas obligatoire.",
      "Pour que le délai de rétractation soit respecté, il suffit que vous transmettiez votre communication avant l'expiration du délai.",
    ],
  },
  effects: {
    h: 'Effets de la rétractation',
    paras: [
      "En cas de rétractation de votre part du présent contrat, nous vous rembourserons tous les paiements reçus de vous sans retard excessif et, en tout état de cause, au plus tard 14 jours à compter du jour où nous sommes informés de votre décision. Nous procéderons au remboursement en utilisant le même moyen de paiement que celui que vous avez utilisé pour la transaction initiale, sauf si vous convenez expressément d'un moyen différent. Ce remboursement n'occasionnera aucun frais pour vous.",
      "Votre formule démarre dès que le paiement est finalisé, donc le service commence pendant le délai de rétractation. Nous remboursons malgré tout l'intégralité, comme le promettent les sections 5.4 et 5.8 de nos {terms} : le premier prélèvement d'un abonnement, ou la totalité du paiement d'un pass de 3 mois. Nous ne facturons pas les jours utilisés.",
    ],
  },
  form: {
    h: 'Modèle de formulaire de rétractation',
    intro: 'Veuillez compléter et renvoyer le présent formulaire uniquement si vous souhaitez vous rétracter du contrat.',
    lines: [
      "À l'attention de : {entity}, {address}, {email}",
      'Je vous notifie par la présente ma rétractation du contrat portant sur la prestation de services ci-dessous : abonnement MCPEmails (formule : ______) ou pass de 3 mois MCPEmails (rayer la mention inutile)',
      'Commandé le : ______',
      'Nom du consommateur : ______',
      'Adresse du consommateur : ______',
      'Adresse e-mail du compte MCPEmails : ______',
      'Signature du consommateur (uniquement en cas de notification du présent formulaire sur papier) : ______',
      'Date : ______',
    ],
  },
  cancelling: {
    h: 'Résilier à tout autre moment',
    para:
      "Vous pouvez résilier à tout moment, pendant ou après les 14 jours. La résiliation arrête le prochain renouvellement, et votre formule reste active jusqu'à la fin de la période déjà payée. Résiliez depuis votre tableau de bord, ou sans vous connecter sur {cancelLink}. Un pass de 3 mois ne se renouvelle pas, il n'y a donc rien à résilier : il prend fin à la date indiquée lors du paiement, et votre espace de travail repasse au plan gratuit.",
  },
  cta: 'Se rétracter en ligne',
  termsLabel: "conditions d'utilisation",
};

const zh = {
  meta: {
    title: '撤回权',
    description: 'MCPEmails 撤回权：消费者可以在付款之日起 14 天内撤回新的订阅或 3 个月通行证，无需说明理由。订阅退还首笔费用，通行证退还全部费用，按原支付方式退回，不收任何费用。页面附有可以复制的撤回表格范本。',
  },
  eyebrow: '法律',
  title: '撤回权',
  lead: '如果你是消费者，你可以在 14 天内撤回新的 MCPEmails 订阅或 3 个月通行证，无需说明理由。下面是正式通知，以及一份可以复制的表格。',
  notice: {
    h: '撤回通知',
    paras: [
      '你有权在 14 天内撤回本合同，无需说明任何理由。',
      '撤回期在合同订立之日（即你完成付款之日）起 14 天后届满。',
      '如需行使撤回权，你必须以明确的声明（例如电子邮件）告知我们（{entity}，{address}，{email}）你决定撤回本合同。你可以使用 {cancelLink} 上的在线表格或下方的撤回表格范本，但这不是必需的。',
      '只要你在撤回期届满前发出通知，即视为在期限内行使了撤回权。',
    ],
  },
  effects: {
    h: '撤回的效力',
    paras: [
      '如果你撤回本合同，我们将在得知你的撤回决定之日起不无故拖延地、且最迟在 14 天内退还你支付的全部款项。我们将使用你原交易所用的同一支付方式退款，除非你另有明确约定。退款不会向你收取任何费用。',
      '你的套餐在付款完成后立即生效，因此服务在撤回期内就已开始。我们仍会按照{terms}第 5.4 节和第 5.8 节的承诺全额退款：订阅退还首笔费用，3 个月通行证退还全部费用。我们不对你已使用的天数收费。',
    ],
  },
  form: {
    h: '撤回表格范本',
    intro: '仅在你希望撤回合同时填写并发送此表格。',
    lines: [
      '致：{entity}，{address}，{email}',
      '本人特此通知，撤回本人关于提供以下服务的合同：MCPEmails 订阅（套餐：______）或 MCPEmails 3 个月通行证（请删去不适用的一项）',
      '订购日期：______',
      '消费者姓名：______',
      '消费者地址：______',
      'MCPEmails 账户的电子邮件地址：______',
      '消费者签名（仅在以纸质形式发送本表格时需要）：______',
      '日期：______',
    ],
  },
  cancelling: {
    h: '在其他时间取消',
    para: '你可以随时取消，无论是否在 14 天内。取消会停止下一次续订，你的套餐在已付费期间结束前保持有效。你可以在控制台中取消，也可以无需登录在 {cancelLink} 取消。3 个月通行证不会续订，因此无需取消：它会在付款时显示的日期结束，你的工作区将回到免费套餐。',
  },
  cta: '在线撤回',
  termsLabel: '服务条款',
};

const de = {
  meta: {
    title: 'Widerrufsrecht',
    description:
      'So widerrufen Sie ein Abonnement oder einen 3-Monats-Pass für MCPEmails innerhalb von 14 Tagen, Ihre Erstattung und ein Muster-Widerrufsformular.',
  },
  eyebrow: 'Rechtliches',
  title: 'Widerrufsrecht',
  lead:
    'Wenn Sie Verbraucher sind, können Sie ein neues Abonnement oder einen 3-Monats-Pass für MCPEmails innerhalb von 14 Tagen ohne Angabe von Gründen widerrufen. Unten finden Sie die Widerrufsbelehrung und ein Formular zum Kopieren.',
  notice: {
    h: 'Widerrufsbelehrung',
    paras: [
      'Sie haben das Recht, binnen 14 Tagen ohne Angabe von Gründen diesen Vertrag zu widerrufen.',
      'Die Widerrufsfrist beträgt 14 Tage ab dem Tag des Vertragsabschlusses, also dem Tag, an dem Sie den Bezahlvorgang abgeschlossen haben.',
      'Um Ihr Widerrufsrecht auszuüben, müssen Sie uns ({entity}, {address}, {email}) mittels einer eindeutigen Erklärung (z. B. eine E-Mail) über Ihren Entschluss, diesen Vertrag zu widerrufen, informieren. Sie können dafür das Online-Formular unter {cancelLink} oder das unten stehende Muster-Widerrufsformular verwenden, das jedoch nicht vorgeschrieben ist.',
      'Zur Wahrung der Widerrufsfrist reicht es aus, dass Sie die Mitteilung über die Ausübung des Widerrufsrechts vor Ablauf der Widerrufsfrist absenden.',
    ],
  },
  effects: {
    h: 'Folgen des Widerrufs',
    paras: [
      'Wenn Sie diesen Vertrag widerrufen, haben wir Ihnen alle Zahlungen, die wir von Ihnen erhalten haben, unverzüglich und spätestens binnen 14 Tagen ab dem Tag zurückzuzahlen, an dem die Mitteilung über Ihren Widerruf dieses Vertrags bei uns eingegangen ist. Für diese Rückzahlung verwenden wir dasselbe Zahlungsmittel, das Sie bei der ursprünglichen Transaktion eingesetzt haben, es sei denn, mit Ihnen wurde ausdrücklich etwas anderes vereinbart. In keinem Fall werden Ihnen wegen dieser Rückzahlung Entgelte berechnet.',
      'Ihr Tarif beginnt, sobald der Bezahlvorgang abgeschlossen ist. Die Leistung beginnt also während der Widerrufsfrist. Wir erstatten trotzdem den vollen Betrag, wie in den Abschnitten 5.4 und 5.8 unserer {terms} zugesagt: bei einem Abonnement die erste Zahlung, bei einem 3-Monats-Pass die gesamte Zahlung. Für die Tage, an denen Sie den Dienst genutzt haben, berechnen wir nichts.',
    ],
  },
  form: {
    h: 'Muster-Widerrufsformular',
    intro: 'Wenn Sie den Vertrag widerrufen wollen, dann füllen Sie bitte dieses Formular aus und senden Sie es zurück.',
    lines: [
      'An: {entity}, {address}, {email}',
      'Hiermit widerrufe ich den von mir abgeschlossenen Vertrag über die Erbringung der folgenden Dienstleistung: Abonnement für MCPEmails (Tarif: ______) oder 3-Monats-Pass für MCPEmails (Unzutreffendes streichen)',
      'Bestellt am: ______',
      'Name des Verbrauchers: ______',
      'Anschrift des Verbrauchers: ______',
      'E-Mail-Adresse des Kontos bei MCPEmails: ______',
      'Unterschrift des Verbrauchers (nur bei Mitteilung auf Papier): ______',
      'Datum: ______',
    ],
  },
  cancelling: {
    h: 'Kündigung zu jedem anderen Zeitpunkt',
    para:
      'Sie können jederzeit kündigen, innerhalb oder außerhalb der 14 Tage. Die Kündigung beendet die nächste Verlängerung, und Ihr Tarif bleibt bis zum Ende des bereits bezahlten Zeitraums aktiv. Kündigen Sie im Dashboard oder ohne Anmeldung unter {cancelLink}. Ein 3-Monats-Pass verlängert sich nicht, Sie müssen also nichts kündigen: Er endet an dem Datum, das beim Kauf angezeigt wurde, und Ihr Workspace wechselt zurück in den Free-Tarif.',
  },
  cta: 'Online widerrufen',
  termsLabel: 'Nutzungsbedingungen',
};

const pt = {
  meta: {
    title: 'Direito de arrependimento',
    description:
      'Como desistir de uma assinatura do MCPEmails ou de um passe de 3 meses em até 14 dias, o reembolso que você recebe e um modelo de formulário de arrependimento.',
  },
  eyebrow: 'Jurídico',
  title: 'Direito de arrependimento',
  lead:
    'Se você é consumidor, pode desistir de uma nova assinatura do MCPEmails ou de um passe de 3 meses em até 14 dias, sem precisar dar um motivo. Abaixo está o aviso formal, seguido de um formulário que você pode copiar.',
  notice: {
    h: 'Aviso sobre o direito de arrependimento',
    paras: [
      'Você tem o direito de desistir deste contrato em até 14 dias, sem precisar apresentar nenhum motivo.',
      'O prazo de arrependimento termina 14 dias após o dia em que o contrato foi celebrado, ou seja, o dia em que você concluiu o pagamento.',
      'Para exercer o direito de arrependimento, você deve nos informar ({entity}, {address}, {email}) da sua decisão de desistir deste contrato por meio de uma declaração clara, por exemplo um e-mail. Você pode usar o formulário on-line em {cancelLink} ou o modelo de formulário de arrependimento abaixo, mas não é obrigatório.',
      'Para cumprir o prazo de arrependimento, basta enviar sua comunicação antes de o prazo terminar.',
    ],
  },
  effects: {
    h: 'Efeitos do arrependimento',
    paras: [
      'Se você desistir deste contrato, reembolsaremos todos os pagamentos recebidos de você sem demora injustificada e, em qualquer caso, no máximo 14 dias a partir do dia em que formos informados da sua decisão. Usamos o mesmo meio de pagamento que você usou na transação original, a menos que você tenha concordado expressamente com outro. Você não paga nenhuma taxa pelo reembolso.',
      'Seu plano começa assim que o pagamento é concluído, então o serviço começa durante o prazo de arrependimento. Mesmo assim, reembolsamos o valor integral, como prometem as seções 5.4 e 5.8 dos nossos {terms}: a primeira cobrança de uma assinatura ou o pagamento total de um passe de 3 meses. Não cobramos pelos dias que você usou.',
    ],
  },
  form: {
    h: 'Modelo de formulário de arrependimento',
    intro: 'Preencha e envie este formulário somente se quiser desistir do contrato.',
    lines: [
      'Para: {entity}, {address}, {email}',
      'Por meio deste, comunico que desisto do meu contrato de prestação do seguinte serviço: assinatura do MCPEmails (plano: ______) ou passe de 3 meses do MCPEmails (risque o que não se aplica)',
      'Pedido em: ______',
      'Nome do consumidor: ______',
      'Endereço do consumidor: ______',
      'Endereço de e-mail da conta do MCPEmails: ______',
      'Assinatura do consumidor (somente se este formulário for enviado em papel): ______',
      'Data: ______',
    ],
  },
  cancelling: {
    h: 'Cancelar em qualquer outro momento',
    para:
      'Você pode cancelar a qualquer momento, dentro ou fora dos 14 dias. O cancelamento interrompe a próxima renovação, e seu plano continua ativo até o fim do período que você já pagou. Cancele pelo painel ou, sem fazer login, em {cancelLink}. Um passe de 3 meses não é renovado, então não há nada para cancelar: ele termina na data mostrada no pagamento, e seu espaço de trabalho volta para o plano Free.',
  },
  cta: 'Desistir on-line',
  termsLabel: 'termos de serviço',
};

// Japan has no statutory cooling-off period for online subscriptions, so the
// Japanese page presents the same 14 days as MCPEmails' own refund policy
// (the checkout links it as 「14日間の返金について」). The facts match the
// English page exactly; only the framing differs.
const ja = {
  meta: {
    title: '14日間の返金について',
    description:
      'MCPEmailsの14日間の返金について。新規サブスクリプションまたは3か月パスは、お支払い手続きの完了から14日以内なら理由を問わず全額返金します。返金の条件、依頼の方法、コピーして使える依頼書式をご案内します。',
  },
  eyebrow: '法的情報',
  title: '14日間の返金について',
  lead:
    'MCPEmailsの新規サブスクリプションまたは3か月パスは、お申し込みから14日以内であれば、理由を問わず解約して全額返金を受けられます。これはMCPEmailsが独自にお約束している返金ポリシーです。以下に条件と、コピーして使える依頼書式を掲載しています。',
  notice: {
    h: '返金の条件',
    paras: [
      'お申し込みから14日以内であれば、理由を示すことなく、この契約を解約して全額返金を受けられます。',
      '返金を依頼できる期間は、契約が成立した日、つまりお支払い手続きを完了した日から14日を経過した時点で終了します。',
      '返金を依頼するには、解約して返金を希望する旨を、メールなどのはっきりと分かる形で当社（{entity}、{address}、{email}）にお知らせください。{cancelLink}のオンラインフォームや下記の依頼書式を利用できますが、利用は必須ではありません。',
      '期限内にご連絡を送信していただければ足ります。当社に届いたのが14日を過ぎた後でも、期限内に送信されたものは対象です。',
    ],
  },
  effects: {
    h: '返金の内容',
    paras: [
      'ご依頼をいただいた場合、当社はお客様から受領したすべての支払いを速やかに、遅くともご連絡をいただいた日から14日以内に返金します。返金には、お客様が別の方法に明示的に同意した場合を除き、元のお支払いと同じ支払い方法を使用します。返金に手数料はかかりません。',
      'プランはお支払い手続きの完了と同時に開始するため、この14日間のあいだもサービスはすでにご利用いただける状態です。それでも当社は、{terms}の第5.4条および第5.8条でお約束しているとおり全額を返金します。サブスクリプションの場合は初回の請求額、3か月パスの場合はお支払い額の全額です。ご利用いただいた日数分の料金はいただきません。',
    ],
  },
  form: {
    h: '返金依頼の書式（見本）',
    intro: '14日以内の返金を希望する場合にのみ、この書式に記入してお送りください。',
    lines: [
      '宛先：{entity}、{address}、{email}',
      '私は、以下のサービスの契約を解約し、14日以内の全額返金を依頼します：MCPEmailsサブスクリプション（プラン：______）またはMCPEmails 3か月パス（該当しないものを削除）',
      '注文日：______',
      'お名前：______',
      'ご住所：______',
      'MCPEmailsアカウントのメールアドレス：______',
      '署名（この書式を紙で送付する場合のみ）：______',
      '日付：______',
    ],
  },
  cancelling: {
    h: 'その他の時期の解約',
    para:
      '14日以内かどうかにかかわらず、いつでも解約できます。解約すると次回の更新が停止し、お支払い済みの期間が終わるまでプランは引き続きご利用いただけます。ダッシュボードから、またはログインせずに{cancelLink}から解約できます。3か月パスは自動更新されないため、解約の必要はありません。お支払い時に表示された日付で終了し、ワークスペースはFreeプランに戻ります。',
  },
  cta: 'オンラインで返金を依頼する',
  termsLabel: '利用規約',
};

const it = {
  meta: {
    title: 'Diritto di recesso',
    description:
      'Come recedere da un abbonamento MCPEmails o da un pass di 3 mesi entro 14 giorni, il rimborso che ricevi e un modulo tipo di recesso.',
  },
  eyebrow: 'Note legali',
  title: 'Diritto di recesso',
  lead:
    "Se sei un consumatore, puoi recedere da un nuovo abbonamento MCPEmails o da un pass di 3 mesi entro 14 giorni, senza indicarne le ragioni. Qui sotto trovi l'informativa formale, seguita da un modulo che puoi copiare.",
  notice: {
    h: 'Informativa sul recesso',
    paras: [
      'Hai il diritto di recedere dal presente contratto entro 14 giorni, senza indicarne le ragioni.',
      'Il periodo di recesso scade dopo 14 giorni dal giorno della conclusione del contratto, cioè il giorno in cui hai completato il pagamento.',
      "Per esercitare il diritto di recesso, devi informarci ({entity}, {address}, {email}) della tua decisione di recedere dal presente contratto tramite una dichiarazione esplicita, ad esempio un'email. Puoi usare il modulo online su {cancelLink} oppure il modulo tipo di recesso qui sotto, ma non è obbligatorio.",
      'Per rispettare il termine di recesso, è sufficiente che tu invii la comunicazione prima della scadenza del periodo di recesso.',
    ],
  },
  effects: {
    h: 'Effetti del recesso',
    paras: [
      'Se recedi dal presente contratto, ti rimborsiamo tutti i pagamenti che abbiamo ricevuto da te senza indebito ritardo e in ogni caso non oltre 14 giorni dal giorno in cui siamo informati della tua decisione. Usiamo lo stesso mezzo di pagamento che hai usato per la transazione iniziale, salvo che tu abbia espressamente convenuto altrimenti. Il rimborso non comporta alcun costo per te.',
      "Il tuo piano parte non appena il pagamento è completato, quindi il servizio inizia durante il periodo di recesso. Rimborsiamo comunque per intero, come promettono le sezioni 5.4 e 5.8 dei nostri {terms}: il primo addebito di un abbonamento oppure l'intero pagamento di un pass di 3 mesi. Non ti addebitiamo i giorni in cui hai usato il servizio.",
    ],
  },
  form: {
    h: 'Modulo tipo di recesso',
    intro: 'Compila e restituisci questo modulo solo se desideri recedere dal contratto.',
    lines: [
      'Destinatario: {entity}, {address}, {email}',
      'Con la presente comunico il recesso dal mio contratto per la fornitura del seguente servizio: abbonamento MCPEmails (piano: ______) oppure pass di 3 mesi MCPEmails (cancellare la dicitura inutile)',
      'Ordinato il: ______',
      'Nome del consumatore: ______',
      'Indirizzo del consumatore: ______',
      "Indirizzo email dell'account MCPEmails: ______",
      'Firma del consumatore (solo se il presente modulo è inviato in versione cartacea): ______',
      'Data: ______',
    ],
  },
  cancelling: {
    h: 'Disdire in qualsiasi altro momento',
    para:
      "Puoi disdire in qualsiasi momento, entro i 14 giorni o dopo. La disdetta blocca il prossimo rinnovo e il tuo piano resta attivo fino alla fine del periodo che hai già pagato. Disdici dalla dashboard oppure, senza accedere, su {cancelLink}. Un pass di 3 mesi non si rinnova, quindi non c'è nulla da disdire: termina alla data indicata al momento del pagamento e il tuo workspace torna al piano Free.",
  },
  cta: 'Recedi online',
  termsLabel: 'Termini di servizio',
};

const ko = {
  meta: {
    title: '청약 철회권',
    description:
      '청약 철회권 안내: 소비자는 MCPEmails 구독이나 3개월 이용권을 결제한 날부터 14일 이내에 사유를 밝히지 않고 철회해 전액 환불받을 수 있습니다. 정식 고지와 복사해 쓸 수 있는 양식 견본을 제공합니다.',
  },
  eyebrow: '법적 고지',
  title: '청약 철회권',
  lead:
    '소비자는 새로 구매한 MCPEmails 구독 또는 3개월 이용권의 청약을 14일 이내에 사유를 밝히지 않고 철회할 수 있습니다. 아래에 정식 고지가 있고, 이어서 복사해 쓸 수 있는 양식이 있습니다.',
  notice: {
    h: '청약 철회 고지',
    paras: [
      '귀하는 사유를 밝히지 않고 14일 이내에 이 계약의 청약을 철회할 권리가 있습니다.',
      '청약 철회 기간은 계약이 체결된 날, 즉 결제를 완료한 날로부터 14일 후에 만료됩니다.',
      '청약 철회권을 행사하려면 이 계약의 청약을 철회한다는 결정을 이메일 등 명확한 의사 표시로 당사({entity}, {address}, {email})에 알려야 합니다. {cancelLink}의 온라인 양식이나 아래의 청약 철회 양식 견본을 사용할 수 있지만, 반드시 사용해야 하는 것은 아닙니다.',
      '청약 철회 기간이 만료되기 전에 통지를 발송하면 청약 철회 기한을 지킨 것으로 봅니다.',
    ],
  },
  effects: {
    h: '청약 철회의 효과',
    paras: [
      '귀하가 이 계약의 청약을 철회하면, 당사는 귀하로부터 받은 모든 대금을 부당한 지체 없이, 늦어도 귀하의 결정을 통지받은 날로부터 14일 이내에 환급합니다. 귀하가 명시적으로 달리 합의하지 않은 한, 최초 거래에 사용한 것과 동일한 결제 수단으로 환급합니다. 환급과 관련하여 귀하에게 어떠한 수수료도 부과되지 않습니다.',
      '요금제는 결제가 완료되는 즉시 시작되므로 서비스는 청약 철회 기간 중에 개시됩니다. 그래도 당사 {terms} 5.4항과 5.8항에서 약속한 대로 전액을 환불합니다. 구독의 경우 첫 결제 금액, 3개월 이용권의 경우 결제 금액 전체입니다. 사용한 일수에 대한 요금은 청구하지 않습니다.',
    ],
  },
  form: {
    h: '청약 철회 양식 견본',
    intro: '계약의 청약을 철회하려는 경우에만 이 양식을 작성하여 보내 주세요.',
    lines: [
      '수신: {entity}, {address}, {email}',
      '본인은 다음 서비스 제공에 관한 계약의 청약을 철회함을 통지합니다: MCPEmails 구독(요금제: ______) 또는 MCPEmails 3개월 이용권(해당하지 않는 항목 삭제)',
      '주문일: ______',
      '소비자 성명: ______',
      '소비자 주소: ______',
      'MCPEmails 계정의 이메일 주소: ______',
      '소비자 서명(이 양식을 서면으로 보내는 경우에만): ______',
      '날짜: ______',
    ],
  },
  cancelling: {
    h: '그 밖의 시점에 해지하기',
    para:
      '14일 이내이든 이후이든 언제든지 해지할 수 있습니다. 해지하면 다음 갱신이 중단되며, 요금제는 이미 결제한 기간이 끝날 때까지 유지됩니다. 대시보드에서 해지하거나, 로그인하지 않고 {cancelLink}에서 해지하세요. 3개월 이용권은 갱신되지 않으므로 해지할 것이 없습니다. 결제 시 표시된 날짜에 종료되며 워크스페이스는 Free 요금제로 돌아갑니다.',
  },
  cta: '온라인으로 청약 철회',
  termsLabel: '이용약관',
};

export const WITHDRAWAL_COPY = { en, nb, es, fr, zh, de, pt, ja, it, ko };

export function withdrawalCopy(locale) {
  return WITHDRAWAL_COPY[locale] ?? en;
}
