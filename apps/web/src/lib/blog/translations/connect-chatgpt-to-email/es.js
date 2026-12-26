const translation = {
  title: 'Conecta el correo de trabajo de tu dominio a ChatGPT',
  description:
    'Conecta a ChatGPT un buzón de trabajo de tu dominio con Any Mailbox: encuentra tu proveedor, añade los ajustes IMAP, limita el acceso a un buzón y pruébalo.',
  coverAlt:
    'Conecta ChatGPT y OpenAI Codex con Gmail, Outlook, iCloud, Fastmail y correo IMAP usando MCPEmails',
  content: `Para conectar a ChatGPT el correo de trabajo de tu propio dominio, añade el buzón a MCPEmails con los ajustes IMAP y SMTP de tu proveedor de correo, luego abre [Any Mailbox en ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e), selecciona **Connect** e inicia sesión. Any Mailbox es el plugin de MCPEmails en el directorio de plugins de ChatGPT, y se instala en todos los planes de ChatGPT. Los plugins propios de ChatGPT para Gmail y Outlook llegan a buzones alojados en Google y Microsoft, así que una dirección en un proveedor de hosting o en tu propio servidor necesita esta vía.

Esta guía es para una dirección como orders@example.com. Para una dirección personal de Outlook.com, Hotmail, Yahoo, iCloud o Gmail, usa la [página de configuración de ChatGPT](/docs/chatgpt), que enlaza una guía para cada una.

**Ir a:** [Encuentra tu proveedor de correo](#paso-1-averigua-quién-aloja-el-buzón) · [Conecta el buzón](#paso-2-conecta-el-buzón-a-mcpemails) · [Añádelo a ChatGPT](#paso-3-abre-any-mailbox-en-chatgpt) · [Problemas comunes](#problemas-comunes)

## Cómo conectar el correo del trabajo a ChatGPT

Empieza por comprobar qué apps permite tu empresa. Si ya tienes acceso a una app de correo aprobada en ChatGPT, pruébala antes con un mensaje de prueba. Para una dirección como orders@example.com alojada fuera de Gmail y Outlook, [identifica tu proveedor de correo](/connect/custom-domain) y conecta el buzón que recibe los mensajes en el paso 2. Elige la [conexión de ChatGPT](#paso-3-abre-any-mailbox-en-chatgpt) que permita tu espacio de trabajo.

Limita la primera conexión a un solo buzón de trabajo. Si orders@ reenvía a tu dirección personal, conectar ese buzón también podría dejar a la vista mensajes que no tienen nada que ver. Pide a TI un buzón aparte antes de [montar una cola compartida](/for/customer-support).

## Lo que necesitas

- **ChatGPT, en cualquier plan.** Any Mailbox se instala en todos los planes de ChatGPT, incluidos Free, Go y Plus. En un espacio de trabajo Business o Enterprise, puede que un administrador tenga que permitirlo antes.
- **Una cuenta gratuita de MCPEmails.** [Créala aquí](/signup). El plan gratuito incluye un buzón conectado y no pide tarjeta.
- **Los datos de acceso del buzón.** La dirección de correo completa, su contraseña o una contraseña de aplicación, y los nombres de los servidores IMAP y SMTP de tu proveedor de correo.

## Paso 1: Averigua quién aloja el buzón

El dominio de tu dirección no dice dónde está el buzón. Tres casos cubren la mayoría de las direcciones de empresa:

- **Google Workspace.** El buzón es un buzón de Gmail, y puede que el plugin de Gmail del propio ChatGPT sea todo lo que necesitas si tu espacio de trabajo lo permite. Para usarlo con Any Mailbox, conéctalo con una contraseña de aplicación de Google. Consulta la [configuración de Google Workspace](/connect/google-workspace).
- **Microsoft 365.** OpenAI describe su propio plugin de Outlook para cuentas de trabajo y educativas, con la aprobación de un administrador. Con Any Mailbox, elige **Outlook** y haz clic en **Conectar con Microsoft**. Una cuenta de trabajo o educativa de Microsoft 365 puede necesitar que un administrador de TI apruebe la app una vez para toda la organización; el panel te da un enlace para enviárselo. Consulta la [configuración de Microsoft 365](/connect/office365).
- **Un proveedor de hosting o tu propio servidor.** Un buzón en IONOS, STRATO, un hosting con cPanel o un servidor de correo que gestiona tu empresa es un buzón IMAP. ChatGPT no tiene un plugin propio para él. El resto de esta guía trata este caso.

Si no sabes cuál es el tuyo, escribe la dirección en el [buscador de ajustes IMAP y SMTP](/tools/email-settings-lookup). Lee los registros MX del dominio y muestra qué proveedor gestiona el buzón, con los nombres de servidor y los puertos.

## Paso 2: Conecta el buzón a MCPEmails

En el panel de MCPEmails, abre **Bandejas de entrada** y luego **Conectar bandeja**. Elige **IMAP / SMTP** y después la opción de introducir las credenciales. Comprueba los nombres de servidor y los puertos con los ajustes de tu proveedor. Usa la contraseña del buzón o una contraseña de aplicación, según lo que se exija. En los ajustes avanzados puedes indicar un nombre de usuario distinto o elegir solo recepción.

La [página del conector IMAP para ChatGPT](/connect/imap/chatgpt) explica cada campo, e [IONOS](/connect/ionos/chatgpt) y [STRATO](/connect/strato/chatgpt) tienen páginas con sus propios nombres de servidor. Todos los demás proveedores están en las [guías de configuración](/connect) y en la [matriz de proveedores](/docs/providers).

Conecta más de un buzón si tu plan lo permite. ChatGPT los descubre con \`inbox_list\`, así que nunca pegas un id de buzón en un prompt.

## Paso 3: Abre Any Mailbox en ChatGPT

[**Abre Any Mailbox en ChatGPT**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) y selecciona **Connect** (o antes **Install plugin**, si lo ves). Si no has iniciado sesión, ChatGPT te pide que entres y te devuelve a la misma página. El enlace también funciona en el móvil. En la app de escritorio, abre **Plugins** en la barra lateral y busca Any Mailbox.

En un espacio de trabajo Business o Enterprise, puede que un administrador tenga que permitir Any Mailbox antes. Si el espacio de trabajo no lo permite, un administrador puede añadir MCPEmails como servidor MCP personalizado. OpenAI ofrece los [servidores MCP personalizados](https://help.openai.com/en/articles/12584461) a los espacios de trabajo Business, Enterprise y Edu, solo en chatgpt.com:

1. En chatgpt.com, abre **Plugins**, selecciona el botón del signo más y elige **Add custom MCP server**.
2. Llámalo MCPEmails y pega esta URL en **Connection**:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. Elige **OAuth**, marca **I understand and want to continue** y haz clic en **Create as a plugin**.
4. Inicia sesión con MCPEmails y aprueba.
5. En un chat, escribe **@** y elige MCPEmails. La elección vale para ese mensaje, así que vuelve a mencionar MCPEmails con @ cuando una pregunta posterior necesite tu correo.

OpenAI cambia estos menús de sitio de vez en cuando, así que consulta la [página de configuración de ChatGPT](/docs/chatgpt) para ver la ruta actual.

## Paso 4: Limita ChatGPT al buzón de trabajo

La pantalla de consentimiento es nuestra, no de OpenAI. Para ChatGPT se abre en **Acceso completo**, porque ChatGPT no vuelve más tarde a pedir más acceso. Para una primera conexión, elige **Solo lectura** y bandejas concretas, desmarca todos los buzones salvo la dirección de trabajo y haz clic en **Permitir acceso**. **Solo lectura** basta para clasificar, resumir y encontrar cosas, y deja fuera toda acción irreversible. **Personalizar permisos** muestra los nueve permisos (leer, buscar, enviar, carpetas, eliminar, borradores, contactos, programación y automatizaciones).

Conceder de menos tiene arreglo. Cuando una herramienta necesita un permiso que le falta a la conexión de ChatGPT, el resultado de la herramienta indica cuál falta y pide a ChatGPT que vuelva a conectarse. El propietario de la bandeja también puede exigir [aprobación humana](/blog/approve-ai-agent-email-sends) en el panel, lo que retiene cada envío, respuesta, reenvío, envío de borrador y envío programado hasta que una persona lo libera.

## Paso 5: Compruébalo con un mensaje

Envía un mensaje de prueba a la dirección de trabajo desde Outlook o el webmail con un asunto único, y luego prueba esto en un chat nuevo.

> Busca solo en orders@example.com «Pedido de prueba 218». Muestra el remitente, la fecha y el asunto. Deja el mensaje donde está y no hagas ningún cambio.

Si ChatGPT responde sin mirar tu correo, escribe **@** y elige Any Mailbox. Cuando la búsqueda funcione, prueba:

- «Busca la factura de Stripe del mes pasado y dime el importe.»
- «Redacta una respuesta al último mensaje de Alex, pero déjala como borrador.»
- «Muéstrame los boletines de esta semana que podría archivar y espera mi confirmación.»

Para rutinas repetibles, empieza por la [guía de triaje de la bandeja de entrada](/blog/ai-agent-triage-summarize-inbox) o la [colección de prompts de flujo de trabajo](/blog/ai-agent-email-workflows-and-prompts).

## Lo que ChatGPT puede hacer una vez conectado

Prueba estas tareas en orden. Cada una requiere los permisos correspondientes.

- **Solo lectura**. Pregunta qué bandejas están conectadas y luego busca en una dirección un remitente y un asunto. Pide el texto de un adjunto compatible.
- **Estándar**. Guarda una respuesta como borrador y revísala en tu app de correo. Enviar también requiere SMTP.
- **Acceso completo o permisos personalizados**. Mueve un mensaje a una carpeta existente o programa una respuesta. Revisa los ajustes de aprobación de la bandeja antes de confiar en la entrega automática.

Un límite que conviene tener en cuenta: dentro de un chat, ChatGPT comprueba si hay correo nuevo cuando se lo pides, no en el momento en que llega un mensaje. Nada en el conector despierta a ChatGPT por su cuenta. (Tu propio código sí puede recibir avisos: los espacios de trabajo Pro y Business pueden añadir en Claves de API un webhook que llama a tu URL cuando llega correo nuevo.)

## Problemas comunes

- **ChatGPT responde sin tocar tu correo.** Escribe **@** y selecciona **Any Mailbox**, o el nombre que le pusiste a tu servidor personalizado.
- **Any Mailbox no se puede instalar en tu espacio de trabajo.** En un espacio de trabajo Business o Enterprise, un administrador decide qué plugins pueden usar los miembros. Pídele que lo permita.
- **No aparece la opción de añadir un servidor MCP personalizado.** Los servidores MCP personalizados se añaden en chatgpt.com desde un navegador, no en las apps del móvil, y OpenAI los ofrece a los espacios de trabajo Business, Enterprise y Edu. En un espacio de trabajo Business solo puede crearlo un administrador o propietario.
- **El proveedor rechaza tu contraseña.** Revisa el nombre de usuario y si tu proveedor exige una contraseña de aplicación. Algunos proveedores solo la emiten cuando la verificación en dos pasos está activada.
- **Una conexión IMAP personalizada agota el tiempo de espera.** Confirma el host, el puerto y el modo TLS. El puerto 993 suele usar TLS implícito; el puerto 143 suele usar STARTTLS.
- **ChatGPT se conecta pero no ve correo.** Comprueba que la bandeja esté activa en el panel, confirma que la conexión tiene \`read:email\` y pide a ChatGPT que llame primero a \`inbox_list\`.
- **ChatGPT lee el correo pero no puede enviar.** Comprueba que SMTP esté conectado en ese buzón y que la conexión tenga permiso de envío. Si la bandeja exige aprobación, busca un envío retenido en Aprobaciones, en el panel.

## Preguntas frecuentes

**¿Puedo conectar el correo de mi empresa a ChatGPT?**
Sí. Conecta el buzón a MCPEmails, abre Any Mailbox en ChatGPT e inicia sesión. Funciona con una dirección de tu propio dominio tanto si el buzón está en un proveedor de hosting como en Google Workspace o en Microsoft 365.

**¿ChatGPT funciona con correo IMAP?**
Por sí solo, no. Los plugins de correo del propio ChatGPT son para Gmail, Outlook e iCloud Mail. Any Mailbox conecta cualquier buzón que hable IMAP y SMTP.

**¿Necesito una clave de API para ChatGPT?**
No. Any Mailbox inicia sesión con OAuth, y un servidor MCP personalizado también cuando eliges OAuth. Las claves de API son para scripts y para clientes que no pueden abrir un inicio de sesión en el navegador. OpenAI Codex tiene su propia [página de configuración](/docs/codex).

**¿Se almacena mi correo en los servidores de MCPEmails?**
MCPEmails obtiene los mensajes de tu proveedor cuando se piden. Cifra las credenciales del buzón y puede conservar el contenido necesario para funciones como las aprobaciones pendientes y los envíos programados. ChatGPT recibe los resultados de las herramientas según los ajustes de datos de tu espacio de trabajo.

**¿Cuánto cuesta?**
El plan gratuito cubre un buzón conectado. Los planes de pago añaden buzones; consulta la [página de precios](/pricing).

## Siguiente paso

[Empieza gratis](/signup), añade el buzón y abre Any Mailbox en ChatGPT. Pregúntale a qué bandejas tiene acceso. Para otros buzones, consulta la [guía de configuración de ChatGPT](/docs/chatgpt) o la [referencia de herramientas](/docs).`,
};

export default translation;
