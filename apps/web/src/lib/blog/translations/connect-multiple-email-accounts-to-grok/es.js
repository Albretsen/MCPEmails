const translation = {
  title: 'Cómo conectar varias cuentas de correo a Grok',
  description:
    'Los conectores de correo de Grok cubren Gmail y Outlook. Para usar varios buzones de cualquier proveedor en un mismo chat, añádelos con un solo conector.',
  coverAlt:
    'Grok leyendo varios buzones a la vez: Gmail, Outlook, Yahoo, iCloud y una dirección IMAP de empresa',
  content: `**Conecta cada buzón a MCPEmails y luego añade MCPEmails a Grok una sola vez como conector personalizado.** Grok ve entonces cada dirección conectada, sea de Gmail, Outlook, Yahoo, iCloud o un buzón de empresa en un servidor IMAP, e indica el buzón en cada solicitud. Los conectores propios de Grok solo cubren Gmail y Outlook, y su documentación no describe cómo añadir una segunda cuenta del mismo tipo.

**Ir a:** [Los conectores propios de Grok](#lo-que-cubren-los-conectores-propios-de-grok) · [Configuración](#un-conector-para-todos-los-buzones) · [Preguntar](#pregunta-en-varios-buzones) · [Los límites que pones](#elige-qué-puede-ver-y-enviar-grok) · [Grok Bot](#grok-bot) · [Terminal](#grok-en-la-terminal) · [Equipos](#grok-business-y-enterprise) · [Preguntas frecuentes](#preguntas-frecuentes)

## Lo que cubren los conectores propios de Grok

Grok tiene dos conectores de correo propios, y los dos se configuran en grok.com/connectors:

- **[Gmail y Google Calendar](https://docs.grok.com/grok/connectors/gmail-google-calendar).** Inicia sesión con una cuenta de Google.
- **[Outlook Mail y Calendar](https://docs.grok.com/grok/connectors/outlook).** La documentación de Grok describe el inicio de sesión con una cuenta de trabajo o educativa de Microsoft.

Ninguna de las dos páginas describe cómo conectar un segundo buzón del mismo tipo. Para Grok Bot, la documentación de Grok dice ahora que su app de Gmail tiene un solo buzón a la vez, y eso puede cambiar. Grok no tiene conector propio para Yahoo Mail, iCloud Mail ni un buzón IMAP general.

Así que dos cuentas de Gmail, un Gmail junto a un Yahoo, o una dirección personal junto a info@ y sales@ necesitan otra vía.

## Un conector para todos los buzones

MCPEmails es un servidor MCP alojado para correo. Cada buzón se conecta a él una vez, y Grok llega a todos a través de un solo conector personalizado.

1. [Crea una cuenta gratuita de MCPEmails](/signup).
2. En **Bandejas de entrada**, haz clic en **Conectar bandeja** una vez por buzón: [Gmail](/connect/gmail) con una contraseña de aplicación de Google, [Outlook.com](/connect/outlook) y [Microsoft 365 del trabajo](/connect/office365) con Iniciar sesión con Microsoft, [Yahoo Mail](/connect/yahoo) e [iCloud Mail](/connect/icloud) con una contraseña de aplicación, y cualquier otro buzón con sus ajustes [IMAP y SMTP](/connect/imap).
3. Con la sesión iniciada en Grok, abre \`grok.com/connectors\` en un navegador. Haz clic en **New Connector** y luego en **Custom**.
4. En el formulario **Custom Connector**, escribe MCPEmails en **Name** y pega \`https://mcpemails.com/api/mcp\` en **Server URL**. Deja **Headers** vacío y haz clic en **Add MCP**.
5. Una ventana emergente abre el inicio de sesión de MCPEmails. Elige todas las bandejas o bandejas concretas, y el acceso que tiene Grok: **Solo lectura**, **Estándar** (añade borradores y envío) o **Acceso completo** (añade programación, carpetas y eliminación).

La documentación de Grok dice que los conectores, incluidos los personalizados, están disponibles para todos los usuarios de Grok. Grok no tiene ningún enlace que rellene este formulario, y su documentación da los pasos del conector personalizado para grok.com en un navegador, así que añádelo ahí.

Cuántos buzones caben depende de tu plan de MCPEmails: un buzón es gratis, Personal conecta tres y Pro hasta diez.

## Pregunta en varios buzones

Una vez conectado, nombra el buzón en tu pregunta, o pregunta por todos:

- «¿Qué bandejas tengo?»
- «¿Qué ha llegado a sales@ y a mi Yahoo desde el viernes?»
- «Busca en todas las bandejas la factura de la empresa de hosting.»
- «Redacta una respuesta desde mi dirección de trabajo, no desde Gmail.»

Grok enumera primero las direcciones conectadas e indica una en cada solicitud, así que una respuesta sale del buzón al que llegó el mensaje, a través del proveedor de ese buzón, con su propio nombre de remitente y su firma.

## Elige qué puede ver y enviar Grok

- **Qué buzones.** Con bandejas concretas, Grok solo ve las que marcaste. Con todas las bandejas se incluyen los buzones que añadas más adelante.
- **Cuánto acceso.** Solo lectura no puede enviar ni crear borradores. Estándar añade borradores y envío. Acceso completo añade programación, carpetas y eliminación.
- **Primero, un borrador.** Cuando le pides a Grok que escriba un correo, MCPEmails le indica que guarde un borrador en tu buzón en lugar de enviarlo.
- **Una regla de envío para cada buzón.** En el panel, **Confirmar en el chat** hace que Grok te muestre el correo y espere tu sí. **Revisar antes de enviar** retiene cada envío de ese buzón hasta que una persona con la sesión iniciada lo aprueba: el propietario del buzón en un buzón privado, un propietario o administrador del espacio de trabajo en un buzón de empresa. Una dirección compartida puede quedar retenida para aprobación mientras la tuya no. Consulta [aprobación humana de los envíos de correo de la IA](/blog/approve-ai-agent-email-sends).

El correo se obtiene en directo de tu proveedor en cada solicitud y no se almacena. Lo que se guarda: la credencial cifrada de cada buzón, y lo que necesita una función que uses, como un mensaje programado, un envío retenido para revisión, un recordatorio o el registro de ejecuciones de las automatizaciones. Los datos se almacenan en Estocolmo.

## Grok Bot

Grok Bot es un producto distinto del chat de Grok, en los planes Premium, Super y Ultra. A algunas otras cuentas se les ofrece un crédito de prueba. Admite el mismo conector. La [página de configuración de Grok Bot](/docs/grok-bot) tiene cada paso.

- **App de escritorio:** elige **Connect apps** y luego **Add a custom connector**. Escribe MCPEmails en **Name**, pon **Type** en **Remote HTTPS**, pega \`https://mcpemails.com/api/mcp\` en **Server URL** y haz clic en **Add plugin**. Después haz clic en **Authenticate** e inicia sesión.
- **Móvil:** pide al Bot que añada el servidor MCP por su URL, toca **Authorize** e inicia sesión.
- **Con un enlace:** [este enlace](https://cursor.com/grok-bot/link/v1/prompt?text=Add%20this%20MCP%20server%20as%20a%20custom%20connector%20named%20MCPEmails%3A%20https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) abre una página con un botón que abre Grok Bot con la petición ya escrita como mensaje. No se envía nada hasta que tú lo envías, y necesita la app de Grok Bot y un Bot principal.

En un equipo, la directiva de MCP de un administrador puede bloquear un servidor, así que pregunta al administrador si el conector no aparece.

Grok Bot en un Mac también puede leer la app Mail de ese Mac, iCloud Mail incluido, mientras el Mac esté encendido. MCPEmails está alojado, así que funciona con todos los ordenadores apagados, y también desde Windows y desde el móvil.

## Grok en la terminal

Grok Build, la herramienta de programación, añade el servidor con un comando:

\`\`\`
grok mcp add --transport http mcpemails https://mcpemails.com/api/mcp
\`\`\`

Después inicia \`grok\`, escribe \`/mcps\`, selecciona el servidor y pulsa \`i\` para iniciar sesión.

## Grok Business y Enterprise

En los planes de equipo, un administrador añade primero el conector: en console.x.ai, abre **Grok Business**, **Connectors**, **+ Add Connector** y luego **Other**. Después, cada miembro se conecta e inicia sesión con su propia cuenta de MCPEmails, así que cada persona llega a sus propios buzones.

## Preguntas frecuentes

**¿Puede Grok conectar más de una cuenta de correo?**
Sí, mediante un solo conector de MCPEmails que reúne todos los buzones que conectes. Las páginas de los conectores de Gmail y Outlook del propio Grok no describen cómo añadir una segunda cuenta.

**¿Puede Grok usar dos cuentas de Gmail a la vez?**
A través de MCPEmails, sí: conecta cada cuenta de Gmail con su propia contraseña de aplicación de Google, y las dos aparecen en Grok a través del único conector.

**¿Puede Grok leer correo de Yahoo o iCloud?**
No con un conector propio. Los dos se conectan a MCPEmails con una contraseña de aplicación y aparecen en Grok junto a tus otros buzones. Consulta [Yahoo Mail en Grok](/connect/yahoo/grok) e [iCloud Mail en Grok](/connect/icloud/grok).

**¿Funciona en el plan gratuito de Grok?**
La documentación de Grok dice que los conectores, incluidos los personalizados, están disponibles para todos los usuarios de Grok. Grok Bot necesita un plan Premium, Super o Ultra, o un crédito de prueba.

**¿Cómo sabe Grok desde qué buzón enviar?**
Cada solicitud indica un buzón. Dile a Grok qué dirección usar, o deja que responda desde el buzón al que llegó el mensaje.

**¿Puedo dejar un buzón fuera de Grok?**
Sí. Elige bandejas concretas cuando inicies sesión en MCPEmails desde Grok y deja ese buzón sin marcar.

**¿Pueden ChatGPT o Claude usar los mismos buzones?**
Sí. La misma cuenta de MCPEmails funciona en [ChatGPT](/docs/chatgpt), [Claude](/docs/claude) y otros clientes MCP. Solo para Grok, consulta [¿Puede Grok leer mi correo?](/blog/can-grok-read-my-email)

## Siguiente paso

[Empieza gratis](/signup), conecta tu primer buzón, añade \`https://mcpemails.com/api/mcp\` como conector personalizado en grok.com/connectors y pregunta a Grok qué bandejas puede ver.`,
};

export default translation;
