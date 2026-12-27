/**
 * For someone whose mailbox cannot be connected here. Only the two signed-in
 * pages with the provider buttons carry it; the public pages describe this
 * connector alone, and the pages test holds them to that.
 *
 * It is the one text on this host that follows the browser's language, because
 * the setup it links to does too. The examples are the providers customers of
 * that language connect most, so they differ on purpose; a mail host always
 * stands among them. No "IMAP" and no "connector": test readers with a mailbox
 * at a web host did not know that the line was about them.
 */
export const OTHER_MAILBOXES = {
  en: {
    before: 'Email with another provider, like Yahoo, iCloud or your web host? ',
    link: 'Connect it at mcpemails.com',
    after: '. Then add it to Claude from there, not here.',
  },
  nb: {
    before: 'Har du e-post hos en annen leverandør, for eksempel iCloud, Gmail eller webhotellet ditt? ',
    link: 'Koble den til på mcpemails.com',
    after: '. Der ser du etterpå hvordan du legger den til i Claude. Det gjøres ikke på denne siden.',
  },
  es: {
    before: '¿Tu correo está en otro proveedor, como Yahoo, IONOS o tu empresa de hosting? ',
    link: 'Conecta tu buzón en mcpemails.com',
    after: '. Allí verás después cómo añadirlo a Claude. Ese paso no se hace en esta página.',
  },
  fr: {
    before: 'Votre adresse e-mail est chez un autre fournisseur, par exemple Gmail, OVH ou votre hébergeur web\u00a0? ',
    link: 'Connectez votre boîte sur mcpemails.com',
    after: '. Le site vous montre ensuite comment l\'ajouter à Claude. Cela ne se fait pas sur cette page.',
  },
  de: {
    before: 'Ihr Postfach liegt bei einem anderen Anbieter, etwa WEB.DE, GMX oder Ihrem Webhoster? ',
    link: 'Postfach auf mcpemails.com verbinden',
    after: '. Dort sehen Sie anschließend, wie Sie es zu Claude hinzufügen. Auf dieser Seite geht das nicht.',
  },
  it: {
    before: 'La tua casella è presso un altro provider, ad esempio Aruba, Libero o il tuo servizio di hosting? ',
    link: 'Collega la casella su mcpemails.com',
    after: '. Lì vedrai poi come aggiungerla a Claude. Da questa pagina non si può fare.',
  },
  pt: {
    before: 'Seu e-mail está em outro provedor, como Yahoo, Locaweb ou a hospedagem do seu site? ',
    link: 'Conecte sua caixa de entrada em mcpemails.com',
    after: '. Lá você vê em seguida como adicioná-la ao Claude. Esse passo não é feito nesta página.',
  },
  ja: {
    before: 'Yahoo!メール、iCloud、レンタルサーバーの独自ドメインメールなど、ほかのプロバイダーをお使いの場合は、',
    link: 'mcpemails.comで受信トレイを接続',
    after: 'してください。接続後、Claudeに追加する手順がmcpemails.comで案内されます。このページでは追加できません。',
  },
  ko: {
    before: '네이버 메일, 다음 메일, 호스팅 업체의 도메인 메일 등 다른 이메일 서비스를 사용하시나요? ',
    link: 'mcpemails.com에서 메일함을 연결하세요',
    after: '. 연결하면 Claude에 추가하는 방법을 그곳에서 안내해 드립니다. 이 페이지에서는 추가할 수 없습니다.',
  },
  zh: {
    before: '用的是其他服务商的邮箱，比如 QQ 邮箱、163 邮箱或自有域名的企业邮箱？',
    link: '到 mcpemails.com 连接邮箱',
    after: '。连接后，那里会告诉你怎样把它添加到 Claude，这一步不在本页完成。',
  },
} as const;

// Through /login: it keeps the step for someone who has to sign in first, and
// passes a signed-in person straight on to the mailbox form.
export const OTHER_MAILBOXES_HREF = 'https://mcpemails.com/login?redirect=%2Fonboarding%3Fstep%3Dinbox';
