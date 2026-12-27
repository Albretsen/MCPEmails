const translation = {
  title: '¿Puede Grok leer tu correo? Gmail, Outlook y más',
  description:
    'Sí. Los conectores de Gmail y Outlook de Grok leen y envían correo. Yahoo, iCloud, IMAP y varias bandejas a la vez se conectan como conector MCP personalizado.',
  coverAlt:
    'Grok leyendo y enviando correo desde buzones de Gmail, Outlook, iCloud, Yahoo e IMAP',
  content: `**Sí, Grok puede leer tu correo.** Grok tiene conectores integrados para Gmail y para Outlook, que se configuran en grok.com/connectors, y ambos leen mensajes completos, adjuntos incluidos. Los dos pueden redactar, y los dos pueden enviar, responder y reenviar; xAI dice que la conexión de Gmail empieza en solo lectura hasta que se activan los permisos de escritura. Para Yahoo, iCloud, un buzón de empresa en un servidor IMAP o varios proveedores en un mismo chat, añade un servidor MCP como MCPEmails como conector personalizado. xAI dice que los conectores están disponibles para todos los usuarios de Grok.

Esta página te ayuda a saber en qué caso estás. Los datos sobre Grok se consultaron en la propia documentación de xAI el 7 de diciembre de 2026, y cada sección enlaza la página en la que se apoya.

**Ir a:** [Gmail](#gmail-el-conector-propio-de-grok) · [Outlook](#outlook-el-conector-propio-de-grok) · [Lo que no cubren](#lo-que-no-cubren-los-conectores-integrados) · [MCPEmails](#cómo-mcpemails-cubre-ese-hueco) · [Envío](#puede-grok-enviar-correos) · [Preguntas frecuentes](#preguntas-frecuentes)

## Gmail: el conector propio de Grok

El [conector de Gmail y Google Calendar](https://docs.grok.com/grok/connectors/gmail-google-calendar) de xAI inicia sesión con tu cuenta de Google. Según xAI:

- **Leer y buscar.** Grok lee mensajes completos, con el cuerpo, los encabezados y los adjuntos, y busca con los propios operadores de Gmail, como \`from:\` y \`has:attachment\`.
- **Borradores** que revisas antes de enviar.
- **Enviar, responder y reenviar**, una vez que se activan los permisos de escritura.

Dónde se queda corto: xAI dice que la conexión base es de solo lectura, y que escribir y enviar los van activando poco a poco los administradores de tu organización. Su página no explica cómo funciona eso en una cuenta personal de Google, ni menciona conectar una segunda.

## Outlook: el conector propio de Grok

El [conector de Outlook Mail y Calendar](https://docs.grok.com/grok/connectors/outlook) busca en tu buzón, lee mensajes completos con sus adjuntos, escribe borradores con Para, Cc y Cco, y puede enviar, responder a todos y reenviar. También puede adjuntar a un borrador un archivo que Grok haya creado.

La página de xAI describe el inicio de sesión con una cuenta de trabajo o educativa de Microsoft, y dice que algunas organizaciones necesitan que un administrador de Azure AD apruebe antes la app. No dice si funciona una dirección personal de Outlook.com o Hotmail.

## Lo que no cubren los conectores integrados

- **Yahoo Mail y AOL.**
- **iCloud Mail.**
- **Buzones de empresa en un servidor IMAP**: Fastmail, Zoho Mail, IONOS, STRATO, un hosting con cPanel o tu propio servidor.
- **Outlook.com y Hotmail personales**, hasta donde xAI lo documenta.
- **Varios proveedores en una misma respuesta**, para que una sola pregunta busque a la vez en un Gmail, en una cuenta de Yahoo y en info@.

## Cómo MCPEmails cubre ese hueco

MCPEmails es un servidor MCP alojado para correo. Conectas cada buzón una vez, y Grok llega a todos a través de un solo conector personalizado: Gmail con una contraseña de aplicación de Google, [Outlook.com y Microsoft 365](/connect/outlook) con Iniciar sesión con Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (o iniciando sesión con Fastmail), Zoho (o iniciando sesión con Zoho) y Yandex con una contraseña de aplicación, y cualquier buzón que use [IMAP y SMTP](/connect/imap).

### Añádelo a Grok

1. [Crea una cuenta gratuita de MCPEmails](/signup) y conecta un buzón en **Bandejas de entrada** y luego **Conectar bandeja de entrada**.
2. En un navegador, ve a \`grok.com/connectors\`, haz clic en **New Connector**, luego en **Custom**, e introduce \`https://mcpemails.com/api/mcp\` como URL del servidor MCP.
3. Inicia sesión en MCPEmails cuando Grok te lo pida y elige cuánto acceso tiene Grok: **Solo lectura**, **Estándar** (añade borradores y envío) o **Acceso completo** (añade programación, carpetas y eliminación). Grok se registra solo mediante OAuth, así que no hay ninguna clave de API que pegar.

En Grok Business y Enterprise, un administrador del equipo añade primero el servidor en la consola de xAI; después cada miembro inicia sesión con su propia cuenta de MCPEmails. La [página de configuración de Grok](/docs/grok) tiene los pasos de administración.

Lo que obtienes además de los conectores integrados:

- **Varios buzones en un mismo chat.** Grok llama a \`inbox_list\`, ve cada dirección conectada e indica el buzón en cada llamada.
- **Programar y organizar.** Grok puede programar un envío para más tarde, y mover, marcar con bandera, archivar o eliminar correo cuando le das Acceso completo.
- **Leer adjuntos**, como un archivo PDF, Word o Excel, sin que MCPEmails los guarde.
- **Los mismos buzones en otros sitios.** La misma conexión funciona en [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), Cursor y otros clientes MCP.

El correo se obtiene en directo de tu proveedor en cada solicitud y no se almacena. Lo que se guarda: la credencial cifrada de cada buzón, y lo que necesita una función que uses, como un mensaje programado, un envío retenido para revisión, un recordatorio o el registro de ejecuciones de las automatizaciones.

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
xAI dice que los conectores están disponibles para todos los usuarios de Grok. En Grok Business y Enterprise, un administrador del equipo aprovisiona un conector antes de que los miembros puedan usarlo.

**¿Puedo añadir un conector MCP personalizado en la app de Grok del móvil?**
xAI documenta los pasos solo en grok.com/connectors, así que añade el conector desde un navegador.

**¿Grok necesita una clave de API para MCPEmails?**
No. Grok ejecuta el inicio de sesión OAuth al añadir el conector, así que no se pega nada secreto en Grok.

**¿Pueden ChatGPT o Claude leer también mi correo?**
Sí. Consulta [¿Puede ChatGPT leer mi correo?](/blog/can-chatgpt-read-my-email) y [¿Puede Claude leer mi correo?](/blog/can-claude-read-my-email)

## Siguiente paso

Si todo tu correo está en Gmail o en una cuenta de trabajo de Outlook, prueba primero el conector propio de Grok. Para todo lo demás, [empieza gratis](/signup), conecta un buzón, añade \`https://mcpemails.com/api/mcp\` como conector personalizado en Grok y pregúntale qué necesita respuesta hoy.`,
};

export default translation;
