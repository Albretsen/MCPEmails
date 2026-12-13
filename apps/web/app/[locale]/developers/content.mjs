// Copy for /developers, the developer landing page, in every locale.
//
// Kept next to the page rather than in messages/: a messages/ namespace is
// serialised into every marketing page, and this copy is only read here
// (apps/web/CLAUDE.md).
//
// TRANSLATION: en, nb, es, fr, de, pt, ja, it, ko and zh each have their own object of
// the same shape. A copy change goes into all ten.
//
// Every claim is traced to code. If one of these changes, change the page:
//   providers              src/lib/email-providers/*, /docs/providers;
//                          Fastmail is Sign in with Fastmail or an app password (IMAP/SMTP, no JMAP)
//   one endpoint           supabase/functions/mcp-server/index.ts, /api/mcp
//   flat price             src/lib/stripe/plans.ts: paid plans carry no
//                          per-call price; the page names no limit
//   webhooks               PR claude/dev-api-webhooks (Pro and Business,
//                          HMAC-SHA256 signature, retries up to 24 hours,
//                          about two minutes, polling)
//   idempotency            claimOutboundIdempotency + idempotency-replay.ts
//   scoped keys            src/lib/api-keys/scopes.ts, api_keys.inbox_ids
//   send approval          send_review_mode per inbox (every plan)
//   open source            /self-hosting, github.com/Albretsen/MCPEmails
//
// No competitor names on this page, and no tool count.
// Inline markup: `code`, **bold** and [label](/path), rendered by the page.

const en = {
  meta: {
    title: 'Email API for AI agents, on the inboxes you already have',
    description:
      'Give scripts, n8n workflows and your own AI agents a real Gmail, Outlook or IMAP mailbox over one HTTPS endpoint, with MCP and signed webhooks on the same key.',
  },
  breadcrumb: 'Developers',
  hero: {
    eyebrow: 'Developers',
    title: 'An email API for AI agents, on the inboxes you already have',
    lead:
      'Connect Gmail, Outlook or any IMAP mailbox once. Your scripts, workflows and agents then read, search, draft and send from those real addresses over one HTTPS endpoint, with MCP and webhooks on the same key.',
    primary: 'Read the developer guide',
    secondary: 'See pricing',
  },
  why: {
    h: 'What you get',
    cards: [
      {
        h: 'Your real mailboxes',
        p: 'Gmail, Outlook and Microsoft 365, iCloud, Yahoo, Zoho, Fastmail by sign-in or app password, and any IMAP server. Agents work on the addresses your customers already know, with their history and their sender reputation. Nothing to migrate.',
      },
      {
        h: 'MCP and webhooks on one key',
        p: 'The endpoint that Claude and ChatGPT connect to also answers plain HTTPS from your code. On Pro and Business, a webhook starts your workflow when mail arrives, usually within about two minutes.',
      },
      {
        h: 'A flat price',
        p: 'Paid plans have a fixed monthly price and no per-call charge, so a busy workflow costs the same as a quiet one. Start free with one inbox.',
      },
      {
        h: 'Signed webhooks',
        p: 'Every delivery is signed with HMAC-SHA256 over a timestamp and the body, carries an event id for deduplication, and is retried up to six times when your endpoint does not answer.',
      },
      {
        h: 'Idempotent sends',
        p: 'Pass an `idempotency_key` and retry after a dropped connection without sending twice. The retry hands back the original message id.',
      },
      {
        h: 'Scoped keys',
        p: 'Each key holds only the permissions and inboxes it needs, so a triage script can read the support inbox and nothing else. Revoke one key without touching the others.',
      },
      {
        h: 'Send approval',
        p: 'Hold every send from an inbox until a person approves it. A good default while a new automation proves itself.',
      },
      {
        h: 'Open source',
        p: 'The server is open source, so you can read how each call is handled. You can also [run it yourself](/self-hosting).',
      },
    ],
  },
  how: {
    h: 'How it works',
    steps: [
      'Connect a mailbox in the dashboard. Outlook signs in with Microsoft; most other providers take an app password.',
      'Create an API key, tick the scopes it needs and, if you like, pin it to some inboxes.',
      'Call `tools/list` to see what the key can do, then `tools/call` to read, search, draft or send.',
      'On Pro or Business, add a webhook endpoint so new mail reaches your workflow without polling.',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: 'What developers build',
    items: [
      '**n8n and other workflow tools:** start a workflow on new mail, read it, and file, draft or reply.',
      '**Coding agents:** give Claude Code a real inbox over HTTP with one command and a key.',
      '**Support and sales agents:** triage a shared inbox, draft answers for a person to approve, follow up on schedule.',
      '**Your own agent:** call the same tools from any language that can send an HTTPS request.',
    ],
  },
  cta: {
    title: 'Connect an inbox and make your first call',
    sub: 'One inbox is free, forever. No card required.',
    button: 'Get started free',
    guide: 'Developer guide',
    pricing: 'See pricing',
  },
  featureList: [
    'Email API over HTTPS (JSON-RPC 2.0, Model Context Protocol)',
    'Works with existing Gmail, Outlook, Microsoft 365 and IMAP mailboxes',
    'Signed webhooks for new mail',
    'Idempotency keys for safe retries',
    'Scoped API keys with per-inbox access',
    'Human approval before sending',
  ],
};

const nb = {
  meta: {
    title: 'E-post-API for AI-agenter, på innboksene du allerede har',
    description:
      'Gi skript, n8n og egne AI-agenter en ekte Gmail-, Outlook- eller IMAP-postboks over ett HTTPS-endepunkt. MCP og signerte webhooks på samme nøkkel.',
  },
  breadcrumb: 'Utviklere',
  hero: {
    eyebrow: 'Utviklere',
    title: 'Et e-post-API for AI-agenter, på innboksene du allerede har',
    lead:
      'Koble til Gmail, Outlook eller en hvilken som helst IMAP-postboks én gang. Skriptene, arbeidsflytene og agentene dine leser, søker, skriver utkast og sender fra de ekte adressene over ett HTTPS-endepunkt, med MCP og webhooks på samme nøkkel.',
    primary: 'Les utviklerguiden',
    secondary: 'Se priser',
  },
  why: {
    h: 'Det du får',
    cards: [
      {
        h: 'Dine ekte postbokser',
        p: 'Gmail, Outlook og Microsoft 365, iCloud, Yahoo, Zoho, Fastmail med innlogging eller app-passord, og enhver IMAP-server. Agentene jobber på adressene kundene dine allerede kjenner, med historikken og avsenderomdømmet. Ingenting å migrere.',
      },
      {
        h: 'MCP og webhooks på én nøkkel',
        p: 'Endepunktet som Claude og ChatGPT kobler seg til, svarer også på vanlig HTTPS fra koden din. På Pro og Business starter en webhook arbeidsflyten din når e-post kommer inn, vanligvis innen rundt to minutter.',
      },
      {
        h: 'En fast pris',
        p: 'Betalte planer har en fast månedspris og ingen kostnad per kall, så en travel arbeidsflyt koster det samme som en rolig. Start gratis med én innboks.',
      },
      {
        h: 'Signerte webhooks',
        p: 'Hver levering signeres med HMAC-SHA256 over et tidsstempel og kroppen, har en hendelses-id for deduplisering, og prøves på nytt opptil seks ganger når endepunktet ditt ikke svarer.',
      },
      {
        h: 'Idempotente sendinger',
        p: 'Send med en `idempotency_key` og prøv igjen etter en brutt tilkobling uten å sende to ganger. Det nye forsøket gir deg tilbake den opprinnelige meldings-id-en.',
      },
      {
        h: 'Avgrensede nøkler',
        p: 'Hver nøkkel har bare tillatelsene og innboksene den trenger, så et sorteringsskript kan lese support-innboksen og ingenting annet. Trekk tilbake én nøkkel uten å røre de andre.',
      },
      {
        h: 'Godkjenning av sending',
        p: 'Hold tilbake alle sendinger fra en innboks til en person godkjenner dem. Et godt utgangspunkt mens en ny automatisering beviser seg.',
      },
      {
        h: 'Åpen kildekode',
        p: 'Serveren er åpen kildekode, så du kan lese hvordan hvert kall håndteres. Du kan også [kjøre den selv](/self-hosting).',
      },
    ],
  },
  how: {
    h: 'Slik fungerer det',
    steps: [
      'Koble til en postboks i dashbordet. Outlook logger inn med Microsoft; de fleste andre leverandører tar et app-passord.',
      'Opprett en API-nøkkel, huk av omfangene den trenger og lås den gjerne til noen innbokser.',
      'Kall `tools/list` for å se hva nøkkelen kan gjøre, deretter `tools/call` for å lese, søke, skrive utkast eller sende.',
      'På Pro eller Business, legg til et webhook-endepunkt så ny e-post når arbeidsflyten din uten polling.',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: 'Det utviklere bygger',
    items: [
      '**n8n og andre arbeidsflytverktøy:** start en arbeidsflyt på ny e-post, les den, og arkiver, skriv utkast eller svar.',
      '**Kodeagenter:** gi Claude Code en ekte innboks over HTTP med én kommando og en nøkkel.',
      '**Support- og salgsagenter:** sorter en delt innboks, skriv utkast til svar som en person godkjenner, følg opp etter tidsplan.',
      '**Din egen agent:** kall de samme verktøyene fra et hvilket som helst språk som kan sende en HTTPS-forespørsel.',
    ],
  },
  cta: {
    title: 'Koble til en innboks og gjør ditt første kall',
    sub: 'Én innboks er gratis, for alltid. Ingen kort nødvendig.',
    button: 'Kom i gang gratis',
    guide: 'Utviklerguide',
    pricing: 'Se priser',
  },
  featureList: [
    'E-post-API over HTTPS (JSON-RPC 2.0, Model Context Protocol)',
    'Fungerer med eksisterende Gmail-, Outlook-, Microsoft 365- og IMAP-postbokser',
    'Signerte webhooks for ny e-post',
    'Idempotensnøkler for trygge nye forsøk',
    'Avgrensede API-nøkler med tilgang per innboks',
    'Menneskelig godkjenning før sending',
  ],
};

const es = {
  meta: {
    title: 'API de correo para agentes de IA en tus buzones actuales',
    description:
      'Da a tus scripts, flujos de n8n y agentes de IA un buzón real de Gmail, Outlook o IMAP con un único endpoint HTTPS: MCP, webhooks firmados y precio fijo.',
  },
  breadcrumb: 'Desarrolladores',
  hero: {
    eyebrow: 'Desarrolladores',
    title: 'Una API de correo para agentes de IA, en los buzones que ya tienes',
    lead:
      'Conecta Gmail, Outlook o cualquier buzón IMAP una sola vez. Tus scripts, flujos de trabajo y agentes leen, buscan, redactan y envían desde esas direcciones reales a través de un único endpoint HTTPS, con MCP y webhooks en la misma clave.',
    primary: 'Leer la guía para desarrolladores',
    secondary: 'Ver precios',
  },
  why: {
    h: 'Lo que obtienes',
    cards: [
      {
        h: 'Tus buzones reales',
        p: 'Gmail, Outlook y Microsoft 365, iCloud, Yahoo, Zoho, Fastmail con inicio de sesión o contraseña de aplicación y cualquier servidor IMAP. Los agentes trabajan en las direcciones que tus clientes ya conocen, con su historial y su reputación de remitente. Nada que migrar.',
      },
      {
        h: 'MCP y webhooks en una clave',
        p: 'El endpoint al que se conectan Claude y ChatGPT también responde a HTTPS normal desde tu código. En Pro y Business, un webhook arranca tu flujo de trabajo cuando llega correo, normalmente en unos dos minutos.',
      },
      {
        h: 'Un precio fijo',
        p: 'Los planes de pago tienen un precio mensual fijo y ningún cargo por llamada, así que un flujo de trabajo intenso cuesta lo mismo que uno tranquilo. Empieza gratis con un buzón.',
      },
      {
        h: 'Webhooks firmados',
        p: 'Cada entrega se firma con HMAC-SHA256 sobre una marca de tiempo y el cuerpo, lleva un id de evento para deduplicar y se reintenta hasta seis veces cuando tu endpoint no responde.',
      },
      {
        h: 'Envíos idempotentes',
        p: 'Pasa una `idempotency_key` y reintenta tras una conexión cortada sin enviar dos veces. El reintento te devuelve el id del mensaje original.',
      },
      {
        h: 'Claves con ámbitos',
        p: 'Cada clave tiene solo los permisos y buzones que necesita, así que un script de triaje puede leer el buzón de soporte y nada más. Revoca una clave sin tocar las demás.',
      },
      {
        h: 'Aprobación de envíos',
        p: 'Retén todos los envíos de un buzón hasta que una persona los apruebe. Un buen valor por defecto mientras una automatización nueva demuestra lo que vale.',
      },
      {
        h: 'Código abierto',
        p: 'El servidor es de código abierto, así que puedes leer cómo se gestiona cada llamada. También puedes [ejecutarlo tú mismo](/self-hosting).',
      },
    ],
  },
  how: {
    h: 'Cómo funciona',
    steps: [
      'Conecta un buzón en el panel. Outlook inicia sesión con Microsoft; la mayoría de los demás proveedores aceptan una contraseña de aplicación.',
      'Crea una clave de API, marca los ámbitos que necesita y, si quieres, fíjala a algunos buzones.',
      'Llama a `tools/list` para ver qué puede hacer la clave, y luego a `tools/call` para leer, buscar, redactar o enviar.',
      'En Pro o Business, añade un endpoint de webhook para que el correo nuevo llegue a tu flujo de trabajo sin consultas periódicas.',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: 'Lo que construyen los desarrolladores',
    items: [
      '**n8n y otras herramientas de flujos de trabajo:** arranca un flujo con el correo nuevo, léelo y archívalo, redacta o responde.',
      '**Agentes de programación:** da a Claude Code un buzón real por HTTP con un comando y una clave.',
      '**Agentes de soporte y ventas:** haz triaje de un buzón compartido, redacta respuestas para que una persona las apruebe, haz seguimiento según un horario.',
      '**Tu propio agente:** llama a las mismas herramientas desde cualquier lenguaje que pueda enviar una solicitud HTTPS.',
    ],
  },
  cta: {
    title: 'Conecta un buzón y haz tu primera llamada',
    sub: 'Un buzón es gratis, para siempre. Sin tarjeta.',
    button: 'Empezar gratis',
    guide: 'Guía para desarrolladores',
    pricing: 'Ver precios',
  },
  featureList: [
    'API de correo sobre HTTPS (JSON-RPC 2.0, Model Context Protocol)',
    'Funciona con buzones existentes de Gmail, Outlook, Microsoft 365 e IMAP',
    'Webhooks firmados para el correo nuevo',
    'Claves de idempotencia para reintentos seguros',
    'Claves de API con ámbitos y acceso por buzón',
    'Aprobación humana antes de enviar',
  ],
};

const fr = {
  meta: {
    title: 'API e-mail pour agents IA, sur les boîtes que vous avez déjà',
    description:
      'Donnez à vos scripts, workflows n8n et agents IA une vraie boîte Gmail, Outlook ou IMAP via un endpoint HTTPS. MCP et webhooks signés sur la même clé.',
  },
  breadcrumb: 'Développeurs',
  hero: {
    eyebrow: 'Développeurs',
    title: 'Une API e-mail pour agents IA, sur les boîtes que vous avez déjà',
    lead:
      'Connectez Gmail, Outlook ou n\'importe quelle boîte IMAP une seule fois. Vos scripts, workflows et agents lisent, recherchent, rédigent et envoient depuis ces vraies adresses via un seul endpoint HTTPS, avec MCP et webhooks sur la même clé.',
    primary: 'Lire le guide développeur',
    secondary: 'Voir les tarifs',
  },
  why: {
    h: 'Ce que vous obtenez',
    cards: [
      {
        h: 'Vos vraies boîtes mail',
        p: 'Gmail, Outlook et Microsoft 365, iCloud, Yahoo, Zoho, Fastmail par connexion ou mot de passe d\'application, et n\'importe quel serveur IMAP. Les agents travaillent sur les adresses que vos clients connaissent déjà, avec leur historique et leur réputation d\'expéditeur. Rien à migrer.',
      },
      {
        h: 'MCP et webhooks sur une seule clé',
        p: 'L\'endpoint auquel Claude et ChatGPT se connectent répond aussi au HTTPS ordinaire depuis votre code. Sur Pro et Business, un webhook lance votre workflow à l\'arrivée du courrier, généralement en deux minutes environ.',
      },
      {
        h: 'Un prix fixe',
        p: 'Les formules payantes ont un prix mensuel fixe et aucune facturation à l\'appel : un workflow chargé coûte autant qu\'un workflow calme. Commencez gratuitement avec une boîte.',
      },
      {
        h: 'Webhooks signés',
        p: 'Chaque livraison est signée en HMAC-SHA256 sur un horodatage et le corps, porte un identifiant d\'événement pour la déduplication, et est retentée jusqu\'à six fois quand votre endpoint ne répond pas.',
      },
      {
        h: 'Envois idempotents',
        p: 'Passez une `idempotency_key` et réessayez après une connexion coupée sans envoyer deux fois. La nouvelle tentative vous rend l\'identifiant du message d\'origine.',
      },
      {
        h: 'Clés à portées limitées',
        p: 'Chaque clé ne détient que les permissions et les boîtes dont elle a besoin : un script de tri peut lire la boîte support et rien d\'autre. Révoquez une clé sans toucher aux autres.',
      },
      {
        h: 'Approbation des envois',
        p: 'Retenez chaque envoi d\'une boîte jusqu\'à ce qu\'une personne l\'approuve. Un bon réglage par défaut le temps qu\'une nouvelle automatisation fasse ses preuves.',
      },
      {
        h: 'Open source',
        p: 'Le serveur est open source, vous pouvez donc lire comment chaque appel est traité. Vous pouvez aussi [l\'héberger vous-même](/self-hosting).',
      },
    ],
  },
  how: {
    h: 'Comment ça marche',
    steps: [
      'Connectez une boîte mail dans le tableau de bord. Outlook se connecte avec Microsoft ; la plupart des autres fournisseurs prennent un mot de passe d\'application.',
      'Créez une clé API, cochez les portées dont elle a besoin et, si vous le souhaitez, limitez-la à certaines boîtes.',
      'Appelez `tools/list` pour voir ce que la clé peut faire, puis `tools/call` pour lire, rechercher, rédiger ou envoyer.',
      'Sur Pro ou Business, ajoutez un endpoint de webhook pour que le nouveau courrier atteigne votre workflow sans interrogation périodique.',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: 'Ce que les développeurs construisent',
    items: [
      '**n8n et autres outils de workflow :** lancez un workflow sur le nouveau courrier, lisez-le, puis classez, rédigez ou répondez.',
      '**Agents de code :** donnez à Claude Code une vraie boîte en HTTP avec une commande et une clé.',
      '**Agents support et ventes :** triez une boîte partagée, rédigez des réponses qu\'une personne approuve, relancez selon un calendrier.',
      '**Votre propre agent :** appelez les mêmes outils depuis n\'importe quel langage capable d\'envoyer une requête HTTPS.',
    ],
  },
  cta: {
    title: 'Connectez une boîte et faites votre premier appel',
    sub: 'Une boîte est gratuite, pour toujours. Aucune carte requise.',
    button: 'Commencer gratuitement',
    guide: 'Guide développeur',
    pricing: 'Voir les tarifs',
  },
  featureList: [
    'API e-mail en HTTPS (JSON-RPC 2.0, Model Context Protocol)',
    'Fonctionne avec les boîtes Gmail, Outlook, Microsoft 365 et IMAP existantes',
    'Webhooks signés pour le nouveau courrier',
    'Clés d\'idempotence pour des nouvelles tentatives sûres',
    'Clés API à portées limitées avec accès par boîte',
    'Approbation humaine avant l\'envoi',
  ],
};

const de = {
  meta: {
    title: 'E-Mail-API für KI-Agenten auf Ihren eigenen Postfächern',
    description:
      'Geben Sie Skripten, n8n und eigenen KI-Agenten ein echtes Gmail-, Outlook- oder IMAP-Postfach per HTTPS. MCP und signierte Webhooks mit demselben Schlüssel.',
  },
  breadcrumb: 'Entwickler',
  hero: {
    eyebrow: 'Entwickler',
    title: 'Eine E-Mail-API für KI-Agenten, auf den Postfächern, die Sie schon haben',
    lead:
      'Verbinden Sie Gmail, Outlook oder ein beliebiges IMAP-Postfach einmal. Ihre Skripte, Workflows und Agenten lesen, suchen, entwerfen und senden dann von diesen echten Adressen über einen HTTPS-Endpunkt, mit MCP und Webhooks auf demselben Schlüssel.',
    primary: 'Entwicklerleitfaden lesen',
    secondary: 'Preise ansehen',
  },
  why: {
    h: 'Was Sie bekommen',
    cards: [
      {
        h: 'Ihre echten Postfächer',
        p: 'Gmail, Outlook und Microsoft 365, iCloud, Yahoo, Zoho, Fastmail per Anmeldung oder App-Passwort und jeder IMAP-Server. Agenten arbeiten auf den Adressen, die Ihre Kunden schon kennen, mit deren Verlauf und Absenderreputation. Nichts zu migrieren.',
      },
      {
        h: 'MCP und Webhooks auf einem Schlüssel',
        p: 'Der Endpunkt, mit dem sich Claude und ChatGPT verbinden, antwortet auch auf gewöhnliches HTTPS aus Ihrem Code. In Pro und Business startet ein Webhook Ihren Workflow, wenn E-Mails eintreffen, meist innerhalb von etwa zwei Minuten.',
      },
      {
        h: 'Ein fester Preis',
        p: 'Bezahlte Tarife haben einen festen Monatspreis und keine Kosten pro Aufruf, sodass ein ausgelasteter Workflow dasselbe kostet wie ein ruhiger. Starten Sie kostenlos mit einem Postfach.',
      },
      {
        h: 'Signierte Webhooks',
        p: 'Jede Zustellung ist mit HMAC-SHA256 über einen Zeitstempel und den Body signiert, trägt eine Ereignis-ID zur Deduplizierung und wird bis zu sechsmal wiederholt, wenn Ihr Endpunkt nicht antwortet.',
      },
      {
        h: 'Idempotente Sendungen',
        p: 'Übergeben Sie einen `idempotency_key` und wiederholen Sie nach einer abgebrochenen Verbindung, ohne doppelt zu senden. Die Wiederholung liefert die ursprüngliche Nachrichten-ID zurück.',
      },
      {
        h: 'Eingeschränkte Schlüssel',
        p: 'Jeder Schlüssel hat nur die Berechtigungen und Postfächer, die er braucht, sodass ein Triage-Skript das Support-Postfach lesen kann und sonst nichts. Widerrufen Sie einen Schlüssel, ohne die anderen anzutasten.',
      },
      {
        h: 'Sendefreigabe',
        p: 'Halten Sie jede Sendung aus einem Postfach zurück, bis eine Person sie freigibt. Eine gute Voreinstellung, solange sich eine neue Automatisierung erst bewähren muss.',
      },
      {
        h: 'Open Source',
        p: 'Der Server ist Open Source, Sie können also nachlesen, wie jeder Aufruf verarbeitet wird. Sie können ihn auch [selbst betreiben](/self-hosting).',
      },
    ],
  },
  how: {
    h: 'So funktioniert es',
    steps: [
      'Verbinden Sie ein Postfach im Dashboard. Outlook meldet sich mit Microsoft an; die meisten anderen Anbieter nehmen ein App-Passwort.',
      'Erstellen Sie einen API-Schlüssel, kreuzen Sie die nötigen Scopes an und legen Sie ihn, wenn Sie möchten, auf einige Postfächer fest.',
      'Rufen Sie `tools/list` auf, um zu sehen, was der Schlüssel kann, dann `tools/call`, um zu lesen, zu suchen, zu entwerfen oder zu senden.',
      'In Pro oder Business fügen Sie einen Webhook-Endpunkt hinzu, damit neue E-Mails Ihren Workflow ohne Abfragen erreichen.',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: 'Was Entwickler bauen',
    items: [
      '**n8n und andere Workflow-Tools:** einen Workflow bei neuer E-Mail starten, sie lesen und ablegen, entwerfen oder antworten.',
      '**Coding-Agenten:** Claude Code mit einem Befehl und einem Schlüssel ein echtes Postfach über HTTP geben.',
      '**Support- und Vertriebsagenten:** ein gemeinsames Postfach triagieren, Antworten zur Freigabe durch eine Person entwerfen, nach Zeitplan nachfassen.',
      '**Ihr eigener Agent:** dieselben Tools aus jeder Sprache aufrufen, die eine HTTPS-Anfrage senden kann.',
    ],
  },
  cta: {
    title: 'Verbinden Sie ein Postfach und machen Sie Ihren ersten Aufruf',
    sub: 'Ein Postfach ist kostenlos, für immer. Keine Karte nötig.',
    button: 'Kostenlos loslegen',
    guide: 'Entwicklerleitfaden',
    pricing: 'Preise ansehen',
  },
  featureList: [
    'E-Mail-API über HTTPS (JSON-RPC 2.0, Model Context Protocol)',
    'Funktioniert mit bestehenden Gmail-, Outlook-, Microsoft-365- und IMAP-Postfächern',
    'Signierte Webhooks für neue E-Mails',
    'Idempotenzschlüssel für sichere Wiederholungen',
    'Eingeschränkte API-Schlüssel mit Zugriff pro Postfach',
    'Freigabe durch einen Menschen vor dem Senden',
  ],
};

const pt = {
  meta: {
    title: 'API de e-mail para agentes de IA nas caixas que você já tem',
    description:
      'Dê a scripts, fluxos do n8n e agentes de IA uma caixa real do Gmail, Outlook ou IMAP por um endpoint HTTPS. MCP e webhooks assinados na mesma chave.',
  },
  breadcrumb: 'Desenvolvedores',
  hero: {
    eyebrow: 'Desenvolvedores',
    title: 'Uma API de e-mail para agentes de IA, nas caixas de entrada que você já tem',
    lead:
      'Conecte o Gmail, o Outlook ou qualquer caixa de correio IMAP uma única vez. A partir daí, seus scripts, fluxos de trabalho e agentes leem, pesquisam, escrevem rascunhos e enviam desses endereços reais por um único endpoint HTTPS, com MCP e webhooks na mesma chave.',
    primary: 'Ler o guia para desenvolvedores',
    secondary: 'Ver preços',
  },
  why: {
    h: 'O que você ganha',
    cards: [
      {
        h: 'Suas caixas de correio reais',
        p: 'Gmail, Outlook e Microsoft 365, iCloud, Yahoo, Zoho, Fastmail com login ou senha de app e qualquer servidor IMAP. Os agentes trabalham nos endereços que seus clientes já conhecem, com o histórico e a reputação de remetente deles. Nada para migrar.',
      },
      {
        h: 'MCP e webhooks em uma só chave',
        p: 'O endpoint ao qual o Claude e o ChatGPT se conectam também responde a HTTPS comum vindo do seu código. Nos planos Pro e Business, um webhook inicia seu fluxo de trabalho quando chega e-mail, normalmente em cerca de dois minutos.',
      },
      {
        h: 'Um preço fixo',
        p: 'Os planos pagos têm um preço mensal fixo e nenhuma cobrança por chamada, então um fluxo de trabalho movimentado custa o mesmo que um tranquilo. Comece grátis com uma caixa de entrada.',
      },
      {
        h: 'Webhooks assinados',
        p: 'Cada entrega é assinada com HMAC-SHA256 sobre um timestamp e o corpo, traz um id de evento para deduplicação e é reenviada até seis vezes quando seu endpoint não responde.',
      },
      {
        h: 'Envios idempotentes',
        p: 'Passe uma `idempotency_key` e tente de novo depois de uma conexão perdida sem enviar duas vezes. A nova tentativa devolve o id da mensagem original.',
      },
      {
        h: 'Chaves com escopos',
        p: 'Cada chave tem só as permissões e as caixas de entrada de que precisa, então um script de triagem pode ler a caixa de suporte e mais nada. Revogue uma chave sem mexer nas outras.',
      },
      {
        h: 'Aprovação de envios',
        p: 'Segure todos os envios de uma caixa de entrada até que uma pessoa os aprove. Um bom padrão enquanto uma automação nova ainda está provando seu valor.',
      },
      {
        h: 'Código aberto',
        p: 'O servidor é de código aberto, então você pode ler como cada chamada é tratada. Você também pode [rodá-lo por conta própria](/self-hosting).',
      },
    ],
  },
  how: {
    h: 'Como funciona',
    steps: [
      'Conecte uma caixa de correio no painel. O Outlook entra com a conta Microsoft; a maioria dos outros provedores usa uma senha de app.',
      'Crie uma chave de API, marque os escopos de que ela precisa e, se quiser, restrinja-a a algumas caixas de entrada.',
      'Chame `tools/list` para ver o que a chave pode fazer e depois `tools/call` para ler, pesquisar, escrever rascunhos ou enviar.',
      'No Pro ou no Business, adicione um endpoint de webhook para que e-mails novos cheguem ao seu fluxo de trabalho sem polling.',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: 'O que os desenvolvedores constroem',
    items: [
      '**n8n e outras ferramentas de fluxo de trabalho:** inicie um fluxo quando chegar e-mail novo, leia a mensagem e arquive, escreva um rascunho ou responda.',
      '**Agentes de programação:** dê ao Claude Code uma caixa de entrada real por HTTP com um comando e uma chave.',
      '**Agentes de suporte e vendas:** faça a triagem de uma caixa compartilhada, escreva respostas para uma pessoa aprovar, faça follow-up no horário programado.',
      '**Seu próprio agente:** chame as mesmas ferramentas de qualquer linguagem capaz de enviar uma requisição HTTPS.',
    ],
  },
  cta: {
    title: 'Conecte uma caixa de entrada e faça sua primeira chamada',
    sub: 'Uma caixa de entrada é grátis, para sempre. Sem cartão.',
    button: 'Comece grátis',
    guide: 'Guia para desenvolvedores',
    pricing: 'Ver preços',
  },
  featureList: [
    'API de e-mail por HTTPS (JSON-RPC 2.0, Model Context Protocol)',
    'Funciona com caixas de correio existentes do Gmail, Outlook, Microsoft 365 e IMAP',
    'Webhooks assinados para e-mails novos',
    'Chaves de idempotência para novas tentativas seguras',
    'Chaves de API com escopos e acesso por caixa de entrada',
    'Aprovação humana antes do envio',
  ],
};

const ja = {
  meta: {
    title: 'AIエージェントのためのメールAPI。今お使いの受信トレイでそのまま使えます',
    description:
      'スクリプト、n8nのワークフロー、自作のAIエージェントに、Gmail、Outlook、IMAPの実際のメールボックスを1つのHTTPSエンドポイントで提供します。MCPと署名付きWebhookを同じキーで利用でき、スコープ付きキー、冪等な送信、定額のプラン料金に対応しています。',
  },
  breadcrumb: '開発者向け',
  hero: {
    eyebrow: '開発者向け',
    title: 'AIエージェントのためのメールAPI。今お使いの受信トレイでそのまま使えます',
    lead:
      'Gmail、Outlook、または任意のIMAPメールボックスを一度接続するだけです。あとはスクリプト、ワークフロー、エージェントが、その実際のアドレスで読み取り、検索、下書き作成、送信を1つのHTTPSエンドポイント経由で行えます。MCPとWebhookは同じキーで使えます。',
    primary: '開発者ガイドを読む',
    secondary: '料金を見る',
  },
  why: {
    h: '主な特長',
    cards: [
      {
        h: '実際のメールボックス',
        p: 'Gmail、OutlookとMicrosoft 365、iCloud、Yahoo、Zoho、ログインまたはアプリ パスワードでのFastmail、そしてあらゆるIMAPサーバーに対応します。エージェントは、お客様がすでに知っているアドレスで、その履歴と送信者としての信頼性を保ったまま動作します。移行は不要です。',
      },
      {
        h: 'MCPとWebhookを1つのキーで',
        p: 'ClaudeやChatGPTが接続するエンドポイントは、コードからの通常のHTTPSリクエストにも応答します。ProとBusinessでは、メールが届くとWebhookがワークフローを起動します。通常は約2分以内です。',
      },
      {
        h: '定額の料金',
        p: '有料プランは月額固定で、呼び出しごとの課金はありません。忙しいワークフローも静かなワークフローも料金は同じです。受信トレイ1つなら無料で始められます。',
      },
      {
        h: '署名付きWebhook',
        p: 'すべての配信は、タイムスタンプと本文に対するHMAC-SHA256で署名され、重複排除用のイベントIDを含みます。エンドポイントが応答しない場合は最大6回まで再試行されます。',
      },
      {
        h: '冪等な送信',
        p: '`idempotency_key`を渡せば、接続が切れた後に再試行しても二重送信になりません。再試行では元のメッセージIDが返されます。',
      },
      {
        h: 'スコープ付きキー',
        p: '各キーは必要な権限と受信トレイだけを持つため、仕分け用スクリプトにはサポート用の受信トレイだけを読ませることができます。キーは他のキーに影響を与えずに個別に取り消せます。',
      },
      {
        h: '送信の承認',
        p: '受信トレイからの送信をすべて保留し、担当者が承認してから送信できます。新しい自動化の動作を確かめている間の既定の設定として適しています。',
      },
      {
        h: 'オープンソース',
        p: 'サーバーはオープンソースなので、各呼び出しがどう処理されるかをコードで確認できます。[セルフホストする](/self-hosting)こともできます。',
      },
    ],
  },
  how: {
    h: '使い方',
    steps: [
      'ダッシュボードでメールボックスを接続します。OutlookはMicrosoftでログインし、その他の多くのプロバイダーはアプリ パスワードを使います。',
      'APIキーを作成し、必要なスコープにチェックを入れます。必要に応じて、特定の受信トレイだけに限定できます。',
      '`tools/list`を呼び出してキーで何ができるかを確認し、`tools/call`で読み取り、検索、下書き作成、送信を行います。',
      'ProまたはBusinessでは、Webhookエンドポイントを追加すると、ポーリングなしで新着メールがワークフローに届きます。',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: '開発者による活用例',
    items: [
      '**n8nなどのワークフローツール:** 新着メールでワークフローを起動し、メールを読んで、振り分け、下書き作成、返信を行います。',
      '**コーディングエージェント:** コマンド1つとキー1つで、Claude CodeにHTTP経由で実際の受信トレイを使わせます。',
      '**サポートと営業のエージェント:** 共有の受信トレイを仕分けし、担当者が承認する返信の下書きを作り、スケジュールどおりにフォローアップします。',
      '**自作のエージェント:** HTTPSリクエストを送れる言語なら、どれからでも同じツールを呼び出せます。',
    ],
  },
  cta: {
    title: '受信トレイを接続して、最初の呼び出しを試しましょう',
    sub: '受信トレイ1つはずっと無料です。カードの登録は不要です。',
    button: '無料で始める',
    guide: '開発者ガイド',
    pricing: '料金を見る',
  },
  featureList: [
    'HTTPS経由のメールAPI (JSON-RPC 2.0、Model Context Protocol)',
    '既存のGmail、Outlook、Microsoft 365、IMAPメールボックスで動作',
    '新着メール向けの署名付きWebhook',
    '安全な再試行のための冪等性キー',
    '受信トレイ単位のアクセス制御ができるスコープ付きAPIキー',
    '送信前の人による承認',
  ],
};

const it = {
  meta: {
    title: 'API email per agenti AI, sulle caselle che hai già',
    description:
      'Dai a script, workflow n8n e agenti AI una vera casella Gmail, Outlook o IMAP con un solo endpoint HTTPS. MCP e webhook firmati sulla stessa chiave.',
  },
  breadcrumb: 'Sviluppatori',
  hero: {
    eyebrow: 'Sviluppatori',
    title: 'Un\'API email per agenti AI, sulle caselle che hai già',
    lead:
      'Collega Gmail, Outlook o qualsiasi casella IMAP una volta sola. Da quel momento script, workflow e agenti leggono, cercano, preparano bozze e inviano da quegli indirizzi reali tramite un unico endpoint HTTPS, con MCP e webhook sulla stessa chiave.',
    primary: 'Leggi la guida per sviluppatori',
    secondary: 'Vedi i prezzi',
  },
  why: {
    h: 'Cosa ottieni',
    cards: [
      {
        h: 'Le tue caselle reali',
        p: 'Gmail, Outlook e Microsoft 365, iCloud, Yahoo, Zoho, Fastmail con accesso o password per le app e qualsiasi server IMAP. Gli agenti lavorano sugli indirizzi che i tuoi clienti conoscono già, con la loro cronologia e la loro reputazione di mittente. Niente da migrare.',
      },
      {
        h: 'MCP e webhook con una sola chiave',
        p: 'L\'endpoint a cui si collegano Claude e ChatGPT risponde anche alle normali richieste HTTPS del tuo codice. Con Pro e Business, un webhook avvia il tuo workflow quando arriva nuova posta, di solito entro due minuti circa.',
      },
      {
        h: 'Un prezzo fisso',
        p: 'I piani a pagamento hanno un prezzo mensile fisso e nessun costo per chiamata: un workflow molto attivo costa quanto uno tranquillo. Inizia gratis con una casella.',
      },
      {
        h: 'Webhook firmati',
        p: 'Ogni consegna è firmata con HMAC-SHA256 su un timestamp e sul corpo, include un ID evento per la deduplicazione e viene ritentata fino a sei volte quando il tuo endpoint non risponde.',
      },
      {
        h: 'Invii idempotenti',
        p: 'Passa una `idempotency_key` e riprova dopo una connessione caduta senza inviare due volte. Il nuovo tentativo restituisce l\'ID del messaggio originale.',
      },
      {
        h: 'Chiavi con scope limitati',
        p: 'Ogni chiave ha solo i permessi e le caselle che le servono: uno script di smistamento può leggere la casella dell\'assistenza e nient\'altro. Revoca una chiave senza toccare le altre.',
      },
      {
        h: 'Approvazione degli invii',
        p: 'Metti in attesa ogni invio da una casella finché una persona non lo approva. Una buona impostazione predefinita mentre una nuova automazione dimostra di funzionare.',
      },
      {
        h: 'Open source',
        p: 'Il server è open source, quindi puoi leggere come viene gestita ogni chiamata. Puoi anche [eseguirlo in self-hosting](/self-hosting).',
      },
    ],
  },
  how: {
    h: 'Come funziona',
    steps: [
      'Collega una casella di posta nella dashboard. Outlook accede con Microsoft; la maggior parte degli altri provider usa una password per le app.',
      'Crea una chiave API, seleziona gli scope che le servono e, se vuoi, limitala ad alcune caselle.',
      'Chiama `tools/list` per vedere cosa può fare la chiave, poi `tools/call` per leggere, cercare, preparare bozze o inviare.',
      'Con Pro o Business, aggiungi un endpoint webhook, così la nuova posta raggiunge il tuo workflow senza polling.',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: 'Cosa costruiscono gli sviluppatori',
    items: [
      '**n8n e altri strumenti di workflow:** avvia un workflow all\'arrivo di nuova posta, leggila, poi spostala in una cartella, prepara una bozza o rispondi.',
      '**Agenti di programmazione:** dai a Claude Code una vera casella via HTTP con un comando e una chiave.',
      '**Agenti per assistenza e vendite:** smista una casella condivisa, prepara risposte che una persona approva, invia follow-up a orari programmati.',
      '**Il tuo agente:** chiama gli stessi strumenti da qualsiasi linguaggio in grado di inviare una richiesta HTTPS.',
    ],
  },
  cta: {
    title: 'Collega una casella e fai la tua prima chiamata',
    sub: 'Una casella è gratis, per sempre. Senza carta di credito.',
    button: 'Inizia gratis',
    guide: 'Guida per sviluppatori',
    pricing: 'Vedi i prezzi',
  },
  featureList: [
    'API email via HTTPS (JSON-RPC 2.0, Model Context Protocol)',
    'Funziona con le caselle Gmail, Outlook, Microsoft 365 e IMAP che hai già',
    'Webhook firmati per la nuova posta',
    'Chiavi di idempotenza per riprovare in sicurezza',
    'Chiavi API con scope limitati e accesso per singola casella',
    'Approvazione umana prima dell\'invio',
  ],
};

const ko = {
  meta: {
    title: '지금 쓰는 메일함에서 바로 쓰는 AI 에이전트용 이메일 API',
    description:
      '스크립트, n8n 워크플로, 직접 만든 AI 에이전트에 실제 Gmail, Outlook, IMAP 메일함을 HTTPS 엔드포인트 하나로 연결하세요. 같은 키로 MCP와 서명된 웹훅도 사용합니다.',
  },
  breadcrumb: '개발자',
  hero: {
    eyebrow: '개발자',
    title: '지금 쓰는 메일함에서 바로 쓰는 AI 에이전트용 이메일 API',
    lead:
      'Gmail, Outlook 또는 IMAP 메일함을 한 번만 연결하세요. 그러면 스크립트, 워크플로, 에이전트가 HTTPS 엔드포인트 하나로 실제 주소에서 메일을 읽고, 검색하고, 초안을 쓰고, 보냅니다. MCP와 웹훅도 같은 키로 사용합니다.',
    primary: '개발자 가이드 읽기',
    secondary: '요금 보기',
  },
  why: {
    h: '제공하는 기능',
    cards: [
      {
        h: '실제로 쓰는 메일함',
        p: 'Gmail, Outlook과 Microsoft 365, iCloud, Yahoo, Zoho, 로그인 또는 앱 비밀번호로 연결하는 Fastmail, 그리고 모든 IMAP 서버를 지원합니다. 에이전트는 고객이 이미 아는 주소에서, 기존 메일 기록과 발신자 평판을 그대로 가지고 일합니다. 옮길 것이 없습니다.',
      },
      {
        h: '키 하나로 MCP와 웹훅',
        p: 'Claude와 ChatGPT가 연결하는 엔드포인트가 코드에서 보내는 일반 HTTPS 요청에도 응답합니다. Pro와 Business에서는 메일이 도착하면 웹훅이 워크플로를 시작하며, 보통 약 2분 안에 전달됩니다.',
      },
      {
        h: '정액 요금',
        p: '유료 요금제는 월 요금이 고정되어 있고 호출당 요금이 없으므로, 바쁜 워크플로도 한가한 워크플로와 비용이 같습니다. 메일함 하나로 무료로 시작하세요.',
      },
      {
        h: '서명된 웹훅',
        p: '모든 전달은 타임스탬프와 본문을 HMAC-SHA256으로 서명하고, 중복 제거를 위한 이벤트 id를 담으며, 엔드포인트가 응답하지 않으면 최대 6회까지 재시도합니다.',
      },
      {
        h: '멱등성 있는 발송',
        p: '`idempotency_key`를 넘기면 연결이 끊긴 뒤 재시도해도 두 번 발송되지 않습니다. 재시도는 원래의 메시지 id를 돌려줍니다.',
      },
      {
        h: '권한이 제한된 키',
        p: '각 키에는 필요한 권한과 메일함만 부여되므로, 분류 스크립트는 고객 지원 메일함만 읽고 그 밖에는 접근하지 못합니다. 다른 키에 영향을 주지 않고 키 하나만 폐기할 수 있습니다.',
      },
      {
        h: '발송 승인',
        p: '메일함의 모든 발송을 사람이 승인할 때까지 보류합니다. 새 자동화가 검증되는 동안 기본값으로 두기 좋습니다.',
      },
      {
        h: '오픈 소스',
        p: '서버는 오픈 소스이므로 각 호출이 어떻게 처리되는지 직접 읽어 볼 수 있습니다. [직접 운영](/self-hosting)할 수도 있습니다.',
      },
    ],
  },
  how: {
    h: '작동 방식',
    steps: [
      '대시보드에서 메일함을 연결하세요. Outlook은 Microsoft 계정으로 로그인하고, 그 밖의 서비스는 대부분 앱 비밀번호를 사용합니다.',
      'API 키를 만들고 필요한 권한을 선택하세요. 원하면 일부 메일함으로 제한할 수 있습니다.',
      '`tools/list`를 호출해 키로 할 수 있는 일을 확인한 다음, `tools/call`로 메일을 읽고, 검색하고, 초안을 쓰고, 보내세요.',
      'Pro 또는 Business에서는 웹훅 엔드포인트를 추가해 폴링 없이 새 메일을 워크플로로 받으세요.',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: '개발자들이 만드는 것',
    items: [
      '**n8n과 다른 워크플로 도구:** 새 메일이 오면 워크플로를 시작해 메일을 읽고, 분류하고, 초안을 쓰거나 답장합니다.',
      '**코딩 에이전트:** 명령어 하나와 키 하나로 Claude Code에 HTTP로 실제 메일함을 연결합니다.',
      '**고객 지원과 영업 에이전트:** 공유 메일함을 분류하고, 사람이 승인할 답장 초안을 쓰고, 일정에 맞춰 후속 연락을 합니다.',
      '**직접 만든 에이전트:** HTTPS 요청을 보낼 수 있는 언어라면 어디서든 같은 도구를 호출합니다.',
    ],
  },
  cta: {
    title: '메일함을 연결하고 첫 호출을 보내세요',
    sub: '메일함 하나는 계속 무료입니다. 카드 등록 불필요.',
    button: '무료로 시작하기',
    guide: '개발자 가이드',
    pricing: '요금 보기',
  },
  featureList: [
    'HTTPS 기반 이메일 API(JSON-RPC 2.0, Model Context Protocol)',
    '기존 Gmail, Outlook, Microsoft 365, IMAP 메일함에서 작동',
    '새 메일을 알리는 서명된 웹훅',
    '안전한 재시도를 위한 멱등성 키',
    '메일함별 접근 권한을 지정하는 권한 제한 API 키',
    '발송 전 사람의 승인',
  ],
};

const zh = {
  meta: {
    title: '面向 AI 代理的邮件 API，用你已有的收件箱',
    description:
      '通过一个 HTTPS 端点，让脚本、n8n 工作流和你自己的 AI 代理使用真实的 Gmail、Outlook 或 IMAP 邮箱。同一个密钥上的 MCP 和签名 webhook、限定权限的密钥、幂等发送，以及固定的套餐价格。',
  },
  breadcrumb: '开发者',
  hero: {
    eyebrow: '开发者',
    title: '面向 AI 代理的邮件 API，用你已有的收件箱',
    lead:
      '只需连接一次 Gmail、Outlook 或任意 IMAP 邮箱。你的脚本、工作流和代理就能通过一个 HTTPS 端点，从这些真实地址读取、搜索、起草和发送邮件，MCP 和 webhook 使用同一个密钥。',
    primary: '阅读开发者指南',
    secondary: '查看价格',
  },
  why: {
    h: '你将获得',
    cards: [
      {
        h: '你真实的邮箱',
        p: 'Gmail、Outlook 和 Microsoft 365、iCloud、Yahoo、Zoho、使用登录或应用专用密码的 Fastmail，以及任何 IMAP 服务器。代理在客户早已熟悉的地址上工作，带着原有的历史记录和发件人信誉。无需迁移。',
      },
      {
        h: '一个密钥同时用于 MCP 和 webhook',
        p: 'Claude 和 ChatGPT 连接的那个端点，也响应来自你代码的普通 HTTPS 请求。在 Pro 和 Business 套餐上，邮件到达时 webhook 会启动你的工作流，通常在约两分钟内。',
      },
      {
        h: '固定价格',
        p: '付费套餐按月固定收费，不按调用计费，所以繁忙的工作流和清闲的工作流花费相同。从一个收件箱免费开始。',
      },
      {
        h: '签名 webhook',
        p: '每次投递都用 HMAC-SHA256 对时间戳和请求体签名，带有用于去重的事件 id，并在你的端点无响应时最多重试六次。',
      },
      {
        h: '幂等发送',
        p: '传入 `idempotency_key`，连接中断后重试也不会发送两次。重试会返回原始的邮件 id。',
      },
      {
        h: '限定权限的密钥',
        p: '每个密钥只拥有它需要的权限和收件箱，所以一个分拣脚本可以只读支持收件箱，别的都碰不到。撤销一个密钥不影响其他密钥。',
      },
      {
        h: '发送审批',
        p: '暂留某个收件箱的每一次发送，直到有人批准。新自动化在证明自己之前的好默认设置。',
      },
      {
        h: '开源',
        p: '服务器是开源的，你可以查看每个调用是如何处理的。你也可以[自行部署](/self-hosting)。',
      },
    ],
  },
  how: {
    h: '工作原理',
    steps: [
      '在控制台连接一个邮箱。Outlook 通过 Microsoft 登录；其他大多数服务商使用应用专用密码。',
      '创建一个 API 密钥，勾选它需要的权限范围，并可选择把它限定在某些收件箱。',
      '调用 `tools/list` 查看密钥能做什么，然后用 `tools/call` 读取、搜索、起草或发送。',
      '在 Pro 或 Business 套餐上添加一个 webhook 端点，新邮件就能不经轮询直接触发你的工作流。',
    ],
    codeLabel: 'bash',
  },
  uses: {
    h: '开发者用它构建什么',
    items: [
      '**n8n 和其他工作流工具：**由新邮件启动工作流，读取它，然后归档、起草或回复。',
      '**编码代理：**用一条命令和一个密钥，让 Claude Code 通过 HTTP 获得一个真实收件箱。',
      '**支持与销售代理：**分拣共享收件箱，起草回复交由人工审批，按计划跟进。',
      '**你自己的代理：**用任何能发出 HTTPS 请求的语言调用同样的工具。',
    ],
  },
  cta: {
    title: '连接一个收件箱，发起你的第一次调用',
    sub: '一个收件箱永久免费。无需信用卡。',
    button: '免费开始',
    guide: '开发者指南',
    pricing: '查看价格',
  },
  featureList: [
    '基于 HTTPS 的邮件 API（JSON-RPC 2.0，Model Context Protocol）',
    '适用于现有的 Gmail、Outlook、Microsoft 365 和 IMAP 邮箱',
    '新邮件的签名 webhook',
    '用于安全重试的幂等键',
    '限定权限、按收件箱授权的 API 密钥',
    '发送前的人工审批',
  ],
};

export const DEVELOPERS = { en, nb, es, fr, de, pt, ja, it, ko, zh };

export function developersCopy(locale) {
  return DEVELOPERS[locale] ?? en;
}
