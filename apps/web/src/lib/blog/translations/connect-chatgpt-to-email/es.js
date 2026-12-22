const translation = {
  title: 'Conecta ChatGPT a tu correo: Yahoo, iCloud, Outlook e IMAP',
  description:
    'Paso a paso: conecta Gmail, Outlook, iCloud, Fastmail o cualquier buzón IMAP a ChatGPT con un conector MCP, y a OpenAI Codex con una clave limitada. Sin almacenar correo.',
  coverAlt:
    'Conecta ChatGPT y OpenAI Codex a Gmail, Outlook, iCloud, Fastmail y correo IMAP con MCPEmails',
  content: `ChatGPT no puede llegar a un buzón por su cuenta. Necesita un servidor MCP delante de tu correo, y MCPEmails es ese servidor: conecta una bandeja una vez, apunta ChatGPT a una sola URL y obtendrá las mismas herramientas de correo, esté tu correo en Gmail, Outlook o Microsoft 365, iCloud, Fastmail, Yahoo, Zoho o un servidor IMAP autoalojado.

Aquí intervienen dos superficies de OpenAI que se autentican de forma distinta. ChatGPT ejecuta un flujo OAuth en el navegador, así que no hay ninguna clave de API que pegar. OpenAI Codex se ejecuta en tu terminal y usa una clave limitada como token bearer. Mismo endpoint, mismas herramientas.

**Ir a:** [Configuración de ChatGPT](#paso-2-agrega-el-conector-en-chatgpt) · [OpenAI Codex](#openai-codex-en-la-terminal) · [Problemas comunes](#problemas-comunes)

## Cómo conectar el correo del trabajo a ChatGPT

Comprueba qué aplicaciones permite tu empresa. Si ChatGPT ya tiene una aplicación de correo autorizada, pruébala con un mensaje de prueba. Para una dirección alojada fuera de Google o Microsoft, [identifica al proveedor](/connect/custom-domain), conecta el buzón receptor en el paso 1 y sigue la configuración del paso 2.

Limita el acceso a una cuenta de trabajo. Envíate un mensaje desde el correo web y sustituye la dirección de ejemplo por la tuya.

> Busca «Prueba de pedido 218» solo en pedidos@example.com. Muestra remitente, fecha y asunto. No cambies nada.

Si pedidos@ reenvía el correo a tu cuenta personal, conectar esa cuenta podría exponer otros mensajes. Pide a TI un buzón independiente antes de [compartir las consultas](/for/customer-support).

## Lo que necesitas

- **Un plan de pago de ChatGPT, en la web.** La [página de ayuda de OpenAI sobre servidores MCP personalizados](https://help.openai.com/en/articles/12584461) los ofrece para los espacios de trabajo Business y Enterprise/Edu en chatgpt.com, con herramientas de lectura y obtención solo en Pro; no menciona Go ni Plus. No se puede añadir uno desde la app móvil. En Business y Enterprise, un administrador o propietario lo añade y lo publica para el espacio de trabajo.
- **Una cuenta gratuita de MCPEmails.** [Créala aquí](/signup). El plan Gratis admite una bandeja conectada y no pide tarjeta.
- **Un buzón.** Gmail, Outlook o Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex o cualquier servicio que hable IMAP y SMTP.

Si tu plan de ChatGPT no permite añadir un servidor MCP personalizado, la misma bandeja y la misma URL ya funcionan en [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) y los demás [clientes compatibles](/docs/clients).

## Paso 1: Conecta tu bandeja a MCPEmails

En el panel de MCPEmails, abre **Bandejas de entrada**, luego **Conectar bandeja**, y elige tu proveedor.

### Gmail y Google Workspace

Gmail se conecta con una contraseña de aplicación de Google sobre IMAP. Activa la verificación en dos pasos, crea la contraseña de aplicación en myaccount.google.com/apppasswords y pega las 16 letras con tu dirección de Gmail completa; tu contraseña normal de Google no funciona. Un administrador de Google Workspace puede desactivar las contraseñas de aplicación para el dominio, así que pregúntale si no ves la opción. La [guía de Gmail](/blog/connect-gmail-to-claude) tiene los pasos.

### iCloud, Fastmail, Yahoo y Zoho

Estos proveedores piden una contraseña específica de aplicación, no la que escribes en la web. Créala en el proveedor, elige el proveedor en MCPEmails y pégala. La [guía de iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude) tiene los pasos exactos.

### Outlook y Microsoft 365

Outlook se conecta con Iniciar sesión con Microsoft, no con una contraseña de aplicación: elige **Outlook**, haz clic en **Conectar con Microsoft** y aprueba. Las cuentas personales de Outlook.com, Hotmail, Live y MSN se conectan directamente. Las cuentas de trabajo o educativas de Microsoft 365 pueden necesitar antes que un administrador de TI apruebe la aplicación una sola vez para toda la organización; el panel te da un enlace para enviárselo. La [guía de Outlook y Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) tiene los detalles.

### Cualquier otro buzón IMAP

Elige **IMAP** e introduce la dirección y la contraseña de aplicación. Los ajustes habituales se detectan automáticamente; un dominio personalizado puede requerir el host, el puerto y el modo de seguridad de tu proveedor. La [matriz de proveedores](/docs/providers) indica qué admite cada uno, y hay una página por proveedor en la sección [conectar](/connect), incluidas [Gmail](/connect/gmail), [Outlook](/connect/outlook), [Microsoft 365](/connect/office365), [iCloud](/connect/icloud) e [IMAP genérico](/connect/imap).

Conecta más de un buzón si tu plan lo permite. ChatGPT los descubre con \`inbox_list\`, así que nunca pegas un identificador de buzón en un prompt.

## Paso 2: Agrega el conector en ChatGPT

**La vía más rápida: el directorio de plugins.** Desde el 16 de noviembre de 2026, MCPEmails está en el directorio de plugins de ChatGPT como **Any Mailbox**. En ChatGPT, abre **Plugins**, busca Any Mailbox, haz clic en **Install plugin** y luego en **Connect**, e inicia sesión en MCPEmails. Any Mailbox se instala en todos los planes de ChatGPT, incluidos Free, Go y Plus. En un espacio de trabajo Business o Enterprise, puede que un administrador tenga que permitirlo antes. Si tu espacio de trabajo no lo permite, añade un servidor MCP personalizado con los pasos de abajo.

1. En chatgpt.com, abre **Plugins**, luego **Personal**, y haz clic en **Add** arriba a la derecha.
2. Elige **Add custom MCP server** y ponle de nombre MCPEmails.
3. En **Connection**, pega esta URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Elige **OAuth**, marca **I understand and want to continue** y haz clic en **Create as a plugin**.
5. Inicia sesión con MCPEmails y aprueba.
6. En un chat, escribe **@** y elige MCPEmails. La selección vale para ese mensaje, así que vuelve a mencionar MCPEmails con @ cuando una pregunta posterior necesite tu correo.

Elige OAuth, no la opción sin autenticación. Este servidor rechaza las llamadas anónimas, así que un conector creado sin autenticación parece correcto durante la configuración y falla en su primera llamada a una herramienta, que es el orden más confuso posible. Con OAuth, ChatGPT se registra solo y completa un flujo de código de autorización con PKCE: no hay ningún ID de cliente que crear ni ningún secreto de cliente en ninguna parte. OpenAI cambia estos menús de vez en cuando, así que consulta la [página de configuración de ChatGPT](/docs/chatgpt) para ver la ruta actual.

## Paso 3: Aprueba solo los permisos necesarios

La pantalla de consentimiento es nuestra, no de OpenAI. Para ChatGPT se abre en **Acceso completo**, porque ChatGPT no vuelve más tarde a pedir más acceso. Si quieres un nivel más limitado, elígelo antes de hacer clic en **Permitir acceso**: **Solo lectura** basta para clasificar, resumir y encontrar cosas, y deja fuera toda acción irreversible. **Personalizar permisos** muestra los nueve permisos (leer, buscar, enviar, carpetas, eliminar, borradores, contactos, programación y automatizaciones). Además, la pantalla deja acceder por defecto a todas las bandejas del espacio de trabajo, incluidas las que conectes más adelante; elige ahí bandejas concretas para limitarlo.

Conceder de menos tiene arreglo. Cuando una herramienta necesita un permiso que le falta a la conexión de ChatGPT, el resultado de la herramienta indica cuál falta y pide a ChatGPT que vuelva a conectarse. El propietario de la bandeja también puede exigir [aprobación humana](/blog/approve-ai-agent-email-sends) en el panel, lo que retiene cada envío, respuesta, reenvío, envío de borrador y envío programado hasta que una persona lo libera.

## Paso 4: Dale a ChatGPT una primera tarea segura

Empieza en modo de solo lectura:

> Resume mis tres correos no leídos más recientes y marca todo lo que necesite respuesta hoy. No envíes, muevas ni elimines nada.

ChatGPT encuentra primero la bandeja y después lee solo los mensajes que necesita. Cuando eso funcione, prueba:

- «Busca la factura de Stripe del mes pasado y dime el importe.»
- «Redacta una respuesta al último mensaje de Alex, pero déjala como borrador.»
- «Muéstrame los boletines de esta semana que podría archivar y espera mi confirmación.»

Para rutinas repetibles, empieza por la [guía de triaje de la bandeja de entrada](/blog/ai-agent-triage-summarize-inbox) o la [colección de prompts de flujo de trabajo](/blog/ai-agent-email-workflows-and-prompts).

## Lo que ChatGPT puede hacer una vez conectado

MCPEmails entrega a ChatGPT herramientas concretas en vez de una contraseña o una conexión IMAP en bruto:

- **Leer y buscar:** \`email_read\` cubre list, read, read_batch, search y attachment. La búsqueda usa campos estructurados como remitente, asunto, fecha y estado de no leído, y las etiquetas de Gmail aparecen como carpetas.
- **Enviar, responder y reenviar:** \`email_compose\` envía a través de tu propio proveedor y tu propia dirección.
- **Organizar:** \`email_organize\`, \`email_search_and_move\` y \`email_delete\`.
- **Borradores, carpetas y programación:** \`draft\`, \`draft_list\`, \`folder\`, \`folder_list\`, \`schedule\` y \`schedule_list\`.
- **El resto:** \`contact_search\`, \`signature_get\`, \`signature_set\`, además de \`automation\` y \`automation_read\` para reglas recurrentes.

Un límite que conviene tener en cuenta: dentro de un chat, ChatGPT comprueba el correo nuevo cuando se lo pides, no en el instante en que llega un mensaje. Nada en el conector despierta a ChatGPT por sí solo. (Tu propio código sí puede despertarse: los espacios de trabajo Pro y Business pueden añadir un webhook en Claves de API que hace un POST a tu URL cuando llega correo nuevo.)

## OpenAI Codex en la terminal

Codex es una superficie distinta de los conectores de ChatGPT, y ahí el flujo OAuth del navegador no es el camino. Un cliente de terminal se autentica con un token bearer:

1. En el panel, abre **Claves de API** y crea una clave marcando solo los permisos que ese agente necesita.
2. Cópiala de inmediato. La clave empieza por \`mcpe_\` seguido de 64 caracteres hexadecimales y solo se muestra una vez.
3. Registra \`https://mcpemails.com/api/mcp\` como servidor MCP con transporte Streamable HTTP en la configuración MCP del propio Codex, pasando la clave en una cabecera \`Authorization: Bearer\`.

Las conexiones con clave y las conexiones OAuth llegan al mismo endpoint y ven el mismo catálogo de herramientas. La única diferencia es de dónde salió el token. Para comprobar antes el endpoint, la [guía de HTTP en bruto](/docs/curl) incluye una llamada \`tools/list\` de una línea, y [OAuth frente a claves de API](/blog/oauth-vs-api-keys-ai-email-access) explica cuándo conviene cada camino.

Limita bien la clave. Solo lectura suele ser lo correcto para un agente de programación: uno que puede resumir un hilo de soporte es útil, y uno que puede enviar correo sin supervisión es otra categoría de riesgo.

## Problemas comunes

- **No aparece la opción de añadir un servidor MCP personalizado.** Los servidores MCP personalizados se añaden en chatgpt.com desde un navegador, no en la app móvil. OpenAI los ofrece para Business y Enterprise/Edu, con herramientas de lectura y obtención solo en Pro, así que en un espacio de trabajo Business o Enterprise puede que tenga que añadirlo un administrador o propietario.
- **El conector falla en su primera llamada a una herramienta.** Probablemente se creó sin autenticación. Bórralo y vuelve a crearlo con OAuth.
- **El conector está creado, pero ChatGPT responde sin tocar tu correo.** No elegiste MCPEmails para ese mensaje. Escribe **@**, elige MCPEmails y vuelve a preguntar.
- **El proveedor rechaza tu contraseña.** Usa una contraseña de aplicación generada por el proveedor, no la de inicio de sesión web. Algunos proveedores solo la emiten con la autenticación de dos factores activada.
- **Una conexión IMAP personalizada agota el tiempo de espera.** Confirma el host, el puerto y el modo TLS. El puerto 993 suele usar TLS implícito; el 143 suele usar STARTTLS.
- **ChatGPT se conecta pero no ve correo.** Comprueba que la bandeja esté activa en el panel, confirma que la conexión tiene \`read:email\` y pide a ChatGPT que llame primero a \`inbox_list\`.

## Preguntas frecuentes

**¿Puede ChatGPT leer y enviar mi correo?**
Con un conector MCP personalizado, sí: leer, buscar, enviar, responder, reenviar, organizar y programar, siempre limitado a los permisos que apruebes durante la configuración.

**¿Necesito una clave de API para ChatGPT?**
No. Elige OAuth y ChatGPT se registra solo y completa el flujo. Las claves de API son para clientes que no pueden ejecutar un flujo de navegador, como Codex y los scripts.

**¿Codex se configura igual?**
No. Codex es una superficie de terminal, así que usa una clave de API limitada en una cabecera \`Authorization: Bearer\` en lugar del flujo OAuth del navegador. Mismo endpoint, mismas herramientas.

**¿Se almacena mi correo en los servidores de MCPEmails?**
No. Cada mensaje se obtiene en tiempo real de tu proveedor para la petición que lo pidió y después se descarta. Solo se conserva la credencial cifrada del proveedor. [Por qué importa no almacenar correo](/blog/why-email-never-stored-matters) explica el razonamiento.

**¿Cuánto cuesta?**
El plan Gratis incluye una bandeja conectada, con los límites que figuran en la [página de precios](/pricing). Los planes de pago añaden bandejas.

## Siguiente paso

[Empieza gratis](/signup), conecta una bandeja, añade \`https://mcpemails.com/api/mcp\` a ChatGPT y pídele que resuma tu correo no leído. La [página de configuración de ChatGPT](/docs/chatgpt) tiene la ruta actual; la [documentación](/docs) tiene la referencia completa de herramientas.`,
};

export default translation;
