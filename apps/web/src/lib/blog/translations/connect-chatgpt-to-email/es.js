const translation = {
  title: 'Conecta ChatGPT a tu correo: Yahoo, iCloud, Outlook e IMAP',
  description:
    'Paso a paso: conecta Gmail, Outlook, iCloud, Fastmail o cualquier buzón IMAP a ChatGPT con un conector MCP, y a OpenAI Codex desde la terminal. Sin almacenar correo.',
  coverAlt:
    'Conecta ChatGPT y OpenAI Codex a Gmail, Outlook, iCloud, Fastmail y correo IMAP con MCPEmails',
  content: `Para un buzón en tu propio dominio, usa el [conector IMAP para ChatGPT](/connect/imap/chatgpt). Añade la bandeja a MCPEmails y luego elige **Any Mailbox** en ChatGPT. Para Gmail u Outlook, comprueba si tu espacio de trabajo ya ofrece el acceso que necesitas.

Aquí intervienen dos superficies de OpenAI que se configuran de forma distinta. ChatGPT ejecuta un flujo OAuth en el navegador, así que no hay ninguna clave de API que pegar. OpenAI Codex se ejecuta en tu terminal y también inicia sesión en el navegador, tras un solo comando. Mismo endpoint, mismas herramientas.

**Ir a:** [Configuración de ChatGPT](#paso-2-agrega-el-conector-en-chatgpt) · [OpenAI Codex](#openai-codex-en-la-terminal) · [Problemas comunes](#problemas-comunes)

## Cómo conectar el correo del trabajo a ChatGPT

Empieza por comprobar qué aplicaciones permite tu empresa. Si ya tienes acceso a una aplicación de correo autorizada en ChatGPT, pruébala primero con un mensaje de prueba. Para una dirección como pedidos@example.com alojada fuera de Gmail u Outlook, [identifica a tu proveedor de correo](/connect/custom-domain) y conecta el buzón receptor en el paso 1. Elige la [conexión de ChatGPT](#paso-2-agrega-el-conector-en-chatgpt) que permita tu espacio de trabajo.

Limita la primera conexión a una sola bandeja de trabajo. Envía un mensaje de prueba desde Outlook o el correo web con un asunto único y luego prueba esto en un chat nuevo.

> Busca «Prueba de pedido 218» solo en pedidos@example.com. Muestra remitente, fecha y asunto. Deja el mensaje donde está y no cambies nada.

Si pedidos@ reenvía el correo a tu cuenta personal, conectar esa cuenta podría exponer también otros mensajes. Pide a TI un buzón independiente antes de [montar una cola compartida](/for/customer-support).

## Lo que necesitas

- **ChatGPT, en cualquier plan.** Any Mailbox se instala en todos los planes de ChatGPT, incluidos Free, Go y Plus. En un espacio de trabajo Business o Enterprise, puede que un administrador tenga que permitirlo antes. Los [servidores MCP personalizados](https://help.openai.com/en/articles/12584461) tienen requisitos aparte.
- **Una cuenta gratuita de MCPEmails.** [Créala aquí](/signup). El plan Gratis admite una bandeja conectada y no pide tarjeta.
- **Un buzón.** Gmail, Outlook o Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex o cualquier servicio que hable IMAP y SMTP.

Si tu espacio de trabajo de ChatGPT no permite ni Any Mailbox ni un servidor MCP personalizado, la misma bandeja y la misma URL ya funcionan en [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) y los demás [clientes compatibles](/docs/clients).

## Paso 1: Conecta tu bandeja a MCPEmails

En el panel de MCPEmails, abre **Bandejas de entrada**, luego **Conectar bandeja**, y elige tu proveedor.

### Gmail y Google Workspace

Gmail se conecta con una contraseña de aplicación de Google sobre IMAP. Activa la verificación en dos pasos, crea la contraseña de aplicación en myaccount.google.com/apppasswords y pega las 16 letras con tu dirección de Gmail completa; tu contraseña normal de Google no funciona. Un administrador de Google Workspace puede desactivar las contraseñas de aplicación para el dominio, así que pregúntale si no ves la opción. La [guía de Gmail](/blog/connect-gmail-to-claude) tiene los pasos.

### iCloud, Fastmail, Yahoo y Zoho

Estos proveedores piden una contraseña específica de aplicación, no la que escribes en la web. Créala en el proveedor, elige el proveedor en MCPEmails y pégala. Fastmail y Zoho también tienen un botón de inicio de sesión en su tarjeta: **Iniciar sesión con Fastmail** e **Iniciar sesión con Zoho**. La [guía de iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude) tiene los pasos exactos.

### Outlook y Microsoft 365

Outlook se conecta con Iniciar sesión con Microsoft, no con una contraseña de aplicación: elige **Outlook**, haz clic en **Conectar con Microsoft** y aprueba. Las cuentas personales de Outlook.com, Hotmail, Live y MSN se conectan directamente. Las cuentas de trabajo o educativas de Microsoft 365 pueden necesitar antes que un administrador de TI apruebe la aplicación una sola vez para toda la organización; el panel te da un enlace para enviárselo. La [guía de Outlook y Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) tiene los detalles.

### Cualquier otro buzón IMAP

Elige **IMAP / SMTP** y luego **Introducir credenciales**. Comprueba los nombres de servidor y los puertos con los ajustes de tu proveedor. Usa la contraseña del buzón o una contraseña de aplicación, según lo que exija. En **Configuración avanzada** puedes introducir un nombre de usuario distinto o elegir **Solo recibir**. Consulta la [matriz de proveedores](/docs/providers) y las [guías de configuración](/connect).

Conecta más de un buzón si tu plan lo permite. ChatGPT los descubre con \`inbox_list\`, así que nunca pegas un identificador de buzón en un prompt.

## Paso 2: Agrega el conector en ChatGPT

**La vía más rápida: el directorio de plugins.** Desde el 16 de noviembre de 2026, MCPEmails está en el directorio de plugins de ChatGPT como **Any Mailbox**. Abre [Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) en ChatGPT. El enlace también funciona en el móvil. En la app de escritorio, abre **Plugins** en la barra lateral y busca Any Mailbox. Elige **Install plugin** si aparece y luego **Connect** cuando te lo pida, e inicia sesión en MCPEmails. Any Mailbox se instala en todos los planes de ChatGPT, incluidos Free, Go y Plus. En un espacio de trabajo Business o Enterprise, puede que un administrador tenga que permitirlo antes. Si tu espacio de trabajo no lo permite, añade un servidor MCP personalizado con los pasos de abajo.

1. En chatgpt.com, abre **Plugins**, pulsa el botón del signo más y elige **Add custom MCP server**. En un espacio de trabajo Business lo hace un administrador o propietario.
2. Ponle de nombre MCPEmails.
3. En **Connection**, pega esta URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Elige **OAuth**, marca **I understand and want to continue** y haz clic en **Create as a plugin**.
5. Inicia sesión con MCPEmails y aprueba.
6. Instala el plugin que acabas de crear, abre un chat nuevo, escribe **@** y elige MCPEmails. La selección vale para ese mensaje, así que vuelve a mencionar MCPEmails con @ cuando una pregunta posterior necesite tu correo.

Elige OAuth, no la opción sin autenticación. Este servidor rechaza las llamadas anónimas, así que un conector creado sin autenticación parece correcto durante la configuración y falla en su primera llamada a una herramienta, que es el orden más confuso posible. Con OAuth, ChatGPT se registra solo y completa un flujo de código de autorización con PKCE: no hay ningún ID de cliente que crear ni ningún secreto de cliente en ninguna parte. OpenAI cambia estos menús de vez en cuando, así que consulta la [página de configuración de ChatGPT](/docs/chatgpt) para ver la ruta actual.

## Paso 3: Aprueba solo los permisos necesarios

La pantalla de consentimiento es nuestra, no de OpenAI. Para ChatGPT se abre en **Acceso completo**, porque ChatGPT no vuelve más tarde a pedir más acceso. Si quieres un nivel más limitado, elígelo antes de hacer clic en **Permitir acceso**: **Solo lectura** basta para clasificar, resumir y encontrar cosas, y deja fuera toda acción irreversible. **Personalizar permisos** muestra los nueve permisos (leer, buscar, enviar, carpetas, eliminar, borradores, contactos, programación y automatizaciones). Además, la pantalla deja acceder por defecto a todas las bandejas del espacio de trabajo, incluidas las que conectes más adelante; elige ahí bandejas concretas para limitarlo.

Conceder de menos tiene arreglo. Cuando una herramienta necesita un permiso que le falta a la conexión de ChatGPT, el resultado de la herramienta indica cuál falta y pide a ChatGPT que vuelva a conectarse. Un propietario o administrador del espacio de trabajo también puede exigir [aprobación humana](/blog/approve-ai-agent-email-sends) poniendo una bandeja en **Revisar antes de enviar** en el panel, lo que retiene cada envío, respuesta, reenvío, envío de borrador y envío programado hasta que una persona con la sesión iniciada lo aprueba.

## Paso 4: Dale a ChatGPT una primera tarea segura

Empieza en modo de solo lectura:

> Resume mis tres correos no leídos más recientes y marca todo lo que necesite respuesta hoy. No envíes, muevas ni elimines nada.

ChatGPT encuentra primero la bandeja y después lee solo los mensajes que necesita. Cuando eso funcione, prueba:

- «Busca la factura de Stripe del mes pasado y dime el importe.»
- «Redacta una respuesta al último mensaje de Alex, pero déjala como borrador.»
- «Muéstrame los boletines de esta semana que podría archivar y espera mi confirmación.»

Para rutinas repetibles, empieza por la [guía de triaje de la bandeja de entrada](/blog/ai-agent-triage-summarize-inbox) o la [colección de prompts de flujo de trabajo](/blog/ai-agent-email-workflows-and-prompts).

## Lo que ChatGPT puede hacer una vez conectado

Prueba estas tareas en orden. Cada una requiere los permisos correspondientes.

- **Solo lectura**. Pregunta qué bandejas están conectadas y luego busca en una dirección por remitente y asunto. Pide el texto de un adjunto compatible.
- **Estándar**. Guarda una respuesta como borrador y revísala en tu aplicación de correo. Enviar también requiere SMTP.
- **Acceso completo o permisos personalizados**. Mueve un mensaje a una carpeta existente o programa una respuesta. Comprueba la regla de envío de la bandeja antes de confiar en la entrega automática.

Un límite que conviene tener en cuenta: dentro de un chat, ChatGPT comprueba el correo nuevo cuando se lo pides, no en el instante en que llega un mensaje. Nada en el conector despierta a ChatGPT por sí solo. (Tu propio código sí puede despertarse: los espacios de trabajo Pro y Business pueden añadir un webhook en Claves de API que hace un POST a tu URL cuando llega correo nuevo.)

## OpenAI Codex en la terminal

Codex es una superficie distinta de ChatGPT en la web y se configura con un comando. La terminal ahora inicia sesión con el navegador, así que no hay ninguna clave que crear:

1. Ejecuta \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`. Codex detecta que el servidor admite OAuth y abre tu navegador.
2. Inicia sesión en MCPEmails, elige en la pantalla de consentimiento cuánto acceso tendrá Codex y haz clic en **Permitir acceso**.
3. Si el navegador no se ha abierto, ejecuta \`codex mcp login mcpemails\`.

En una máquina sin navegador, la vía sigue siendo una clave en una cabecera Bearer. En el panel, abre **Claves de API** y crea una clave marcando solo los permisos que ese agente necesita. Guárdala en una variable de entorno y pasa el nombre de esa variable a \`codex mcp add\` con \`--bearer-token-env-var\`. Codex envía entonces la clave en la cabecera \`Authorization: Bearer\`. Las conexiones con clave y las conexiones OAuth llegan al mismo endpoint y ven el mismo catálogo de herramientas. La única diferencia es de dónde salió el token. Para comprobar antes el endpoint, la [guía de HTTP en bruto](/docs/curl) incluye una llamada \`tools/list\` de una línea, y [OAuth frente a claves de API](/blog/oauth-vs-api-keys-ai-email-access) explica cuándo conviene cada camino.

Limita bien el acceso. Solo lectura suele ser lo correcto para un agente de programación: uno que puede resumir un hilo de soporte es útil, y uno que puede enviar correo sin supervisión es otra categoría de riesgo.

## Problemas comunes

- **No aparece la opción de añadir un servidor MCP personalizado.** Los servidores MCP personalizados se añaden en chatgpt.com desde un navegador, no en la app móvil. OpenAI los ofrece solo a los espacios de trabajo Business, Enterprise y Edu, y en un espacio de trabajo Business lo crea un administrador o propietario. En los demás planes, usa Any Mailbox.
- **El conector falla en su primera llamada a una herramienta.** Probablemente se creó sin autenticación. Bórralo y vuelve a crearlo con OAuth.
- **El conector está creado, pero ChatGPT responde sin tocar tu correo.** Escribe **@** y selecciona **Any Mailbox**, o el nombre que elegiste para tu servidor personalizado.
- **El proveedor rechaza tu contraseña.** Comprueba el nombre de usuario y si tu proveedor exige una contraseña de aplicación. Algunos proveedores solo la emiten con la autenticación de dos factores activada.
- **Una conexión IMAP personalizada agota el tiempo de espera.** Confirma el host, el puerto y el modo TLS. El puerto 993 suele usar TLS implícito; el 143 suele usar STARTTLS.
- **ChatGPT se conecta pero no ve correo.** Comprueba que la bandeja esté activa en el panel, confirma que la conexión tiene \`read:email\` y pide a ChatGPT que llame primero a \`inbox_list\`.

## Preguntas frecuentes

**¿Puede ChatGPT leer y enviar mi correo?**
Con el plugin Any Mailbox o un servidor MCP personalizado, sí: leer, buscar, enviar, responder, reenviar, organizar y programar, siempre limitado a los permisos que apruebes durante la configuración.

**¿Necesito una clave de API para ChatGPT?**
No. Elige OAuth y ChatGPT se registra solo y completa el flujo. Las claves de API son para los scripts y para las máquinas sin navegador.

**¿Codex se configura igual?**
No. Codex se configura desde la terminal: ejecuta \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\` y Codex abre el navegador para el mismo inicio de sesión. Una clave de API limitada en una cabecera \`Authorization: Bearer\` es para las máquinas sin navegador. Mismo endpoint, mismas herramientas.

**¿Se almacena mi correo en los servidores de MCPEmails?**
MCPEmails obtiene los mensajes de tu proveedor cuando se piden. Cifra las credenciales del buzón y puede conservar el contenido que necesitan funciones como las aprobaciones pendientes y los envíos programados. ChatGPT recibe los resultados de las herramientas según los ajustes de datos de tu espacio de trabajo.

**¿Cuánto cuesta?**
El plan Gratis incluye una bandeja conectada, con los límites que figuran en la [página de precios](/pricing). Los planes de pago añaden bandejas.

## Siguiente paso

[Empieza gratis](/signup), añade el buzón y abre Any Mailbox en ChatGPT. Pregúntale a qué bandejas puede acceder. Consulta la [guía de configuración de ChatGPT](/docs/chatgpt) o la [referencia de herramientas](/docs).`,
};

export default translation;
