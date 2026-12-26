const translation = {
  title: 'Conecta Claude a tu correo: iCloud, Apple Mail, Yahoo, IMAP',
  description:
    'Cómo conectar Claude a iCloud, Yahoo, Outlook o cualquier bandeja IMAP por MCP, incluidas las cuentas que lees en Apple Mail. Unos dos minutos, sin código, nada almacenado.',
  coverAlt:
    'Conecta Claude a Gmail, Outlook, iCloud, Fastmail, Yahoo, Zoho y correo IMAP con MCPEmails',
  content: `Para conectar Claude a tu correo, conecta el buzón a MCPEmails una vez, luego añade MCPEmails a Claude con un botón e inicia sesión. Funciona con iCloud, Yahoo, Outlook, Gmail, Fastmail, Zoho y cualquier otro buzón IMAP, incluidas las cuentas que lees en Apple Mail. Los conectores propios de Claude cubren Gmail y Microsoft 365; MCPEmails añade los demás proveedores, reúne varios buzones en un mismo chat y te deja exigir aprobación antes de un envío.

No hay código que escribir, ningún SDK que instalar ni clave de API que usar cuando te conectas mediante el flujo OAuth de Claude. El correo se obtiene en tiempo real de tu proveedor para cada solicitud y MCPEmails no lo almacena.

**Ve a tu proveedor:** [Gmail](#gmail-y-google-workspace) · [iCloud](#icloud-mail) · [Apple Mail](#apple-mail) · [Fastmail](#fastmail) · [Outlook](#outlook-y-microsoft-365) · [Yahoo, Zoho, Yandex o IMAP personalizado](#yahoo-zoho-yandex-e-imap-personalizado)

## Cómo conectar el correo de empresa a Claude

Confirma que tu empresa permite usar Claude con este buzón. Comprueba [dónde se aloja el correo](/connect/custom-domain) aunque lo leas en Outlook. Quizá necesites los ajustes IMAP de tu proveedor. [Microsoft 365](/connect/office365) usa el inicio de sesión de Microsoft.

Conecta el buzón en el paso 1 y limita el acceso al espacio y la dirección correctos en el paso 2. Pide a Claude que muestre las direcciones sin abrir mensajes. Revisa los permisos si aparece una dirección inesperada.

Consulta [cómo usar varias cuentas de Microsoft 365 en Claude](/blog/multiple-microsoft-365-accounts-in-claude) o [cómo compartir buzones en equipo](/for/teams).

## Lo que necesitas

- **Claude** en la web (claude.ai), en Claude Desktop o en el móvil. Todos los planes de Claude pueden añadir conectores personalizados: Free permite uno, y Pro, Max y Ultra permiten más.
- Una cuenta gratuita de **MCPEmails**: [créala aquí](/signup).
- Una bandeja de correo. Outlook se conecta con Iniciar sesión con Microsoft. Gmail, iCloud, Fastmail (o iniciando sesión con Fastmail), Yahoo, Zoho (o iniciando sesión con Zoho) y la mayoría de los demás proveedores usan una contraseña específica de aplicación.

## Paso 1: Conecta tu bandeja a MCPEmails

En el panel de MCPEmails, abre **Bandejas de entrada → Conectar bandeja** y elige tu proveedor.

### Gmail y Google Workspace

Elige **Gmail**, crea una contraseña de aplicación de Google en myaccount.google.com/apppasswords (Google solo la ofrece si la verificación en dos pasos está activada) y pega las 16 letras junto con tu dirección de Gmail completa. Tu contraseña normal de Google no funciona aquí, y puedes revocar la contraseña de aplicación cuando quieras. Consulta la [guía específica de Gmail](/blog/connect-gmail-to-claude) si un administrador de Workspace ha desactivado las contraseñas de aplicación en tu dominio. Consulta los [ajustes y límites de Gmail](/connect/gmail) y la [página de configuración de Google Workspace](/connect/google-workspace).

### iCloud Mail

Crea una contraseña específica de aplicación en tu cuenta de Apple, elige **iCloud** e introduce esa contraseña, no la normal de tu cuenta de Apple. La [guía de iCloud e IMAP](/blog/connect-icloud-fastmail-imap-to-claude) incluye los pasos exactos. Consulta también [Conectar iCloud Mail a Claude](/connect/icloud).

### Apple Mail

Apple Mail es una app de correo, así que Claude se conecta a la cuenta que hay detrás y no a la app. Una dirección de iCloud se conecta como se explica arriba. Una cuenta de Gmail, Outlook, Yahoo o del trabajo se conecta con su propio proveedor. Las carpetas guardadas solo En mi Mac no están en ningún servidor, así que Claude no puede verlas. No hace falta que nada se ejecute en tu Mac.

### Fastmail

Elige **Fastmail** y haz clic en **Iniciar sesión con Fastmail**, o crea en Fastmail una contraseña de aplicación con acceso a Mail y pégala en MCPEmails. Consérvala hasta que la prueba de conexión termine correctamente. Consulta los [ajustes de Fastmail para Claude](/connect/fastmail).

### Outlook y Microsoft 365

Outlook se conecta con Iniciar sesión con Microsoft, no con una contraseña de aplicación: elige **Outlook**, haz clic en **Conectar con Microsoft** y aprueba. Las cuentas personales de Outlook.com, Hotmail, Live y MSN se conectan directamente. Las cuentas de trabajo o educativas de Microsoft 365 pueden necesitar antes que un administrador de TI apruebe la aplicación una sola vez para toda la organización; el panel te da un enlace para enviárselo. La [guía de Outlook y Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) tiene los detalles. Consulta la [página de configuración de Outlook](/connect/outlook) o la [página de configuración de Microsoft 365](/connect/office365).

### Yahoo, Zoho, Yandex e IMAP personalizado

Yahoo, Zoho y Yandex tienen cada uno su propia tarjeta: crea una contraseña de aplicación en el proveedor, elige su tarjeta e introduce la dirección y la contraseña. Zoho también tiene **Iniciar sesión con Zoho**. Para cualquier otro servidor, elige **IMAP**. Los ajustes comunes se detectan automáticamente; los dominios personalizados pueden requerir el host, puerto y modo de seguridad IMAP/SMTP indicados por el proveedor. Los ajustes de cada uno están en las páginas de [Yahoo Mail](/connect/yahoo), [Zoho Mail](/connect/zoho), [Yandex Mail](/connect/yandex) e [IMAP personalizado](/connect/imap). También puedes ver [todos los proveedores compatibles](/connect).

Puedes conectar más de una bandeja. Claude los descubre con \`inbox_list\`, así que no tienes que pegar identificadores de buzón en un prompt.

¿Necesitas ayuda para cada proveedor? Consulta la [guía de configuración multiproveedor en dos minutos](/blog/connect-email-to-ai-agent-under-2-minutes), la [guía de Gmail](/blog/connect-gmail-to-claude) o la [guía de iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude).

## Paso 2: Añade MCPEmails a Claude

[**Añadir MCPEmails a Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) abre el formulario **Add custom connector** de Claude con la URL del servidor ya puesta. Claude avisa de que un enlace externo rellenó el formulario. Comprueba que la URL es la de abajo y sigue desde el paso 4.

- **En el móvil:** el mismo enlace funciona. Si la app de Claude se abre sin el formulario, abre el enlace en el navegador del móvil.
- **Team o Enterprise:** un Owner usa el mismo enlace. Abre el formulario de la organización, y el conector se ofrece después a todos los miembros.

Para añadirlo a mano en claude.ai o Claude Desktop:

1. Abre **Customize → Connectors**.
2. Haz clic en **+ Add** y después en **Add custom connector**.
3. Pega esta URL y escribe el nombre MCPEmails si el formulario lo pide:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Haz clic en **Continue**, deja la opción de inicio de sesión que detectó Claude y haz clic en **Add**. Algunas versiones del formulario tienen un segundo **Continue**.
5. Haz clic en **Connect** si Claude lo muestra; después inicia sesión en MCPEmails y elige cuánto acceso le das a Claude: **Solo lectura**, **Estándar** (añade el envío y los borradores) o **Acceso completo** (añade la programación, las carpetas y la eliminación). Con **Personalizado** activas o desactivas cada permiso por separado.
6. En un chat, haz clic en **+** abajo a la izquierda, elige **Connectors** y activa MCPEmails.

En un plan Team o Enterprise, un Owner añade el conector una vez en **Organization settings → Connectors**. Después, los miembros abren **Customize → Connectors**, buscan MCPEmails y hacen clic en **Connect**.

Ese es todo el proceso en Claude. OAuth limita la conexión a los permisos que aprobaste y puedes revocarla desde MCPEmails cuando quieras. Si usas un cliente sin OAuth, usa una clave de API con permisos limitados; [OAuth frente a claves de API](/blog/oauth-vs-api-keys-ai-email-access) explica esa opción. Para problemas específicos de Claude, consulta la [página de configuración de Claude](/docs/claude).

## Paso 3: Dale a Claude una primera tarea segura

Empieza con una solicitud de solo lectura:

> Resume mis tres correos no leídos más recientes y marca todo lo que necesite una respuesta hoy.

Claude primero encuentra la bandeja conectada y después lista y lee los mensajes relevantes. Cuando funcione, prueba:

- «Busca la factura de Stripe del mes pasado y dime el importe.»
- «Redacta una respuesta al último mensaje de Alex, pero no la envíes.»
- «Muéstrame los boletines de esta semana que puedo archivar.»
- «¿Qué acordé en mi hilo con Acme?»

Para rutinas repetibles, usa la [guía de triaje de la bandeja de entrada](/blog/ai-agent-triage-summarize-inbox) o las [formas de dejar que Claude gestione tu bandeja](/blog/best-ways-to-let-claude-manage-your-inbox).

## Lo que Claude puede hacer después de conectarse

MCPEmails ofrece a Claude herramientas de correo concretas, no una contraseña ni una conexión IMAP en bruto:

- **Leer y buscar:** \`email_read\` enumera mensajes, lee mensajes completos y busca correo por remitente, asunto, fecha, estado de no leído y otros campos estructurados. En Gmail, las etiquetas aparecen como carpetas.
- **Enviar, responder y reenviar:** \`email_compose\` envía a través de tu propio proveedor y dirección.
- **Organizar:** \`email_organize\` mueve, etiqueta, marca y archiva mensajes.
- **Trabajar con borradores, carpetas, programación y contactos:** \`draft\`, \`folder\`, \`schedule\` y \`contact_search\` cubren el resto de un flujo práctico de correo.

Claude lee tu correo llamando a herramientas: comprueba el correo nuevo cuando se lo pides, y nada entra en el chat por sí solo en el instante en que llega un mensaje. Si tu propio código necesita un push, los espacios de trabajo Pro y Business pueden añadir un webhook firmado de correo nuevo en Claves de API, dentro del panel.

## Solución de problemas de conexión y configuración de Claude

- **El proveedor rechaza la contraseña:** usa una contraseña de aplicación generada por el proveedor, no la contraseña con la que entras en la web. Regénérala después de activar la autenticación de dos factores si es necesario.
- **Una conexión IMAP personalizada agota el tiempo de espera:** confirma el host, el puerto y el modo TLS. El puerto 993 suele usar TLS implícito; el 143 suele usar STARTTLS.
- **Claude se conecta pero no ve el correo:** comprueba primero que la bandeja esté activa en MCPEmails, vuelve a conectar Claude y aprueba **read:email**. Pide a Claude que llame a **inbox_list** antes de leer mensajes.
- **Claude puede leer pero no enviar:** vuelve a conectarlo con **send:email** y verifica que la conexión con el proveedor admita SMTP o el envío nativo del proveedor.

Si sigues bloqueado, consulta la [matriz de proveedores](/docs/providers), abre la [guía de inicio](/docs#quickstart) y prueba una solicitud de solo lectura antes de activar el envío.

## ¿Es seguro conectar Claude al correo?

Sí, siempre que concedas solo el acceso necesario y mantengas a una persona implicada en las acciones salientes.

- **El correo no se almacena.** MCPEmails obtiene el contenido de cada mensaje en tiempo real y lo descarta tras entregarlo. Lo que conserva es la credencial cifrada necesaria para reconectar con tu proveedor, además de lo que necesita una función que uses, como un mensaje programado o un envío a la espera de aprobación.
- **Tu proveedor mantiene el control de la autenticación.** Outlook usa OAuth, así que MCPEmails nunca ve tu contraseña de Microsoft. Con Gmail y los demás proveedores que usan contraseña de aplicación, esa contraseña es una credencial aparte, no la contraseña de tu cuenta, y puedes revocarla cuando quieras.
- **Los permisos son explícitos.** Da acceso de solo lectura si Claude no debe enviar nunca. Añade el permiso de envío solo cuando lo necesites, y revoca cualquiera de los dos accesos cuando quieras.

Trata el cuerpo de cada correo como una entrada no fiable. Pide a Claude que redacte antes de enviar, revisa los mensajes externos y no dejes que las instrucciones dentro de un correo anulen tu intención. La [guía de seguridad para el acceso al correo](/blog/is-it-safe-to-give-ai-agent-email-access) explica el modelo de amenazas con más detalle.

## Preguntas frecuentes

**¿Puede Claude conectarse a Gmail, Outlook o iCloud?**  
Gmail se conecta con una contraseña de aplicación de Google, Outlook con Iniciar sesión con Microsoft e iCloud con una contraseña específica de aplicación. Una cuenta de trabajo o educativa de Microsoft 365 puede necesitar antes que un administrador de TI apruebe la aplicación una sola vez. MCPEmails también admite Fastmail e IMAP genérico, lo que cubre servicios como Yahoo y Zoho.

**¿Necesito una clave de API?**  
No para el flujo de conector OAuth de Claude. Pega la URL del endpoint e inicia sesión. Las claves de API son para clientes MCP sin OAuth integrado.

**¿Puede Claude enviar correo?**  
Sí, si concedes \`send:email\`. Empieza con acceso de solo lectura o pide primero borradores si quieres una revisión humana.

**¿MCPEmails almacena mi bandeja de entrada?**  
No. Los mensajes se leen en tiempo real de tu proveedor y se descartan. MCPEmails almacena la credencial cifrada necesaria para esas solicitudes en tiempo real, además de lo que necesita una función que uses, como un mensaje programado o un envío a la espera de aprobación.

## Siguiente paso

[Empieza gratis](/signup), conecta tu bandeja, añade \`https://mcpemails.com/api/mcp\` a Claude y pídele que resuma tu correo no leído. Consulta la [documentación](/docs) para ver la referencia completa de herramientas MCP y capacidades por proveedor.`,
};

export default translation;
