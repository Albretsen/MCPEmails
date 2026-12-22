/**
 * Copy for the one-time security email sent when someone first signs in with
 * Google, GitHub or Apple to an account that was created with a password.
 *
 * LOCALES. The same ten as account-deleted.ts. German uses formal Sie, French
 * vous, Spanish and Italian tu. Every locale except en needs a native read.
 *
 * STYLE. Plain, short, calm. No em dashes, no angle brackets in copy.
 */

export const ACCOUNT_LINK_RESET_LOCALES = ['en', 'nb', 'de', 'pt', 'ja', 'es', 'fr', 'zh', 'it', 'ko'] as const;
export type AccountLinkResetLocale = (typeof ACCOUNT_LINK_RESET_LOCALES)[number];

export interface AccountLinkResetCopy {
  subject: string;
  greeting: string;
  what: (provider: string, email: string) => string;
  removed: string;
  next: string;
  notYou: (support: string) => string;
  signoff: string;
}

export const ACCOUNT_LINK_RESET_COPY: Record<AccountLinkResetLocale, AccountLinkResetCopy> = {
  en: {
    subject: 'We reset older access to your MCPEmails account',
    greeting: 'Hi,',
    what: (provider, email) =>
      `You signed in to MCPEmails with ${provider} for the first time. The account for ${email} was first created with a password, and that address had not been confirmed until now.`,
    removed:
      'To be sure only you have access, we removed the old password, signed out other devices, and turned off existing API keys, AI app connections, webhooks, and connected calendars, contacts and cloud storage. Your inboxes and settings are still there.',
    next: 'Keep signing in with the same button. Connect your AI apps again from the dashboard, and set a new password in Settings if you want one.',
    notYou: (support) => `If you did not sign in, reply to this email or write to ${support}.`,
    signoff: 'MCPEmails',
  },
  nb: {
    subject: 'Vi har tilbakestilt eldre tilgang til MCPEmails-kontoen din',
    greeting: 'Hei,',
    what: (provider, email) =>
      `Du logget inn på MCPEmails med ${provider} for første gang. Kontoen for ${email} ble opprinnelig opprettet med passord, og den adressen var ikke bekreftet før nå.`,
    removed:
      'For å være sikre på at bare du har tilgang, har vi fjernet det gamle passordet, logget ut andre enheter og slått av eksisterende API-nøkler, tilkoblinger til AI-apper, webhooks og tilkoblede kalendere, kontakter og skylagring. Innboksene og innstillingene dine er der fortsatt.',
    next: 'Fortsett å logge inn med den samme knappen. Koble til AI-appene dine igjen fra oversikten, og sett et nytt passord under Innstillinger hvis du vil ha et.',
    notYou: (support) => `Hvis det ikke var du som logget inn, svar på denne e-posten eller skriv til ${support}.`,
    signoff: 'MCPEmails',
  },
  de: {
    subject: 'Wir haben ältere Zugänge zu Ihrem MCPEmails-Konto zurückgesetzt',
    greeting: 'Hallo,',
    what: (provider, email) =>
      `Sie haben sich zum ersten Mal mit ${provider} bei MCPEmails angemeldet. Das Konto für ${email} wurde ursprünglich mit einem Passwort erstellt, und diese Adresse war bis jetzt nicht bestätigt.`,
    removed:
      'Damit nur Sie Zugriff haben, haben wir das alte Passwort entfernt, andere Geräte abgemeldet und bestehende API-Schlüssel, Verbindungen zu KI-Apps, Webhooks sowie verbundene Kalender, Kontakte und Cloud-Speicher deaktiviert. Ihre Postfächer und Einstellungen sind weiterhin vorhanden.',
    next: 'Melden Sie sich weiterhin über dieselbe Schaltfläche an. Verbinden Sie Ihre KI-Apps im Dashboard erneut, und legen Sie in den Einstellungen ein neues Passwort fest, wenn Sie eines möchten.',
    notYou: (support) => `Falls Sie sich nicht angemeldet haben, antworten Sie auf diese E-Mail oder schreiben Sie an ${support}.`,
    signoff: 'MCPEmails',
  },
  pt: {
    subject: 'Redefinimos acessos antigos à sua conta do MCPEmails',
    greeting: 'Olá,',
    what: (provider, email) =>
      `Você entrou no MCPEmails com ${provider} pela primeira vez. A conta de ${email} foi criada originalmente com uma senha, e esse endereço ainda não tinha sido confirmado até agora.`,
    removed:
      'Para garantir que só você tenha acesso, removemos a senha antiga, encerramos a sessão em outros dispositivos e desativamos as chaves de API, as conexões com apps de IA, os webhooks e os calendários, contatos e armazenamentos em nuvem conectados. Suas caixas de entrada e configurações continuam lá.',
    next: 'Continue entrando com o mesmo botão. Conecte seus apps de IA de novo pelo painel e, se quiser, defina uma nova senha em Configurações.',
    notYou: (support) => `Se não foi você quem entrou, responda a este e-mail ou escreva para ${support}.`,
    signoff: 'MCPEmails',
  },
  ja: {
    subject: 'MCPEmailsアカウントへの以前のアクセスをリセットしました',
    greeting: 'こんにちは。',
    what: (provider, email) =>
      `${provider}で初めてMCPEmailsにサインインされました。${email} のアカウントは最初にパスワードで作成されたもので、このメールアドレスはこれまで確認されていませんでした。`,
    removed:
      'ご本人だけがアクセスできるように、以前のパスワードを削除し、ほかのデバイスをサインアウトさせ、既存のAPIキー、AIアプリとの接続、Webhook、接続済みのカレンダー、連絡先、クラウドストレージを無効にしました。受信トレイと設定はそのまま残っています。',
    next: '今後も同じボタンでサインインしてください。AIアプリはダッシュボードからもう一度接続できます。パスワードが必要な場合は、設定で新しく設定してください。',
    notYou: (support) => `サインインに心当たりがない場合は、このメールに返信するか、${support} までご連絡ください。`,
    signoff: 'MCPEmails',
  },
  es: {
    subject: 'Hemos restablecido los accesos antiguos a tu cuenta de MCPEmails',
    greeting: 'Hola:',
    what: (provider, email) =>
      `Has iniciado sesión en MCPEmails con ${provider} por primera vez. La cuenta de ${email} se creó en su momento con una contraseña, y esa dirección no se había confirmado hasta ahora.`,
    removed:
      'Para asegurarnos de que solo tú tienes acceso, hemos eliminado la contraseña antigua, cerrado la sesión en otros dispositivos y desactivado las claves de API, las conexiones con apps de IA, los webhooks y los calendarios, contactos y almacenamiento en la nube conectados. Tus bandejas y tus ajustes siguen ahí.',
    next: 'Sigue iniciando sesión con el mismo botón. Vuelve a conectar tus apps de IA desde el panel y, si quieres, crea una contraseña nueva en Configuración.',
    notYou: (support) => `Si no has iniciado sesión tú, responde a este correo o escribe a ${support}.`,
    signoff: 'MCPEmails',
  },
  fr: {
    subject: 'Nous avons réinitialisé les anciens accès à votre compte MCPEmails',
    greeting: 'Bonjour,',
    what: (provider, email) =>
      `Vous vous êtes connecté à MCPEmails avec ${provider} pour la première fois. Le compte associé à ${email} avait été créé avec un mot de passe, et cette adresse n'avait pas été confirmée jusqu'ici.`,
    removed:
      "Pour être sûrs que vous seul y avez accès, nous avons supprimé l'ancien mot de passe, déconnecté les autres appareils et désactivé les clés API, les connexions aux apps d'IA, les webhooks ainsi que les agendas, contacts et espaces de stockage cloud connectés. Vos boîtes et vos réglages sont toujours là.",
    next: "Continuez à vous connecter avec le même bouton. Reconnectez vos apps d'IA depuis le tableau de bord et, si vous le souhaitez, définissez un nouveau mot de passe dans les Paramètres.",
    notYou: (support) => `Si ce n'est pas vous qui vous êtes connecté, répondez à cet e-mail ou écrivez à ${support}.`,
    signoff: 'MCPEmails',
  },
  zh: {
    subject: '我们已重置你的 MCPEmails 账户的旧访问权限',
    greeting: '你好，',
    what: (provider, email) =>
      `你首次使用 ${provider} 登录了 MCPEmails。${email} 的账户最初是用密码创建的，而这个地址此前一直没有确认过。`,
    removed:
      '为确保只有你本人可以访问，我们删除了旧密码，退出了其他设备上的登录，并停用了现有的 API 密钥、AI 应用连接、Webhook，以及已连接的日历、联系人和云存储。你的收件箱和设置都还在。',
    next: '以后请继续用同一个按钮登录。你可以在仪表板中重新连接 AI 应用，如果需要密码，可以在设置中新设一个。',
    notYou: (support) => `如果不是你本人登录的，请回复此邮件或写信至 ${support}。`,
    signoff: 'MCPEmails',
  },
  it: {
    subject: 'Abbiamo reimpostato i vecchi accessi al tuo account MCPEmails',
    greeting: 'Ciao,',
    what: (provider, email) =>
      `Hai effettuato l'accesso a MCPEmails con ${provider} per la prima volta. L'account di ${email} era stato creato con una password, e quell'indirizzo non era stato confermato fino a ora.`,
    removed:
      "Per essere sicuri che solo tu abbia accesso, abbiamo rimosso la vecchia password, disconnesso gli altri dispositivi e disattivato le chiavi API, i collegamenti con le app AI, i webhook e i calendari, i contatti e gli spazi di archiviazione cloud collegati. Le tue caselle e le tue impostazioni sono ancora lì.",
    next: 'Continua ad accedere con lo stesso pulsante. Collega di nuovo le tue app AI dalla dashboard e, se vuoi, imposta una nuova password nelle Impostazioni.',
    notYou: (support) => `Se non sei stato tu ad accedere, rispondi a questa email o scrivi a ${support}.`,
    signoff: 'MCPEmails',
  },
  ko: {
    subject: 'MCPEmails 계정의 이전 접근 권한을 재설정했습니다',
    greeting: '안녕하세요,',
    what: (provider, email) =>
      `${provider} 계정으로 MCPEmails에 처음 로그인하셨습니다. ${email} 계정은 처음에 비밀번호로 만들어졌고, 이 주소는 지금까지 확인되지 않은 상태였습니다.`,
    removed:
      '본인만 접근할 수 있도록 이전 비밀번호를 삭제하고, 다른 기기에서 로그아웃했으며, 기존 API 키, AI 앱 연결, 웹훅, 연결된 캘린더, 연락처, 클라우드 저장소를 비활성화했습니다. 메일함과 설정은 그대로 남아 있습니다.',
    next: '앞으로도 같은 버튼으로 로그인하세요. AI 앱은 대시보드에서 다시 연결할 수 있고, 비밀번호가 필요하면 설정에서 새로 만들 수 있습니다.',
    notYou: (support) => `본인이 로그인하지 않으셨다면 이 메일에 답장하시거나 ${support} 주소로 연락해 주세요.`,
    signoff: 'MCPEmails',
  },
};
