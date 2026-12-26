// nb, es, fr, zh, de, pt, ja, it, ko
// The first three are push text. scripts/ios-strings.cjs copies them into the iOS app.
export default {
  'An approval expires soon.': [
    'En forespørsel utløper snart.',
    'Una solicitud de aprobación caduca pronto.',
    'Une demande d’approbation expire bientôt.',
    '有一项审批请求即将过期。',
    'Eine Freigabeanfrage läuft bald ab.',
    'Um pedido de aprovação expira em breve.',
    '承認リクエストがまもなく期限切れになります。',
    'Una richiesta di approvazione sta per scadere.',
    '승인 요청이 곧 만료됩니다.',
  ],
  '%@ approvals expire soon.': [
    '%@ forespørsler utløper snart.',
    '%@ solicitudes de aprobación caducan pronto.',
    '%@ demandes d’approbation expirent bientôt.',
    '有 %@ 项审批请求即将过期。',
    '%@ Freigabeanfragen laufen bald ab.',
    '%@ pedidos de aprovação expiram em breve.',
    '%@件の承認リクエストがまもなく期限切れになります。',
    '%@ richieste di approvazione stanno per scadere.',
    '승인 요청 %@건이 곧 만료됩니다.',
  ],
  'A mailbox needs to be reconnected.': [
    'En postkasse må kobles til på nytt.',
    'Hay que volver a conectar un buzón.',
    'Une boîte mail doit être reconnectée.',
    '有一个邮箱需要重新连接。',
    'Ein Postfach muss neu verbunden werden.',
    'Uma caixa de e-mail precisa ser reconectada.',
    'メールボックスの再接続が必要です。',
    'Una casella deve essere ricollegata.',
    '메일함을 다시 연결해야 합니다.',
  ],
} satisfies Record<string, readonly string[]>;
