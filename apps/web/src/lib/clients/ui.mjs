/**
 * Chrome strings for the client setup pages: section headings, table labels
 * and link text that repeat on every page and are not worth restating in each
 * client's content file.
 *
 * Kept here rather than in messages/, for the same reason the copy is (see
 * content.mjs): a next-intl namespace ships to every marketing page, and these
 * strings are read by two routes. Keyed by locale so adding a language is
 * adding a key, with `en` as the fallback until one exists.
 *
 * House style, enforced by hand: no em dashes, and no angle brackets. RichText
 * renders the inline subset (b, code) that the content files use; anything
 * else in these strings would reach the DOM as literal text.
 */
const EN = {
  hub: {
    eyebrow: 'MCP clients',
    title: 'Connect your inbox to any MCP client',
    lead: 'One hosted MCP server, {count} setup guides. Pick the client you actually use and follow the steps written for it, not a generic template.',
    answer: 'MCPEmails is a hosted MCP server for email. You connect a mailbox once, then paste one URL into the client you already work in. {oauth} of the {count} clients here run the OAuth browser flow and need no API key at all; the rest take a scoped API key in an Authorization header.',
    meta: {
      title: 'Connect Email to Claude, ChatGPT and {count} MCP Clients',
      description: 'Per-client setup guides for the MCPEmails MCP server: connect a real inbox to Claude, Claude Code, Cursor, VS Code, ChatGPT, Windsurf, Zed, n8n and more.',
    },
    genericTitle: 'Client not listed?',
    genericSub: 'Any client that speaks Streamable HTTP MCP works. The endpoint, the handshake and the tool catalogue are in the docs.',
    genericCta: 'Read the docs',
    breadcrumb: 'MCP clients',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: 'Docs',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'AI assistants',
      editor: 'Code editors and IDEs',
      terminal: 'Terminals, CLIs and scripts',
    },
    authOauth: 'OAuth',
    authKey: 'API key',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: '{client} opens with MCPEmails filled in. Confirm it, then create your account and pick your inbox in the browser page that follows.',
      command: 'Or run this in your terminal',
      copy: 'Copy',
      copied: 'Copied',
    },
    breadcrumb: 'MCP clients',
    ctaPrimary: 'Connect your inbox',
    ctaSecondary: 'Read the docs',
    endpoint: {
      title: 'The one value you need',
      sub: 'Everything on this page is a way of getting this URL into {client}.',
      colField: 'Field',
      colValue: 'Value',
      fieldUrl: 'MCP server URL',
      fieldTransport: 'Transport',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: 'Authentication',
      authOauth: 'OAuth 2.1, authorization code with PKCE. No API key.',
      authKey: 'Authorization: Bearer, using a scoped API key from your dashboard.',
    },
    how: {
      eyebrow: 'Setup',
      title: 'How to connect {client} to your inbox',
      sub: 'Follow the steps in order. They are written for this client.',
    },
    config: {
      title: 'Configuration',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: 'Before you start',
      title: 'What trips people up in {client}',
    },
    limits: {
      title: 'Limits worth knowing',
    },
    faq: {
      eyebrow: 'FAQ',
      title: '{client} and email, answered',
    },
    related: {
      title: 'Set up another client',
      sub: 'The same inbox, the same URL. Connect as many clients as you like.',
      link: 'Connect {client}',
      all: 'All MCP client setup guides',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: 'Related setup guides',
    guideLink: {
      intro: 'Official {client} documentation for remote MCP servers:',
      // For an app whose official page is about something else (`guideIsMcp: false` in clients.mjs).
      plain: 'Official {client} documentation:',
    },
    postLink: {
      intro: 'Prefer a full walkthrough?',
      claude: 'How to connect Claude to your email',
      chatgpt: 'How to connect ChatGPT to your email',
      editors: 'Email for AI agents in Cursor, Cline and VS Code',
    },
    providers: {
      intro: 'Wondering which mailbox to connect first?',
      label: 'See the provider compatibility matrix',
    },
    connect: {
      intro: 'Connecting a specific mailbox?',
      label: 'Provider setup guides',
    },
  },
};

const NB = {
  hub: {
    eyebrow: 'MCP-klienter',
    title: 'Koble innboksen din til hvilken som helst MCP-klient',
    lead: 'Én hostet MCP-server, {count} oppsettsguider. Velg klienten du faktisk bruker og følg stegene som er skrevet for den, ikke en generell mal.',
    answer: 'MCPEmails er en hostet MCP-server for e-post. Du kobler til en postkasse én gang, og limer så inn én URL i klienten du allerede jobber i. {oauth} av de {count} klientene her bruker OAuth-flyten i nettleseren og trenger ingen API-nøkkel i det hele tatt; resten bruker en avgrenset API-nøkkel i en Authorization-header.',
    meta: {
      title: 'Koble e-post til Claude, ChatGPT og {count} MCP-klienter',
      description: 'Oppsettsguider per klient for MCPEmails sin MCP-server. Koble en ekte innboks til Claude, Claude Code, Cursor, VS Code, ChatGPT, Cline, Windsurf, n8n og flere.',
    },
    genericTitle: 'Står ikke klienten din på listen?',
    genericSub: 'Alle klienter som snakker Streamable HTTP MCP fungerer. Endepunktet, håndtrykket og verktøykatalogen står i dokumentasjonen.',
    genericCta: 'Les dokumentasjonen',
    breadcrumb: 'MCP-klienter',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: 'Dokumentasjon',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'AI-assistenter',
      editor: 'Kodeeditorer og IDE-er',
      terminal: 'Terminaler, CLI-er og skript',
    },
    authOauth: 'OAuth',
    authKey: 'API-nøkkel',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: '{client} åpnes med MCPEmails ferdig utfylt. Bekreft, og opprett kontoen og velg innboksen på nettsiden som åpnes etterpå.',
      command: 'Eller kjør dette i terminalen',
      copy: 'Kopier',
      copied: 'Kopiert',
    },
    breadcrumb: 'MCP-klienter',
    ctaPrimary: 'Koble til innboksen din',
    ctaSecondary: 'Les dokumentasjonen',
    endpoint: {
      title: 'Den ene verdien du trenger',
      sub: 'Alt på denne siden er måter å få denne URL-en inn i {client} på.',
      colField: 'Felt',
      colValue: 'Verdi',
      fieldUrl: 'MCP-serverens URL',
      fieldTransport: 'Transport',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: 'Autentisering',
      authOauth: 'OAuth 2.1, autorisasjonskode med PKCE. Ingen API-nøkkel.',
      authKey: 'Authorization: Bearer, med en avgrenset API-nøkkel fra dashbordet ditt.',
    },
    how: {
      eyebrow: 'Oppsett',
      title: 'Slik kobler du {client} til innboksen din',
      sub: 'Følg stegene i rekkefølge. De er skrevet for denne klienten.',
    },
    config: {
      title: 'Konfigurasjon',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: 'Før du starter',
      title: 'Dette snubler folk i med {client}',
    },
    limits: {
      title: 'Begrensninger verdt å vite om',
    },
    faq: {
      eyebrow: 'Vanlige spørsmål',
      title: '{client} og e-post, besvart',
    },
    related: {
      title: 'Sett opp en annen klient',
      sub: 'Samme innboks, samme URL. Koble til så mange klienter du vil.',
      link: 'Koble til {client}',
      all: 'Alle oppsettsguider for MCP-klienter',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: 'Relaterte oppsettsguider',
    guideLink: {
      intro: 'Offisiell dokumentasjon fra {client} for eksterne MCP-servere:',
      plain: 'Offisiell dokumentasjon fra {client}:',
    },
    postLink: {
      intro: 'Vil du ha en fullstendig gjennomgang?',
      claude: 'Slik kobler du Claude til e-posten din',
      chatgpt: 'Slik kobler du ChatGPT til e-posten din',
      editors: 'E-post for AI-agenter i Cursor, Cline og VS Code',
    },
    providers: {
      intro: 'Lurer du på hvilken postkasse du bør koble til først?',
      label: 'Se kompatibilitetsoversikten for leverandører',
    },
    connect: {
      intro: 'Kobler du til en bestemt postkasse?',
      label: 'Oppsettsguider for leverandører',
    },
  },
};

const ES = {
  hub: {
    eyebrow: 'Clientes MCP',
    title: 'Conecta tu bandeja a cualquier cliente MCP',
    lead: 'Un servidor MCP alojado, {count} guías de configuración. Elige el cliente que de verdad usas y sigue los pasos escritos para él, no una plantilla genérica.',
    answer: 'MCPEmails es un servidor MCP alojado para el correo. Conectas un buzón una vez y luego pegas una URL en el cliente con el que ya trabajas. {oauth} de los {count} clientes de aquí usan el flujo OAuth en el navegador y no necesitan ninguna clave de API; el resto usa una clave de API con permisos limitados en un encabezado Authorization.',
    meta: {
      title: 'Conecta el correo a Claude, ChatGPT y {count} clientes MCP',
      description: 'Guías por cliente para el servidor MCP de MCPEmails: conecta una bandeja real a Claude, Claude Code, Cursor, VS Code, ChatGPT, Cline, Windsurf, Zed y más.',
    },
    genericTitle: '¿Tu cliente no aparece?',
    genericSub: 'Funciona cualquier cliente que hable MCP sobre Streamable HTTP. El endpoint, el handshake y el catálogo de herramientas están en la documentación.',
    genericCta: 'Lee la documentación',
    breadcrumb: 'Clientes MCP',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: 'Documentación',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'Asistentes de IA',
      editor: 'Editores de código e IDE',
      terminal: 'Terminales, CLI y scripts',
    },
    authOauth: 'OAuth',
    authKey: 'Clave de API',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: '{client} se abre con MCPEmails ya rellenado. Confírmalo y luego crea tu cuenta y elige tu bandeja en la página del navegador que aparece.',
      command: 'O ejecuta esto en tu terminal',
      copy: 'Copiar',
      copied: 'Copiado',
    },
    breadcrumb: 'Clientes MCP',
    ctaPrimary: 'Conecta tu bandeja',
    ctaSecondary: 'Lee la documentación',
    endpoint: {
      title: 'El único valor que necesitas',
      sub: 'Todo en esta página es una forma de llevar esta URL a {client}.',
      colField: 'Campo',
      colValue: 'Valor',
      fieldUrl: 'URL del servidor MCP',
      fieldTransport: 'Transporte',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: 'Autenticación',
      authOauth: 'OAuth 2.1, código de autorización con PKCE. Sin clave de API.',
      authKey: 'Authorization: Bearer, con una clave de API de permisos limitados de tu panel.',
    },
    how: {
      eyebrow: 'Configuración',
      title: 'Cómo conectar {client} a tu bandeja',
      sub: 'Sigue los pasos en orden. Están escritos para este cliente.',
    },
    config: {
      title: 'Configuración',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: 'Antes de empezar',
      title: 'En qué suele tropezar la gente con {client}',
    },
    limits: {
      title: 'Límites que conviene conocer',
    },
    faq: {
      eyebrow: 'Preguntas frecuentes',
      title: '{client} y el correo: preguntas resueltas',
    },
    related: {
      title: 'Configura otro cliente',
      sub: 'La misma bandeja, la misma URL. Conecta todos los clientes que quieras.',
      link: 'Conecta {client}',
      all: 'Todas las guías de clientes MCP',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: 'Guías de configuración relacionadas',
    guideLink: {
      intro: 'Documentación oficial de {client} sobre servidores MCP remotos:',
      plain: 'Documentación oficial de {client}:',
    },
    postLink: {
      intro: '¿Prefieres una guía completa?',
      claude: 'Cómo conectar Claude a tu correo',
      chatgpt: 'Cómo conectar ChatGPT a tu correo',
      editors: 'Correo para agentes de IA en Cursor, Cline y VS Code',
    },
    providers: {
      intro: '¿No sabes qué buzón conectar primero?',
      label: 'Consulta la tabla de compatibilidad de proveedores',
    },
    connect: {
      intro: '¿Vas a conectar un buzón concreto?',
      label: 'Guías de configuración por proveedor',
    },
  },
};

const FR = {
  hub: {
    eyebrow: 'Clients MCP',
    title: 'Connectez votre boîte à n’importe quel client MCP',
    lead: 'Un serveur MCP hébergé, {count} guides de configuration. Choisissez le client que vous utilisez vraiment et suivez les étapes écrites pour lui, pas un modèle générique.',
    answer: 'MCPEmails est un serveur MCP hébergé pour l’e-mail. Vous connectez une boîte une seule fois, puis vous collez une URL dans le client où vous travaillez déjà. {oauth} des {count} clients présentés ici utilisent le flux OAuth dans le navigateur et n’ont besoin d’aucune clé API ; les autres utilisent une clé API à portée limitée dans un en-tête Authorization.',
    meta: {
      title: 'Connecter l’e-mail à Claude, ChatGPT et {count} clients MCP',
      description: 'Guides par client pour le serveur MCP de MCPEmails : connectez une vraie boîte à Claude, Claude Code, Cursor, VS Code, ChatGPT, Gemini CLI, n8n et d\'autres.',
    },
    genericTitle: 'Votre client n’est pas dans la liste ?',
    genericSub: 'Tout client compatible MCP en Streamable HTTP fonctionne. Le point de terminaison, la poignée de main et le catalogue d’outils sont dans la documentation.',
    genericCta: 'Lire la documentation',
    breadcrumb: 'Clients MCP',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: 'Docs',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'Assistants IA',
      editor: 'Éditeurs de code et IDE',
      terminal: 'Terminaux, CLI et scripts',
    },
    authOauth: 'OAuth',
    authKey: 'Clé API',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: '{client} s\'ouvre avec MCPEmails déjà rempli. Confirmez, puis créez votre compte et choisissez votre boîte dans la page du navigateur qui suit.',
      command: 'Ou exécutez ceci dans votre terminal',
      copy: 'Copier',
      copied: 'Copié',
    },
    breadcrumb: 'Clients MCP',
    ctaPrimary: 'Connecter votre boîte',
    ctaSecondary: 'Lire la documentation',
    endpoint: {
      title: 'La seule valeur dont vous avez besoin',
      sub: 'Tout ce qui figure sur cette page sert à faire entrer cette URL dans {client}.',
      colField: 'Champ',
      colValue: 'Valeur',
      fieldUrl: 'URL du serveur MCP',
      fieldTransport: 'Transport',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: 'Authentification',
      authOauth: 'OAuth 2.1, code d’autorisation avec PKCE. Aucune clé API.',
      authKey: 'Authorization: Bearer, avec une clé API à portée limitée issue de votre tableau de bord.',
    },
    how: {
      eyebrow: 'Configuration',
      title: 'Comment connecter {client} à votre boîte',
      sub: 'Suivez les étapes dans l’ordre. Elles sont rédigées pour ce client.',
    },
    config: {
      title: 'Configuration',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: 'Avant de commencer',
      title: 'Ce qui fait trébucher avec {client}',
    },
    limits: {
      title: 'Limites à connaître',
    },
    faq: {
      eyebrow: 'FAQ',
      title: '{client} et l’e-mail : vos questions',
    },
    related: {
      title: 'Configurer un autre client',
      sub: 'La même boîte, la même URL. Connectez autant de clients que vous voulez.',
      link: 'Connecter {client}',
      all: 'Tous les guides de configuration des clients MCP',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: 'Guides de configuration associés',
    guideLink: {
      intro: 'Documentation officielle de {client} sur les serveurs MCP distants :',
      plain: 'Documentation officielle de {client} :',
    },
    postLink: {
      intro: 'Vous préférez un guide complet ?',
      claude: 'Connecter Claude à vos e-mails',
      chatgpt: 'Connecter ChatGPT à vos e-mails',
      editors: 'L\'e-mail pour les agents IA dans Cursor, Cline et VS Code',
    },
    providers: {
      intro: 'Vous ne savez pas quelle boîte connecter en premier ?',
      label: 'Voir le tableau de compatibilité des fournisseurs',
    },
    connect: {
      intro: 'Vous connectez une boîte précise ?',
      label: 'Guides de configuration par fournisseur',
    },
  },
};

const ZH = {
  hub: {
    eyebrow: 'MCP 客户端',
    title: '把邮箱接入任意 AI 应用和 MCP 客户端',
    lead: '一个托管的 MCP 服务器，{count} 份配置指南。找到你在用的客户端，按它自己的步骤操作。',
    answer: 'MCPEmails 是托管的邮箱 MCP 服务器。邮箱只需连接一次，然后把一个地址粘贴到你在用的客户端里。这里的 {count} 个客户端中，{oauth} 个在浏览器中用 OAuth 登录，不需要 API 密钥；其余的在 Authorization 请求头中填入限定权限范围的 API 密钥。',
    meta: {
      title: 'Kimi、豆包工作、Claude 等 {count} 个 AI 应用接入邮箱',
      description: '把 QQ邮箱、163邮箱、Outlook 或企业邮箱接入你在用的 AI 应用：Kimi、WorkBuddy、豆包工作、DeepSeek、千问办公、TRAE、Claude、ChatGPT、Cursor、VS Code 等，每个应用都有单独的 MCP 配置指南。',
    },
    genericTitle: '没找到你用的客户端？',
    genericSub: '支持 Streamable HTTP 的 MCP 客户端都可以连接。服务器地址、握手流程和全部工具都写在文档里。',
    genericCta: '查看文档',
    breadcrumb: 'MCP 客户端',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: '文档',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'AI 助手',
      editor: '代码编辑器和 IDE',
      terminal: '终端、命令行工具和脚本',
    },
    authOauth: 'OAuth',
    authKey: 'API 密钥',
    // The headings over the three lists; English where a language has none (CLIENT_CATEGORIES).
    groups: { assistant: 'AI 助手', editor: '代码编辑器和 IDE', terminal: '终端、命令行和脚本' },
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: '{client} 会打开，并已填好 MCPEmails。确认后，在接下来打开的浏览器页面中创建账户并选择邮箱。',
      command: '也可以在终端中运行',
      copy: '复制',
      copied: '已复制',
    },
    breadcrumb: 'MCP 客户端',
    ctaPrimary: '连接邮箱',
    ctaSecondary: '查看文档',
    endpoint: {
      title: '只需要这一个地址',
      sub: '本页的每一步，都是为了把这个地址填进 {client}。',
      colField: '项目',
      colValue: '内容',
      fieldUrl: 'MCP 服务器地址',
      fieldTransport: '传输方式',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: '身份验证',
      authOauth: 'OAuth 2.1，OAuth 授权码加 PKCE。不需要 API 密钥。',
      authKey: 'Authorization: Bearer，使用在控制台创建的限定权限范围的 API 密钥。',
    },
    how: {
      eyebrow: '配置步骤',
      title: '{client} 怎么连接邮箱',
      sub: '按顺序完成下面的步骤。这些步骤是按这个客户端写的。',
    },
    config: {
      title: '配置',
      terminal: '终端',
      json: 'json',
    },
    gotchas: {
      eyebrow: '开始之前',
      title: '配置 {client} 时容易出错的地方',
    },
    limits: {
      title: '需要了解的限制',
    },
    faq: {
      eyebrow: '常见问题',
      title: '{client} 连接邮箱的常见问题',
    },
    related: {
      title: '连接其他客户端',
      sub: '同一个邮箱，同一个地址。可以连接任意多个客户端。',
      link: '{client} 连接邮箱',
      all: '全部 MCP 客户端配置指南',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: '相关配置指南',
    guideLink: {
      intro: '{client} 官方的远程 MCP 服务器文档：',
      plain: '{client} 官方文档：',
    },
    postLink: {
      intro: '想看完整的教程？',
      claude: 'Claude 怎么连接邮箱',
      chatgpt: 'ChatGPT 怎么连接邮箱',
      editors: '在 Cursor、Cline 和 VS Code 中让 AI 智能体使用邮箱',
    },
    providers: {
      intro: '不确定先连接哪个邮箱？',
      label: '查看邮箱服务商兼容性一览表',
    },
    connect: {
      intro: '要连接某一种邮箱？',
      label: '各邮箱服务商的连接指南',
    },
  },
};

const DE = {
  hub: {
    eyebrow: 'MCP-Clients',
    title: 'Verbinden Sie Ihr Postfach mit jedem MCP-Client',
    lead: 'Ein gehosteter MCP-Server, {count} Setup-Anleitungen. Wählen Sie den Client, den Sie wirklich nutzen, und folgen Sie den Schritten, die für ihn geschrieben sind, nicht einer allgemeinen Vorlage.',
    answer: 'MCPEmails ist ein gehosteter MCP-Server für E-Mail. Sie verbinden ein Postfach einmal und fügen dann eine URL in den Client ein, in dem Sie ohnehin arbeiten. {oauth} der {count} Clients hier nutzen den OAuth-Ablauf im Browser und brauchen gar keinen API-Schlüssel; die übrigen verwenden einen API-Schlüssel mit Scopes in einem Authorization-Header.',
    meta: {
      title: 'E-Mail für Claude, ChatGPT und {count} MCP-Clients',
      description: 'Setup-Anleitungen pro Client für den MCP-Server von MCPEmails: Claude, Claude Code, Cursor, VS Code, ChatGPT, Cline, Windsurf, Gemini CLI, Zed, n8n und mehr.',
    },
    genericTitle: 'Ihr Client fehlt?',
    genericSub: 'Jeder Client, der MCP über Streamable HTTP spricht, funktioniert. Endpunkt, Handshake und Tool-Katalog finden Sie in der Dokumentation.',
    genericCta: 'Zur Dokumentation',
    breadcrumb: 'MCP-Clients',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: 'Doku',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'KI-Assistenten',
      editor: 'Code-Editoren und IDEs',
      terminal: 'Terminals, CLIs und Skripte',
    },
    authOauth: 'OAuth',
    authKey: 'API-Schlüssel',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: '{client} öffnet sich mit MCPEmails bereits eingetragen. Bestätigen Sie, dann erstellen Sie Ihr Konto und wählen Ihr Postfach auf der folgenden Browserseite.',
      command: 'Oder im Terminal ausführen',
      copy: 'Kopieren',
      copied: 'Kopiert',
    },
    breadcrumb: 'MCP-Clients',
    ctaPrimary: 'Postfach verbinden',
    ctaSecondary: 'Zur Dokumentation',
    endpoint: {
      title: 'Der eine Wert, den Sie brauchen',
      sub: 'Alles auf dieser Seite dient dazu, diese URL in {client} einzutragen.',
      colField: 'Feld',
      colValue: 'Wert',
      fieldUrl: 'MCP-Server-URL',
      fieldTransport: 'Transport',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: 'Authentifizierung',
      authOauth: 'OAuth 2.1, Autorisierungscode mit PKCE. Kein API-Schlüssel.',
      authKey: 'Authorization: Bearer, mit einem API-Schlüssel mit Scopes aus Ihrem Dashboard.',
    },
    how: {
      eyebrow: 'Setup',
      title: 'So verbinden Sie {client} mit Ihrem Postfach',
      sub: 'Folgen Sie den Schritten der Reihe nach. Sie sind für diesen Client geschrieben.',
    },
    config: {
      title: 'Konfiguration',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: 'Bevor Sie beginnen',
      title: 'Typische Stolperfallen in {client}',
    },
    limits: {
      title: 'Wichtige Grenzen',
    },
    faq: {
      eyebrow: 'FAQ',
      title: '{client} und E-Mail: Fragen und Antworten',
    },
    related: {
      title: 'Weiteren Client einrichten',
      sub: 'Dasselbe Postfach, dieselbe URL. Verbinden Sie so viele Clients, wie Sie möchten.',
      link: '{client} verbinden',
      all: 'Alle Setup-Anleitungen für MCP-Clients',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: 'Verwandte Setup-Anleitungen',
    guideLink: {
      intro: 'Offizielle Dokumentation von {client} zu entfernten MCP-Servern:',
      plain: 'Offizielle Dokumentation von {client}:',
    },
    postLink: {
      intro: 'Lieber eine ausführliche Anleitung?',
      claude: 'So verbinden Sie Claude mit Ihren E-Mails',
      chatgpt: 'So verbinden Sie ChatGPT mit Ihren E-Mails',
      editors: 'E-Mail für KI-Agenten in Cursor, Cline und VS Code',
    },
    providers: {
      intro: 'Unsicher, welches Postfach Sie zuerst verbinden sollen?',
      label: 'Zur Kompatibilitätsübersicht der Anbieter',
    },
    connect: {
      intro: 'Sie verbinden ein bestimmtes Postfach?',
      label: 'Setup-Anleitungen nach Anbieter',
    },
  },
};

const PT = {
  hub: {
    eyebrow: 'Clientes MCP',
    title: 'Conecte sua caixa de entrada a qualquer cliente MCP',
    lead: 'Um servidor MCP hospedado, {count} guias de configuração. Escolha o cliente que você realmente usa e siga os passos escritos para ele, não um modelo genérico.',
    answer: 'O MCPEmails é um servidor MCP hospedado para e-mail. Você conecta uma caixa de correio uma vez e depois cola uma URL no cliente em que já trabalha. {oauth} dos {count} clientes daqui usam o fluxo OAuth no navegador e não precisam de chave de API nenhuma; os demais usam uma chave de API com permissões limitadas em um cabeçalho Authorization.',
    meta: {
      title: 'Conecte o e-mail ao Claude, ChatGPT e {count} clientes MCP',
      description: 'Guias de configuração por cliente para o servidor MCP do MCPEmails. Conecte uma caixa real ao Claude, Claude Code, Cursor, VS Code, ChatGPT, n8n e outros.',
    },
    genericTitle: 'Seu cliente não está na lista?',
    genericSub: 'Qualquer cliente que fale MCP via Streamable HTTP funciona. O endpoint, o handshake e o catálogo de ferramentas estão na documentação.',
    genericCta: 'Ler a documentação',
    breadcrumb: 'Clientes MCP',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: 'Docs',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'Assistentes de IA',
      editor: 'Editores de código e IDEs',
      terminal: 'Terminais, CLIs e scripts',
    },
    authOauth: 'OAuth',
    authKey: 'Chave de API',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: 'O {client} abre com o MCPEmails já preenchido. Confirme e, na página do navegador que vem em seguida, crie sua conta e escolha sua caixa de entrada.',
      command: 'Ou rode isto no seu terminal',
      copy: 'Copiar',
      copied: 'Copiado',
    },
    breadcrumb: 'Clientes MCP',
    ctaPrimary: 'Conectar sua caixa de entrada',
    ctaSecondary: 'Ler a documentação',
    endpoint: {
      title: 'O único valor de que você precisa',
      sub: 'Tudo nesta página é uma forma de colocar esta URL no {client}.',
      colField: 'Campo',
      colValue: 'Valor',
      fieldUrl: 'URL do servidor MCP',
      fieldTransport: 'Transporte',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: 'Autenticação',
      authOauth: 'OAuth 2.1, código de autorização com PKCE. Sem chave de API.',
      authKey: 'Authorization: Bearer, com uma chave de API de permissões limitadas do seu painel.',
    },
    how: {
      eyebrow: 'Configuração',
      title: 'Como conectar o {client} à sua caixa de entrada',
      sub: 'Siga os passos na ordem. Eles foram escritos para este cliente.',
    },
    config: {
      title: 'Configuração',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: 'Antes de começar',
      title: 'Onde as pessoas costumam tropeçar no {client}',
    },
    limits: {
      title: 'Limites que vale a pena conhecer',
    },
    faq: {
      eyebrow: 'Perguntas frequentes',
      title: '{client} e e-mail: perguntas e respostas',
    },
    related: {
      title: 'Configure outro cliente',
      sub: 'A mesma caixa de entrada, a mesma URL. Conecte quantos clientes quiser.',
      link: 'Conectar o {client}',
      all: 'Todos os guias de configuração de clientes MCP',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: 'Guias de configuração relacionados',
    guideLink: {
      intro: 'Documentação oficial do {client} sobre servidores MCP remotos:',
      plain: 'Documentação oficial do {client}:',
    },
    postLink: {
      intro: 'Prefere um passo a passo completo?',
      claude: 'Como conectar o Claude ao seu e-mail',
      chatgpt: 'Como conectar o ChatGPT ao seu e-mail',
      editors: 'E-mail para agentes de IA no Cursor, Cline e VS Code',
    },
    providers: {
      intro: 'Na dúvida sobre qual caixa de correio conectar primeiro?',
      label: 'Veja a tabela de compatibilidade de provedores',
    },
    connect: {
      intro: 'Vai conectar uma caixa de correio específica?',
      label: 'Guias de configuração por provedor',
    },
  },
};

const JA = {
  hub: {
    eyebrow: 'MCPクライアント',
    title: 'あらゆるMCPクライアントに受信トレイを接続',
    lead: 'ホスト型のMCPサーバーが1つ、セットアップガイドが{count}件。汎用のテンプレートではなく、実際に使っているクライアント向けに書かれた手順に従ってください。',
    answer: 'MCPEmailsはメール用のホスト型MCPサーバーです。メールボックスを一度接続したら、普段使っているクライアントにURLを1つ貼り付けるだけです。ここにある{count}件のクライアントのうち{oauth}件はブラウザーでのOAuthフローを使うため、APIキーは一切不要です。それ以外は、権限を絞ったAPIキーをAuthorizationヘッダーで渡します。',
    meta: {
      title: 'メールをClaude、Cursor、ChatGPTなど{count}種類のMCPクライアントに接続',
      description: 'MCPEmailsのMCPサーバーのクライアント別セットアップガイドです。実際の受信トレイをClaude、Claude Code、Cursor、VS Code、ChatGPT、Cline、Windsurf、Gemini CLI、Zed、JetBrains、Raycast、Warp、n8n、curlに接続できます。',
    },
    genericTitle: 'お使いのクライアントが一覧にない場合',
    genericSub: 'Streamable HTTPでMCPに対応したクライアントなら動作します。エンドポイント、ハンドシェイク、ツールの一覧はドキュメントに記載しています。',
    genericCta: 'ドキュメントを読む',
    breadcrumb: 'MCPクライアント',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: 'ドキュメント',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'AIアシスタント',
      editor: 'コードエディタとIDE',
      terminal: 'ターミナル、CLI、スクリプト',
    },
    authOauth: 'OAuth',
    authKey: 'APIキー',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: 'MCPEmailsが入力済みの状態で{client}が開きます。確認したら、続いて開くブラウザーのページでアカウントを作成し、受信トレイを選んでください。',
      command: 'またはターミナルで次を実行',
      copy: 'コピー',
      copied: 'コピーしました',
    },
    breadcrumb: 'MCPクライアント',
    ctaPrimary: '受信トレイを接続',
    ctaSecondary: 'ドキュメントを読む',
    endpoint: {
      title: '必要な値は1つだけ',
      sub: 'このページの内容はすべて、このURLを{client}に設定するための方法です。',
      colField: '項目',
      colValue: '値',
      fieldUrl: 'MCPサーバーURL',
      fieldTransport: 'トランスポート',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: '認証',
      authOauth: 'OAuth 2.1、PKCE付き認可コード。APIキーは不要です。',
      authKey: 'Authorization: Bearer。ダッシュボードで発行した、権限を絞ったAPIキーを使います。',
    },
    how: {
      eyebrow: 'セットアップ',
      title: '{client}を受信トレイに接続する方法',
      sub: '順番に進めてください。このクライアント向けの手順です。',
    },
    config: {
      title: '設定',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: '始める前に',
      title: '{client}でつまずきやすいポイント',
    },
    limits: {
      title: '知っておきたい制限',
    },
    faq: {
      eyebrow: 'よくある質問',
      title: '{client}とメールに関するよくある質問',
    },
    related: {
      title: 'ほかのクライアントを設定する',
      sub: '同じ受信トレイ、同じURLです。クライアントはいくつでも接続できます。',
      link: '{client}を接続',
      all: 'MCPクライアントのセットアップガイド一覧',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: '関連するセットアップガイド',
    guideLink: {
      intro: 'リモートMCPサーバーに関する{client}の公式ドキュメント：',
      plain: '{client}の公式ドキュメント：',
    },
    postLink: {
      intro: '詳しい手順をまとめた記事もあります。',
      claude: 'Claudeをメールに接続する方法',
      chatgpt: 'ChatGPTをメールに接続する方法',
      editors: 'Cursor、Cline、VS CodeのAIエージェントでメールを使う',
    },
    providers: {
      intro: 'どのメールボックスから接続するか迷っていますか。',
      label: 'プロバイダー互換性の一覧を見る',
    },
    connect: {
      intro: '特定のメールボックスを接続しますか。',
      label: 'プロバイダー別セットアップガイド',
    },
  },
};

const IT = {
  hub: {
    eyebrow: 'Client MCP',
    title: 'Collega la tua casella a qualsiasi client MCP',
    lead: 'Un solo server MCP gestito, {count} guide alla configurazione. Scegli il client che usi davvero e segui i passaggi scritti apposta per quel client, non un modello generico.',
    answer: 'MCPEmails è un server MCP gestito per l\'email. Colleghi una casella di posta una volta, poi incolli un URL nel client in cui lavori già. {oauth} dei {count} client di questa pagina usano il flusso OAuth nel browser e non richiedono nessuna chiave API; gli altri usano una chiave API con scope limitati in un\'intestazione Authorization.',
    meta: {
      title: 'Collega l\'email a Claude, ChatGPT e {count} client MCP',
      description: 'Guide di configurazione, client per client, del server MCP di MCPEmails: collega una casella vera a Claude, Claude Code, Cursor, VS Code, ChatGPT, n8n e altri.',
    },
    genericTitle: 'Il tuo client non è in elenco?',
    genericSub: 'Funziona qualsiasi client che supporti MCP su Streamable HTTP. L\'endpoint, l\'handshake e il catalogo degli strumenti sono nella documentazione.',
    genericCta: 'Leggi la documentazione',
    breadcrumb: 'Client MCP',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: 'Documentazione',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'Assistenti AI',
      editor: 'Editor di codice e IDE',
      terminal: 'Terminali, CLI e script',
    },
    authOauth: 'OAuth',
    authKey: 'Chiave API',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: '{client} si apre con MCPEmails già inserito. Conferma, poi crea il tuo account e scegli la tua casella nella pagina del browser che segue.',
      command: 'Oppure esegui questo comando nel terminale',
      copy: 'Copia',
      copied: 'Copiato',
    },
    breadcrumb: 'Client MCP',
    ctaPrimary: 'Collega la tua casella',
    ctaSecondary: 'Leggi la documentazione',
    endpoint: {
      title: 'L\'unico valore che ti serve',
      sub: 'Tutto ciò che trovi in questa pagina serve a inserire questo URL in {client}.',
      colField: 'Campo',
      colValue: 'Valore',
      fieldUrl: 'URL del server MCP',
      fieldTransport: 'Trasporto',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: 'Autenticazione',
      authOauth: 'OAuth 2.1, codice di autorizzazione con PKCE. Nessuna chiave API.',
      authKey: 'Authorization: Bearer, con una chiave API con scope limitati creata nella tua dashboard.',
    },
    how: {
      eyebrow: 'Configurazione',
      title: 'Come collegare {client} alla tua casella',
      sub: 'Segui i passaggi in ordine. Sono scritti per questo client.',
    },
    config: {
      title: 'Configurazione',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: 'Prima di iniziare',
      title: 'Dove si inciampa di solito con {client}',
    },
    limits: {
      title: 'Limiti da conoscere',
    },
    faq: {
      eyebrow: 'FAQ',
      title: '{client} e l\'email: domande e risposte',
    },
    related: {
      title: 'Configura un altro client',
      sub: 'La stessa casella, lo stesso URL. Collega tutti i client che vuoi.',
      link: 'Collega {client}',
      all: 'Tutte le guide alla configurazione dei client MCP',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: 'Guide alla configurazione correlate',
    guideLink: {
      intro: 'Documentazione ufficiale di {client} sui server MCP remoti:',
      plain: 'Documentazione ufficiale di {client}:',
    },
    postLink: {
      intro: 'Preferisci una guida passo passo completa?',
      claude: 'Come collegare Claude alla tua email',
      chatgpt: 'Come collegare ChatGPT alla tua email',
      editors: 'L\'email per gli agenti AI in Cursor, Cline e VS Code',
    },
    providers: {
      intro: 'Non sai quale casella collegare per prima?',
      label: 'Consulta la tabella di compatibilità dei provider',
    },
    connect: {
      intro: 'Devi collegare una casella specifica?',
      label: 'Guide alla configurazione per provider',
    },
  },
};

const KO = {
  hub: {
    eyebrow: 'MCP 클라이언트',
    title: '어떤 MCP 클라이언트에든 메일함 연결',
    lead: '호스팅형 MCP 서버 하나, 설정 가이드 {count}개. 실제로 쓰는 클라이언트를 골라, 일반적인 템플릿이 아니라 그 클라이언트에 맞춰 쓴 단계를 따라 하세요.',
    answer: 'MCPEmails는 이메일용 호스팅형 MCP 서버입니다. 메일함을 한 번 연결한 다음, 이미 쓰고 있는 클라이언트에 URL 하나만 붙여넣으면 됩니다. 여기 있는 클라이언트 {count}개 중 {oauth}개는 브라우저에서 OAuth 절차로 연결하므로 API 키가 전혀 필요 없고, 나머지는 권한이 제한된 API 키를 Authorization 헤더에 넣어 사용합니다.',
    meta: {
      title: 'Claude, ChatGPT 등 MCP 클라이언트 {count}개에 이메일 연결',
      description: 'MCPEmails MCP 서버의 클라이언트별 설정 가이드: 실제 메일함을 Claude, Claude Code, Cursor, VS Code, ChatGPT, Windsurf, Zed, n8n 등에 연결하세요.',
    },
    genericTitle: '사용하는 클라이언트가 목록에 없나요?',
    genericSub: 'Streamable HTTP MCP를 지원하는 클라이언트라면 모두 사용할 수 있습니다. 엔드포인트, 핸드셰이크, 도구 목록은 문서에 있습니다.',
    genericCta: '문서 보기',
    breadcrumb: 'MCP 클라이언트',
    // The word for "Docs" in the breadcrumb, as this language's site menu has it (home.json nav.docs).
    breadcrumbDocs: '문서',
    // Headings of the three groups on /docs/clients, by category id (CLIENT_CATEGORIES in clients.mjs).
    groups: {
      assistant: 'AI 어시스턴트',
      editor: '코드 에디터와 IDE',
      terminal: '터미널, CLI, 스크립트',
    },
    authOauth: 'OAuth',
    authKey: 'API 키',
  },
  page: {
    // The one-click install in the hero (install-links.mjs), on pages whose client has one.
    install: {
      after: 'MCPEmails가 입력된 상태로 {client}이(가) 열립니다. 확인한 다음, 이어서 열리는 브라우저 페이지에서 계정을 만들고 메일함을 선택하세요.',
      command: '또는 터미널에서 다음 명령을 실행하세요',
      copy: '복사',
      copied: '복사됨',
    },
    breadcrumb: 'MCP 클라이언트',
    ctaPrimary: '메일함 연결',
    ctaSecondary: '문서 보기',
    endpoint: {
      title: '필요한 값은 이것 하나',
      sub: '이 페이지의 모든 내용은 이 URL을 {client}에 넣는 방법입니다.',
      colField: '항목',
      colValue: '값',
      fieldUrl: 'MCP 서버 URL',
      fieldTransport: '전송 방식',
      transport: 'Streamable HTTP (MCP 2025-06-18)',
      fieldAuth: '인증',
      authOauth: 'OAuth 2.1, PKCE를 사용하는 인증 코드 방식. API 키가 필요 없습니다.',
      authKey: 'Authorization: Bearer, 대시보드에서 만든 권한이 제한된 API 키를 사용합니다.',
    },
    how: {
      eyebrow: '설정',
      title: '{client}을(를) 메일함에 연결하는 방법',
      sub: '순서대로 따라 하세요. 이 클라이언트에 맞춘 단계입니다.',
    },
    config: {
      title: '구성',
      terminal: 'terminal',
      json: 'json',
    },
    gotchas: {
      eyebrow: '시작하기 전에',
      title: '{client}에서 자주 막히는 부분',
    },
    limits: {
      title: '알아 두면 좋은 제한 사항',
    },
    faq: {
      eyebrow: 'FAQ',
      title: '{client} 이메일 연결, 자주 묻는 질문',
    },
    related: {
      title: '다른 클라이언트 설정',
      sub: '같은 메일함, 같은 URL. 클라이언트는 원하는 만큼 연결할 수 있습니다.',
      link: '{client} 연결',
      all: 'MCP 클라이언트 설정 가이드 전체 보기',
    },
    // Heading over a block of links to related setup pages.
    seeAlso: '관련 설정 가이드',
    guideLink: {
      intro: '원격 MCP 서버에 관한 {client} 공식 문서:',
      plain: '{client} 공식 문서:',
    },
    postLink: {
      intro: '처음부터 끝까지 따라 하는 안내가 필요하신가요?',
      claude: 'Claude를 이메일에 연결하는 방법',
      chatgpt: 'ChatGPT를 이메일에 연결하는 방법',
      editors: 'Cursor, Cline, VS Code의 AI 에이전트를 위한 이메일',
    },
    providers: {
      intro: '어떤 메일함부터 연결할지 고민되시나요?',
      label: '이메일 서비스별 호환성 표 보기',
    },
    connect: {
      intro: '특정 메일함을 연결하려고 하시나요?',
      label: '이메일 서비스별 설정 가이드',
    },
  },
};

const UI = { en: EN, nb: NB, es: ES, fr: FR, zh: ZH, de: DE, pt: PT, ja: JA, it: IT, ko: KO };

export function clientUi(locale) {
  return UI[locale] ?? EN;
}

/** Tiny placeholder substitution, so these strings can hold {client} and {count}. */
export function fill(template, values) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) =>
    Object.prototype.hasOwnProperty.call(values, k) ? String(values[k]) : m,
  );
}
