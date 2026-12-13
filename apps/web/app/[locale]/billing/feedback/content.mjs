// Copy for /billing/feedback, in every locale.
//
// Kept next to the page rather than in messages/: a messages/ namespace is
// serialised into every marketing page, and this copy is only read here.
//
// The page is reached from the post-cancel email, AFTER the cancellation is
// done. It asks one optional question and then says thank you. Keep it that
// way (Documents/plans/pause-downgrade-20261024.md, section 0): no offer keyed
// to the answer, no "are you sure", nothing that suggests the cancellation
// depends on answering. German is formal (Sie).
//
// Reason keys match src/lib/billing/cancel-reasons.ts, in that order.

const en = {
  meta: { title: 'Why you cancelled' },
  title: 'Why you cancelled',
  lead: 'Your cancellation is already done and nothing here changes it. If you want to tell us why, pick one and press Send.',
  reasonsLegend: 'Reason',
  reasons: {
    too_expensive: 'Too expensive',
    not_using_enough: 'Not using it enough',
    missing_feature: 'Missing a feature',
    reliability: 'Connection or reliability problems',
    switched_tool: 'Switched to another tool',
    temporary_need: 'Only needed it for a while',
    other: 'Other',
  },
  detailLabel: 'Anything you want to add (optional)',
  send: 'Send',
  sending: 'Sending',
  thanks: 'Thanks, that helps.',
  invalid: 'This link has expired or is not valid. Your cancellation is not affected.',
  dashboard: 'Go to your dashboard',
  errors: {
    rate_limited: 'Too many tries from this connection. Please try again in an hour.',
    unknown: 'That did not go through. Please try again, or reply to the email instead.',
  },
};

const de = {
  meta: { title: 'Warum Sie gekündigt haben' },
  title: 'Warum Sie gekündigt haben',
  lead: 'Ihre Kündigung ist bereits erledigt, und nichts auf dieser Seite ändert daran etwas. Wenn Sie uns den Grund nennen möchten, wählen Sie einen aus und klicken Sie auf Senden.',
  reasonsLegend: 'Grund',
  reasons: {
    too_expensive: 'Zu teuer',
    not_using_enough: 'Ich nutze es zu wenig',
    missing_feature: 'Mir fehlt eine Funktion',
    reliability: 'Probleme mit Verbindung oder Zuverlässigkeit',
    switched_tool: 'Zu einem anderen Tool gewechselt',
    temporary_need: 'Nur vorübergehend gebraucht',
    other: 'Anderes',
  },
  detailLabel: 'Möchten Sie noch etwas ergänzen? (optional)',
  send: 'Senden',
  sending: 'Wird gesendet',
  thanks: 'Danke, das hilft uns.',
  invalid: 'Dieser Link ist abgelaufen oder ungültig. Ihre Kündigung ist davon nicht betroffen.',
  dashboard: 'Zum Dashboard',
  errors: {
    rate_limited: 'Zu viele Versuche von dieser Verbindung. Bitte versuchen Sie es in einer Stunde erneut.',
    unknown: 'Das hat nicht geklappt. Bitte versuchen Sie es erneut oder antworten Sie einfach auf die E-Mail.',
  },
};

const nb = {
  meta: { title: 'Hvorfor du sa opp' },
  title: 'Hvorfor du sa opp',
  lead: 'Oppsigelsen er allerede registrert, og ingenting her endrer den. Hvis du vil fortelle oss hvorfor, velg en grunn og trykk Send.',
  reasonsLegend: 'Grunn',
  reasons: {
    too_expensive: 'For dyrt',
    not_using_enough: 'Bruker det for lite',
    missing_feature: 'Mangler en funksjon',
    reliability: 'Problemer med tilkobling eller stabilitet',
    switched_tool: 'Byttet til et annet verktøy',
    temporary_need: 'Trengte det bare en periode',
    other: 'Annet',
  },
  detailLabel: 'Noe du vil legge til? (valgfritt)',
  send: 'Send',
  sending: 'Sender',
  thanks: 'Takk, det hjelper.',
  invalid: 'Denne lenken er utløpt eller ugyldig. Oppsigelsen din påvirkes ikke.',
  dashboard: 'Gå til dashbordet',
  errors: {
    rate_limited: 'For mange forsøk fra denne tilkoblingen. Prøv igjen om en time.',
    unknown: 'Det gikk ikke gjennom. Prøv igjen, eller svar på e-posten i stedet.',
  },
};

const fr = {
  meta: { title: 'Pourquoi vous avez résilié' },
  title: 'Pourquoi vous avez résilié',
  lead: 'Votre résiliation est déjà effectuée et rien sur cette page ne la modifie. Si vous voulez nous dire pourquoi, choisissez une raison puis cliquez sur Envoyer.',
  reasonsLegend: 'Raison',
  reasons: {
    too_expensive: 'Trop cher',
    not_using_enough: "Je ne l'utilise pas assez",
    missing_feature: 'Il manque une fonctionnalité',
    reliability: 'Problèmes de connexion ou de fiabilité',
    switched_tool: 'Je suis passé à un autre outil',
    temporary_need: "Je n'en avais besoin que pour un temps",
    other: 'Autre',
  },
  detailLabel: 'Quelque chose à ajouter ? (facultatif)',
  send: 'Envoyer',
  sending: 'Envoi en cours',
  thanks: 'Merci, cela nous aide.',
  invalid: "Ce lien a expiré ou n'est pas valide. Votre résiliation n'est pas affectée.",
  dashboard: 'Aller au tableau de bord',
  errors: {
    rate_limited: 'Trop de tentatives depuis cette connexion. Réessayez dans une heure.',
    unknown: "Cela n'a pas fonctionné. Réessayez, ou répondez simplement à l'e-mail.",
  },
};

const es = {
  meta: { title: 'Por qué cancelaste' },
  title: 'Por qué cancelaste',
  lead: 'Tu cancelación ya está hecha y nada de esta página la cambia. Si quieres contarnos por qué, elige un motivo y pulsa Enviar.',
  reasonsLegend: 'Motivo',
  reasons: {
    too_expensive: 'Demasiado caro',
    not_using_enough: 'No lo uso lo suficiente',
    missing_feature: 'Falta una función',
    reliability: 'Problemas de conexión o fiabilidad',
    switched_tool: 'Me cambié a otra herramienta',
    temporary_need: 'Solo lo necesitaba por un tiempo',
    other: 'Otro',
  },
  detailLabel: '¿Algo que quieras añadir? (opcional)',
  send: 'Enviar',
  sending: 'Enviando',
  thanks: 'Gracias, nos ayuda.',
  invalid: 'Este enlace ha caducado o no es válido. Tu cancelación no se ve afectada.',
  dashboard: 'Ir al panel',
  errors: {
    rate_limited: 'Demasiados intentos desde esta conexión. Vuelve a intentarlo dentro de una hora.',
    unknown: 'No se ha podido enviar. Inténtalo de nuevo o responde al correo.',
  },
};

const zh = {
  meta: { title: '您取消的原因' },
  title: '您取消的原因',
  lead: '您的取消已经完成，此页面上的任何操作都不会改变它。如果您愿意告诉我们原因，请选择一项并点击发送。',
  reasonsLegend: '原因',
  reasons: {
    too_expensive: '太贵了',
    not_using_enough: '用得不够多',
    missing_feature: '缺少某个功能',
    reliability: '连接或稳定性问题',
    switched_tool: '换用了其他工具',
    temporary_need: '只是临时需要',
    other: '其他',
  },
  detailLabel: '还有想补充的吗？（可选）',
  send: '发送',
  sending: '正在发送',
  thanks: '谢谢，这对我们很有帮助。',
  invalid: '此链接已过期或无效。您的取消不受影响。',
  dashboard: '前往控制台',
  errors: {
    rate_limited: '此连接的尝试次数过多。请一小时后再试。',
    unknown: '提交未成功。请重试，或直接回复那封邮件。',
  },
};

const pt = {
  meta: { title: 'Por que você cancelou' },
  title: 'Por que você cancelou',
  lead: 'Seu cancelamento já foi feito e nada nesta página muda isso. Se quiser nos contar o motivo, escolha uma opção e clique em Enviar.',
  reasonsLegend: 'Motivo',
  reasons: {
    too_expensive: 'Caro demais',
    not_using_enough: 'Não uso o suficiente',
    missing_feature: 'Falta um recurso',
    reliability: 'Problemas de conexão ou estabilidade',
    switched_tool: 'Mudei para outra ferramenta',
    temporary_need: 'Só precisei por um tempo',
    other: 'Outro',
  },
  detailLabel: 'Quer acrescentar algo? (opcional)',
  send: 'Enviar',
  sending: 'Enviando',
  thanks: 'Obrigado, isso ajuda.',
  invalid: 'Este link expirou ou não é válido. Seu cancelamento não é afetado.',
  dashboard: 'Ir para o painel',
  errors: {
    rate_limited: 'Muitas tentativas a partir desta conexão. Tente de novo daqui a uma hora.',
    unknown: 'Não deu certo. Tente de novo ou responda ao e-mail.',
  },
};

const ja = {
  meta: { title: '解約の理由' },
  title: '解約の理由',
  lead: '解約はすでに完了しており、このページで何をしても変わりません。理由を教えていただける場合は、1つ選んで「送信」を押してください。',
  reasonsLegend: '理由',
  reasons: {
    too_expensive: '料金が高い',
    not_using_enough: 'あまり使っていない',
    missing_feature: '必要な機能がない',
    reliability: '接続や安定性に問題がある',
    switched_tool: '別のツールに乗り換えた',
    temporary_need: '一時的に必要だっただけ',
    other: 'その他',
  },
  detailLabel: '補足があればご記入ください（任意）',
  send: '送信',
  sending: '送信中',
  thanks: 'ありがとうございます。参考にさせていただきます。',
  invalid: 'このリンクは期限切れか無効です。解約には影響しません。',
  dashboard: 'ダッシュボードへ',
  errors: {
    rate_limited: 'この接続からの試行回数が多すぎます。1時間後にもう一度お試しください。',
    unknown: '送信できませんでした。もう一度お試しいただくか、メールに直接返信してください。',
  },
};

const it = {
  meta: { title: 'Perché hai disdetto' },
  title: 'Perché hai disdetto',
  lead: 'La tua disdetta è già stata completata e nulla in questa pagina la cambia. Se vuoi dirci il motivo, scegline uno e premi Invia.',
  reasonsLegend: 'Motivo',
  reasons: {
    too_expensive: 'Costa troppo',
    not_using_enough: 'Non lo uso abbastanza',
    missing_feature: 'Manca una funzionalità',
    reliability: 'Problemi di collegamento o di affidabilità',
    switched_tool: 'Ora uso un altro strumento',
    temporary_need: 'Mi serviva solo per un periodo',
    other: 'Altro',
  },
  detailLabel: 'Vuoi aggiungere qualcosa? (facoltativo)',
  send: 'Invia',
  sending: 'Invio in corso',
  thanks: 'Grazie, ci è utile.',
  invalid: 'Questo link è scaduto o non è valido. La tua disdetta non ne risente.',
  dashboard: 'Vai alla dashboard',
  errors: {
    rate_limited: "Troppi tentativi da questa connessione. Riprova tra un'ora.",
    unknown: "L'invio non è riuscito. Riprova oppure rispondi all'email.",
  },
};

const ko = {
  meta: { title: '해지하신 이유' },
  title: '해지하신 이유',
  lead: '해지는 이미 완료되었으며, 이 페이지에서 무엇을 하든 달라지지 않습니다. 이유를 알려 주시려면 하나를 선택하고 보내기를 누르세요.',
  reasonsLegend: '이유',
  reasons: {
    too_expensive: '가격이 너무 비쌈',
    not_using_enough: '충분히 사용하지 않음',
    missing_feature: '필요한 기능이 없음',
    reliability: '연결 또는 안정성 문제',
    switched_tool: '다른 도구로 옮김',
    temporary_need: '잠시만 필요했음',
    other: '기타',
  },
  detailLabel: '덧붙이고 싶은 내용(선택)',
  send: '보내기',
  sending: '보내는 중',
  thanks: '감사합니다. 도움이 됩니다.',
  invalid: '이 링크는 만료되었거나 유효하지 않습니다. 해지에는 영향이 없습니다.',
  dashboard: '대시보드로 이동',
  errors: {
    rate_limited: '이 연결에서 시도한 횟수가 너무 많습니다. 1시간 후에 다시 시도하세요.',
    unknown: '전송되지 않았습니다. 다시 시도하거나 이메일에 답장해 주세요.',
  },
};

export const FEEDBACK_COPY = { en, de, pt, ja, it, ko, nb, fr, es, zh };

export function feedbackCopy(locale) {
  return FEEDBACK_COPY[locale] ?? en;
}
