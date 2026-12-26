const post = {
  slug: 'connect-email-to-ai-agent-under-2-minutes',
  title: {
    en: 'Connect Your Email to an AI Agent in 2 Minutes',
    es: 'Cómo conectar un agente de IA a tu bandeja de entrada real',
  },
  description: {
    en: 'Connect your email to an AI agent in under 2 minutes: step-by-step setup for Gmail, Outlook, iCloud, Fastmail and any IMAP inbox over MCP. Nothing stored.',
    es: 'Conecta un agente de IA a tu bandeja de entrada real en menos de 2 minutos: Gmail, Outlook, iCloud, Fastmail e IMAP, sin almacenar nunca tu correo.',
  },
  cover: '/blog/cover-connect-email-to-ai-agent-under-2-minutes.svg',
  coverAlt: {
    en: 'Connect your email to an AI agent in under 2 minutes: Gmail, Outlook, iCloud, Fastmail, and IMAP over MCP',
    es: 'Conecta tu correo a un agente de IA en menos de 2 minutos: Gmail, Outlook, iCloud, Fastmail e IMAP con MCP',
  },
  authorId: 'asgeir',
  publishedAt: "2026-05-08T09:00:00.000Z",
  updatedAt: "2026-12-26T09:00:00.000Z",
  tags: ['Tutorial', 'Gmail', 'Outlook', 'IMAP'],
  featured: false,
  content: {
    en: `You connect your email to an AI agent in two moves: connect the inbox in the MCPEmails dashboard, then point your agent at one endpoint URL. With an OAuth-capable client like claude.ai, that's it. No code, no SDK, and the mail your agent reads is not stored: every read hits your provider live and is discarded the moment the agent has it.

This is the fast guide. Pick your provider below, follow the four or five steps, and you'll have Claude (or Cursor, or a custom script) reading and sending real mail in about the time it takes to read this paragraph twice. For the deeper "what is this and is it safe" version, start with the [complete guide to giving your AI agent email access](/blog/how-to-give-your-ai-agent-email-access).

## The one step every provider shares: connect your client

Before you touch a provider, decide how your AI agent will talk to MCPEmails. There are two paths and they both use the same endpoint and the same tools.

**Path A: OAuth client (claude.ai, Claude Desktop, Cursor).** No API key. You paste a URL and approve a sign-in:

1. In claude.ai, go to **Customize → Connectors**, click **+ Add**, then **Add custom connector**.
2. Enter a name, paste the endpoint \`https://mcpemails.com/api/mcp\`, then click **Continue** and **Add**.
3. Sign in to your MCPEmails account, and choose how much access Claude gets: **Read-only**, **Standard** (adds sending and drafts) or **Full access** (adds scheduling, folders and deleting).

That's the whole client side. Tokens are scoped to exactly what you approved, and you can revoke the connection from the dashboard in one click. If you want the trade-offs spelled out, see [OAuth vs API keys for AI email access](/blog/oauth-vs-api-keys-ai-email-access). For a client-specific walkthrough, see how to [connect Claude to your email](/blog/connect-claude-to-email) or [connect ChatGPT to your email](/blog/connect-chatgpt-to-email).

**Path B: API-key client (Cline, JetBrains, cURL, custom agents).** For anything without built-in OAuth:

1. Go to **Dashboard → API Keys** and create a key.
2. Pick its scopes (\`read:email\`, \`send:email\`).
3. Copy it once (it's only shown once) and pass it as a header: \`Authorization: Bearer <your-api-key>\`, again against \`https://mcpemails.com/api/mcp\`.

If you live in an editor, the [email setup for Cursor, Cline, and VS Code](/blog/email-for-ai-agents-cursor-cline-vscode) covers that path end to end.

Now the inbox. Every provider below starts the same way: **Dashboard → Inboxes → Connect Inbox**, then pick your provider.

## Connect each provider

### Gmail (app password)

Gmail connects with a Google app password by default, over IMAP.

1. Turn on 2-Step Verification in your Google account, then create an app password at **myaccount.google.com/apppasswords**. It is 16 lowercase letters in four groups.
2. **Dashboard → Inboxes → Connect Inbox → Gmail.**
3. Enter your full Gmail address, paste the app password, and click **Connect inbox**.
4. The connection is tested against Gmail and the inbox shows up connected. Done.

Your normal Google password never works here and is never needed. Over IMAP, Gmail labels show up as folders, and searches use MCPEmails' structured fields (sender, subject, date, unread and so on) rather than Gmail's own search operators. You can revoke the app password anytime from the same Google page. If you are on Google Workspace and the app passwords page is missing, your admin may have switched app passwords off for the domain. The [Gmail walkthrough](/blog/connect-gmail-to-claude) has the details.

### Outlook / Microsoft 365 (Sign in with Microsoft)

Outlook connects with a Microsoft sign-in instead of a password. No app password and no IMAP settings.

1. **Dashboard → Inboxes → Connect Inbox → Outlook.**
2. Click **Connect with Microsoft** and sign in with your Microsoft account on Microsoft's page.
3. Approve the permissions.
4. The inbox shows up connected. Sending goes out through Microsoft Graph, so it's a normal message from your own account.

Personal Outlook.com, Hotmail, Live and MSN accounts connect this way with no admin involved. Work or school Microsoft 365 accounts may need an IT admin to approve the app first: many organisations block employees from approving mailbox access themselves. If that happens, the dashboard gives you a link to send to your IT admin, who approves the app once for the whole organisation, and then you connect as above. The [Outlook and Microsoft 365 setup guide](/blog/connect-outlook-microsoft-365-ai-agent-mcp) walks through it.

### iCloud (app-specific password)

iCloud doesn't hand third parties OAuth, so you generate an app-specific password. It takes one extra minute.

1. Go to [account.apple.com](https://account.apple.com), sign in, and open the **Sign-In and Security** section.
2. Under **App-Specific Passwords**, create a new one and label it "MCPEmails."
3. Copy the generated password (it looks like \`xxxx-xxxx-xxxx-xxxx\`).
4. In **Dashboard → Inboxes → Connect Inbox → iCloud**, enter your iCloud address and paste that app password.

iCloud runs over IMAP/SMTP under the hood, so you get the same tool set as everyone else.

### Fastmail (sign-in or app password)

Fastmail gives you two ways in. The quickest: in **Dashboard → Inboxes → Connect Inbox → Fastmail**, click **Sign in with Fastmail** and approve access on Fastmail's page. Or use an app password:

1. In Fastmail, open **Settings → Privacy & Security → Integrations** (or **App Passwords**).
2. Create a new app password. Give it mail (IMAP/SMTP) access and name it "MCPEmails."
3. Copy the password Fastmail generates.
4. In **Dashboard → Inboxes → Connect Inbox → Fastmail**, enter your Fastmail address and paste it.

That's it: Fastmail behaves exactly like the other IMAP providers from the agent's side.

### Generic IMAP (Yahoo, Zoho, Yandex, and the rest)

Anything that speaks IMAP/SMTP works through one connector. The pattern is identical to iCloud and Fastmail: make an app password at your provider, then paste it. Zoho also has **Sign in with Zoho**, which needs no app password.

1. In your provider's security settings, create an **app password** (Yahoo, Zoho, and Yandex all bury this under account security). Use a real app password, not your login password; most providers block plain-password IMAP now anyway.
2. **Dashboard → Inboxes → Connect Inbox**, then your provider's card (Yahoo, Zoho and Yandex have their own) or **IMAP** for any other host.
3. Enter your email address and the app password. MCPEmails autodetects common servers; if yours is unusual, drop in the IMAP and SMTP host/port your provider lists.
4. Save. The inbox connects and is ready.

For provider-specific quirks across iCloud, Fastmail, and the long tail of IMAP hosts, the [iCloud, Fastmail, and IMAP deep-dive](/blog/connect-icloud-fastmail-imap-to-claude) is the troubleshooting reference.

## First call: discover, then act

Whichever provider you picked, the agent's first move is always the same. Have it call \`inbox_list\` to discover what's connected and grab each inbox's \`inbox_id\`; the agent never copy-pastes a UUID. From there it works through a small set of consolidated tools (\`email_read\` with an \`action\` of \`list\`, \`read\`, or \`search\`; \`email_compose\` with \`send\`, \`reply\`, or \`forward\`; and \`email_organize\` for moving, flagging, and archiving), plus \`folder\`, \`draft\`, \`schedule\`, and \`contact_search\`:

\`\`\`json
{
  "tools": [
    "inbox_list",
    "email_read",
    "email_compose",
    "email_organize"
  ]
}
\`\`\`

A good smoke test: ask your agent "summarize my three most recent unread emails." It'll run \`inbox_list\`, then \`email_read\` with \`action: "list"\` and \`unread: true\`, then \`email_read\` with \`action: "read"\` on each. If that works, your connection is live.

One caveat worth setting up front: an agent in a chat reacts to new mail by checking on a schedule, not by getting pinged. That's the right model for most workflows, and it's how the [inbox triage and summarize](/blog/ai-agent-triage-summarize-inbox) patterns work. If your own code needs a push, Pro and Business workspaces can add a webhook under API Keys that posts to your URL when new mail arrives.

## Why this is safe to do quickly

Speed here doesn't come from cutting corners on security. The mail your agent reads is fetched live on every call and not stored: bodies, subjects, and attachments are handed to the agent and dropped immediately. What is kept per inbox is your OAuth token or app password, encrypted at rest with AES-256-GCM and decrypted on our servers only when a request needs it, plus what a feature you use needs, such as a scheduled message or a send waiting for approval. The credential is never sent to your agent. Sending always goes through your own provider, so your domain reputation stays yours. If you want the architecture in detail, read [why "email is never stored" actually matters](/blog/why-email-never-stored-matters).

## Wrap-up

That's the whole thing: one inbox connection, one endpoint, a handful of tools. The Free tier connects one inbox and needs no card; the paid plans add more. See [pricing](/pricing). Ready to try it? [Start free](/signup), connect your inbox, and paste the endpoint into your agent.`,
    es: `Conectas tu correo a un agente de IA en dos pasos: conecta el buzón en el panel de MCPEmails y luego apunta tu agente a una única URL de endpoint. Con un cliente compatible con OAuth como claude.ai, eso es todo. Sin código, sin SDK, y el correo que lee tu agente no se almacena: cada lectura llega a tu proveedor en tiempo real y se descarta en cuanto el agente lo recibe.

Esta es la guía rápida. Elige tu proveedor más abajo, sigue los cuatro o cinco pasos y tendrás a Claude (o Cursor, o un script propio) leyendo y enviando correo real en aproximadamente el tiempo que tardas en leer este párrafo dos veces. Si prefieres la versión más a fondo de "qué es esto y si es seguro", empieza por la [guía completa para dar acceso al correo a tu agente de IA](/blog/how-to-give-your-ai-agent-email-access).

## El paso que comparten todos los proveedores: conecta tu cliente

Antes de tocar un proveedor, decide cómo hablará tu agente de IA con MCPEmails. Hay dos caminos y ambos usan el mismo endpoint y las mismas herramientas.

**Camino A: cliente con OAuth (claude.ai, Claude Desktop, Cursor).** Sin clave de API. Pegas una URL y apruebas un inicio de sesión:

1. En claude.ai, ve a **Personalizar → Conectores**, pulsa **+ Add** y luego **Add custom connector**.
2. Escribe un nombre, pega el endpoint \`https://mcpemails.com/api/mcp\` y pulsa **Continue** y luego **Add**.
3. Inicia sesión en tu cuenta de MCPEmails y elige el acceso: **Solo lectura**, **Estándar** (añade el envío y los borradores) o **Acceso completo** (añade la programación, las carpetas y la eliminación).

Eso es todo en el lado del cliente. Los tokens se limitan exactamente a lo que aprobaste, y puedes revocar la conexión desde el panel con un clic. Si quieres ver los pros y contras al detalle, lee [OAuth frente a claves de API para el acceso al correo con IA](/blog/oauth-vs-api-keys-ai-email-access). Si quieres una guía para un cliente concreto, mira cómo [conectar Claude a tu correo](/blog/connect-claude-to-email) o [conectar ChatGPT a tu correo](/blog/connect-chatgpt-to-email).

**Camino B: cliente con clave de API (Cline, JetBrains, cURL, agentes propios).** Para cualquier cosa sin OAuth integrado:

1. Ve a **Panel → Claves de API** y crea una clave.
2. Elige sus permisos (\`read:email\`, \`send:email\`).
3. Cópiala una vez (solo se muestra una vez) y pásala como cabecera: \`Authorization: Bearer <tu-clave-api>\`, de nuevo contra \`https://mcpemails.com/api/mcp\`.

Si trabajas dentro de un editor, la [configuración de correo para Cursor, Cline y VS Code](/blog/email-for-ai-agents-cursor-cline-vscode) cubre ese camino de principio a fin.

Ahora el buzón. Todos los proveedores de abajo empiezan igual: **Panel → Bandejas de entrada → Conectar bandeja** y eliges tu proveedor.

## Conecta cada proveedor

### Gmail (contraseña de aplicación)

Gmail se conecta de forma predeterminada con una contraseña de aplicación de Google, por IMAP.

1. Activa la verificación en dos pasos en tu cuenta de Google y crea una contraseña de aplicación en **myaccount.google.com/apppasswords**. Son 16 letras minúsculas en cuatro grupos.
2. **Panel → Bandejas de entrada → Conectar bandeja → Gmail.**
3. Introduce tu dirección de Gmail completa, pega la contraseña de aplicación y haz clic en **Conectar bandeja de entrada**.
4. La conexión se prueba con Gmail y el buzón aparece conectado. Listo.

Tu contraseña normal de Google no funciona aquí y nunca se necesita. Por IMAP, las etiquetas de Gmail aparecen como carpetas, y las búsquedas usan los campos estructurados de MCPEmails (remitente, asunto, fecha, no leídos, etc.) en lugar de los operadores de búsqueda de Gmail. Puedes revocar la contraseña de aplicación cuando quieras desde la misma página de Google. Si usas Google Workspace y no aparece la página de contraseñas de aplicación, puede que tu administrador las haya desactivado para el dominio. La [guía de Gmail](/blog/connect-gmail-to-claude) tiene los detalles.

### Outlook / Microsoft 365 (Iniciar sesión con Microsoft)

Outlook se conecta con un inicio de sesión de Microsoft en lugar de una contraseña. Sin contraseña de aplicación y sin ajustes de IMAP.

1. **Panel → Bandejas de entrada → Conectar bandeja → Outlook.**
2. Haz clic en **Conectar con Microsoft** e inicia sesión con tu cuenta de Microsoft en la página de Microsoft.
3. Aprueba los permisos.
4. El buzón aparece conectado. El envío sale por Microsoft Graph, así que es un mensaje normal desde tu propia cuenta.

Las cuentas personales de Outlook.com, Hotmail, Live y MSN se conectan así, sin que intervenga ningún administrador. Las cuentas de trabajo o educativas de Microsoft 365 pueden necesitar que un administrador de TI apruebe antes la aplicación: muchas organizaciones impiden que los empleados aprueben por sí mismos el acceso al buzón. Si te ocurre, el panel te da un enlace para enviar a tu administrador de TI, que aprueba la aplicación una sola vez para toda la organización, y luego te conectas como arriba. La [guía de configuración de Outlook y Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) lo explica paso a paso.

### iCloud (contraseña específica de la app)

iCloud no ofrece OAuth a terceros, así que generas una contraseña específica de la app. Lleva un minuto más.

1. Ve a [account.apple.com](https://account.apple.com), inicia sesión y abre la sección **Inicio de sesión y seguridad**.
2. En **Contraseñas específicas de app**, crea una nueva y ponle la etiqueta "MCPEmails".
3. Copia la contraseña generada (tiene la forma \`xxxx-xxxx-xxxx-xxxx\`).
4. En **Panel → Bandejas de entrada → Conectar bandeja → iCloud**, escribe tu dirección de iCloud y pega esa contraseña de app.

iCloud funciona sobre IMAP/SMTP por debajo, así que dispones del mismo conjunto de herramientas que el resto.

### Fastmail (inicio de sesión o contraseña de app)

Fastmail te da dos caminos. El más rápido: en **Panel → Bandejas de entrada → Conectar bandeja → Fastmail**, haz clic en **Iniciar sesión con Fastmail** y aprueba el acceso en la página de Fastmail. O usa una contraseña de app:

1. En Fastmail, abre **Settings → Privacy & Security → Integrations** (o **App Passwords**).
2. Crea una contraseña de app nueva. Dale acceso a correo (IMAP/SMTP) y ponle el nombre "MCPEmails".
3. Copia la contraseña que genera Fastmail.
4. En **Panel → Bandejas de entrada → Conectar bandeja → Fastmail**, escribe tu dirección de Fastmail y pégala.

Eso es todo: desde el lado del agente, Fastmail se comporta exactamente igual que los demás proveedores IMAP.

### IMAP genérico (Yahoo, Zoho, Yandex y los demás)

Cualquier servicio que hable IMAP/SMTP funciona con un solo conector. El patrón es idéntico al de iCloud y Fastmail: crea una contraseña de app en tu proveedor y luego pégala. Zoho también tiene **Iniciar sesión con Zoho**, que no necesita contraseña de app.

1. En los ajustes de seguridad de tu proveedor, crea una **contraseña de app** (Yahoo, Zoho y Yandex la esconden en la seguridad de la cuenta). Usa una contraseña de app real, no la de tu inicio de sesión: la mayoría de proveedores ya bloquean el IMAP con contraseña normal.
2. **Panel → Bandejas de entrada → Conectar bandeja** y luego la tarjeta de tu proveedor (Yahoo, Zoho y Yandex tienen la suya) o **IMAP** para cualquier otro servidor.
3. Escribe tu dirección de correo y la contraseña de app. MCPEmails detecta los servidores habituales; si el tuyo es poco común, indica el host y el puerto de IMAP y SMTP que muestre tu proveedor.
4. Guarda. El buzón se conecta y queda listo.

Para las particularidades de iCloud, Fastmail y la larga lista de servidores IMAP, el [análisis a fondo de iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude) es la referencia para resolver problemas.

## Primera llamada: descubre y luego actúa

Sea cual sea el proveedor que elijas, el primer movimiento del agente siempre es el mismo. Haz que llame a \`inbox_list\` para descubrir qué hay conectado y obtener el \`inbox_id\` de cada buzón: el agente nunca copia y pega un UUID. A partir de ahí trabaja con un pequeño conjunto de herramientas consolidadas: \`email_read\` (con un \`action\` de \`list\`, \`read\` o \`search\`), \`email_compose\` (\`send\`, \`reply\` o \`forward\`) y \`email_organize\` para mover, marcar y archivar, además de \`folder\`, \`draft\`, \`schedule\` y \`contact_search\`:

\`\`\`json
{
  "tools": [
    "inbox_list",
    "email_read",
    "email_compose",
    "email_organize"
  ]
}
\`\`\`

Una buena prueba rápida: pídele al agente "resume mis tres correos sin leer más recientes". Ejecutará \`inbox_list\`, luego \`email_read\` con \`action: "list"\` y \`unread: true\` y después \`email_read\` con \`action: "read"\` en cada uno. Si eso funciona, tu conexión está activa.

Una advertencia que conviene dejar clara desde el principio: un agente dentro de un chat reacciona al correo nuevo comprobándolo según una programación, no recibiendo un aviso. Es el modelo adecuado para la mayoría de flujos, y así funcionan los patrones de [clasificación y resumen del buzón](/blog/ai-agent-triage-summarize-inbox). Si tu propio código necesita un aviso, los espacios de trabajo Pro y Business pueden añadir un webhook en Claves de API que hace un POST a tu URL cuando llega correo nuevo.

## Por qué es seguro hacerlo rápido

La rapidez aquí no viene de recortar en seguridad. El correo que lee tu agente se obtiene en tiempo real en cada llamada y no se almacena: los cuerpos, asuntos y adjuntos se entregan al agente y se descartan de inmediato. Lo que se conserva por buzón es tu token de OAuth o contraseña de app, cifrado en reposo con AES-256-GCM y descifrado en nuestros servidores solo cuando una solicitud lo necesita, además de lo que necesita una función que uses, como un mensaje programado o un envío a la espera de aprobación. La credencial nunca se envía a tu agente. El envío siempre pasa por tu propio proveedor, así que la reputación de tu dominio sigue siendo tuya. Si quieres la arquitectura al detalle, lee [por qué importa de verdad que "el correo nunca se almacene"](/blog/why-email-never-stored-matters).

## Para terminar

Eso es todo: una conexión de buzón, un endpoint, un puñado de herramientas. El plan Gratis conecta un buzón, no cuesta nada ni pide tarjeta; los planes de pago añaden más. Consulta los [precios](/pricing). ¿Listo para probarlo? [Empieza gratis](/signup), conecta tu buzón y pega el endpoint en tu agente.`,
  },
};

export default post;
