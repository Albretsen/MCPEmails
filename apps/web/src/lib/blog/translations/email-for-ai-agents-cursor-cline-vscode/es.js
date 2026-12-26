const translation = {
  title: 'Correo para agentes de IA en Cursor, Cline y VS Code',
  description: 'Da acceso al correo a tu agente de programación en Cursor, Cline y VS Code. Cursor y VS Code usan OAuth; Cline y los scripts usan una API key con permisos.',
  coverAlt: 'Configurar el acceso al correo para agentes de programación con IA en Cursor, Cline y VS Code mediante MCP',
  content: `Aquí va la versión corta. Para darle a un agente de programación de tu editor acceso a una bandeja de entrada real, apúntalo a un único endpoint MCP: \`https://mcpemails.com/api/mcp\`. Cursor y VS Code hablan OAuth, así que pegas esa URL e inicias sesión. Cline, JetBrains y cualquier script propio no hacen el baile de OAuth, así que se autentican con una clave de API con permisos limitados, enviada en una cabecera \`Authorization: Bearer\`. El mismo endpoint, las mismas herramientas, dos formas de entrar.

Esta guía cubre ambas vías, muestra cómo generar una clave de API limitada exactamente a \`read:email\` y \`send:email\`, y termina con un flujo de trabajo que uso de verdad: el agente clasifica mi bandeja de entrada y envía respuestas sin que yo salga del editor. Si prefieres ver primero el panorama general, la guía base sobre [cómo dar a tu agente de IA acceso al correo](/blog/how-to-give-your-ai-agent-email-access) es el punto de partida.

## Antes de conectar cualquier cliente: conecta una bandeja de entrada

El servidor MCP no es dueño de tu correo. Hace de intermediario con una conexión en vivo al proveedor que ya uses, recupera los mensajes en el momento de la llamada y los descarta. El correo que lee tu agente no se almacena. Así que el primer paso ocurre en el panel, no en tu editor.

Ve a **Panel → Bandejas de entrada → Conectar bandeja** y elige un proveedor:

- **Gmail** → una contraseña de aplicación de Google sobre IMAP. Activa la verificación en dos pasos, crea una en myaccount.google.com/apppasswords y pega las 16 letras con tu dirección de Gmail completa. Un administrador de Google Workspace puede desactivar las contraseñas de aplicación para el dominio.
- **Outlook / Microsoft 365** → OAuth con Iniciar sesión con Microsoft, sin contraseña de aplicación. Las cuentas personales de Outlook.com, Hotmail, Live y MSN se conectan directamente. Una cuenta de trabajo o educativa de Microsoft 365 puede necesitar antes que un administrador de TI apruebe la aplicación una sola vez para toda la organización; el panel te da un enlace para enviárselo.
- **iCloud, Fastmail, Yahoo, Zoho o cualquier host IMAP genérico** → una contraseña específica de aplicación. Genérala en los ajustes del proveedor (en iCloud es account.apple.com) y pégala.

Fastmail y Zoho tienen además su propio inicio de sesión (**Iniciar sesión con Fastmail**, **Iniciar sesión con Zoho**), así que ahí puedes saltarte la contraseña de aplicación. Si usas iCloud o Fastmail, el [tutorial de configuración de iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude) tiene los detalles de cada proveedor. Para Outlook, consulta [cómo conectar Outlook y Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp).

Una vez conectada una bandeja de entrada, tu agente llega a ella a través de las herramientas. Nunca pegas un UUID ni una contraseña en la configuración de tu editor.

## Cursor: pega la URL, inicia sesión y listo

Cursor admite OAuth 2.0 para servidores MCP, que es la vía indolora. No hay clave de API ni secreto que gestionar en un archivo de configuración.

1. Abre los ajustes de Cursor y busca la sección de servidores MCP.
2. Añade un nuevo servidor con la URL \`https://mcpemails.com/api/mcp\`.
3. Cursor abre una ventana del navegador. Inicia sesión en tu cuenta de MCPEmails y elige cuánto acceso le das al agente: **Solo lectura**, **Estándar** (añade el envío y los borradores) o **Acceso completo** (añade la programación, las carpetas y la eliminación).
4. La conexión se pone en verde y las herramientas de correo aparecen en la lista de herramientas de Cursor.

Por debajo, eso es OAuth 2.0 con código de autorización y PKCE, y el token que guarda Cursor está limitado exactamente a lo que aprobaste. Si solo concediste \`read:email\`, el agente literalmente no puede enviar. Cuando termines, revoca la conexión desde **Panel → Claves de API** (las concesiones de OAuth también están ahí) con un clic, y el acceso de Cursor se corta al instante.

VS Code sigue el mismo flujo: ejecuta **MCP: Add Server** desde la paleta de comandos, elige **HTTP**, pega la URL y aprueba el inicio de sesión. Lo mismo hacen Claude Desktop y claude.ai si también los usas.

## Cline, JetBrains y scripts propios: usa una clave de API

Cline, JetBrains y cualquier cosa que programes tú no implementan el flujo de autorización OAuth. Para esos casos creas una clave de API y la envías como token bearer. También es la opción adecuada para trabajos de CI y automatizaciones lanzadas por cron, donde no hay una persona para hacer clic en una pantalla de aprobación.

### Paso 1: crea una clave de API con permisos limitados

En **Panel → Claves de API**, haz clic en **Crear clave**. Ponle un nombre que reconozcas después (\`cline-laptop\`, \`triage-cron\`) y luego elige sus permisos:

- \`read:email\` para listar, buscar y leer.
- \`send:email\` para enviar y responder.

Concede solo lo que el cliente necesite. Un asistente de clasificación de solo lectura no tiene por qué tener \`send:email\`. La clave se muestra una sola vez: cópiala en el momento en que aparezca, porque no podrás volver a verla. Si la pierdes, la rotas; no la recuperas.

### Paso 2: pon la clave en la configuración de tu cliente

Para Cline, añade el servidor en la pestaña **Remote Servers** (pega la URL, pon Transport Type en **Streamable HTTP** y añade una cabecera \`Authorization\` con el valor \`Bearer\`, un espacio y tu clave), o abre **Configure MCP Servers** y añade esto a \`cline_mcp_settings.json\`. Ejecuta el paquete npm \`mcpemails\`, que pasa cada llamada al endpoint con tu clave:

\`\`\`json
{
  "mcpServers": {
    "mcpemails": {
      "command": "npx",
      "args": ["-y", "mcpemails"],
      "env": {
        "MCPEMAILS_API_KEY": "YOUR_API_KEY"
      }
    }
  }
}
\`\`\`

Una llamada cURL en bruto para confirmar que la clave funciona antes de tocar ningún editor:

\`\`\`bash
curl -s https://mcpemails.com/api/mcp \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
\`\`\`

Si te devuelve una lista de herramientas, estás conectado. Un error \`-32001\` significa que la clave es incorrecta, y un \`-32004\` (HTTP 403) que le falta un permiso que la herramienta necesita; ninguno se puede reintentar, así que arregla la clave en vez de meterte en un bucle. No subas la clave al repositorio. Léela desde una variable de entorno y mantenla fuera de git. Si estás sopesando qué modelo de autenticación usar en cada sitio, [OAuth frente a claves de API para el acceso al correo con IA](/blog/oauth-vs-api-keys-ai-email-access) expone las ventajas y desventajas.

## Las herramientas que recibe tu agente

Ambas vías exponen la misma superficie. Un puñado de herramientas consolidadas, basadas en acciones, cubren el trabajo:

- \`inbox_list\`: llama siempre a esta primero para descubrir las bandejas de entrada conectadas y sus IDs.
- \`email_read\` (acción \`list\`): paginada, primero las más recientes.
- \`email_read\` (acción \`read\`): texto plano analizado, HTML saneado opcional, adjuntos.
- \`email_read\` (acción \`search\`): búsqueda por remitente, asunto, fecha, estado de no leído y otros campos estructurados, traducida a la búsqueda propia de cada proveedor.
- \`email_compose\` (acción \`send\`): redacta con CC/BCC, HTML y adjuntos de hasta 15 MB.
- \`email_compose\` (acción \`reply\`): ajusta por ti las cabeceras In-Reply-To y References para que el hilo se mantenga intacto.

Hay algunas más para marcas y movimientos (\`email_organize\`), carpetas, envío programado y contactos, pero esas pocas hacen el grueso del trabajo real.

## Un flujo de trabajo de desarrollo que merece la pena

Aquí es donde sale rentable. Mantengo una clave de lectura y envío conectada a mi editor y me apoyo en el agente durante las partes del día que de otro modo perdería con la bandeja de entrada.

Clasificación matutina, escrita directamente en el panel de chat:

> Llama a inbox_list y luego lista los no leídos de mi bandeja de entrada de trabajo de las últimas 12 horas. Agrúpalos: necesita respuesta, para tu información y ruido. En el grupo de para tu información dame una línea por cada uno.

El agente ejecuta \`inbox_list\`, luego \`email_read\` con la acción \`list\` y \`unread\` activado, lee los que importan y devuelve un resumen ordenado. Cuando veo uno que quiero responder, le digo:

> Responde al mensaje del contratista de diseño confirmando que el jueves a las 14:00 va bien, que sea breve.

Llama a \`email_compose\` con la acción \`reply\`, el hilo se gestiona solo y la respuesta sale a través de mi propio Gmail, así que llega desde mi dirección y con la reputación de mi dominio. Para un tratamiento más a fondo de los prompts de clasificación, mira [cómo hacer que un agente de IA clasifique y resuma tu bandeja de entrada](/blog/ai-agent-triage-summarize-inbox).

Una limitación: las herramientas MCP nunca te llaman a ti. Si quieres que el agente reaccione a los mensajes entrantes, haces sondeo (polling) llamando a \`email_read\` con la acción \`list\` y \`unread: true\` de forma periódica, o dejas que un webhook de correo nuevo despierte tu código (los espacios de trabajo Pro y Business añaden uno en Claves de API dentro del panel, y hace un POST con los IDs de los mensajes a tu URL). En cualquier caso, eso condiciona cómo construyes cualquier cosa reactiva, como un [autorrespondedor sobre MCP](/blog/build-email-auto-responder-mcp-agent).

## Límites de tasa para el acceso por scripts

Si manejas el servidor desde un trabajo de cron o un bucle de agente apretado, ten en cuenta los límites. Cada plan tiene un tope por minuto para todo el espacio de trabajo, y cada API key recibe ventanas por minuto, por hora y por día dimensionadas según ese plan, así que una sola clave puede usar todo el tope por minuto del plan y varias claves lo comparten. Las respuestas correctas de \`tools/call\` llevan \`RateLimit-Limit\`, \`RateLimit-Remaining\` y \`RateLimit-Reset\`, y un 429 lleva \`Retry-After\`. Consulta la [página de precios](/pricing) para el tope de cada plan.

Cuando alcanzas un límite de tasa, el servidor devuelve un error que se puede reintentar (código \`-32003\`) con \`data.retry_after\` en segundos. Respétalo: espera ese tiempo y vuelve a intentarlo. Pero no todo es reintentable: si un espacio de trabajo alcanza un límite de uso del plan, la llamada devuelve un resultado de herramienta normal con \`isError: true\` y un bloque \`_meta["com.mcpemails/usage_limit"]\`, sin \`retry_after\`, y ningún reintento lo resuelve antes de \`reset_at\`. Y nunca reintentes a ciegas un envío de \`email_compose\` ante un fallo genérico; dispararás duplicados. Comprueba primero si salió, con la acción \`send_status\` de \`email_read\`.

## Para terminar

Cursor y VS Code te conectan con una URL y un inicio de sesión. Cline, JetBrains y los scripts necesitan una clave con permisos. Ambos llegan al mismo endpoint y a las mismas herramientas, y ambos mantienen tus credenciales fuera de tu repositorio y fuera del contexto del modelo. ¿Usas ChatGPT o Codex fuera del editor? La [guía para configurar el correo en ChatGPT](/blog/connect-chatgpt-to-email) cubre ambos.

[Empieza gratis](/signup) y conecta tu primera bandeja de entrada, o lee la [documentación](/docs) para la referencia completa de herramientas.`,
};

export default translation;
