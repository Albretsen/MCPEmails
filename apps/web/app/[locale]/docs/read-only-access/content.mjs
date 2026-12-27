// Copy for /docs/read-only-access, in every locale.
//
// Kept next to the page rather than in messages/: a messages/ namespace is
// serialised into every marketing page, and this copy is only read here.
//
// Every claim is traced to code. If one of these changes, change the page:
//   permissions            apps/web/src/lib/api-keys/scopes.ts
//   consent screen labels  messages/<locale>/auth.json (authorize.preset.readOnly,
//                          authorize.customize, authorize.allowAccess,
//                          authorize.preset.full); ChatGPT opening on Full access
//                          is src/lib/oauth/consent-presets.ts
//   can read / can     supabase/functions/mcp-server/mailbox-access.ts
//     send on company  (READ_LEVEL_OPERATIONS, mailbox_read_only); labels
//     mailboxes        messages/<locale>/dashboard.json members.access.*;
//                      "Read only" is apps/client/src/state/permissions.ts
//   scope check            supabase/functions/mcp-server/index.ts (tools/call,
//                          before dispatchExecutor)
//   EXAMINE                supabase/functions/mcp-server/imap-read-only.ts
//   BODY.PEEK              supabase/functions/mcp-server/imap-client.ts,
//                          first-party.ts
//   mark_as_read removed   supabase/functions/mcp-server/argument-aliases.ts
//   flag needs             email_organize `flag` action, scope manage:folders
//     manage:folders
//   OAuth sees all tools   toolsForListing in mcp-server/index.ts
//   connect check          apps/web/src/lib/email/validate-imap.ts
//                          (rejectUnauthorized: true, login, logout)
//   receive-only           components/dashboard/ConnectModal.jsx, labels in
//                          messages/<locale>/dashboardChrome.json
//   search                 searchImapMessages in mcp-server/index.ts (UID SEARCH,
//                          INBOX default, page max 100, SEARCH_TIMEOUT_MS 30s)
//   background work        cron dispatchers in supabase/migrations (triage rules,
//                          scheduled sends), 20261024235200_reminders.sql and
//                          mcp-server/reminders-engine.ts, 20261024235400_
//                          morning_briefs.sql (inserts the brief), webhooks in
//                          supabase/functions/client-api/webhooks/deliver.ts
//
// Inline markup: `code` and **bold**, rendered by the page. No other syntax.

const REPO = 'https://github.com/Albretsen/MCPEmails/blob/main';

export const EVIDENCE_LINKS = [
  { key: 'examine', href: `${REPO}/supabase/functions/mcp-server/imap-read-only.ts`, file: 'imap-read-only.ts' },
  { key: 'examineTests', href: `${REPO}/supabase/functions/mcp-server/imap-read-only.test.ts`, file: 'imap-read-only.test.ts' },
  { key: 'scopes', href: `${REPO}/apps/web/src/lib/api-keys/scopes.ts`, file: 'scopes.ts' },
  { key: 'markAsRead', href: `${REPO}/supabase/functions/mcp-server/argument-aliases.ts`, file: 'argument-aliases.ts' },
  { key: 'peek', href: `${REPO}/supabase/functions/mcp-server/imap-client.ts`, file: 'imap-client.ts' },
];

const en = {
  meta: {
    title: 'Read-only email access for AI agents',
    description:
      'What a read-only MCPEmails connection can and cannot do, how both our server and your provider refuse writes, and why reading never marks mail as read.',
  },
  breadcrumb: 'Read-only access',
  eyebrow: 'Docs',
  title: 'Read-only access',
  lead:
    'A read-only connection lets an AI read and search your mail and nothing else. This page lists what it can do, what it cannot, and how each limit is enforced.',
  sections: [
    {
      id: 'what',
      h: 'What a read-only connection can do',
      items: [
        'It holds the `read:email` permission, and optionally `search:email`, which adds nothing on top.',
        'It can list, read and search messages, download attachments, list inboxes and folders, and look up the names and addresses of people in your recent mail.',
        'It cannot send, reply, draft, move, flag, mark as read, delete, schedule or create automations.',
        'Read-only covers mail. A calendar or address book is shared separately in the dashboard, with its own access level, and only if you connect one.',
      ],
    },
    {
      id: 'choose',
      h: 'How to choose it',
      items: [
        'When you connect an AI client, the consent screen offers access levels. Pick **Read-only** ("Read and search your mail. Can\'t send, change, or delete anything.") or open **Customize permissions** and grant read only. You can also limit the connection to some of your inboxes.',
        'ChatGPT opens this screen on **Full access**, because it cannot come back and ask for more access later. Select **Read-only** before you click **Allow access**.',
        'API keys created in the dashboard can be limited to the same permissions.',
      ],
    },
    {
      id: 'enforced',
      h: 'How the limits are enforced',
      items: [
        'Every tool call is checked against the connection\'s permissions before we contact your mail server. A call outside the grant is refused with `insufficient_scope`.',
        'On IMAP mailboxes, a read-only connection opens each folder with `EXAMINE`, the read-only form of `SELECT`. Your mail provider then refuses any flag change, move or delete in that session, whatever our code does.',
        'Messages are fetched with `BODY.PEEK`, so reading a message never marks it as read. This holds for every connection, not only read-only ones.',
        'The reading tool never changes your mailbox. Its old `mark_as_read` option was removed; marking as read is a separate action that needs the `manage:folders` permission.',
        'AI clients that sign in with OAuth see the full tool list, so they can ask you for more access. Those calls still fail until you grant it.',
      ],
    },
    {
      id: 'team',
      h: 'Read-only access to a company mailbox',
      items: [
        'On Business, an owner or admin gives each person **Can read** or **Can send** on a company mailbox, on the Members page. It applies to everything that person uses: their AI clients, their API keys and the web client.',
        '**Can read** covers reading, searching, downloading attachments and writing drafts. A draft sends nothing, so unlike a read-only connection, drafting is allowed. Sending, replying, forwarding, moving, flagging, deleting, folders, scheduling and automations need **Can send**.',
        'A call that needs more is refused before we contact the mail server, with `mailbox_read_only`, and nothing is sent or changed. The web client marks the mailbox **Read only**.',
        'A connection\'s own permissions can narrow this further, never widen it.',
        'A personal mailbox is private to the person who connected it. The workspace owner and admins cannot open it or give anyone access to it.',
      ],
    },
    {
      id: 'connect',
      h: 'What happens when you connect',
      items: [
        'We open a TLS connection, verify the server\'s certificate, sign in once to check your password or app password, and sign out.',
        'Nothing is downloaded, copied or indexed. Messages are fetched from your provider only when a tool asks for them.',
        'Background work runs only for features you turn on. Automations, scheduled sends, follow-ups and snoozes need write permissions a read-only connection does not have. The morning brief and new-mail webhooks are dashboard settings, not connection permissions: the brief reads your inbox and adds one message to it, and webhooks check for new mail. Both stay off unless you turn them on.',
        'If you never want to send from the address, choose **Advanced settings** → **Connection type** → **Receive only (IMAP)** when you connect it. No SMTP server is configured or contacted.',
      ],
    },
    {
      id: 'search',
      h: 'Searching large mailboxes',
      items: [
        'On IMAP mailboxes, search runs on your provider\'s server with IMAP `SEARCH`. We download only the page of results that was asked for, up to 100 messages, and the AI pages through the rest.',
        'Search covers the inbox unless a folder is named, because searching every folder of a large account is slow.',
        'Each search has a 30-second limit. A search that runs out of time returns what it found so far, with a note. On a mailbox with tens of thousands of messages, narrow a broad search by sender, subject or date.',
      ],
    },
  ],
  evidence: {
    h: 'Check it yourself',
    intro: 'MCPEmails is open source. These files implement and test what this page describes:',
    labels: {
      examine: 'EXAMINE for read-only connections',
      examineTests: 'Tests for EXAMINE, including the provider refusing a flag change',
      scopes: 'The permission list',
      markAsRead: 'Removal of mark_as_read from the reading tool',
      peek: 'The IMAP client: every body fetch uses BODY.PEEK',
    },
  },
  cta: { title: 'Connect a mailbox read-only', sub: 'One inbox is free, forever.', button: 'Get started', providers: 'Provider support' },
};

const nb = {
  meta: {
    title: 'Skrivebeskyttet e-posttilgang for AI-agenter',
    description:
      'Hva en skrivebeskyttet MCPEmails-tilkobling kan og ikke kan gjøre, hvordan endringer avvises av oss og leverandøren, og hvorfor lesing aldri markerer som lest.',
  },
  breadcrumb: 'Skrivebeskyttet tilgang',
  eyebrow: 'Dokumentasjon',
  title: 'Skrivebeskyttet tilgang',
  lead:
    'En skrivebeskyttet tilkobling lar en AI lese og søke i e-posten din, og ingenting annet. Her ser du hva den kan, hva den ikke kan, og hvordan hver grense håndheves.',
  sections: [
    {
      id: 'what',
      h: 'Hva en skrivebeskyttet tilkobling kan gjøre',
      items: [
        'Den har tillatelsen `read:email`, og eventuelt `search:email`, som ikke gir noe ekstra.',
        'Den kan liste, lese og søke i meldinger, laste ned vedlegg, liste innbokser og mapper og slå opp navn og adresser til personer i nylig e-post.',
        'Den kan ikke sende, svare, lage utkast, flytte, flagge, markere som lest, slette, planlegge eller lage automatiseringer.',
        'Skrivebeskyttet tilgang gjelder e-post. En kalender eller adressebok deles separat i dashbordet, med sitt eget tilgangsnivå, og bare hvis du kobler til en.',
      ],
    },
    {
      id: 'choose',
      h: 'Slik velger du den',
      items: [
        'Når du kobler til en AI-klient, viser samtykkeskjermen tilgangsnivåer. Velg **Skrivebeskyttet** («Les og søk i e-posten din. Kan ikke sende, endre eller slette noe.») eller åpne **Tilpass tillatelser** og gi bare lesetilgang. Du kan også begrense tilkoblingen til noen av innboksene dine.',
        'ChatGPT åpner denne skjermen på **Full tilgang**, fordi ChatGPT ikke kan komme tilbake og be om mer tilgang senere. Velg **Skrivebeskyttet** før du klikker **Gi tilgang**.',
        'API-nøkler du lager i dashbordet kan begrenses til de samme tillatelsene.',
      ],
    },
    {
      id: 'enforced',
      h: 'Slik håndheves grensene',
      items: [
        'Hvert verktøykall sjekkes mot tilkoblingens tillatelser før vi kontakter e-postserveren din. Et kall utenfor tillatelsene avvises med `insufficient_scope`.',
        'På IMAP-postbokser åpner en skrivebeskyttet tilkobling hver mappe med `EXAMINE`, den skrivebeskyttede formen av `SELECT`. Da avviser e-postleverandøren selv enhver endring av flagg, flytting eller sletting i den økten, uansett hva vår kode gjør.',
        'Meldinger hentes med `BODY.PEEK`, så det å lese en melding markerer den aldri som lest. Det gjelder alle tilkoblinger, ikke bare skrivebeskyttede.',
        'Leseverktøyet endrer aldri postboksen din. Det gamle valget `mark_as_read` er fjernet; å markere som lest er en egen handling som krever tillatelsen `manage:folders`.',
        'AI-klienter som logger inn med OAuth ser hele verktøylisten, slik at de kan be deg om mer tilgang. Disse kallene feiler likevel til du gir tilgangen.',
      ],
    },
    {
      id: 'team',
      h: 'Lesetilgang til en firmapostkasse',
      items: [
        'På Business gir en eier eller administrator hver person **Kan lese** eller **Kan sende** på en firmapostkasse, på Medlemmer-siden. Det gjelder alt personen bruker: AI-klientene, API-nøklene og webklienten.',
        '**Kan lese** dekker lesing, søk, nedlasting av vedlegg og utkast. Et utkast sender ingenting, så i motsetning til en skrivebeskyttet tilkobling er utkast tillatt. Sending, svar, videresending, flytting, flagging, sletting, mapper, planlegging og automatiseringer krever **Kan sende**.',
        'Et kall som krever mer, avvises før vi kontakter e-postserveren, med `mailbox_read_only`, og ingenting sendes eller endres. Webklienten merker postkassen **Read only**.',
        'Tilkoblingens egne tillatelser kan begrense dette ytterligere, aldri utvide det.',
        'En personlig postkasse er privat for den som koblet den til. Eieren av arbeidsområdet og administratorene kan ikke åpne den eller gi noen tilgang til den.',
      ],
    },
    {
      id: 'connect',
      h: 'Hva som skjer når du kobler til',
      items: [
        'Vi åpner en TLS-tilkobling, sjekker serverens sertifikat, logger inn én gang for å kontrollere passordet eller app-passordet ditt, og logger ut.',
        'Ingenting lastes ned, kopieres eller indekseres. Meldinger hentes fra leverandøren din bare når et verktøy ber om dem.',
        'Bakgrunnsarbeid kjører bare for funksjoner du slår på. Automatiseringer, planlagte utsendelser, oppfølging og utsettelse krever skrivetillatelser som en skrivebeskyttet tilkobling ikke har. Morgenoppsummeringen og webhooks for ny e-post er innstillinger i dashbordet, ikke tilkoblingstillatelser: oppsummeringen leser innboksen din og legger til én melding i den, og webhooks ser etter ny e-post. Begge er av til du slår dem på.',
        'Hvis du aldri vil sende fra adressen, velger du **Avanserte innstillinger** → **Tilkoblingstype** → **Kun motta (IMAP)** når du kobler den til. Ingen SMTP-server settes opp eller kontaktes.',
      ],
    },
    {
      id: 'search',
      h: 'Søk i store postbokser',
      items: [
        'På IMAP-postbokser kjøres søket på leverandørens server med IMAP `SEARCH`. Vi laster bare ned den siden med treff som ble bedt om, opptil 100 meldinger, og AI-en blar videre gjennom resten.',
        'Søket dekker innboksen med mindre en mappe er oppgitt, fordi det er tregt å søke i alle mapper på en stor konto.',
        'Hvert søk har en grense på 30 sekunder. Et søk som går tom for tid, returnerer det det har funnet så langt, med en merknad. I en postboks med titusenvis av meldinger bør du snevre inn et bredt søk etter avsender, emne eller dato.',
      ],
    },
  ],
  evidence: {
    h: 'Sjekk selv',
    intro: 'MCPEmails er åpen kildekode. Disse filene implementerer og tester det denne siden beskriver:',
    labels: {
      examine: 'EXAMINE for skrivebeskyttede tilkoblinger',
      examineTests: 'Tester for EXAMINE, blant annet at leverandøren avviser en flaggendring',
      scopes: 'Listen over tillatelser',
      markAsRead: 'Fjerningen av mark_as_read fra leseverktøyet',
      peek: 'IMAP-klienten: hver henting av innhold bruker BODY.PEEK',
    },
  },
  cta: { title: 'Koble til en postboks skrivebeskyttet', sub: 'Én innboks er gratis, for alltid.', button: 'Kom i gang', providers: 'Støttede leverandører' },
};

const es = {
  meta: {
    title: 'Acceso de solo lectura al correo para agentes de IA',
    description:
      'Qué puede y qué no puede hacer una conexión de solo lectura de MCPEmails, cómo se rechazan los cambios y por qué leer nunca marca el correo como leído.',
  },
  breadcrumb: 'Acceso de solo lectura',
  eyebrow: 'Documentación',
  title: 'Acceso de solo lectura',
  lead:
    'Una conexión de solo lectura permite a una IA leer y buscar en tu correo, y nada más. Aquí verás qué puede hacer, qué no, y cómo se aplica cada límite.',
  sections: [
    {
      id: 'what',
      h: 'Qué puede hacer una conexión de solo lectura',
      items: [
        'Tiene el permiso `read:email` y, opcionalmente, `search:email`, que no añade nada más.',
        'Puede listar, leer y buscar mensajes, descargar adjuntos, listar bandejas y carpetas, y buscar los nombres y direcciones de las personas de tu correo reciente.',
        'No puede enviar, responder, crear borradores, mover, marcar con indicador, marcar como leído, eliminar, programar ni crear automatizaciones.',
        'El acceso de solo lectura cubre el correo. Un calendario o una libreta de direcciones se comparte aparte en el panel, con su propio nivel de acceso, y solo si conectas uno.',
      ],
    },
    {
      id: 'choose',
      h: 'Cómo elegirla',
      items: [
        'Al conectar un cliente de IA, la pantalla de consentimiento ofrece niveles de acceso. Elige **Solo lectura** («Leer y buscar en tu correo. No puede enviar, modificar ni eliminar nada.») o abre **Personalizar permisos** y concede solo lectura. También puedes limitar la conexión a algunas de tus bandejas.',
        'ChatGPT abre esta pantalla en **Acceso completo**, porque no puede volver más tarde a pedir más acceso. Selecciona **Solo lectura** antes de pulsar **Permitir acceso**.',
        'Las claves de API creadas en el panel pueden limitarse a los mismos permisos.',
      ],
    },
    {
      id: 'enforced',
      h: 'Cómo se aplican los límites',
      items: [
        'Cada llamada a una herramienta se comprueba contra los permisos de la conexión antes de contactar con tu servidor de correo. Una llamada fuera de lo concedido se rechaza con `insufficient_scope`.',
        'En buzones IMAP, una conexión de solo lectura abre cada carpeta con `EXAMINE`, la forma de solo lectura de `SELECT`. Así es tu propio proveedor quien rechaza cualquier cambio de indicador, traslado o eliminación en esa sesión, haga lo que haga nuestro código.',
        'Los mensajes se obtienen con `BODY.PEEK`, así que leer un mensaje nunca lo marca como leído. Esto vale para todas las conexiones, no solo las de solo lectura.',
        'La herramienta de lectura nunca cambia tu buzón. Su antigua opción `mark_as_read` se eliminó; marcar como leído es una acción aparte que requiere el permiso `manage:folders`.',
        'Los clientes de IA que inician sesión con OAuth ven la lista completa de herramientas, para poder pedirte más acceso. Esas llamadas siguen fallando hasta que lo concedas.',
      ],
    },
    {
      id: 'team',
      h: 'Acceso de solo lectura a un buzón de empresa',
      items: [
        'En Business, un propietario o administrador da a cada persona **Puede leer** o **Puede enviar** en un buzón de empresa, en la página Miembros. Se aplica a todo lo que esa persona usa: sus clientes de IA, sus claves de API y el cliente web.',
        '**Puede leer** cubre leer, buscar, descargar adjuntos y escribir borradores. Un borrador no envía nada, así que, a diferencia de una conexión de solo lectura, los borradores están permitidos. Enviar, responder, reenviar, mover, marcar, eliminar, carpetas, programar y automatizaciones requieren **Puede enviar**.',
        'Una llamada que necesita más se rechaza antes de contactar con el servidor de correo, con `mailbox_read_only`, y no se envía ni se cambia nada. El cliente web marca el buzón como **Read only**.',
        'Los permisos propios de una conexión pueden reducir esto, nunca ampliarlo.',
        'Un buzón personal es privado para quien lo conectó. El propietario del espacio de trabajo y los administradores no pueden abrirlo ni dar acceso a nadie.',
      ],
    },
    {
      id: 'connect',
      h: 'Qué ocurre al conectarte',
      items: [
        'Abrimos una conexión TLS, verificamos el certificado del servidor, iniciamos sesión una vez para comprobar tu contraseña o contraseña de aplicación, y cerramos la sesión.',
        'No se descarga, copia ni indexa nada. Los mensajes se obtienen de tu proveedor solo cuando una herramienta los pide.',
        'Solo hay trabajo en segundo plano para las funciones que activas. Las automatizaciones, los envíos programados, los seguimientos y los mensajes pospuestos requieren permisos de escritura que una conexión de solo lectura no tiene. El resumen matinal y los webhooks de correo nuevo son ajustes del panel, no permisos de la conexión: el resumen lee tu bandeja y le añade un mensaje, y los webhooks comprueban si hay correo nuevo. Ambos siguen desactivados salvo que los actives.',
        'Si nunca quieres enviar desde la dirección, elige **Configuración avanzada** → **Tipo de conexión** → **Solo recibir (IMAP)** al conectarla. No se configura ni se contacta ningún servidor SMTP.',
      ],
    },
    {
      id: 'search',
      h: 'Búsquedas en buzones grandes',
      items: [
        'En buzones IMAP, la búsqueda se ejecuta en el servidor de tu proveedor con IMAP `SEARCH`. Solo descargamos la página de resultados solicitada, hasta 100 mensajes, y la IA recorre el resto página a página.',
        'La búsqueda abarca la bandeja de entrada salvo que se indique una carpeta, porque buscar en todas las carpetas de una cuenta grande es lento.',
        'Cada búsqueda tiene un límite de 30 segundos. Una búsqueda que se queda sin tiempo devuelve lo que encontró hasta ese momento, con una nota. En un buzón con decenas de miles de mensajes, acota una búsqueda amplia por remitente, asunto o fecha.',
      ],
    },
  ],
  evidence: {
    h: 'Compruébalo tú mismo',
    intro: 'MCPEmails es de código abierto. Estos archivos implementan y prueban lo que describe esta página:',
    labels: {
      examine: 'EXAMINE para conexiones de solo lectura',
      examineTests: 'Pruebas de EXAMINE, incluido el proveedor rechazando un cambio de indicador',
      scopes: 'La lista de permisos',
      markAsRead: 'La eliminación de mark_as_read de la herramienta de lectura',
      peek: 'El cliente IMAP: toda obtención de contenido usa BODY.PEEK',
    },
  },
  cta: { title: 'Conecta un buzón en solo lectura', sub: 'Una bandeja gratis, para siempre.', button: 'Empezar', providers: 'Proveedores compatibles' },
};

const fr = {
  meta: {
    title: 'Accès en lecture seule aux e-mails pour les agents IA',
    description:
      'Ce qu\'une connexion MCPEmails en lecture seule peut faire ou non, comment les modifications sont refusées et pourquoi la lecture ne marque rien comme lu.',
  },
  breadcrumb: 'Accès en lecture seule',
  eyebrow: 'Documentation',
  title: 'Accès en lecture seule',
  lead:
    'Une connexion en lecture seule permet à une IA de lire votre courrier et d\'y faire des recherches, rien de plus. Cette page détaille ce qu\'elle peut faire, ce qu\'elle ne peut pas faire, et comment chaque limite est appliquée.',
  sections: [
    {
      id: 'what',
      h: 'Ce que peut faire une connexion en lecture seule',
      items: [
        "Elle détient l'autorisation `read:email` et, éventuellement, `search:email`, qui n'ajoute rien.",
        'Elle peut lister, lire et rechercher des messages, télécharger des pièces jointes, lister les boîtes et les dossiers, et retrouver les noms et adresses des personnes dans votre courrier récent.',
        "Elle ne peut pas envoyer, répondre, créer de brouillon, déplacer, marquer d'un indicateur, marquer comme lu, supprimer, programmer ni créer d'automatisation.",
        "La lecture seule concerne les e-mails. Un calendrier ou un carnet d'adresses se partage séparément dans le tableau de bord, avec son propre niveau d'accès, et seulement si vous en connectez un.",
      ],
    },
    {
      id: 'choose',
      h: 'Comment la choisir',
      items: [
        'Quand vous connectez un client IA, l\'écran de consentement propose des niveaux d\'accès. Choisissez **Lecture seule** (« Lire et rechercher dans votre courrier. Ne peut rien envoyer, modifier ni supprimer. ») ou ouvrez **Personnaliser les autorisations** et n\'accordez que la lecture. Vous pouvez aussi limiter la connexion à certaines de vos boîtes.',
        'ChatGPT ouvre cet écran sur **Accès complet**, car il ne peut pas revenir demander plus d\'accès plus tard. Sélectionnez **Lecture seule** avant de cliquer sur **Autoriser l\'accès**.',
        'Les clés API créées dans le tableau de bord peuvent être limitées aux mêmes autorisations.',
      ],
    },
    {
      id: 'enforced',
      h: 'Comment les limites sont appliquées',
      items: [
        'Chaque appel d\'outil est vérifié par rapport aux autorisations de la connexion avant que nous contactions votre serveur de messagerie. Un appel hors autorisation est refusé avec `insufficient_scope`.',
        'Sur les boîtes IMAP, une connexion en lecture seule ouvre chaque dossier avec `EXAMINE`, la forme en lecture seule de `SELECT`. C\'est alors votre fournisseur lui-même qui refuse tout changement d\'indicateur, déplacement ou suppression pendant cette session, quoi que fasse notre code.',
        'Les messages sont récupérés avec `BODY.PEEK` : lire un message ne le marque donc jamais comme lu. C\'est vrai pour toutes les connexions, pas seulement en lecture seule.',
        'L\'outil de lecture ne modifie jamais votre boîte. Son ancienne option `mark_as_read` a été supprimée ; marquer comme lu est une action distincte qui exige l\'autorisation `manage:folders`.',
        'Les clients IA qui se connectent via OAuth voient la liste complète des outils, pour pouvoir vous demander plus d\'accès. Ces appels échouent tant que vous ne l\'accordez pas.',
      ],
    },
    {
      id: 'team',
      h: 'Accès en lecture à une boîte d\'entreprise',
      items: [
        'Avec Business, un propriétaire ou un administrateur donne à chaque personne **Peut lire** ou **Peut envoyer** sur une boîte d\'entreprise, depuis la page Membres. Cela s\'applique à tout ce que la personne utilise : ses clients IA, ses clés API et le client web.',
        '**Peut lire** couvre la lecture, la recherche, le téléchargement des pièces jointes et les brouillons. Un brouillon n\'envoie rien : contrairement à une connexion en lecture seule, les brouillons sont donc permis. Envoyer, répondre, transférer, déplacer, marquer, supprimer, gérer les dossiers, programmer et automatiser demandent **Peut envoyer**.',
        'Un appel qui demande plus est refusé avant que nous contactions le serveur de messagerie, avec `mailbox_read_only`, et rien n\'est envoyé ni modifié. Le client web affiche la boîte comme **Read only**.',
        'Les autorisations propres à une connexion peuvent restreindre cet accès, jamais l\'élargir.',
        'Une boîte personnelle reste privée pour la personne qui l\'a connectée. Le propriétaire de l\'espace de travail et les administrateurs ne peuvent ni l\'ouvrir ni y donner accès.',
      ],
    },
    {
      id: 'connect',
      h: 'Ce qui se passe à la connexion',
      items: [
        'Nous ouvrons une connexion TLS, vérifions le certificat du serveur, nous connectons une fois pour contrôler votre mot de passe ou mot de passe d\'application, puis nous déconnectons.',
        'Rien n\'est téléchargé, copié ni indexé. Les messages ne sont récupérés chez votre fournisseur que lorsqu\'un outil les demande.',
        'Aucun travail en arrière-plan ne tourne, sauf pour les fonctionnalités que vous activez. Les automatisations, les envois programmés, les relances et les mises en attente exigent des autorisations d\'écriture qu\'une connexion en lecture seule n\'a pas. Le récapitulatif du matin et les webhooks de nouveaux e-mails sont des réglages du tableau de bord, pas des autorisations de connexion : le récapitulatif lit votre boîte et y ajoute un message, et les webhooks vérifient l\'arrivée de nouveaux e-mails. Les deux restent désactivés tant que vous ne les activez pas.',
        'Si vous ne voulez jamais envoyer depuis l\'adresse, choisissez **Paramètres avancés** → **Type de connexion** → **Réception uniquement (IMAP)** en la connectant. Aucun serveur SMTP n\'est configuré ni contacté.',
      ],
    },
    {
      id: 'search',
      h: 'Rechercher dans de grandes boîtes',
      items: [
        'Sur les boîtes IMAP, la recherche s\'exécute sur le serveur de votre fournisseur avec IMAP `SEARCH`. Nous ne téléchargeons que la page de résultats demandée, jusqu\'à 100 messages, et l\'IA parcourt la suite page par page.',
        'La recherche porte sur la boîte de réception sauf si un dossier est indiqué, car chercher dans tous les dossiers d\'un grand compte est lent.',
        "Chaque recherche est limitée à 30 secondes. Une recherche qui manque de temps renvoie ce qu'elle a trouvé jusque-là, avec une note. Dans une boîte de plusieurs dizaines de milliers de messages, affinez une recherche large par expéditeur, objet ou date.",
      ],
    },
  ],
  evidence: {
    h: 'Vérifiez par vous-même',
    intro: 'MCPEmails est open source. Ces fichiers implémentent et testent ce que décrit cette page :',
    labels: {
      examine: 'EXAMINE pour les connexions en lecture seule',
      examineTests: 'Les tests d\'EXAMINE, dont le refus d\'un changement d\'indicateur par le fournisseur',
      scopes: 'La liste des autorisations',
      markAsRead: 'Le retrait de mark_as_read de l\'outil de lecture',
      peek: 'Le client IMAP : chaque récupération de contenu utilise BODY.PEEK',
    },
  },
  cta: { title: 'Connectez une boîte en lecture seule', sub: 'Une boîte gratuite, pour toujours.', button: 'Commencer', providers: 'Fournisseurs pris en charge' },
};

const zh = {
  meta: {
    title: 'AI 代理的只读邮件访问',
    description:
      '只读邮件访问：AI 只能读取和搜索邮件、下载附件，不能发送、移动或删除。说明 MCPEmails 服务器怎样按权限拒绝写入，IMAP 邮箱怎样以 EXAMINE 只读方式打开文件夹，以及为什么读取不会把邮件标为已读。',
  },
  breadcrumb: '只读访问',
  eyebrow: '文档',
  title: '只读访问',
  lead: '只读连接让 AI 只能读取和搜索您的邮件，别无其他。本页列出它能做什么、不能做什么，以及每项限制如何执行。',
  sections: [
    {
      id: 'what',
      h: '只读连接能做什么',
      items: [
        '它持有 `read:email` 权限，也可以附带 `search:email`，但后者不增加任何能力。',
        '它可以列出、读取和搜索邮件，下载附件，列出收件箱和文件夹，并在你最近的邮件中查找联系人的姓名和地址。',
        '它不能发送、回复、起草、移动、加旗标、标为已读、删除、定时发送或创建自动化。',
        '只读仅针对邮件。日历或通讯录需在控制台中另行共享，有各自的访问级别，并且只有在你连接了它们时才会涉及。',
      ],
    },
    {
      id: 'choose',
      h: '如何选择',
      items: [
        '连接 AI 客户端时，授权页面会提供访问级别。选择 **只读**（“读取和搜索您的邮件。无法发送、更改或删除任何内容。”），或打开 **自定义权限** 只授予读取。您还可以只允许连接访问部分收件箱。',
        'ChatGPT 打开此页面时默认选中 **完全访问**,因为它之后无法回来申请更多权限。请在点击 **允许访问** 之前选择 **只读**。',
        '在控制台创建的 API 密钥也可以限制为相同的权限。',
      ],
    },
    {
      id: 'enforced',
      h: '限制如何执行',
      items: [
        '每次工具调用都会在我们联系您的邮件服务器之前，按连接的权限进行检查。超出授权的调用会以 `insufficient_scope` 被拒绝。',
        '对于 IMAP 邮箱，只读连接用 `EXAMINE`（`SELECT` 的只读形式）打开每个文件夹。这样，在该会话中，无论我们的代码做什么，您的邮件服务商本身都会拒绝任何旗标更改、移动或删除。',
        '邮件内容通过 `BODY.PEEK` 获取，因此读取邮件永远不会把它标为已读。这适用于所有连接，而不仅是只读连接。',
        '读取工具从不更改您的邮箱。它旧的 `mark_as_read` 选项已被移除；标为已读是单独的操作，需要 `manage:folders` 权限。',
        '通过 OAuth 登录的 AI 客户端会看到完整的工具列表，以便向您申请更多权限。在您授予之前，这些调用仍会失败。',
      ],
    },
    {
      id: 'team',
      h: '公司邮箱的只读访问',
      items: [
        '在 Business 套餐中，所有者或管理员可以在“成员”页面为每个人设置公司邮箱的 **可读取** 或 **可发送**。这适用于此人使用的一切：其 AI 客户端、API 密钥和网页客户端。',
        '**可读取** 包括阅读、搜索、下载附件和撰写草稿。草稿不会发送任何内容，因此与只读连接不同，可以写草稿。发送、回复、转发、移动、标记、删除、文件夹、定时发送和自动化都需要 **可发送**。',
        '需要更高权限的调用会在我们联系邮件服务器之前被拒绝，返回 `mailbox_read_only`，不会发送或更改任何内容。网页客户端会将该邮箱标为 **Read only**。',
        '连接自身的权限只能进一步缩小此访问，不能扩大。',
        '个人邮箱仅对连接它的人可见。工作区所有者和管理员无法打开它，也无法让任何人访问它。',
      ],
    },
    {
      id: 'connect',
      h: '连接时会发生什么',
      items: [
        '我们建立 TLS 连接，验证服务器证书，登录一次以检查您的密码或应用专用密码，然后退出。',
        '不会下载、复制或索引任何内容。只有当工具请求时，才会从您的服务商获取邮件。',
        '后台任务只为你开启的功能运行。自动化、定时发送、跟进提醒和稍后处理都需要只读连接所没有的写入权限。晨间简报和新邮件 Webhook 是控制台设置，而不是连接权限：简报会读取你的收件箱并向其中添加一封邮件，Webhook 会检查是否有新邮件。两者默认关闭，除非你开启。',
        '如果您从不打算用该地址发信，连接时选择 **高级设置** → **连接类型** → **只收信（IMAP）**。不会配置或联系任何 SMTP 服务器。',
      ],
    },
    {
      id: 'search',
      h: '搜索大型邮箱',
      items: [
        '对于 IMAP 邮箱，搜索在您服务商的服务器上通过 IMAP `SEARCH` 执行。我们只下载所请求的那一页结果，最多 100 封，AI 再逐页获取其余结果。',
        '除非指定文件夹，搜索只覆盖收件箱，因为在大型账户的所有文件夹中搜索很慢。',
        '每次搜索限时 30 秒。超时的搜索会返回目前已找到的结果，并附一条说明。在有数万封邮件的邮箱中，请按发件人、主题或日期缩小宽泛的搜索。',
      ],
    },
  ],
  evidence: {
    h: '自行核实',
    intro: 'MCPEmails 是开源的。以下文件实现并测试了本页所述内容：',
    labels: {
      examine: '只读连接使用 EXAMINE',
      examineTests: 'EXAMINE 的测试，包括服务商拒绝旗标更改',
      scopes: '权限列表',
      markAsRead: '从读取工具中移除 mark_as_read',
      peek: 'IMAP 客户端：每次获取内容都使用 BODY.PEEK',
    },
  },
  cta: { title: '以只读方式连接邮箱', sub: '一个收件箱永久免费。', button: '开始使用', providers: '支持的服务商' },
};

const de = {
  meta: {
    title: 'Nur-Lese-Zugriff auf E-Mails für KI-Agenten',
    description:
      'Was eine MCPEmails Verbindung mit Nur-Lese-Zugriff kann, wie Server und Anbieter Schreibzugriffe ablehnen und warum Lesen E-Mails nie als gelesen markiert.',
  },
  breadcrumb: 'Nur-Lese-Zugriff',
  eyebrow: 'Dokumentation',
  title: 'Nur-Lese-Zugriff',
  lead:
    'Eine Verbindung mit Nur-Lese-Zugriff erlaubt einer KI, Ihre E-Mails zu lesen und zu durchsuchen, und sonst nichts. Diese Seite zeigt, was sie kann, was nicht und wie jede Grenze durchgesetzt wird.',
  sections: [
    {
      id: 'what',
      h: 'Was eine Verbindung mit Nur-Lese-Zugriff kann',
      items: [
        'Sie hat die Berechtigung `read:email` und optional `search:email`, die nichts hinzufügt.',
        'Sie kann Nachrichten auflisten, lesen und durchsuchen, Anhänge herunterladen, Postfächer und Ordner auflisten sowie Namen und Adressen von Personen in Ihren letzten E-Mails nachschlagen.',
        'Sie kann nicht senden, antworten, Entwürfe anlegen, verschieben, markieren, als gelesen markieren, löschen, zeitversetzt senden oder Automatisierungen erstellen.',
        'Der Nur-Lese-Zugriff gilt für E-Mails. Ein Kalender oder Adressbuch wird im Dashboard getrennt freigegeben, mit einer eigenen Zugriffsstufe, und nur, wenn Sie eines verbinden.',
      ],
    },
    {
      id: 'choose',
      h: 'So wählen Sie ihn aus',
      items: [
        'Wenn Sie einen KI-Client verbinden, bietet der Zustimmungsbildschirm Zugriffsstufen an. Wählen Sie **Nur-Lese-Zugriff** („E-Mails lesen und durchsuchen. Kann nichts senden, ändern oder löschen.“) oder öffnen Sie **Berechtigungen anpassen** und gewähren Sie nur Lesen. Sie können die Verbindung auch auf einige Ihrer Postfächer beschränken.',
        'ChatGPT öffnet diesen Bildschirm mit **Vollzugriff**, weil es später nicht zurückkommen und mehr Zugriff anfragen kann. Wählen Sie **Nur-Lese-Zugriff**, bevor Sie auf **Zugriff erlauben** klicken.',
        'API-Schlüssel, die Sie im Dashboard erstellen, lassen sich auf dieselben Berechtigungen beschränken.',
      ],
    },
    {
      id: 'enforced',
      h: 'Wie die Grenzen durchgesetzt werden',
      items: [
        'Jeder Tool-Aufruf wird mit den Berechtigungen der Verbindung abgeglichen, bevor wir Ihren Mailserver kontaktieren. Ein Aufruf außerhalb der Freigabe wird mit `insufficient_scope` abgelehnt.',
        'Bei IMAP-Postfächern öffnet eine Verbindung mit Nur-Lese-Zugriff jeden Ordner mit `EXAMINE`, der schreibgeschützten Form von `SELECT`. Ihr E-Mail-Anbieter lehnt dann in dieser Sitzung jede Änderung von Markierungen, jedes Verschieben und jedes Löschen selbst ab, egal was unser Code tut.',
        'Nachrichten werden mit `BODY.PEEK` abgerufen. Das Lesen einer Nachricht markiert sie daher nie als gelesen. Das gilt für jede Verbindung, nicht nur für solche mit Nur-Lese-Zugriff.',
        'Das Lese-Tool ändert Ihr Postfach nie. Seine frühere Option `mark_as_read` wurde entfernt. Als gelesen markieren ist eine eigene Aktion, die die Berechtigung `manage:folders` braucht.',
        'KI-Clients, die sich per OAuth anmelden, sehen die vollständige Tool-Liste, damit sie Sie um mehr Zugriff bitten können. Diese Aufrufe scheitern trotzdem, bis Sie den Zugriff gewähren.',
      ],
    },
    {
      id: 'team',
      h: 'Lesezugriff auf ein Firmenpostfach',
      items: [
        'Bei Business gibt ein Inhaber oder Admin jeder Person auf der Seite Mitglieder **Kann lesen** oder **Kann senden** für ein Firmenpostfach. Das gilt für alles, was diese Person nutzt: ihre KI-Clients, ihre API-Schlüssel und den Web-Client.',
        '**Kann lesen** umfasst Lesen, Suchen, das Herunterladen von Anhängen und Entwürfe. Ein Entwurf sendet nichts, deshalb sind Entwürfe anders als bei einer schreibgeschützten Verbindung erlaubt. Senden, Antworten, Weiterleiten, Verschieben, Markieren, Löschen, Ordner, geplantes Senden und Automatisierungen brauchen **Kann senden**.',
        'Ein Aufruf, der mehr braucht, wird abgelehnt, bevor wir den Mailserver kontaktieren, mit `mailbox_read_only`, und nichts wird gesendet oder geändert. Der Web-Client kennzeichnet das Postfach mit **Read only**.',
        'Die eigenen Berechtigungen einer Verbindung können das weiter einschränken, nie erweitern.',
        'Ein persönliches Postfach ist privat für die Person, die es verbunden hat. Inhaber und Admins des Workspace können es nicht öffnen und niemandem Zugriff darauf geben.',
      ],
    },
    {
      id: 'connect',
      h: 'Was beim Verbinden passiert',
      items: [
        'Wir öffnen eine TLS-Verbindung, prüfen das Zertifikat des Servers, melden uns einmal an, um Ihr Passwort oder App-Passwort zu prüfen, und melden uns wieder ab.',
        'Nichts wird heruntergeladen, kopiert oder indexiert. Nachrichten werden nur dann bei Ihrem Anbieter abgerufen, wenn ein Tool sie anfordert.',
        'Im Hintergrund läuft nur, was Sie selbst einschalten. Automatisierungen, zeitversetzte Sendungen, Nachfassen und Zurückstellen brauchen Schreibrechte, die eine Verbindung mit Nur-Lese-Zugriff nicht hat. Das Morgen-Briefing und Webhooks für neue E-Mails sind Dashboard-Einstellungen, keine Verbindungsrechte: Das Briefing liest Ihren Posteingang und fügt ihm eine Nachricht hinzu, und Webhooks prüfen auf neue E-Mails. Beides bleibt aus, bis Sie es einschalten.',
        'Wenn Sie von der Adresse nie senden möchten, wählen Sie beim Verbinden **Erweiterte Einstellungen** → **Verbindungstyp** → **Nur empfangen (IMAP)**. Dann wird kein SMTP-Server eingerichtet oder kontaktiert.',
      ],
    },
    {
      id: 'search',
      h: 'Große Postfächer durchsuchen',
      items: [
        'Bei IMAP-Postfächern läuft die Suche mit IMAP `SEARCH` auf dem Server Ihres Anbieters. Wir laden nur die angeforderte Ergebnisseite herunter, bis zu 100 Nachrichten, und die KI blättert durch den Rest.',
        'Die Suche umfasst den Posteingang, sofern kein Ordner angegeben ist, denn alle Ordner eines großen Kontos zu durchsuchen ist langsam.',
        'Jede Suche ist auf 30 Sekunden begrenzt. Eine Suche, der die Zeit ausgeht, liefert mit einem Hinweis, was sie bis dahin gefunden hat. Grenzen Sie in einem Postfach mit Zehntausenden Nachrichten eine breite Suche nach Absender, Betreff oder Datum ein.',
      ],
    },
  ],
  evidence: {
    h: 'Prüfen Sie es selbst',
    intro: 'MCPEmails ist Open Source. Diese Dateien setzen um und testen, was diese Seite beschreibt:',
    labels: {
      examine: 'EXAMINE für Verbindungen mit Nur-Lese-Zugriff',
      examineTests: 'Tests für EXAMINE, einschließlich der Ablehnung einer Markierungsänderung durch den Anbieter',
      scopes: 'Die Liste der Berechtigungen',
      markAsRead: 'Entfernung von mark_as_read aus dem Lese-Tool',
      peek: 'Der IMAP-Client: Jeder Abruf von Inhalten nutzt BODY.PEEK',
    },
  },
  cta: { title: 'Postfach mit Nur-Lese-Zugriff verbinden', sub: 'Ein Postfach ist kostenlos, für immer.', button: 'Jetzt starten', providers: 'Unterstützte Anbieter' },
};

const pt = {
  meta: {
    title: 'Acesso somente leitura ao e-mail para agentes de IA',
    description:
      'O que uma conexão somente leitura do MCPEmails pode e não pode fazer, como alterações são recusadas e por que ler nunca marca o e-mail como lido.',
  },
  breadcrumb: 'Acesso somente leitura',
  eyebrow: 'Documentação',
  title: 'Acesso somente leitura',
  lead:
    'Uma conexão somente leitura permite que uma IA leia e pesquise seus e-mails, e nada mais. Esta página mostra o que ela pode fazer, o que não pode e como cada limite é aplicado.',
  sections: [
    {
      id: 'what',
      h: 'O que uma conexão somente leitura pode fazer',
      items: [
        'Ela tem a permissão `read:email` e, opcionalmente, `search:email`, que não acrescenta nada além disso.',
        'Ela pode listar, ler e pesquisar mensagens, baixar anexos, listar caixas de entrada e pastas e consultar os nomes e endereços das pessoas nos seus e-mails recentes.',
        'Ela não pode enviar, responder, criar rascunhos, mover, sinalizar, marcar como lido, excluir, agendar nem criar automações.',
        'O somente leitura vale para e-mail. Um calendário ou catálogo de endereços é compartilhado separadamente no painel, com o próprio nível de acesso, e só se você conectar um.',
      ],
    },
    {
      id: 'choose',
      h: 'Como escolher esse acesso',
      items: [
        'Quando você conecta um cliente de IA, a tela de consentimento oferece níveis de acesso. Escolha **Somente leitura** ("Lê e pesquisa seus e-mails. Não envia, altera nem exclui nada.") ou abra **Personalizar permissões** e conceda só leitura. Você também pode limitar a conexão a algumas das suas caixas de entrada.',
        'O ChatGPT abre essa tela em **Acesso total**, porque não consegue voltar depois para pedir mais acesso. Selecione **Somente leitura** antes de clicar em **Permitir acesso**.',
        'Chaves de API criadas no painel podem ser limitadas às mesmas permissões.',
      ],
    },
    {
      id: 'enforced',
      h: 'Como os limites são aplicados',
      items: [
        'Cada chamada de ferramenta é verificada contra as permissões da conexão antes de entrarmos em contato com o seu servidor de e-mail. Uma chamada fora do que foi concedido é recusada com `insufficient_scope`.',
        'Em caixas de correio IMAP, uma conexão somente leitura abre cada pasta com `EXAMINE`, a forma somente leitura de `SELECT`. Assim, o próprio provedor de e-mail recusa qualquer mudança de sinalização, movimentação ou exclusão nessa sessão, independentemente do que o nosso código faça.',
        'As mensagens são buscadas com `BODY.PEEK`, então ler uma mensagem nunca a marca como lida. Isso vale para todas as conexões, não só as somente leitura.',
        'A ferramenta de leitura nunca altera sua caixa de correio. A antiga opção `mark_as_read` foi removida; marcar como lido é uma ação separada que exige a permissão `manage:folders`.',
        'Clientes de IA que entram com OAuth veem a lista completa de ferramentas, para poderem pedir mais acesso a você. Essas chamadas continuam falhando até você conceder o acesso.',
      ],
    },
    {
      id: 'team',
      h: 'Acesso somente leitura a uma caixa da empresa',
      items: [
        'No Business, um proprietário ou administrador dá a cada pessoa **Pode ler** ou **Pode enviar** em uma caixa da empresa, na página Membros. Isso vale para tudo o que essa pessoa usa: seus clientes de IA, suas chaves de API e o cliente web.',
        '**Pode ler** cobre ler, pesquisar, baixar anexos e escrever rascunhos. Um rascunho não envia nada, então, ao contrário de uma conexão somente leitura, rascunhos são permitidos. Enviar, responder, encaminhar, mover, sinalizar, excluir, pastas, agendamento e automações exigem **Pode enviar**.',
        'Uma chamada que precisa de mais é recusada antes de contatarmos o servidor de e-mail, com `mailbox_read_only`, e nada é enviado ou alterado. O cliente web marca a caixa como **Read only**.',
        'As permissões próprias de uma conexão podem restringir isso, nunca ampliar.',
        'Uma caixa pessoal é privada para quem a conectou. O proprietário do espaço de trabalho e os administradores não podem abri-la nem dar acesso a ninguém.',
      ],
    },
    {
      id: 'connect',
      h: 'O que acontece quando você conecta',
      items: [
        'Abrimos uma conexão TLS, verificamos o certificado do servidor, fazemos login uma vez para conferir sua senha ou senha de app e saímos.',
        'Nada é baixado, copiado ou indexado. As mensagens são buscadas no seu provedor só quando uma ferramenta as solicita.',
        'Só há trabalho em segundo plano para recursos que você ativa. Automações, envios agendados, lembretes de acompanhamento e sonecas exigem permissões de escrita que uma conexão somente leitura não tem. O resumo matinal e os webhooks de e-mail novo são configurações do painel, não permissões da conexão: o resumo lê a sua caixa de entrada e adiciona uma mensagem a ela, e os webhooks verificam se há e-mail novo. Os dois ficam desativados até você ativá-los.',
        'Se você nunca quiser enviar a partir do endereço, escolha **Configurações avançadas** → **Tipo de conexão** → **Só receber (IMAP)** ao conectá-lo. Nenhum servidor SMTP é configurado ou contatado.',
      ],
    },
    {
      id: 'search',
      h: 'Pesquisa em caixas de correio grandes',
      items: [
        'Em caixas de correio IMAP, a pesquisa roda no servidor do seu provedor com o `SEARCH` do IMAP. Baixamos só a página de resultados solicitada, com até 100 mensagens, e a IA percorre o restante página por página.',
        'A pesquisa cobre a caixa de entrada, a menos que uma pasta seja indicada, porque pesquisar todas as pastas de uma conta grande é lento.',
        'Cada pesquisa tem um limite de 30 segundos. Uma pesquisa que fica sem tempo retorna o que encontrou até ali, com um aviso. Em uma caixa de correio com dezenas de milhares de mensagens, refine uma pesquisa ampla por remetente, assunto ou data.',
      ],
    },
  ],
  evidence: {
    h: 'Confira você mesmo',
    intro: 'O MCPEmails é de código aberto. Estes arquivos implementam e testam o que esta página descreve:',
    labels: {
      examine: 'EXAMINE para conexões somente leitura',
      examineTests: 'Testes do EXAMINE, incluindo o provedor recusando uma mudança de sinalização',
      scopes: 'A lista de permissões',
      markAsRead: 'Remoção do mark_as_read da ferramenta de leitura',
      peek: 'O cliente IMAP: toda busca de conteúdo usa BODY.PEEK',
    },
  },
  cta: { title: 'Conecte uma caixa de correio em modo somente leitura', sub: 'Uma caixa de entrada é grátis, para sempre.', button: 'Começar', providers: 'Provedores compatíveis' },
};

const ja = {
  meta: {
    title: 'AIエージェント向けの読み取り専用メールアクセス',
    description:
      '読み取り専用のメールアクセスでAIにできること、できないこと。許可外の呼び出しはinsufficient_scopeで拒否され、IMAPではフォルダーをEXAMINEで開くためメールサーバー側でも変更できません。読んでも既読になりません。',
  },
  breadcrumb: '読み取り専用アクセス',
  eyebrow: 'ドキュメント',
  title: '読み取り専用アクセス',
  lead:
    '読み取り専用接続では、AIはメールの読み取りと検索だけを行えます。このページでは、できること、できないこと、そして各制限がどのように適用されるかを説明します。',
  sections: [
    {
      id: 'what',
      h: '読み取り専用接続でできること',
      items: [
        '`read:email` 権限を持ち、オプションで `search:email` も持ちます。`search:email` で追加される操作はありません。',
        'メッセージの一覧表示、閲覧、検索、添付ファイルのダウンロード、受信トレイとフォルダーの一覧表示、最近のメールに登場する人の名前とアドレスの検索ができます。',
        '送信、返信、下書きの作成、移動、フラグ付け、既読にする操作、削除、予約送信、自動化の作成はできません。',
        '読み取り専用の対象はメールです。カレンダーやアドレス帳は、接続した場合にのみ、ダッシュボードで個別のアクセスレベルを指定して共有します。',
      ],
    },
    {
      id: 'choose',
      h: '選び方',
      items: [
        'AIクライアントを接続すると、同意画面でアクセスレベルを選べます。**読み取り専用**（「メールの読み取りと検索。送信、変更、削除はできません。」）を選ぶか、**権限を個別に設定**を開いて読み取りだけを許可してください。接続を一部の受信トレイに限定することもできます。',
        'ChatGPTでは、この画面は**フルアクセス**が選択された状態で開きます。ChatGPTは後から追加のアクセスを求めることができないためです。**アクセスを許可**をクリックする前に**読み取り専用**を選んでください。',
        'ダッシュボードで作成したAPIキーも、同じ権限に限定できます。',
      ],
    },
    {
      id: 'enforced',
      h: '制限の適用方法',
      items: [
        'ツールの呼び出しはすべて、メールサーバーに接続する前に接続の権限と照合されます。許可された範囲外の呼び出しは `insufficient_scope` で拒否されます。',
        'IMAPのメールボックスでは、読み取り専用接続は各フォルダーを `SELECT` の読み取り専用版である `EXAMINE` で開きます。そのため、当社のコードの動作にかかわらず、そのセッションでのフラグ変更、移動、削除はメールプロバイダー自身が拒否します。',
        'メッセージは `BODY.PEEK` で取得するため、読んでも既読になりません。これは読み取り専用に限らず、すべての接続に当てはまります。',
        '読み取りツールがメールボックスを変更することはありません。以前の `mark_as_read` オプションは削除されました。既読にする操作は別のアクションで、`manage:folders` 権限が必要です。',
        'OAuthでログインするAIクライアントには、追加のアクセスを求められるよう、ツールの一覧がすべて表示されます。ただし、アクセスを許可するまで、それらの呼び出しは失敗します。',
      ],
    },
    {
      id: 'team',
      h: '会社のメールボックスへの閲覧のみのアクセス',
      items: [
        'Business では、オーナーまたは管理者が「メンバー」ページで、会社のメールボックスごとに各メンバーへ **閲覧可** または **送信可** を設定します。これはその人が使うすべてに適用されます。AI クライアント、API キー、Web クライアントです。',
        '**閲覧可** でできるのは、閲覧、検索、添付ファイルのダウンロード、下書きの作成です。下書きは何も送信しないため、閲覧のみの接続とは違い、下書きは許可されます。送信、返信、転送、移動、フラグ、削除、フォルダー、予約送信、自動化には **送信可** が必要です。',
        'それ以上の権限が必要な呼び出しは、メールサーバーに接続する前に `mailbox_read_only` で拒否され、何も送信も変更もされません。Web クライアントではそのメールボックスに **Read only** と表示されます。',
        '接続自体の権限でさらに絞ることはできますが、広げることはできません。',
        '個人のメールボックスは、接続した本人だけのものです。ワークスペースのオーナーや管理者も開けず、誰かにアクセスを与えることもできません。',
      ],
    },
    {
      id: 'connect',
      h: '接続時に行われること',
      items: [
        'TLS接続を開き、サーバーの証明書を検証し、パスワードまたはアプリ パスワードを確認するために一度ログインしてから、ログアウトします。',
        'ダウンロード、コピー、インデックス作成は一切行いません。メッセージは、ツールが要求したときにだけプロバイダーから取得します。',
        'バックグラウンドで動くのは、オンにした機能だけです。自動化、予約送信、フォローアップ、スヌーズには、読み取り専用接続にはない書き込み権限が必要です。モーニングブリーフと新着メールのWebhookは接続の権限ではなく、ダッシュボードの設定です。ブリーフは受信トレイを読み取ってメッセージを1通追加し、Webhookは新着メールを確認します。どちらもオンにしない限りオフのままです。',
        'そのアドレスから送信することがない場合は、接続時に**詳細設定** → **接続の種類** → **受信のみ (IMAP)** を選んでください。SMTPサーバーの設定も接続も行われません。',
      ],
    },
    {
      id: 'search',
      h: '大きなメールボックスの検索',
      items: [
        'IMAPのメールボックスでは、検索はIMAPの `SEARCH` を使ってプロバイダーのサーバー上で実行されます。ダウンロードするのは要求された結果の1ページ分（最大100件）だけで、残りはAIがページ単位で取得します。',
        'フォルダーを指定しない限り、検索対象は受信トレイです。大きなアカウントのすべてのフォルダーを検索すると時間がかかるためです。',
        '1回の検索には30秒の制限があります。数万件のメッセージがあるメールボックスでは、差出人、件名、日付で広い検索を絞り込んでください。時間切れになった検索は、それまでに見つかった結果を注記付きで返します。',
      ],
    },
  ],
  evidence: {
    h: 'ご自身で確認する',
    intro: 'MCPEmailsはオープンソースです。このページで説明している内容は、次のファイルで実装とテストが行われています。',
    labels: {
      examine: '読み取り専用接続でのEXAMINE',
      examineTests: 'EXAMINEのテスト（プロバイダーがフラグ変更を拒否するケースを含む）',
      scopes: '権限の一覧',
      markAsRead: '読み取りツールからのmark_as_readの削除',
      peek: 'IMAPクライアント: 本文の取得にはすべてBODY.PEEKを使用',
    },
  },
  cta: { title: 'メールボックスを読み取り専用で接続', sub: '受信トレイ1つは、ずっと無料です。', button: '始める', providers: '対応プロバイダー' },
};

const it = {
  meta: {
    title: 'Accesso in sola lettura alle email per gli agenti AI',
    description:
      'Che cosa può fare un collegamento MCPEmails in sola lettura, come server e provider rifiutano le modifiche e perché leggere non segna la posta come letta.',
  },
  breadcrumb: 'Accesso in sola lettura',
  eyebrow: 'Documentazione',
  title: 'Accesso in sola lettura',
  lead:
    'Un collegamento in sola lettura permette a un\'AI di leggere la tua posta e di fare ricerche al suo interno, e nient\'altro. Questa pagina elenca che cosa può fare, che cosa non può fare e come viene applicato ogni limite.',
  sections: [
    {
      id: 'what',
      h: 'Che cosa può fare un collegamento in sola lettura',
      items: [
        'Ha il permesso `read:email` e, facoltativamente, `search:email`, che non aggiunge nulla.',
        'Può elencare, leggere e cercare i messaggi, scaricare gli allegati, elencare caselle e cartelle e cercare nomi e indirizzi delle persone presenti nella tua posta recente.',
        'Non può inviare, rispondere, creare bozze, spostare, contrassegnare, segnare come letto, eliminare, programmare invii né creare automazioni.',
        'La sola lettura riguarda la posta. Un calendario o una rubrica si condividono a parte nella dashboard, con un proprio livello di accesso, e solo se ne colleghi uno.',
      ],
    },
    {
      id: 'choose',
      h: 'Come sceglierlo',
      items: [
        'Quando colleghi un client AI, la schermata di consenso propone diversi livelli di accesso. Scegli **Sola lettura** ("Legge e cerca nella tua posta. Non può inviare, modificare o eliminare nulla.") oppure apri **Personalizza i permessi** e concedi solo la lettura. Puoi anche limitare il collegamento ad alcune delle tue caselle.',
        'ChatGPT apre questa schermata su **Accesso completo**, perché non può tornare a chiederti altri permessi in un secondo momento. Seleziona **Sola lettura** prima di fare clic su **Consenti l\'accesso**.',
        'Le chiavi API create nella dashboard possono essere limitate agli stessi permessi.',
      ],
    },
    {
      id: 'enforced',
      h: 'Come vengono applicati i limiti',
      items: [
        'Ogni chiamata a uno strumento viene verificata rispetto ai permessi del collegamento prima che contattiamo il tuo server di posta. Una chiamata che va oltre l\'autorizzazione viene rifiutata con `insufficient_scope`.',
        'Sulle caselle IMAP, un collegamento in sola lettura apre ogni cartella con `EXAMINE`, la variante in sola lettura di `SELECT`. A quel punto è il tuo provider di posta a rifiutare qualsiasi modifica dei contrassegni, spostamento o eliminazione in quella sessione, qualunque cosa faccia il nostro codice.',
        'I messaggi vengono letti con `BODY.PEEK`, quindi leggere un messaggio non lo segna mai come letto. Vale per tutti i collegamenti, non solo per quelli in sola lettura.',
        'Lo strumento di lettura non modifica mai la tua casella. La sua vecchia opzione `mark_as_read` è stata rimossa: segnare come letto è un\'azione separata che richiede il permesso `manage:folders`.',
        'I client AI che accedono con OAuth vedono l\'elenco completo degli strumenti, così possono chiederti altri permessi. Quelle chiamate continuano a fallire finché non li concedi.',
      ],
    },
    {
      id: 'team',
      h: 'Accesso in sola lettura a una casella aziendale',
      items: [
        'Con Business, un proprietario o un amministratore assegna a ogni persona **Può leggere** o **Può inviare** su una casella aziendale, dalla pagina Membri. Vale per tutto ciò che quella persona usa: i suoi client AI, le sue chiavi API e il client web.',
        '**Può leggere** comprende lettura, ricerca, download degli allegati e bozze. Una bozza non invia nulla, quindi, a differenza di una connessione in sola lettura, le bozze sono consentite. Inviare, rispondere, inoltrare, spostare, contrassegnare, eliminare, cartelle, invii programmati e automazioni richiedono **Può inviare**.',
        'Una chiamata che richiede di più viene rifiutata prima di contattare il server di posta, con `mailbox_read_only`, e nulla viene inviato o modificato. Il client web segna la casella come **Read only**.',
        'I permessi della connessione possono restringere questo accesso, mai ampliarlo.',
        'Una casella personale è privata per chi l\'ha collegata. Il proprietario del workspace e gli amministratori non possono aprirla né dare accesso a nessuno.',
      ],
    },
    {
      id: 'connect',
      h: 'Che cosa succede quando colleghi una casella',
      items: [
        'Apriamo una connessione TLS, verifichiamo il certificato del server, accediamo una sola volta per controllare la tua password o la tua password per le app, poi usciamo.',
        'Non viene scaricato, copiato né indicizzato nulla. I messaggi vengono letti dal tuo provider solo quando uno strumento li richiede.',
        'Le attività in background girano solo per le funzionalità che attivi. Automazioni, invii programmati, follow-up e posticipi richiedono permessi di scrittura che un collegamento in sola lettura non ha. Il riepilogo del mattino e i webhook per la nuova posta sono impostazioni della dashboard, non permessi del collegamento: il riepilogo legge la tua casella e vi aggiunge un messaggio, mentre i webhook controllano se è arrivata nuova posta. Entrambi restano disattivati finché non li attivi tu.',
        'Se non vuoi mai inviare da quell\'indirizzo, scegli **Impostazioni avanzate** → **Tipo di collegamento** → **Solo ricezione (IMAP)** quando lo colleghi. Nessun server SMTP viene configurato né contattato.',
      ],
    },
    {
      id: 'search',
      h: 'Cercare in caselle molto grandi',
      items: [
        'Sulle caselle IMAP, la ricerca viene eseguita sul server del tuo provider con il comando IMAP `SEARCH`. Scarichiamo solo la pagina di risultati richiesta, fino a 100 messaggi, e l\'AI scorre il resto una pagina alla volta.',
        'La ricerca riguarda la Posta in arrivo, a meno che non venga indicata una cartella, perché cercare in tutte le cartelle di un account grande è lento.',
        'Ogni ricerca ha un limite di 30 secondi. Una ricerca che esaurisce il tempo restituisce ciò che ha trovato fino a quel momento, con una nota. In una casella con decine di migliaia di messaggi, restringi una ricerca ampia per mittente, oggetto o data.',
      ],
    },
  ],
  evidence: {
    h: 'Verificalo di persona',
    intro: 'MCPEmails è open source. Questi file implementano e testano ciò che questa pagina descrive:',
    labels: {
      examine: 'EXAMINE per i collegamenti in sola lettura',
      examineTests: 'I test di EXAMINE, compreso il rifiuto di una modifica dei contrassegni da parte del provider',
      scopes: 'L\'elenco dei permessi',
      markAsRead: 'La rimozione di mark_as_read dallo strumento di lettura',
      peek: 'Il client IMAP: ogni lettura del corpo dei messaggi usa BODY.PEEK',
    },
  },
  cta: { title: 'Collega una casella in sola lettura', sub: 'Una casella è gratis, per sempre.', button: 'Inizia', providers: 'Provider supportati' },
};

const ko = {
  meta: {
    title: 'AI 에이전트를 위한 읽기 전용 이메일 접근 권한',
    description:
      '읽기 전용 MCPEmails 연결로 할 수 있는 일과 할 수 없는 일, MCPEmails 서버와 이메일 서비스가 쓰기 작업을 거부하는 방식, 메일을 읽어도 읽음으로 표시되지 않는 이유를 설명합니다.',
  },
  breadcrumb: '읽기 전용 접근',
  eyebrow: '문서',
  title: '읽기 전용 접근',
  lead:
    '읽기 전용 연결에서는 AI가 메일을 읽고 검색할 수만 있습니다. 이 페이지에서는 읽기 전용 연결로 할 수 있는 일과 할 수 없는 일, 각 제한이 어떻게 적용되는지 설명합니다.',
  sections: [
    {
      id: 'what',
      h: '읽기 전용 연결로 할 수 있는 일',
      items: [
        '`read:email` 권한을 가지며, 선택에 따라 `search:email`도 가질 수 있습니다. 이 권한이 추가로 허용하는 것은 없습니다.',
        '메일 목록 조회, 읽기, 검색, 첨부 파일 다운로드, 메일함과 폴더 목록 조회를 할 수 있고, 최근 메일에 있는 사람의 이름과 주소를 찾을 수 있습니다.',
        '보내기, 답장, 초안 작성, 이동, 플래그 지정, 읽음 표시, 삭제, 예약 발송, 자동화 생성은 할 수 없습니다.',
        '읽기 전용은 메일에 적용됩니다. 캘린더나 주소록은 대시보드에서 별도의 접근 수준으로 따로 공유하며, 연결한 경우에만 해당합니다.',
      ],
    },
    {
      id: 'choose',
      h: '선택하는 방법',
      items: [
        'AI 클라이언트를 연결하면 접근 허용 화면에서 접근 수준을 고를 수 있습니다. **읽기 전용**("메일을 읽고 검색합니다. 보내기, 변경, 삭제는 할 수 없습니다.")을 선택하거나, **권한 직접 선택**을 열어 읽기 권한만 허용하세요. 연결을 일부 메일함으로 제한할 수도 있습니다.',
        'ChatGPT는 나중에 추가 권한을 다시 요청할 수 없어서 이 화면이 **전체 접근**으로 열립니다. **접근 허용**을 클릭하기 전에 **읽기 전용**을 선택하세요.',
        '대시보드에서 만든 API 키도 같은 권한으로 제한할 수 있습니다.',
      ],
    },
    {
      id: 'enforced',
      h: '제한이 적용되는 방식',
      items: [
        '모든 도구 호출은 메일 서버에 접속하기 전에 연결의 권한과 대조해 확인합니다. 허용된 범위를 벗어난 호출은 `insufficient_scope`로 거부됩니다.',
        'IMAP 메일함에서 읽기 전용 연결은 각 폴더를 `SELECT`의 읽기 전용 형태인 `EXAMINE`으로 엽니다. 그러면 MCPEmails 코드가 무엇을 하든 해당 세션에서는 이메일 서비스가 플래그 변경, 이동, 삭제를 모두 거부합니다.',
        '메일은 `BODY.PEEK`로 가져오므로 메일을 읽어도 읽음으로 표시되지 않습니다. 읽기 전용 연결뿐 아니라 모든 연결에 해당합니다.',
        '읽기 도구는 메일함을 변경하지 않습니다. 예전의 `mark_as_read` 옵션은 제거되었으며, 읽음 표시는 `manage:folders` 권한이 필요한 별도의 작업입니다.',
        'OAuth로 로그인하는 AI 클라이언트에는 전체 도구 목록이 표시되므로 추가 접근 권한을 요청할 수 있습니다. 권한을 허용하기 전까지 그런 호출은 계속 실패합니다.',
      ],
    },
    {
      id: 'team',
      h: '회사 메일함에 대한 읽기 전용 접근',
      items: [
        'Business 요금제에서는 소유자나 관리자가 멤버 페이지에서 회사 메일함마다 각 사람에게 **읽기 가능** 또는 **발송 가능**을 부여합니다. 이 설정은 그 사람이 쓰는 AI 클라이언트, API 키, 웹 클라이언트 모두에 적용됩니다.',
        '**읽기 가능**에는 읽기, 검색, 첨부 파일 다운로드, 초안 작성이 포함됩니다. 초안은 아무것도 보내지 않으므로 읽기 전용 연결과 달리 초안 작성이 허용됩니다. 보내기, 답장, 전달, 이동, 플래그 지정, 삭제, 폴더 관리, 예약 발송, 자동화에는 **발송 가능**이 필요합니다.',
        '더 높은 권한이 필요한 호출은 메일 서버에 접속하기 전에 `mailbox_read_only`로 거부되며, 아무것도 발송되거나 변경되지 않습니다. 웹 클라이언트에서는 해당 메일함에 **Read only**가 표시됩니다.',
        '연결 자체의 권한으로 이 범위를 더 좁힐 수는 있지만 넓힐 수는 없습니다.',
        '개인 메일함은 연결한 사람만 볼 수 있습니다. 워크스페이스 소유자와 관리자는 개인 메일함을 열거나 다른 사람에게 접근 권한을 줄 수 없습니다.',
      ],
    },
    {
      id: 'connect',
      h: '연결할 때 일어나는 일',
      items: [
        'TLS 연결을 열고 서버 인증서를 검증한 다음, 비밀번호나 앱 비밀번호를 확인하기 위해 한 번 로그인하고 로그아웃합니다.',
        '아무것도 다운로드, 복사, 색인하지 않습니다. 메일은 도구가 요청할 때만 이메일 서비스에서 가져옵니다.',
        '백그라운드 작업은 직접 켠 기능에 대해서만 실행됩니다. 자동화, 예약 발송, 후속 확인, 다시 알림에는 읽기 전용 연결에 없는 쓰기 권한이 필요합니다. 모닝 브리핑과 새 메일 웹훅은 연결 권한이 아니라 대시보드 설정입니다. 브리핑은 받은편지함을 읽고 메일 한 통을 추가하며, 웹훅은 새 메일이 왔는지 확인합니다. 둘 다 직접 켜기 전까지는 꺼져 있습니다.',
        '해당 주소로 메일을 보낼 일이 전혀 없다면 연결할 때 **고급 설정** → **연결 유형** → **수신 전용(IMAP)**을 선택하세요. SMTP 서버는 설정하지도, 접속하지도 않습니다.',
      ],
    },
    {
      id: 'search',
      h: '대용량 메일함 검색',
      items: [
        'IMAP 메일함에서는 이메일 서비스의 서버에서 IMAP `SEARCH`로 검색을 실행합니다. 요청된 결과 페이지만, 최대 100통까지 다운로드하며 나머지는 AI가 페이지를 넘기며 확인합니다.',
        '폴더를 지정하지 않으면 받은편지함만 검색합니다. 대용량 계정의 모든 폴더를 검색하면 느리기 때문입니다.',
        '검색 한 번의 제한 시간은 30초입니다. 시간이 다 되면 그때까지 찾은 결과를 안내와 함께 반환합니다. 메일이 수만 통인 메일함에서는 보낸 사람, 제목, 날짜로 검색 범위를 좁히세요.',
      ],
    },
  ],
  evidence: {
    h: '직접 확인하기',
    intro: 'MCPEmails는 오픈 소스입니다. 이 페이지의 내용은 다음 파일에서 구현하고 테스트합니다.',
    labels: {
      examine: '읽기 전용 연결을 위한 EXAMINE',
      examineTests: 'EXAMINE 테스트. 이메일 서비스가 플래그 변경을 거부하는 경우 포함',
      scopes: '권한 목록',
      markAsRead: '읽기 도구에서 mark_as_read 제거',
      peek: 'IMAP 클라이언트: 본문은 항상 BODY.PEEK로 가져옴',
    },
  },
  cta: { title: '메일함을 읽기 전용으로 연결', sub: '메일함 1개는 계속 무료입니다.', button: '시작하기', providers: '지원하는 이메일 서비스' },
};

export const READ_ONLY_ACCESS = { en, nb, es, fr, zh, de, pt, ja, it, ko };

export function readOnlyAccessCopy(locale) {
  return READ_ONLY_ACCESS[locale] ?? en;
}
