const translation = {
  title: 'Conectar varias cuentas de Gmail a Claude y ChatGPT',
  description:
    'Conecta varias cuentas de Gmail a Claude con Add another account. Cuándo basta el conector propio de Claude y cuándo conviene un conector MCP para cada buzón.',
  coverAlt:
    'Varias cuentas de correo de trabajo y personales conectadas a Claude y ChatGPT a través de un solo conector MCP',
  content: `**Sí, puedes conectar varias cuentas de Gmail a Claude.** Desde el 16 de diciembre de 2026, el conector de Gmail propio de Claude admite más de una cuenta de Google: en **Customize**, abre **Gmail** y elige **Add another account** (añadir otra cuenta). El plugin de Gmail de ChatGPT hace lo mismo desde agosto de 2026. Si todos tus buzones son cuentas de Gmail, no necesitas nada más.

Esta guía empieza por esos pasos. Después cubre lo que los conectores integrados dejan fuera: tu propia dirección, info@, ventas@ y la bandeja de facturas en proveedores distintos, con respuesta en un solo chat y en los dos asistentes.

**Ir a:** [Varias cuentas de Gmail en Claude](#conectar-varias-cuentas-de-gmail-a-claude) · [Conectores integrados](#lo-que-hacen-los-conectores-integrados) · [Un conector para todos los buzones](#un-solo-conector-para-todos-los-buzones) · [Configuración en Claude](#añádelo-a-claude) · [Configuración en ChatGPT](#añádelo-a-chatgpt) · [Planes](#cuántos-buzones-conecta-cada-plan)

## Conectar varias cuentas de Gmail a Claude

1. En Claude, abre **Customize** y después **Gmail**.
2. Elige **Add another account** (añadir otra cuenta) e inicia sesión con la siguiente cuenta de Google.
3. En un chat, pregunta por todas a la vez, por ejemplo «busca la factura de Hetzner en mi Gmail de trabajo y en el personal».

[El registro de cambios de Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) lo presenta como una beta para los planes individuales Free, Pro y Max, en claude.ai, la aplicación de escritorio, iOS y Android. El mismo paso añade más cuentas de Google Calendar y Google Drive.

**Para quién es suficiente.** Para quien tiene todo su correo en Gmail y solo lo necesita en Claude. No hay nada que instalar.

**Cuándo encaja mejor MCPEmails:**

- **Gmail junto a otros proveedores.** Outlook.com, iCloud, Yahoo o un buzón de empresa con dominio propio o en cualquier servidor IMAP, en el mismo chat que Gmail.
- **Los mismos buzones en todos los asistentes.** Una sola conexión funciona en Claude, ChatGPT, Cursor y otros clientes MCP.
- **Más control sobre los envíos.** Un envío puede esperar tu aprobación en mcpemails.com, fuera del chat. Una conexión puede ser de solo lectura. Los envíos se pueden programar para más tarde.

## Lo que hacen los conectores integrados

Los dos asistentes traen sus propios conectores de correo, y han avanzado rápido, así que esta es la situación en diciembre de 2026.

- **ChatGPT.** Desde finales de agosto de 2026, sus propios plugins de Gmail, Google Calendar y Google Contacts admiten más de una cuenta en Plus, Pro, Business y Enterprise, así que un Gmail personal y uno del trabajo pueden estar en la misma conversación. En septiembre, OpenAI extendió las cuentas múltiples a otros plugins. Si todos tus buzones son cuentas de Google, puede que el plugin propio de ChatGPT sea todo lo que necesitas.
- **Claude.** Desde el 16 de diciembre de 2026, el conector de Gmail admite más de una cuenta de Google, como beta en los planes individuales Free, Pro y Max. Los [pasos están arriba](#conectar-varias-cuentas-de-gmail-a-claude).

Lo que ninguno de los dos está pensado para cubrir es el buzón que una empresa usa de verdad en su propio dominio cuando ese dominio no está en Google ni en Microsoft: IONOS, Zoho Mail, Namecheap Private Email, STRATO, Migadu, un hosting con cPanel o tu propio servidor. Esos hablan IMAP y SMTP, y para llegar a ellos hace falta algo que hable IMAP. [Cómo conectar cualquier cuenta de correo a Claude o ChatGPT](/blog/connect-any-email-to-claude-and-chatgpt) recorre todas las vías, incluidos los demás servicios alojados y los autoalojados.

## Un solo conector para todos los buzones

MCPEmails es un servidor MCP alojado. Conectas cada buzón una vez y tu cliente de IA llega a todos a través de una sola URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Cualquier combinación de proveedores.** Gmail y Google Workspace (contraseña de aplicación de Google), Outlook y Microsoft 365 (Iniciar sesión con Microsoft), iCloud, Fastmail, Yahoo, Zoho, Yandex y cualquier buzón que hable IMAP y SMTP. Hay una página por proveedor en la sección [Conectar](/connect), incluidas [IONOS](/connect/ionos), [Zoho Mail](/connect/zoho), [Namecheap](/connect/namecheap), [STRATO](/connect/strato), [Migadu](/connect/migadu), [Google Workspace](/connect/google-workspace) y [Microsoft 365](/connect/office365).
- **Los mismos buzones en los dos asistentes.** Es un servidor MCP estándar, así que la misma conexión funciona en Claude y en ChatGPT, y también en Cursor, VS Code y otros clientes MCP. Añade un buzón una vez y todos los clientes lo ven.
- **El agente sabe qué buzón es cuál.** Llama a \`inbox_list\` y obtiene todas las direcciones conectadas con su nombre visible. Todas las demás herramientas indican el buzón sobre el que actúan, así que basta con decir «en ventas@» con tus propias palabras.
- **Las respuestas salen desde la dirección correcta.** Cada buzón envía a través de su propio proveedor o servidor SMTP, con su propio nombre de remitente y su propia firma. Una respuesta a un hilo de soporte@ sale desde soporte@.

El correo que lee un asistente se obtiene en vivo en cada solicitud y no se almacena. Lo que se guarda es lo que tiene que esperar o lo que necesita una función que actives, como un mensaje que programas para más tarde o un envío retenido hasta que lo apruebes.

## Conecta los buzones

En el panel de MCPEmails, abre **Bandejas de entrada** y luego **Conectar bandeja**, una vez por buzón:

- **Buzón de empresa en su propio dominio.** Elige **IMAP** y escribe la dirección. Los proveedores habituales se reconocen a partir de la dirección, y un dominio de Google Workspace se reconoce por sus registros de correo, así que los ajustes se rellenan solos. Usa la contraseña o la contraseña de aplicación que pida tu proveedor.
- **Gmail o Google Workspace.** Una contraseña de aplicación de Google por IMAP. Google solo la ofrece cuando la verificación en dos pasos está activada, y en Workspace tu administrador puede desactivar las contraseñas de aplicación y el IMAP.
- **Outlook o Microsoft 365.** Iniciar sesión con Microsoft. Una cuenta de trabajo o educativa puede necesitar que su administrador de TI apruebe la aplicación una sola vez para toda la organización.

Dale a cada buzón un nombre visible claro, como «Acme Ventas» en lugar de «trabajo2». Es lo que lee el agente para distinguirlos, y es el nombre que ven los destinatarios.

## Añádelo a Claude

En claude.ai o Claude Desktop:

1. Abre **Customize → Connectors**.
2. Haz clic en **+ Add** y después en **Add custom connector**. Llámalo MCPEmails, pega \`https://mcpemails.com/api/mcp\` y haz clic en **Continue**.
3. Deja los ajustes de inicio de sesión detectados, haz clic en **Add**, inicia sesión en MCPEmails y aprueba.
4. En un chat, haz clic en **+** abajo a la izquierda, elige **Connectors** y activa MCPEmails.

El plan Free de Claude permite un conector personalizado, y Pro y Max no tienen límite. En Team y Enterprise, un Owner lo añade en **Organization settings → Connectors** y los miembros hacen clic en **Connect** en **Customize → Connectors**.

Todos los buzones que conectaste quedan disponibles. La [guía de Claude](/blog/connect-claude-to-email) tiene los detalles.

¿Tienes dos cuentas de trabajo? [Conecta varias cuentas de Microsoft 365 a Claude](/blog/multiple-microsoft-365-accounts-in-claude) y prueba cada dirección por separado.

## Añádelo a ChatGPT

**La vía más rápida: el directorio de plugins.** Desde el 16 de noviembre de 2026, MCPEmails está en el directorio de plugins de ChatGPT como **Any Mailbox**. En ChatGPT, abre **Plugins**, busca Any Mailbox, haz clic en **Install plugin** y luego en **Connect**, e inicia sesión en MCPEmails. Any Mailbox se instala en todos los planes de ChatGPT, incluidos Free, Go y Plus. En un espacio de trabajo Business o Enterprise, puede que un administrador tenga que permitirlo antes. Si tu espacio de trabajo no lo permite, añade un servidor MCP personalizado con los pasos de abajo.

Un plan de pago de ChatGPT puede añadir un servidor MCP personalizado en chatgpt.com desde un navegador; la app móvil no permite añadirlo. La página de ayuda de OpenAI nombra Business y Enterprise/Edu, donde un administrador o propietario lo añade para el espacio de trabajo, y herramientas de lectura y obtención solo en Pro; Go y Plus no se mencionan.

1. Abre **Plugins**, luego **Personal**, haz clic en **Add** arriba a la derecha y elige **Add custom MCP server**.
2. Llámalo MCPEmails, pega \`https://mcpemails.com/api/mcp\` en **Connection**, elige **OAuth**, marca **I understand and want to continue** y haz clic en **Create as a plugin**.
3. Inicia sesión con MCPEmails y aprueba.
4. En un chat, escribe **@** y elige MCPEmails. La selección vale para ese mensaje, así que vuelve a mencionar MCPEmails con @ cuando una pregunta posterior necesite tu correo.

La [guía de ChatGPT](/blog/connect-chatgpt-to-email) explica los menús y los errores habituales.

## Prompts que usan varios buzones

> Revisa ventas@ e info@ y haz una lista de todas las consultas de esta semana que nadie ha respondido. Una sola lista combinada, con el buzón del que viene cada una. No envíes ni muevas nada.

> Busca la factura de Hetzner de agosto. Busca en todos los buzones conectados y dime en cuál está.

> Redacta una respuesta desde soporte@ a la última queja sobre una entrega. Enséñamela antes de enviarla.

En Pro y Business, una sola llamada puede buscar en todos los buzones a la vez. En los planes Gratis y Personal una llamada llega a un solo buzón, así que «busca en todos los buzones» es el agente ejecutando la búsqueda una vez por buzón y combinando las respuestas. Pide una sola lista combinada, o puede que recibas un informe por cuenta. [Cómo gestionar varias cuentas de correo con IA](/blog/manage-multiple-email-accounts-with-ai) profundiza en cómo acotar solicitudes, la identidad del remitente y la revisión por buzón.

## Deja a una persona en el botón de enviar

Pon la **Regla de envío** de un buzón en **Revisar antes de enviar** y cada envío, respuesta, reenvío, envío de borrador y envío programado desde él esperará una aprobación con la sesión iniciada: en la página **Aprobaciones** del panel, desde el correo de aprobación o en la aplicación MCPEmails para el móvil. Se configura por buzón, así que la bandeja de facturas puede quedar retenida mientras la tuya envía libremente. Está incluido en todos los planes, también en el plan Gratis. Consulta [aprobación humana para los envíos de correo de un agente de IA](/blog/approve-ai-agent-email-sends).

## Cuántos buzones conecta cada plan

- **Gratis:** un buzón.
- **Personal:** unos cuantos buzones, para una sola persona.
- **Pro:** más buzones, siempre con un solo inicio de sesión.
- **Business:** un bloque de buzones incluidos con un precio por buzón a partir de ahí, y para cuando una segunda persona necesita su propio inicio de sesión.

Una empresa con info@, ventas@ y facturas@ más tu propia dirección son cuatro buzones, lo que te sitúa en Pro. El número de buzones y los precios actuales están en la [página de precios](/pricing), y [MCPEmails para empresas](/for/business) muestra cómo una sola persona lleva todos los buzones de la empresa desde un solo agente.

Si dos personas responden desde support@, [asigna permisos individuales sobre el buzón](/blog/shared-inbox-chatgpt-claude).

## Preguntas frecuentes

**¿Cómo conecto varias cuentas de Gmail a Claude?**
En Claude, abre **Customize**, después **Gmail**, elige **Add another account** (añadir otra cuenta) e inicia sesión con la siguiente cuenta de Google. Anthropic lo presenta como una beta para los planes individuales Free, Pro y Max.

**¿Puede Claude usar más de una cuenta de correo a la vez?**
Sí. El conector de Gmail propio de Claude admite varias cuentas de Google. Para otros proveedores, o una mezcla, conecta cada buzón a MCPEmails, añade un conector personalizado a Claude y Claude los verá todos e indicará el buzón en cada llamada.

**¿Puede ChatGPT usar más de una cuenta de correo?**
Su propio plugin de Gmail ya admite varias cuentas de Google. Para los buzones que no están en Google, como una dirección de empresa en IONOS, Zoho o un hosting con cPanel, instala MCPEmails como el plugin Any Mailbox y todos los buzones conectados quedarán disponibles.

**¿Necesito un conector distinto para cada buzón?**
No. Una sola URL de conector cubre todos los buzones de tu espacio de trabajo de MCPEmails, y la misma URL funciona en Claude, ChatGPT y otros clientes MCP.

**¿Saldrá la respuesta desde la dirección correcta?**
Sí. Cada buzón envía a través de su propio proveedor o servidor de correo, con su propio nombre visible y su propia firma. Para enviar desde otra dirección en un buzón IMAP, añádela en los ajustes de ese buzón en el panel y verifícala con el código que se envía a esa dirección. Outlook envía desde la dirección conectada, y se rechaza cualquier dirección de remitente (From) que no esté verificada.

**¿Se almacena el correo de todas esas cuentas?**
El correo que lee un asistente, no: se obtiene en vivo de tu proveedor en cada solicitud y se descarta. Se conserva la credencial cifrada de cada buzón, además de lo que necesita una función que actives, como un mensaje programado. Consulta [seguridad](/security).

## Siguiente paso

[Empieza gratis](/signup) con tu buzón más activo, añade el conector de MCPEmails a Claude o ChatGPT y pregunta qué necesita respuesta hoy. Añade los demás buzones cuando quieras una sola respuesta en lugar de varias.`,
};

export default translation;
