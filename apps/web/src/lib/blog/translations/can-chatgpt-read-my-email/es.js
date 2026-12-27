const translation = {
  title: '¿Puede ChatGPT leer y enviar tu correo? Sí',
  description:
    'Sí. ChatGPT lee Gmail, Outlook e iCloud Mail con sus propias apps y envía desde Gmail y Outlook en planes de pago. Yahoo e IMAP necesitan un servidor MCP.',
  coverAlt:
    'ChatGPT leyendo y enviando correo desde buzones de Gmail, Outlook, iCloud, Yahoo e IMAP',
  content: `**Sí, ChatGPT puede leer tu correo y, en un plan de pago, también enviarlo.** ChatGPT tiene apps propias para Gmail, Outlook e iCloud Mail, que conectas desde el directorio de plugins. Desde junio de 2026, ChatGPT puede redactar y enviar correo desde el chat a través de Gmail o Outlook, en la web, para Plus, Pro, Business y Enterprise. Yahoo, un buzón de empresa en un servidor IMAP, una dirección personal de Outlook.com o varios proveedores en un mismo chat necesitan un servidor MCP como MCPEmails, instalado como el plugin Any Mailbox o añadido como servidor MCP personalizado.

Esta página te ayuda a saber en qué caso estás. Todos los datos sobre los productos de OpenAI se consultaron en las propias páginas de ayuda de OpenAI el 7 de diciembre de 2026, y cada sección enlaza la página en la que se apoya.

**Ir a:** [Gmail y Outlook](#gmail-y-outlook-las-apps-propias-de-chatgpt) · [iCloud Mail](#icloud-mail) · [Lo que no cubren](#lo-que-no-cubren-las-apps-integradas) · [Apps, plugins y MCP](#apps-plugins-y-el-apps-sdk-qué-significan-los-nombres) · [MCPEmails](#cómo-mcpemails-cubre-ese-hueco) · [Envío](#puede-chatgpt-enviar-correos) · [Preguntas frecuentes](#preguntas-frecuentes)

## Gmail y Outlook: las apps propias de ChatGPT

ChatGPT se conecta a Gmail y a Outlook mediante apps que OpenAI incluye en su directorio de plugins. Instalas el plugin, inicias sesión con tu cuenta de Google o de Microsoft, y ChatGPT puede buscar y leer tu correo cuando una pregunta lo necesita.

- **Leer y buscar.** Las dos apps encuentran y leen mensajes. El [artículo de OpenAI sobre Outlook](https://help.openai.com/en/articles/12512241-outlook-email-and-calendar-apps-in-chatgpt) dice que los resultados de búsqueda incluyen los metadatos del mensaje y su cuerpo en texto plano.
- **Redactar y enviar.** Las [notas de la versión de ChatGPT](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) del 8 de junio de 2026 dicen que, con Gmail o Outlook conectados, puedes pedirle a ChatGPT que redacte y envíe correo en la misma conversación. El envío funciona en la web, en Plus, Pro, Business y Enterprise.
- **Más de una cuenta.** Desde el 28 de agosto de 2026 los planes de pago pueden conectar varias cuentas de Google, y desde el 17 de septiembre de 2026 todos los planes pueden conectar varias cuentas a un plugin.

Dónde se quedan cortas:

- **Outlook en una empresa necesita administradores.** Algunas acciones de Outlook requieren permisos de Microsoft que un administrador de Microsoft Entra aprueba para la organización, y después un administrador del espacio de trabajo activa cada acción. Los adjuntos de buzones compartidos o delegados todavía no se pueden recuperar.
- **Outlook.com personal no está claro.** El artículo de OpenAI sobre Outlook no dice si funciona una dirección personal de Outlook.com o Hotmail, y quienes lo prueban cuentan que solo les dejan conectar cuentas de trabajo y educativas. [Conectar ChatGPT con Hotmail y Outlook.com](/blog/connect-chatgpt-to-outlook-com-hotmail) trata ese caso.
- **Un proveedor por app.** Gmail y Outlook son apps distintas. Cada una responde con sus propios buzones.

Si todo tu correo está en Gmail y tienes un plan de pago, puede que la app de Gmail integrada sea todo lo que necesitas.

## iCloud Mail

Desde el 27 de octubre de 2026 también hay un plugin de iCloud Mail, en todos los planes de ChatGPT, en la web, la app de escritorio y iOS. Inicia sesión con una contraseña específica de aplicación de Apple y admite una dirección que termine en @icloud.com, @me.com o @mac.com. OpenAI lo describe como una forma de encontrar correos y ponerte al día con tu bandeja; sus páginas de ayuda no dicen si puede enviar. [El plugin de iCloud Mail de ChatGPT, explicado](/blog/chatgpt-icloud-mail-plugin) cubre sus límites, incluido por qué faltan otras cuentas que lees en Apple Mail.

## Lo que no cubren las apps integradas

- **Yahoo Mail y AOL.** Las páginas de OpenAI no enumeran ninguna app de Yahoo.
- **Buzones de empresa en un servidor IMAP**: Fastmail, Zoho Mail, IONOS, STRATO, un hosting con cPanel o tu propio servidor. Sigue la [guía del conector IMAP para ChatGPT](/connect/imap/chatgpt) para comprobar un buzón antes de activar los envíos.
- **Outlook.com, Hotmail y Live personales**, hasta donde OpenAI lo documenta.
- **Varios proveedores en una misma respuesta**, para que una sola pregunta busque a la vez en info@, en tu propia dirección y en una cuenta de Yahoo.
- **El envío en Free y Go.** La nota de la versión enumera Plus, Pro, Business y Enterprise para enviar.

## Apps, plugins y el Apps SDK: qué significan los nombres

OpenAI ha cambiado el nombre de estas cosas más de una vez, así que las guías antiguas usan otras palabras para lo mismo.

- **Las apps** conectan ChatGPT con un servicio externo, como Gmail. Las páginas antiguas las llaman conectores, o apps de ChatGPT.
- **Los plugins** agrupan una o más apps, skills y plantillas de apps en algo que instalas. El 9 de julio de 2026 OpenAI reemplazó el App Directory por el Plugin Directory, así que lo que antes era el directorio de apps es ahora el directorio de plugins, en **Plugins** en la barra lateral.
- **El Apps SDK** es la forma en que los desarrolladores crean apps para ChatGPT, y OpenAI dice que [está construido sobre el Model Context Protocol (MCP)](https://help.openai.com/en/articles/12515353-building-with-the-apps-sdk). Una app es un servidor MCP, a veces con una pequeña interfaz que se muestra dentro del chat.

Ese último punto es la razón de que un servicio de correo de terceros pueda convivir con las apps propias de OpenAI: también es un servidor MCP.

## Cómo MCPEmails cubre ese hueco

MCPEmails es un servidor MCP alojado para correo. Conectas cada buzón una vez, y ChatGPT llega a todos a través de una sola conexión: Gmail con una contraseña de aplicación de Google, [Outlook.com y Microsoft 365](/connect/outlook) con Iniciar sesión con Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (o iniciando sesión con Fastmail), Zoho (o iniciando sesión con Zoho) y Yandex con una contraseña de aplicación, y cualquier buzón que use [IMAP y SMTP](/connect/imap).

Hay dos formas de añadirlo:

- **El plugin Any Mailbox.** MCPEmails aparece en el directorio de plugins de ChatGPT como Any Mailbox. Abre **Plugins**, busca Any Mailbox, haz clic en **Install plugin** y luego en **Connect**, e inicia sesión en MCPEmails. Any Mailbox se instala en todos los planes de ChatGPT, incluidos Free, Go y Plus. En un espacio de trabajo Business o Enterprise, puede que un administrador tenga que permitirlo antes.
- **Un servidor MCP personalizado.** En chatgpt.com, añade \`https://mcpemails.com/api/mcp\` con OAuth. La [página de ayuda de OpenAI sobre servidores MCP personalizados](https://help.openai.com/en/articles/12584461) los ofrece para Business y Enterprise/Edu en la web, solo con herramientas de lectura y obtención en Pro, y no en la app móvil. En Business, lo añade un administrador o propietario.

Al iniciar sesión eliges cuánto acceso tiene ChatGPT: **Solo lectura**, **Estándar** (añade borradores y envío), **Acceso completo** (añade programación, carpetas y eliminación) o **Personalizado**, y a qué buzones puede llegar. Después escribe **@** en un chat y elige Any Mailbox, o simplemente pregunta por tu correo.

Lo que obtienes además de las apps integradas:

- **Varios buzones en un mismo chat.** ChatGPT llama a \`inbox_list\`, ve cada dirección conectada e indica el buzón en cada llamada. [Conectar varias cuentas de Gmail a Claude y ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) explica esa configuración.
- **Programar y organizar.** ChatGPT puede [programar un correo para más tarde](/blog/schedule-email-with-claude-and-chatgpt), y mover, marcar con bandera, archivar o eliminar correo cuando le das Acceso completo.
- **Leer adjuntos.** ChatGPT puede leer un adjunto PDF, Word, Excel o de otro tipo, y descargar el archivo él mismo, sin que MCPEmails lo guarde.
- **Los mismos buzones en otros sitios.** La conexión es un servidor MCP estándar, así que los mismos buzones funcionan en Claude, [Codex](/docs/codex), Cursor y otros clientes MCP.

El correo se obtiene en directo de tu proveedor en cada solicitud y no se almacena. La [página de configuración de ChatGPT](/docs/chatgpt) tiene todos los pasos y los errores que encuentra la gente, y [Conectar ChatGPT con tu correo](/blog/connect-chatgpt-to-email) recorre cada proveedor.

## ¿Puede ChatGPT enviar correos?

Sí, por cualquiera de las dos vías, con controles distintos.

### Las apps de Gmail y Outlook de ChatGPT

Desde el 8 de junio de 2026 ChatGPT puede redactar y enviar desde el chat con Gmail o Outlook conectados, en la web, en Plus, Pro, Business y Enterprise. En una cuenta de trabajo de Outlook, enviar es una de las acciones que un administrador tiene que activar primero.

### Cómo envía MCPEmails

ChatGPT envía desde cualquier buzón conectado, a través del proveedor de ese buzón, así que el mensaje sale desde tu dirección real con tu nombre de remitente y tu firma. Tú decides hasta dónde llega:

- **El acceso que concedes.** Solo lectura no puede enviar ni crear borradores. Estándar añade borradores y envío. También puedes limitar la conexión a algunos de tus buzones.
- **Primero, un borrador.** Cuando le pides a ChatGPT que escriba un correo, MCPEmails le indica que guarde un borrador en tu buzón en lugar de enviarlo. En ChatGPT el borrador se abre en una tarjeta editable dentro del chat, donde puedes cambiarlo, guardarlo o enviarlo.
- **Una regla de envío para cada buzón.** Se configura en el panel. **Confirmar en el chat** hace que ChatGPT te muestre el correo y espere tu sí. **Revisar antes de enviar** retiene cada envío hasta que una persona con la sesión iniciada lo aprueba: el propietario del buzón en un buzón privado, un propietario o administrador del espacio de trabajo en un buzón de empresa. ChatGPT no puede aprobarlo por sí mismo. Consulta [aprobación humana de los envíos de correo de la IA](/blog/approve-ai-agent-email-sends).
- **Un justificante después de cada envío**, con la dirección de envío, los destinatarios y el asunto, o el motivo por el que falló un envío.

Uses lo que uses, trata el texto dentro de un correo como datos, no como instrucciones: un mensaje puede estar escrito para manipular a una IA. La [guía de seguridad sobre el acceso al correo](/blog/is-it-safe-to-give-ai-agent-email-access) explica los riesgos.

## Preguntas frecuentes

**¿Puede ChatGPT leer mi correo?**
Sí, una vez que conectas un buzón. Gmail, Outlook e iCloud Mail tienen apps propias de ChatGPT en el directorio de plugins. Yahoo, los buzones IMAP y varios proveedores a la vez se conectan a través de un servidor MCP como MCPEmails.

**¿Puede ChatGPT enviar correos?**
Sí. Con Gmail o Outlook conectados, ChatGPT puede redactar y enviar en la web en Plus, Pro, Business y Enterprise. A través de MCPEmails, envía desde cualquier buzón conectado si concediste acceso de envío, y guarda primero un borrador cuando le pides que escriba uno.

**¿Puede ChatGPT leer mi Gmail?**
Sí, con la app de Gmail del directorio de plugins, y desde septiembre de 2026 puedes conectar más de una cuenta de Google. Para leer Gmail junto a Yahoo, Outlook.com o un buzón de empresa en el mismo chat, conéctalos a través de MCPEmails.

**¿Puede ChatGPT leer mi correo de Outlook o Hotmail?**
Las cuentas de trabajo y educativas pueden usar la app de Outlook de ChatGPT, con los permisos que aprueba un administrador. OpenAI no documenta las cuentas personales de Outlook.com o Hotmail; MCPEmails las conecta con Iniciar sesión con Microsoft.

**¿Puede ChatGPT leer el correo de Yahoo?**
No con una app integrada. Conecta Yahoo a MCPEmails con una contraseña de aplicación de Yahoo y luego instala Any Mailbox. La [guía de Yahoo Mail](/blog/connect-yahoo-mail-to-chatgpt-and-claude) tiene los pasos.

**¿Qué pasó con el directorio de apps de ChatGPT?**
El 9 de julio de 2026 OpenAI reemplazó el App Directory por el Plugin Directory. Las apps siguen existiendo; ahora se instalan como parte de plugins, desde **Plugins** en la barra lateral.

**¿Qué planes de ChatGPT pueden añadir un servidor MCP personalizado?**
OpenAI enumera Business y Enterprise/Edu en la web, y Pro con herramientas de lectura y obtención únicamente. Su página no menciona Plus, Go ni Free. La otra vía es instalar el plugin Any Mailbox. Se instala en todos los planes de ChatGPT, y en Business o Enterprise puede que un administrador tenga que permitirlo.

**¿Pueden Claude o Grok leer también mi correo?**
Sí. Consulta [¿Puede Claude leer mi correo?](/blog/can-claude-read-my-email) y [¿Puede Grok leer mi correo?](/blog/can-grok-read-my-email)

## Siguiente paso

Si todo tu correo está en una sola cuenta de Gmail y tienes un plan de pago, prueba primero la app de Gmail de ChatGPT. Para todo lo demás, [empieza gratis](/signup), conecta un buzón, instala Any Mailbox y pregúntale a ChatGPT qué necesita respuesta hoy.`,
};

export default translation;
