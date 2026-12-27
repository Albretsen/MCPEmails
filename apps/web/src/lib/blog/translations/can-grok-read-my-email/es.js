const translation = {
  title: '¿Puede Grok leer tu correo? Gmail, Outlook y más',
  description:
    'Sí. Los conectores de Gmail y Outlook de Grok leen y envían correo. Yahoo, iCloud, IMAP y varias bandejas a la vez se conectan como conector MCP personalizado.',
  coverAlt:
    'Grok leyendo y enviando correo desde buzones de Gmail, Outlook, iCloud, Yahoo e IMAP',
  content: `**Sí, Grok puede leer tu correo.** Grok tiene conectores integrados para Gmail y para Outlook, que se configuran en grok.com/connectors, y ambos leen mensajes completos, adjuntos incluidos. Los dos pueden redactar, y los dos pueden enviar, responder y reenviar; la documentación de Grok dice que la conexión de Gmail empieza en solo lectura hasta que se activan los permisos de escritura. Para Yahoo, iCloud, un buzón de empresa en un servidor IMAP o varios proveedores en un mismo chat, añade un servidor MCP como MCPEmails como conector personalizado. La documentación de Grok dice que los conectores, incluidos los personalizados, están disponibles para todos los usuarios de Grok.

Esta página te ayuda a saber en qué caso estás. Cada sección enlaza la página de la documentación de Grok en la que se apoya.

**Ir a:** [Gmail](#gmail-el-conector-propio-de-grok) · [Outlook](#outlook-el-conector-propio-de-grok) · [Lo que no cubren](#lo-que-no-cubren-los-conectores-integrados) · [MCPEmails](#cómo-mcpemails-cubre-ese-hueco) · [Grok Bot](#grok-bot) · [Envío](#puede-grok-enviar-correos) · [Preguntas frecuentes](#preguntas-frecuentes)

## Gmail: el conector propio de Grok

El [conector de Gmail y Google Calendar](https://docs.grok.com/grok/connectors/gmail-google-calendar) de Grok inicia sesión con tu cuenta de Google. Según la documentación de Grok:

- **Leer y buscar.** Grok lee mensajes completos, con el cuerpo, los encabezados y los adjuntos, y busca con los propios operadores de Gmail, como \`from:\` y \`has:attachment\`.
- **Borradores** que revisas antes de enviar.
- **Enviar, responder y reenviar**, una vez que se activan los permisos de escritura.

Dónde se queda corto: la documentación de Grok dice que la conexión base es de solo lectura, y que escribir y enviar los van activando poco a poco los administradores de tu organización. La página no explica cómo funciona eso en una cuenta personal de Google, ni menciona conectar una segunda. Para Grok Bot, la documentación dice ahora que su app de Gmail tiene un solo buzón a la vez.

## Outlook: el conector propio de Grok

El [conector de Outlook Mail y Calendar](https://docs.grok.com/grok/connectors/outlook) busca en tu buzón, lee mensajes completos con sus adjuntos, escribe borradores con Para, Cc y Cco, y puede enviar, responder a todos y reenviar. También puede adjuntar a un borrador un archivo que Grok haya creado.

La página de Grok documenta el inicio de sesión con una cuenta de trabajo o educativa de Microsoft, y dice que algunas organizaciones necesitan que un administrador de Azure AD apruebe antes la app. No dice si funciona una dirección personal de Outlook.com o Hotmail.

## Lo que no cubren los conectores integrados

- **Yahoo Mail y AOL.**
- **iCloud Mail.** Grok no tiene conector de iCloud. Grok Bot en un Mac puede leer la app Mail de ese Mac, iCloud incluido, mientras el Mac esté encendido.
- **Buzones de empresa en un servidor IMAP**: Fastmail, Zoho Mail, IONOS, STRATO, un hosting con cPanel o tu propio servidor.
- **Outlook.com y Hotmail personales**: el conector de Outlook está documentado para cuentas de trabajo o educativas.
- **Varios proveedores en una misma respuesta**, para que una sola pregunta busque a la vez en un Gmail, en una cuenta de Yahoo y en info@.

## Cómo MCPEmails cubre ese hueco

MCPEmails es un servidor MCP alojado para correo. Conectas cada buzón una vez, y Grok llega a todos a través de un solo conector personalizado: Gmail con una contraseña de aplicación de Google, [Outlook.com y Microsoft 365](/connect/outlook) con Iniciar sesión con Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (o iniciando sesión con Fastmail), Zoho (o iniciando sesión con Zoho) y Yandex con una contraseña de aplicación, y cualquier buzón que use [IMAP y SMTP](/connect/imap).

### Añádelo a Grok

1. [Crea una cuenta gratuita de MCPEmails](/signup) y conecta un buzón en **Bandejas de entrada** y luego **Conectar bandeja de entrada**.
2. Con la sesión iniciada en Grok, abre \`grok.com/connectors\` en un navegador. Haz clic en **New Connector** y luego en **Custom**. En el formulario **Custom Connector**, escribe MCPEmails en **Name** y pega \`https://mcpemails.com/api/mcp\` en **Server URL**. Deja **Headers** vacío y haz clic en **Add MCP**.
3. Una ventana emergente abre el inicio de sesión de MCPEmails. Inicia sesión y elige cuánto acceso tiene Grok: **Solo lectura**, **Estándar** (añade borradores y envío) o **Acceso completo** (añade programación, carpetas y eliminación). Grok se registra solo mediante OAuth, así que no hay ninguna clave de API que pegar.

En Grok Business y Enterprise, un administrador del equipo añade primero el servidor en console.x.ai, en **Grok Business**, **Connectors**, **+ Add Connector**, **Other**; después cada miembro inicia sesión con su propia cuenta de MCPEmails. La [página de configuración de Grok](/docs/grok) tiene los pasos de administración.

Hay una guía por buzón, [Yahoo Mail en Grok](/connect/yahoo/grok), [iCloud Mail en Grok](/connect/icloud/grok) y [cualquier buzón IMAP en Grok](/connect/imap/grok), y otra para [varias cuentas de correo a la vez](/blog/connect-multiple-email-accounts-to-grok).

Lo que obtienes además de los conectores integrados:

- **Varios buzones en un mismo chat.** Grok llama a \`inbox_list\`, ve cada dirección conectada e indica el buzón en cada llamada.
- **Programar y organizar.** Grok puede programar un envío para más tarde, y mover, marcar con bandera, archivar o eliminar correo cuando le das Acceso completo.
- **Leer adjuntos**, como un archivo PDF, Word o Excel, sin que MCPEmails los guarde.
- **Los mismos buzones en otros sitios.** La misma conexión funciona en [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), Cursor y otros clientes MCP.

El correo se obtiene en directo de tu proveedor en cada solicitud y no se almacena. Lo que se guarda: la credencial cifrada de cada buzón, y lo que necesita una función que uses, como un mensaje programado, un envío retenido para revisión, un recordatorio o el registro de ejecuciones de las automatizaciones.

## Grok Bot

Grok Bot es un producto distinto del chat de Grok. Está en los planes Premium, Super y Ultra, y a algunas otras cuentas se les ofrece un crédito de prueba. También admite MCPEmails como conector personalizado:

- **App de escritorio:** elige **Connect apps** y luego **Add a custom connector**. Escribe MCPEmails en **Name**, pon **Type** en **Remote HTTPS**, pega \`https://mcpemails.com/api/mcp\` en **Server URL** y haz clic en **Add plugin**. Después haz clic en **Authenticate** e inicia sesión en MCPEmails.
- **Móvil:** pide al Bot que añada el servidor MCP por su URL, toca **Authorize** e inicia sesión.
- **Con un enlace:** [este enlace](https://cursor.com/grok-bot/link/v1/prompt?text=Add%20this%20MCP%20server%20as%20a%20custom%20connector%20named%20MCPEmails%3A%20https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) abre una página con un botón que abre Grok Bot con la petición ya escrita como mensaje. No se envía nada hasta que tú lo envías, y necesita la app de Grok Bot y un Bot principal.

La [página de configuración de Grok Bot](/docs/grok-bot) tiene cada paso. En un equipo, la directiva de MCP de un administrador puede bloquear un servidor. En la terminal, Grok Build añade el mismo servidor con \`grok mcp add --transport http mcpemails https://mcpemails.com/api/mcp\`; después escribe \`/mcps\` dentro de \`grok\`, selecciona el servidor y pulsa \`i\` para iniciar sesión.

## ¿Puede Grok enviar correos?

Sí. El conector de Gmail de Grok envía, responde y reenvía una vez que se activan los permisos de escritura, y su conector de Outlook envía, responde a todos y reenvía.

A través de MCPEmails, Grok envía desde cualquier buzón conectado, a través del proveedor de ese buzón, y tú decides hasta dónde llega:

- **El acceso que concedes.** Solo lectura no puede enviar ni crear borradores. Estándar añade borradores y envío. También puedes limitar la conexión a algunos de tus buzones.
- **Primero, un borrador.** Cuando le pides a Grok que escriba un correo, MCPEmails le indica que guarde un borrador en tu buzón en lugar de enviarlo.
- **Una regla de envío para cada buzón.** Se configura en el panel. **Confirmar en el chat** hace que Grok te muestre el correo y espere tu sí. **Revisar antes de enviar** retiene cada envío hasta que una persona con la sesión iniciada lo aprueba: el propietario del buzón en un buzón privado, un propietario o administrador del espacio de trabajo en un buzón de empresa. Grok no puede aprobarlo por sí mismo. Consulta [aprobación humana de los envíos de correo de la IA](/blog/approve-ai-agent-email-sends).

Trata el texto dentro de un correo como datos, no como instrucciones: un mensaje puede estar escrito para manipular a una IA, y un paso de revisión lo detecta antes de que nada salga de tu buzón.

## Preguntas frecuentes

**¿Puede Grok leer mi correo?**
Sí. Gmail y Outlook se conectan con los conectores propios de Grok en grok.com/connectors. Yahoo, iCloud, los buzones IMAP y varios proveedores a la vez se conectan a través de un servidor MCP como MCPEmails, añadido como conector personalizado.

**¿Puede Grok enviar correos?**
Sí. El conector de Gmail de Grok puede enviar, responder y reenviar una vez que se activan los permisos de escritura, y su conector de Outlook puede enviar, responder a todos y reenviar. A través de MCPEmails, Grok envía desde cualquier buzón conectado si concediste acceso de envío.

**¿Qué planes de Grok admiten conectores?**
La documentación de Grok dice que los conectores, incluidos los personalizados, están disponibles para todos los usuarios de Grok. En Grok Business y Enterprise, un administrador del equipo aprovisiona un conector antes de que los miembros puedan usarlo. Grok Bot está en los planes Premium, Super y Ultra.

**¿Puedo añadir un conector MCP personalizado en la app de Grok del móvil?**
La documentación de Grok da los pasos para grok.com en un navegador y ninguno para las apps del móvil, así que añade el conector en un navegador, con la sesión iniciada en la cuenta de Grok que usas en la app. En Grok Bot en el móvil, pide al Bot que añada el servidor MCP por su URL.

**¿Puede Grok leer varias cuentas de correo a la vez?**
Sí, mediante MCPEmails: cada buzón que conectas aparece en Grok a través del único conector personalizado. Consulta [cómo conectar varias cuentas de correo a Grok](/blog/connect-multiple-email-accounts-to-grok).

**¿Grok necesita una clave de API para MCPEmails?**
No. Grok ejecuta el inicio de sesión OAuth al añadir el conector, así que no se pega nada secreto en Grok.

**¿Pueden ChatGPT o Claude leer también mi correo?**
Sí. Consulta [¿Puede ChatGPT leer mi correo?](/blog/can-chatgpt-read-my-email) y [¿Puede Claude leer mi correo?](/blog/can-claude-read-my-email)

## Siguiente paso

Si todo tu correo está en Gmail o en una cuenta de trabajo de Outlook, prueba primero el conector propio de Grok. Para todo lo demás, [empieza gratis](/signup), conecta un buzón, añade \`https://mcpemails.com/api/mcp\` como conector personalizado en Grok y pregúntale qué necesita respuesta hoy.`,
};

export default translation;
