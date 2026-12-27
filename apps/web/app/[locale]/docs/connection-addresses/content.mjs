// Copy for /docs/connection-addresses (MCPE-19). en, nb, es, fr and zh are
// here; de, pt, ja, it and ko render English until they are translated.
//
// Kept next to the page rather than in messages/: a messages/ namespace is
// serialised into every marketing page, and this copy is only read here.
//
// The addresses themselves are NOT in this file. They come from
// apps/web/src/lib/email/outbound-addresses.ts, the one place they are kept,
// and are filled into the {placeholders} below by the page.
//
// Every claim is traced to code. If one of these changes, change the page:
//   relay address, ports      src/lib/email/outbound-addresses.ts
//   direct traffic on AWS,    outbound-addresses.ts header (Supabase and Vercel
//     no fixed address          docs, read 2026-12-08)
//   Connection route labels   messages/<locale>/dashboardChrome.json
//                             connect.relayMode.*; Advanced is
//                             dashboard.json inboxes.settings.tabAdvanced
//   relay route, no fallback  supabase/functions/mcp-server/smtp-relay.ts
//                             (pinnedRelayFor), imap-client.ts openTransport,
//                             smtp-client.ts openGuardedSmtpConn;
//                             src/lib/email/relay-fallback.ts detectWithRelay
//   direct only, no retry     smtp-relay.ts directOnlyRoute and its callers
//   TLS end to end            smtp-relay.ts header (HTTP CONNECT tunnel)
//
// Inline markup: `code`, **bold** and [text](url), rendered by the page.

const en = {
  meta: {
    title: 'Addresses MCPEmails Connects From',
    description:
      'The fixed IP address to allow when your mail host or firewall only accepts known addresses, and how to keep a mailbox on one route.',
  },
  breadcrumb: 'Connection addresses',
  eyebrow: 'Docs',
  title: 'Addresses MCPEmails connects from',
  lead:
    'Some mail hosts only accept sign-ins from addresses they know, or refuse cloud networks. This page lists the fixed address to allow, and the setting that sends every connection for a mailbox through it.',
  table: {
    h: 'The fixed address to allow',
    rows: {
      host: 'Host name',
      ipv4: 'IPv4 address',
      ipv6: 'IPv6 address',
      ports: 'Ports it connects to',
    },
    noIpv6: 'None. Connections through this address always use IPv4.',
    ports: 'IMAP {imapPort} and SMTP {smtpPort}',
    checked: 'Last checked {date}.',
  },
  sections: [
    {
      id: 'allow',
      h: 'Use one fixed address',
      ordered: true,
      items: [
        'Ask your mail host or IT team to allow IMAP and SMTP sign-ins from `{ipv4}` (`{host}`).',
        'In the MCPEmails dashboard, open **Inboxes**, choose the inbox and open the **Advanced** tab. Set **Connection route** to **Through our fixed address** and save. When you connect a new mailbox, the same choice is under **Advanced settings** in the connect form. Only mailboxes connected over IMAP and SMTP have this setting; Outlook connected by Microsoft sign-in does not.',
        'Press **Check connection** on the inbox to confirm it works.',
      ],
    },
    {
      id: 'direct',
      h: 'Direct connections',
      items: [
        'With **Automatic**, the default, most connections go straight from our servers. Those servers run on Amazon Web Services through Supabase and Vercel, whose outgoing addresses are shared and change without notice, so they cannot be allowed one by one.',
        'If your mail host refuses those addresses, MCPEmails may try once more through the fixed address above. **Through our fixed address** makes that the only route.',
        'Your password and mail are encrypted on every hop of every route. The fixed address only passes the encrypted connection along.',
      ],
    },
    {
      id: 'direct-only',
      h: 'Keep a mailbox off the fixed address',
      items: [
        'Choose **Direct only** if a mailbox must never go through the fixed address. Every connection then comes straight from our servers, using exactly the port and security setting you entered.',
        'If your mail host refuses a connection, MCPEmails stops there. It does not try again from another address or on another port.',
      ],
    },
    {
      id: 'outage',
      h: 'If the fixed address is unreachable',
      items: [
        'With **Through our fixed address**, MCPEmails never falls back to another address, because your mail host would refuse it. Connections fail until the fixed address is reachable again. After that they work without any change on your side.',
      ],
    },
  ],
};

const nb = {
  meta: {
    title: 'Adressene MCPEmails kobler til fra',
    description:
      'Den faste IP-adressen du må tillate når e-postleverandøren eller brannmuren bare godtar kjente adresser, og hvordan du holder en innboks på én rute.',
  },
  breadcrumb: 'Tilkoblingsadresser',
  eyebrow: 'Dokumentasjon',
  title: 'Adressene MCPEmails kobler til fra',
  lead:
    'Noen e-postleverandører godtar bare innlogginger fra adresser de kjenner, eller avviser skynettverk. Her er den faste adressen du må tillate, og innstillingen som sender alle tilkoblinger for en innboks gjennom den.',
  table: {
    h: 'Den faste adressen som må tillates',
    rows: {
      host: 'Vertsnavn',
      ipv4: 'IPv4-adresse',
      ipv6: 'IPv6-adresse',
      ports: 'Porter den kobler til',
    },
    noIpv6: 'Ingen. Tilkoblinger gjennom denne adressen bruker alltid IPv4.',
    ports: 'IMAP {imapPort} og SMTP {smtpPort}',
    checked: 'Sist kontrollert {date}.',
  },
  sections: [
    {
      id: 'allow',
      h: 'Bruk én fast adresse',
      ordered: true,
      items: [
        'Be e-postleverandøren eller IT-avdelingen om å tillate IMAP- og SMTP-innlogginger fra `{ipv4}` (`{host}`).',
        'Åpne **Innbokser** i MCPEmails-dashbordet, velg innboksen og åpne fanen **Avansert**. Sett **Tilkoblingsrute** til **Gjennom den faste adressen vår** og lagre. Når du kobler til en ny innboks, finner du det samme valget under **Avanserte innstillinger** i tilkoblingsskjemaet. Bare innbokser koblet til over IMAP og SMTP har denne innstillingen; Outlook koblet til med Microsoft-innlogging har den ikke.',
        'Trykk **Sjekk tilkobling** på innboksen for å bekrefte at det virker.',
      ],
    },
    {
      id: 'direct',
      h: 'Direkte tilkoblinger',
      items: [
        'Med **Automatisk**, som er standard, går de fleste tilkoblinger rett fra serverne våre. Serverne kjører på Amazon Web Services gjennom Supabase og Vercel. De utgående adressene der er delte og endres uten varsel, så de kan ikke tillates én for én.',
        'Hvis e-postleverandøren avviser disse adressene, kan MCPEmails prøve én gang til gjennom den faste adressen over. **Gjennom den faste adressen vår** gjør den til eneste rute.',
        'Passordet og e-posten din er kryptert på hvert ledd av alle ruter. Den faste adressen sender bare den krypterte tilkoblingen videre.',
      ],
    },
    {
      id: 'direct-only',
      h: 'Hold en innboks unna den faste adressen',
      items: [
        'Velg **Bare direkte** hvis en innboks aldri skal gå gjennom den faste adressen. Da kommer alle tilkoblinger rett fra serverne våre, med nøyaktig den porten og sikkerhetsinnstillingen du oppga.',
        'Hvis e-postleverandøren avviser en tilkobling, stopper MCPEmails der. Vi prøver ikke igjen fra en annen adresse eller på en annen port.',
      ],
    },
    {
      id: 'outage',
      h: 'Hvis den faste adressen ikke kan nås',
      items: [
        'Med **Gjennom den faste adressen vår** faller MCPEmails aldri tilbake til en annen adresse, fordi e-postleverandøren ville avvist den. Tilkoblinger mislykkes til den faste adressen kan nås igjen. Deretter virker de uten at du må gjøre noe.',
      ],
    },
  ],
};

const es = {
  meta: {
    title: 'Direcciones desde las que se conecta MCPEmails',
    description:
      'La dirección IP fija que debes permitir cuando tu proveedor de correo o tu firewall solo aceptan direcciones conocidas, y cómo mantener un buzón en una sola ruta.',
  },
  breadcrumb: 'Direcciones de conexión',
  eyebrow: 'Documentación',
  title: 'Direcciones desde las que se conecta MCPEmails',
  lead:
    'Algunos proveedores de correo solo aceptan inicios de sesión desde direcciones que conocen, o rechazan las redes en la nube. Aquí tienes la dirección fija que debes permitir y el ajuste que envía todas las conexiones de un buzón a través de ella.',
  table: {
    h: 'La dirección fija que hay que permitir',
    rows: {
      host: 'Nombre de host',
      ipv4: 'Dirección IPv4',
      ipv6: 'Dirección IPv6',
      ports: 'Puertos a los que se conecta',
    },
    noIpv6: 'Ninguna. Las conexiones a través de esta dirección siempre usan IPv4.',
    ports: 'IMAP {imapPort} y SMTP {smtpPort}',
    checked: 'Última revisión: {date}.',
  },
  sections: [
    {
      id: 'allow',
      h: 'Usa una dirección fija',
      ordered: true,
      items: [
        'Pide a tu proveedor de correo o a tu equipo de TI que permitan los inicios de sesión IMAP y SMTP desde `{ipv4}` (`{host}`).',
        'En el panel de MCPEmails, abre **Bandejas de entrada**, elige el buzón y abre la pestaña **Avanzado**. En **Ruta de conexión**, elige **A través de nuestra dirección fija** y guarda. Al conectar un buzón nuevo, la misma opción está en **Configuración avanzada** dentro del formulario de conexión. Solo los buzones conectados por IMAP y SMTP tienen este ajuste; Outlook conectado con el inicio de sesión de Microsoft no lo tiene.',
        'Pulsa **Comprobar conexión** en el buzón para confirmar que funciona.',
      ],
    },
    {
      id: 'direct',
      h: 'Conexiones directas',
      items: [
        'Con **Automática**, la opción por defecto, la mayoría de las conexiones salen directamente de nuestros servidores. Esos servidores funcionan en Amazon Web Services a través de Supabase y Vercel, cuyas direcciones de salida son compartidas y cambian sin aviso, así que no se pueden permitir una a una.',
        'Si tu proveedor rechaza esas direcciones, MCPEmails puede reintentar una vez a través de la dirección fija de arriba. **A través de nuestra dirección fija** la convierte en la única ruta.',
        'Tu contraseña y tu correo van cifrados en cada tramo de todas las rutas. La dirección fija solo reenvía la conexión cifrada.',
      ],
    },
    {
      id: 'direct-only',
      h: 'Mantén un buzón fuera de la dirección fija',
      items: [
        'Elige **Solo directa** si un buzón nunca debe pasar por la dirección fija. Así todas las conexiones salen directamente de nuestros servidores, exactamente con el puerto y el tipo de seguridad que indicaste.',
        'Si tu proveedor rechaza una conexión, MCPEmails se detiene ahí. No vuelve a intentarlo desde otra dirección ni en otro puerto.',
      ],
    },
    {
      id: 'outage',
      h: 'Si la dirección fija no está disponible',
      items: [
        'Con **A través de nuestra dirección fija**, MCPEmails nunca recurre a otra dirección, porque tu proveedor la rechazaría. Las conexiones fallan hasta que la dirección fija vuelve a estar disponible. Después funcionan sin que tengas que cambiar nada.',
      ],
    },
  ],
};

const fr = {
  meta: {
    title: 'Adresses depuis lesquelles MCPEmails se connecte',
    description:
      "L'adresse IP fixe à autoriser quand votre hébergeur de messagerie ou votre pare-feu n'accepte que des adresses connues, et comment garder une boîte sur une seule route.",
  },
  breadcrumb: 'Adresses de connexion',
  eyebrow: 'Documentation',
  title: 'Adresses depuis lesquelles MCPEmails se connecte',
  lead:
    "Certains hébergeurs de messagerie n'acceptent que les connexions venant d'adresses connues, ou refusent les réseaux cloud. Voici l'adresse fixe à autoriser, et le réglage qui y fait passer toutes les connexions d'une boîte.",
  table: {
    h: "L'adresse fixe à autoriser",
    rows: {
      host: "Nom d'hôte",
      ipv4: 'Adresse IPv4',
      ipv6: 'Adresse IPv6',
      ports: 'Ports auxquels elle se connecte',
    },
    noIpv6: 'Aucune. Les connexions via cette adresse utilisent toujours IPv4.',
    ports: 'IMAP {imapPort} et SMTP {smtpPort}',
    checked: 'Dernière vérification le {date}.',
  },
  sections: [
    {
      id: 'allow',
      h: 'Utiliser une adresse fixe',
      ordered: true,
      items: [
        "Demandez à votre hébergeur de messagerie ou à votre service informatique d'autoriser les connexions IMAP et SMTP depuis `{ipv4}` (`{host}`).",
        "Dans le tableau de bord MCPEmails, ouvrez **Boîtes**, choisissez la boîte et ouvrez l'onglet **Avancé**. Réglez **Route de connexion** sur **Via notre adresse fixe** et enregistrez. Pour une nouvelle boîte, le même choix se trouve sous **Paramètres avancés** dans le formulaire de connexion. Seules les boîtes connectées en IMAP et SMTP ont ce réglage ; Outlook connecté par la connexion Microsoft ne l'a pas.",
        'Cliquez sur **Vérifier la connexion** sur la boîte pour confirmer que tout fonctionne.',
      ],
    },
    {
      id: 'direct',
      h: 'Connexions directes',
      items: [
        "Avec **Automatique**, le réglage par défaut, la plupart des connexions partent directement de nos serveurs. Ces serveurs tournent sur Amazon Web Services via Supabase et Vercel, dont les adresses sortantes sont partagées et changent sans préavis. On ne peut donc pas les autoriser une par une.",
        "Si votre hébergeur refuse ces adresses, MCPEmails peut réessayer une fois via l'adresse fixe ci-dessus. **Via notre adresse fixe** en fait la seule route.",
        "Votre mot de passe et vos e-mails sont chiffrés à chaque étape de chaque route. L'adresse fixe ne fait que relayer la connexion chiffrée.",
      ],
    },
    {
      id: 'direct-only',
      h: "Garder une boîte hors de l'adresse fixe",
      items: [
        "Choisissez **Directe uniquement** si une boîte ne doit jamais passer par l'adresse fixe. Toutes les connexions partent alors directement de nos serveurs, avec exactement le port et le type de sécurité que vous avez indiqués.",
        "Si votre hébergeur refuse une connexion, MCPEmails s'arrête là. Il ne réessaie ni depuis une autre adresse ni sur un autre port.",
      ],
    },
    {
      id: 'outage',
      h: "Si l'adresse fixe est injoignable",
      items: [
        "Avec **Via notre adresse fixe**, MCPEmails ne se replie jamais sur une autre adresse, car votre hébergeur la refuserait. Les connexions échouent jusqu'à ce que l'adresse fixe soit de nouveau joignable. Elles reprennent ensuite sans que vous ayez rien à changer.",
      ],
    },
  ],
};

const zh = {
  meta: {
    title: 'MCPEmails 从哪些地址连接',
    description:
      '邮箱服务商或防火墙只接受已知地址的登录时，这里列出需要放行的 MCPEmails 固定 IP 地址、主机名以及 IMAP 和 SMTP 端口，并说明怎样在控制台把一个邮箱的连接线路设为经由固定 IP，或者设为仅直连。',
  },
  breadcrumb: '连接地址',
  eyebrow: '文档',
  title: 'MCPEmails 从哪些地址连接',
  lead:
    '有些邮箱服务商只接受来自已知地址的登录，或者拒绝云服务网络。这个页面列出需要放行的固定 IP 地址，以及让一个邮箱的所有连接都经过它的设置。',
  table: {
    h: '需要放行的固定 IP 地址',
    rows: {
      host: '主机名',
      ipv4: 'IPv4 地址',
      ipv6: 'IPv6 地址',
      ports: '连接的端口',
    },
    noIpv6: '无。经过这个地址的连接始终使用 IPv4。',
    ports: 'IMAP {imapPort} 和 SMTP {smtpPort}',
    checked: '最近核对日期：{date}。',
  },
  sections: [
    {
      id: 'allow',
      h: '使用固定 IP 地址',
      ordered: true,
      items: [
        '请邮箱服务商或 IT 团队放行来自 `{ipv4}`（`{host}`）的 IMAP 和 SMTP 登录。',
        '在 MCPEmails 控制台打开**邮箱**，选择对应的邮箱，再打开**高级**标签页。把**连接线路**设为**经由我们的固定 IP**并保存。连接新邮箱时，同样的选项在连接表单的**高级设置**中。只有通过 IMAP 和 SMTP 连接的邮箱才有这项设置，用 Microsoft 登录连接的 Outlook 没有。',
        '点击这个邮箱的**检查连接**，确认可以正常连接。',
      ],
    },
    {
      id: 'direct',
      h: '直接连接',
      items: [
        '默认的**自动**线路下，大多数连接直接从我们的服务器发出。这些服务器通过 Supabase 和 Vercel 运行在 Amazon Web Services 上，出口地址是共享的，变更时不会事先通知，所以无法逐个放行。',
        '如果邮箱服务商拒绝这些地址，MCPEmails 可能会经过上面的固定 IP 地址再试一次。选择**经由我们的固定 IP**后，它就是唯一的线路。',
        '无论走哪条线路，你的密码和邮件在每一段传输中都是加密的。固定 IP 地址只负责转交加密后的连接。',
      ],
    },
    {
      id: 'direct-only',
      h: '让邮箱不经过固定 IP 地址',
      items: [
        '如果某个邮箱绝不能经过固定 IP 地址，请选择**仅直连**。之后所有连接都直接从我们的服务器发出，端口和加密方式与你填写的完全一致。',
        '如果邮箱服务商拒绝连接，MCPEmails 就此停止，不会换地址或换端口重试。',
      ],
    },
    {
      id: 'outage',
      h: '固定 IP 地址无法访问时',
      items: [
        '选择**经由我们的固定 IP**后，MCPEmails 不会改用其他地址，因为邮箱服务商会拒绝它。固定 IP 地址恢复之前，连接会失败；恢复之后，连接自动恢复正常，你不需要做任何改动。',
      ],
    },
  ],
};

const COPY = { en, nb, es, fr, zh };

/** The copy for `locale`; English for a locale not translated yet. */
export function connectionAddressesCopy(locale) {
  return COPY[locale] ?? en;
}

/** Locales with their own translation (the rest render English). */
export const TRANSLATED_LOCALES = Object.keys(COPY);
