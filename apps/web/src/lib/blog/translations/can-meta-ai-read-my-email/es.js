const translation = {
  title: '¿Puede Meta AI leer mi correo? Meta AI, Muse y WhatsApp',
  description:
    'Meta AI conecta apps de una lista fija. Muse, la app de agentes de Meta, conecta Gmail y Outlook y admite uno personalizado para Yahoo, iCloud e IMAP.',
  coverAlt:
    'Meta AI, Muse y WhatsApp junto a buzones de Gmail, Outlook, Yahoo, iCloud e IMAP',
  content: `**Meta AI, el asistente de su propia app y de WhatsApp, Instagram y Messenger, solo puede leer correo de las apps de su lista fija, y no puede añadir otro servicio de correo.** Muse, la app de agentes de Meta, que es un producto aparte, tiene conectores propios para Gmail y Outlook Mail y también admite un conector personalizado, que es como llega a Yahoo, iCloud o cualquier buzón IMAP mediante MCPEmails. En WhatsApp puedes chatear con Muse, pero un conector personalizado solo se puede conectar en la app de Muse.

**Ir a:** [Meta AI](#meta-ai-una-lista-fija-de-apps) · [Muse](#muse-gmail-outlook-mail-y-conectores-personalizados) · [WhatsApp](#whatsapp-instagram-y-messenger) · [Otros buzones](#conecta-cualquier-buzón-a-muse) · [Envío](#puede-muse-enviar-correos) · [Preguntas frecuentes](#preguntas-frecuentes)

## Meta AI: una lista fija de apps

Meta AI es el asistente de meta.ai, de la app Meta AI y de WhatsApp, Instagram, Messenger y Facebook. La [página de ayuda de Meta sobre cómo conectar apps a Meta AI](https://www.meta.com/help/artificial-intelligence/1066348732357744/) cubre calendarios, correo y otras apps de terceros. Todas salen de la lista que Meta te muestra:

- **En la app:** abre el menú, luego **Settings**, **Apps**, elige una app, toca **Connect** y después **Yes, connect**.
- **En la web:** haz clic en tu foto de perfil, luego en **Settings**, **Apps**, y conecta de la misma forma.

La página no describe ninguna forma de añadir un servicio que no esté en esa lista: no hay dirección de servidor que introducir ni conector personalizado. Si tu proveedor de correo no está en la lista de tu cuenta, Meta AI no puede leer ese buzón, y MCPEmails no se puede añadir a Meta AI.

## Muse: Gmail, Outlook Mail y conectores personalizados

Muse es un producto distinto de Meta AI. Es la app de agentes de Meta, en muse.ai y en el móvil. Cada uno guarda sus propias conexiones: un servicio que conectaste en Meta AI no está conectado en Muse, y al revés.

Muse muestra sus conectores integrados en **Settings** y luego **Connectors**. Para el correo son **Gmail** y **Outlook Mail**. Si todo tu correo está en uno de ellos, conéctalo ahí primero.

Muse también acepta **conectores personalizados**. La [página de ayuda de Meta sobre los conectores de Muse](https://www.meta.com/help/superintelligence/1687253048996149/) dice que se crea uno pidiéndoselo a Muse en un chat, y que Meta no revisa los conectores personalizados. Esa es la vía para el correo para el que Muse no tiene conector:

- **Yahoo Mail y AOL.**
- **iCloud Mail.**
- **Buzones de empresa en un servidor IMAP**: Fastmail, IONOS, STRATO, GMX, un hosting con cPanel o tu propio servidor.
- **Varios buzones de distintos proveedores en un mismo chat.**

Meta ofrece Muse a personas adultas en Estados Unidos, Canadá, Reino Unido, la UE, Noruega, Suiza, Japón, Corea, Brasil, México, Australia y otros mercados. Dice que los conectores que ves varían según el mercado y la cuenta.

## WhatsApp, Instagram y Messenger

En WhatsApp pueden aparecer dos asistentes distintos, y es fácil confundirlos.

- **Meta AI en WhatsApp** es el asistente con la lista fija de apps descrita arriba.
- **Muse en WhatsApp** es un chat con tu agente de Muse. La [página de ayuda de WhatsApp](https://faq.whatsapp.com/1135041965850388/) dice que, por ahora, los conectores personalizados solo se pueden conectar en la app de Muse, y que Muse en WhatsApp todavía se está probando en un número limitado de países.

Así que la configuración de abajo empieza en la app de Muse o en muse.ai, nunca dentro de WhatsApp. Meta dice que Muse también se puede usar desde los mensajes de Messenger e Instagram. En cualquier caso, haz la configuración en la app de Muse.

## Conecta cualquier buzón a Muse

MCPEmails es un servidor MCP alojado para correo. Conectas cada buzón una vez, y Muse llega a todos a través de un solo conector personalizado. Este es el mensaje que necesita Muse:

\`\`\`
Crea un conector personalizado llamado MCPEmails para el servidor MCP remoto en https://mcpemails.com/api/mcp con Streamable HTTP y OAuth. Muéstrame el enlace para iniciar sesión.
\`\`\`

1. [Crea una cuenta gratuita de MCPEmails](/signup) y conecta un buzón en **Bandejas de entrada** y luego **Conectar bandeja**.
2. Abre un chat nuevo en la app de Muse o en muse.ai y pega el mensaje de arriba.
3. Muse publica una tarjeta para el conector. Haz clic en **Connect**. Meta muestra un aviso de que no revisa los conectores personalizados.
4. Comprueba que la página de inicio de sesión está en mcpemails.com, inicia sesión y elige cuánto acceso tiene Muse: **Solo lectura**, **Estándar** (añade borradores y envío) o **Acceso completo** (añade programación, carpetas y eliminación). Elige bandejas concretas para compartir solo algunos de tus buzones.
5. De vuelta en Muse, pregúntale qué bandejas puede ver. En cada solicitud de herramienta, Muse te pide que elijas **Allow once**, **Always allow** o **Deny**.

No pongas contraseñas de buzones en el chat. Si Muse te pide una contraseña o una clave, pídele el enlace de inicio de sesión con OAuth. Para quitar la conexión, abre **Settings** y luego **Connectors** en Muse.

Hay una guía por buzón: [Yahoo Mail en Muse](/connect/yahoo/muse), [iCloud Mail en Muse](/connect/icloud/muse) y [cualquier buzón IMAP en Muse](/connect/imap/muse). La [página de configuración de Muse](/docs/muse) también cubre Muse Code en la terminal.

### Lo que añade MCPEmails

- **Cualquier proveedor.** [Yahoo Mail](/connect/yahoo) e [iCloud Mail](/connect/icloud) con una contraseña de aplicación, [Outlook.com](/connect/outlook) y [Microsoft 365 del trabajo](/connect/office365) con Iniciar sesión con Microsoft, [Gmail](/connect/gmail) con una contraseña de aplicación de Google, y cualquier buzón que hable [IMAP y SMTP](/connect/imap).
- **Varios buzones en un mismo chat.** Cada dirección conectada está disponible a través del único conector, y Muse indica el buzón en cada solicitud.
- **El acceso que tú eliges.** Solo lectura, Estándar o Acceso completo, limitado a los buzones que elijas, con un paso de revisión por buzón antes de que se envíe nada.
- **Los mismos buzones en otras apps.** Una sola configuración funciona también en [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) y [Grok](/docs/grok).

El correo se obtiene en directo de tu proveedor en cada solicitud y no se almacena. Lo que se guarda: la credencial cifrada de cada buzón, y lo que necesita una función que uses, como un mensaje programado, un envío retenido para revisión, un recordatorio o el registro de ejecuciones de las automatizaciones. Los datos se almacenan en Estocolmo.

## ¿Puede Muse enviar correos?

A través de MCPEmails, sí, desde cualquier buzón conectado, a través del proveedor de ese buzón. Tú decides hasta dónde llega:

- **El acceso que concedes.** Solo lectura no puede enviar ni crear borradores. Estándar añade borradores y envío.
- **Primero, un borrador.** Cuando le pides a Muse que escriba un correo, MCPEmails le indica que guarde un borrador en tu buzón en lugar de enviarlo.
- **Una regla de envío para cada buzón.** Se configura en el panel. **Confirmar en el chat** hace que Muse te muestre el correo y espere tu sí. **Revisar antes de enviar** retiene cada envío hasta que una persona con la sesión iniciada lo aprueba: el propietario del buzón en un buzón privado, un propietario o administrador del espacio de trabajo en un buzón de empresa. Muse no puede aprobarlo por sí mismo. Consulta [aprobación humana de los envíos de correo de la IA](/blog/approve-ai-agent-email-sends).
- **La pregunta del propio Muse.** Muse te pide permiso para cada solicitud de herramienta, salvo que hayas elegido Always allow.

Para saber qué pueden hacer los conectores de Gmail y Outlook Mail del propio Muse, abre el conector en Muse, en **Settings**, **Connectors**.

Trata el texto dentro de un correo como datos, no como instrucciones: un mensaje puede estar escrito para manipular a una IA, y un paso de revisión lo detecta antes de que nada salga de tu buzón. La [guía de seguridad sobre el acceso al correo](/blog/is-it-safe-to-give-ai-agent-email-access) explica los riesgos.

## Preguntas frecuentes

**¿Puede Meta AI leer mi correo?**
Solo de una app de la lista del propio Meta AI, conectada en Settings, Apps. Meta AI no tiene forma de añadir otro servicio de correo. Muse, la app de agentes de Meta, que es un producto aparte, tiene conectores de Gmail y Outlook Mail y acepta conectores personalizados para otros buzones.

**¿Muse es lo mismo que Meta AI?**
No. Son productos distintos con conexiones distintas. Conectar un servicio en uno no lo conecta en el otro.

**¿Puedo conectar mi correo a Meta AI en WhatsApp?**
Meta AI en WhatsApp usa la misma lista fija de apps que la app Meta AI. Muse en WhatsApp es un chat aparte, y la página de ayuda de WhatsApp dice que, por ahora, un conector personalizado solo se puede conectar en la app de Muse.

**¿Puede Muse leer Gmail y Outlook?**
Sí. Gmail y Outlook Mail son conectores integrados de Muse, en Settings, Connectors.

**¿Puede Muse leer correo de Yahoo o iCloud?**
Por sí solo, no. Conecta el buzón a MCPEmails con una contraseña de aplicación de Yahoo o de Apple y luego pide a Muse que cree un conector personalizado para MCPEmails.

**¿Dónde está disponible Muse?**
Meta ofrece Muse a personas adultas en Estados Unidos, Canadá, Reino Unido, la UE, Noruega, Suiza, Japón, Corea, Brasil, México, Australia y otros mercados. Los conectores varían según el mercado y la cuenta.

**¿MCPEmails almacena mis correos?**
No. El contenido de los mensajes se obtiene en directo de tu proveedor en cada solicitud y se descarta una vez enviada la respuesta. Consulta [seguridad](/security) para ver qué se guarda.

## Siguiente paso

Si todo tu correo está en Gmail o en Outlook, prueba primero el conector propio de Muse. Para todo lo demás, [empieza gratis](/signup), conecta un buzón, pega el mensaje en Muse y pregúntale qué necesita respuesta hoy.`,
};

export default translation;
