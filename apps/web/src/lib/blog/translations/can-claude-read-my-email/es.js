const translation = {
  title: '¿Puede Claude enviar correos y leer mi bandeja de entrada?',
  description:
    'Claude puede leer y enviar correos en Gmail y Outlook. Consulta cuándo pide permiso, qué controla el administrador y cómo conectar Yahoo o iCloud.',
  coverAlt:
    'Claude leyendo y enviando correo desde buzones de Gmail, Microsoft 365, Yahoo, iCloud e IMAP',
  content: `**Sí. Claude puede leer y enviar correos con sus conectores de Gmail y Microsoft 365.** En Gmail, Claude suele pedirte permiso antes de cada envío. En Outlook del trabajo o de un centro educativo, un administrador debe activar las herramientas de escritura para que Claude pueda enviar correos.

Consulta [cuándo puede enviar Claude sin preguntar](#puede-claude-enviar-correos-sin-preguntar) o [conecta Yahoo, iCloud u otro buzón IMAP](/docs/claude) con MCPEmails.

| Tu buzón | Cómo llega Claude a él | ¿Puede enviar Claude? |
| --- | --- | --- |
| Gmail | El conector de Gmail de Claude | Sí. Por defecto, Claude pregunta antes de cada envío |
| Outlook.com, Hotmail, Live | El conector de Microsoft 365 de Claude, en los planes Free, Pro, Max y Ultra | Sí, salvo mensajes con adjuntos |
| Microsoft 365 del trabajo o del centro educativo | El conector de Microsoft 365 de Claude, cuando un administrador lo aprueba | Solo después de que un administrador active las herramientas de escritura, y sin adjuntos |
| Yahoo, iCloud, IMAP, tu propio dominio | MCPEmails, añadido a Claude como conector personalizado | Sí, con el acceso que concedas |
| Varios proveedores en un mismo chat | MCPEmails | Sí, cada uno desde su propia dirección |

Esta página te ayuda a saber en qué caso estás. Los datos sobre los productos de Anthropic y Google se consultaron en sus propias páginas en octubre de 2026 y se volvieron a comprobar en diciembre de 2026. Esos productos cambian a menudo, así que cada sección enlaza la página en la que se apoya.

**Ir a:** [Gmail](#gmail-el-conector-propio-de-claude) · [Microsoft 365](#outlook-y-microsoft-365-cuentas-de-trabajo-y-cuentas-personales-en-los-planes-individuales) · [Lo que no cubren los conectores integrados](#lo-que-no-cubren-los-conectores-integrados) · [MCPEmails](#cómo-mcpemails-cubre-ese-hueco) · [Envío](#puede-claude-enviar-correos) · [Preguntas frecuentes](#preguntas-frecuentes)

## Gmail: el conector propio de Claude

El conector de Gmail de Claude aparece en el directorio de conectores de Claude como creado por Google, y funciona sobre el servidor MCP de Gmail de Google (\`gmailmcp.googleapis.com\`). Lo activas desde los ajustes de conectores de Claude e inicias sesión con tu cuenta de Google.

Lo que puede hacer, según el [artículo de ayuda de Anthropic](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors) y la [ficha del directorio](https://claude.com/connectors/gmail):

- **Leer y buscar** tu correo con preguntas en lenguaje natural, y leer hilos completos.
- **Redactar, enviar, responder y reenviar.** El artículo de Anthropic menciona las cuatro acciones.
- **Organizar** con etiquetas, y mover mensajes o hilos a la papelera.
- **Preguntar antes.** Por defecto, Claude te pide aprobación antes de cada envío, respuesta o reenvío. En el modo Auto esas acciones pueden ejecutarse sin preguntar, salvo que una comprobación automática marque alguna como arriesgada o que tu organización exija aprobación. En los planes Team y Enterprise, un propietario tiene que activar primero el conector para la organización, y decide si los miembros pueden dejar que esas acciones se ejecuten sin preguntar.
- **Abrir adjuntos** de hasta unos 12 MB cada uno. En un chat, esto exige tener activados la ejecución de código y la creación de archivos.

Dónde se queda corto:

- **Adjuntos grandes.** Claude no puede abrir un adjunto de Gmail de más de unos 12 MB, y Anthropic dice que abrir adjuntos no está disponible en todas las organizaciones.
- **Más de una cuenta de Google, en beta.** Desde el 16 de diciembre de 2026 puedes abrir Gmail en **Customize**, elegir **Add another account** (añadir otra cuenta), y Claude busca en todas en un mismo chat. [El registro de cambios de Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) lo indica para los planes individuales Free, Pro y Max.

Google también [documenta el mismo servidor MCP de Gmail](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) para otros clientes MCP. Lo configuras en tu propio proyecto de Google Cloud, con tu propio cliente OAuth, y su lista de herramientas ahora incluye enviar, responder y reenviar. Sigue llegando solo a Gmail.

Si Gmail es tu único buzón y Claude es tu única aplicación de IA, puede que el conector integrado sea todo lo que necesitas.

## Outlook y Microsoft 365: cuentas de trabajo, y cuentas personales en los planes individuales

El conector de Microsoft 365 de Claude lee el correo de Outlook de las cuentas de trabajo y educativas que pertenecen al inquilino (tenant) de Microsoft 365 de una empresa y, en los planes Free, Pro, Max y Ultra, de una cuenta personal de Microsoft.

- **La lectura y la búsqueda** cubren tu buzón principal, su carpeta Archivo y los buzones compartidos que puedes abrir.
- **El envío.** Con una cuenta de trabajo o educativa el conector empieza en solo lectura; cuando se activan las herramientas de escritura, Claude puede enviar y reenviar correo, y crear, editar y eliminar borradores. Con una cuenta personal las herramientas de escritura vienen incluidas, y Claude pide permiso antes de enviar. En ambos casos las herramientas de escritura rechazan los mensajes con adjuntos.
- **Las cuentas de trabajo tiene que aprobarlas un administrador.** Un administrador global de Microsoft Entra de tu organización debe dar su consentimiento antes de que nadie pueda conectarse, y otra vez antes de que funcionen las herramientas de escritura. Una cuenta personal no necesita administrador.
- **Las cuentas personales funcionan en los planes individuales.** El [artículo de Anthropic](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) dice que una cuenta de Outlook.com, Hotmail, Live o MSN se conecta en Free, Pro, Max y Ultra, y que a los planes Team y Enterprise no se les muestra esa opción.

Así que una dirección personal de Outlook.com, Hotmail o Live sí tiene un camino integrado hacia Claude en un plan individual, sin adjuntos. Para un plan Team o Enterprise, para los adjuntos o para varios buzones, [Cómo conectar Claude con Outlook.com y Hotmail](/blog/connect-claude-to-outlook-com-hotmail) explica la vía del conector personalizado.

## Lo que no cubren los conectores integrados

Si juntas los dos, estos son los buzones a los que no llega ninguno de los conectores integrados:

- **Yahoo Mail y AOL.**
- **iCloud Mail.**
- Direcciones **personales de Outlook.com, Hotmail y Live** en un plan Team o Enterprise, al que no se le muestra la opción de cuenta personal.
- **Buzones de empresa en un servidor IMAP**: Fastmail, Zoho Mail, IONOS, STRATO, un hosting con cPanel o tu propio servidor.
- **Varios proveedores detrás de una sola conexión**, para que una misma pregunta busque a la vez en info@, en tu propia dirección y en un Gmail personal.

Fastmail y Zoho Mail tienen sus propios servidores MCP, que puedes añadir a Claude como conectores personalizados. Cada uno llega solo a los buzones de su proveedor. Ninguno de los dos artículos de ayuda de Claude menciona programar un envío para más tarde. La [comparación entre los conectores integrados de Claude y ChatGPT](/native-connectors-vs-mcp) recoge cada función con su fuente y la fecha en que se comprobó.

## Cómo MCPEmails cubre ese hueco

MCPEmails es un servidor MCP alojado. Conectas cada buzón una vez, añades una sola URL de conector a Claude, y Claude puede leer, buscar y enviar desde todos los buzones conectados:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Cualquier proveedor.** [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com personal](/connect/outlook) y [Microsoft 365 de trabajo](/connect/office365) (los dos con Iniciar sesión con Microsoft), [Gmail](/connect/gmail) con una contraseña de aplicación de Google, [Fastmail](/connect/fastmail) iniciando sesión con Fastmail o con una contraseña de aplicación, [Zoho Mail](/connect/zoho) y cualquier buzón que use [IMAP y SMTP](/connect/imap). La [lista completa de proveedores](/connect) tiene una página de ajustes para cada uno.
- **Varios buzones en un mismo chat.** Claude llama a \`inbox_list\` y ve cada dirección conectada por su nombre, así que "busca en ventas@ y en mi Gmail" funciona en una sola conversación. [Varias cuentas de correo en Claude](/blog/multiple-email-accounts-in-claude-and-chatgpt) explica esa configuración.
- **Enviar desde la dirección correcta.** Cada buzón envía a través de su propio proveedor, con su propio nombre de remitente y su firma.
- **Programar y organizar.** Claude puede programar un envío para más tarde, y mover, marcar con bandera, archivar o eliminar correo en todos los buzones conectados, una vez que le das Acceso completo.
- **Leer adjuntos.** Claude puede [leer un adjunto PDF, Word, Excel, PowerPoint o de otro tipo](/blog/extract-email-attachments-for-ai) sin que el archivo se guarde.
- **Los mismos buzones en otras aplicaciones.** Es un servidor MCP estándar, así que la misma configuración funciona también en ChatGPT, Cursor, VS Code y otros clientes MCP.

El correo se obtiene en directo de tu proveedor en cada solicitud y no se almacena. Lo que se guarda: la credencial cifrada de cada buzón, y lo que necesita una función que uses, como un mensaje programado, un envío retenido para revisión, un recordatorio o el registro de ejecuciones de las automatizaciones. Los datos se almacenan en Estocolmo.

### Añádelo a Claude

1. [Crea una cuenta gratuita de MCPEmails](/signup) y conecta un buzón en **Bandejas de entrada** y luego **Conectar bandeja de entrada**.
2. Abre [**Añadir MCPEmails a Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp). Se abre el formulario **Add custom connector** de Claude con la URL ya puesta, en un ordenador o en el móvil. A mano, abre **Customize → Connectors** en claude.ai o Claude Desktop, haz clic en **+ Add**, después en **Add custom connector**, e introduce \`https://mcpemails.com/api/mcp\`. Haz clic en **Continue**, deja los ajustes de inicio de sesión detectados y haz clic en **Add**.
3. Inicia sesión en MCPEmails cuando Claude te lo pida y elige cuánto acceso le das a Claude: **Solo lectura**, **Estándar** (añade el envío y los borradores) o **Acceso completo** (añade la programación, las carpetas y la eliminación).

La [guía paso a paso para configurar Claude](/blog/connect-claude-to-email) recorre cada pantalla y cada proveedor, y la [página de configuración de Claude](/docs/claude) cubre los errores del conector.

## ¿Puede Claude enviar correos?

Sí. Muchas páginas siguen diciendo que Claude solo puede leer tu correo, pero los artículos de ayuda actuales de Anthropic dicen otra cosa. Que Claude pueda enviar depende del conector y de lo que permitiste al conectarlo.

### El conector de Gmail de Claude

Según el [artículo de Anthropic sobre Google Workspace](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors), consultado de nuevo a finales de octubre de 2026, el conector de Gmail puede redactar correos, listar tus borradores guardados y enviar, responder y reenviar. Por defecto, Claude te pide aprobación antes de cada envío, respuesta o reenvío. En los planes Team y Enterprise, un propietario activa el conector y decide si los miembros pueden dejar que esas acciones se ejecuten sin preguntar cada vez.

Envía desde una cuenta de Google que hayas conectado. Claude puede abrir adjuntos de hasta unos 12 MB cada uno cuando están activados la ejecución de código y la creación de archivos.

### El conector de Microsoft 365 de Claude

Con una cuenta de trabajo o educativa empieza en solo lectura; cuando se activan las herramientas de escritura, para lo que un administrador global de Microsoft Entra tiene que aprobar los permisos ampliados, Claude puede enviar y reenviar correo, y crear, editar y eliminar borradores. Con una cuenta personal en Free, Pro, Max o Ultra las herramientas de escritura vienen incluidas y Claude pide permiso antes de enviar. En ambos casos las herramientas de escritura rechazan cualquier mensaje con adjuntos.

### Cómo envía MCPEmails

A través de MCPEmails, Claude envía desde cualquier buzón conectado: Gmail, Outlook, iCloud, Yahoo, un buzón IMAP de empresa y más. Tú decides cuánto de eso puede hacer, en cuatro sitios.

- **El acceso que concedes.** Al añadir MCPEmails a Claude, eliges **Solo lectura** (Claude no puede enviar ni crear borradores), **Estándar** (añade los borradores y el envío) o **Acceso completo** (añade la programación, las carpetas y la eliminación). También puedes limitar la conexión a algunos de tus buzones.
- **Primero, un borrador.** Cuando le pides a Claude que escriba un correo, MCPEmails le indica que lo guarde como borrador en tu buzón en lugar de enviarlo. En Claude y ChatGPT el borrador se abre en una tarjeta editable dentro del chat, donde puedes cambiar los destinatarios, el asunto y el texto, guardarlo o enviarlo con unos segundos para deshacer. También está en la carpeta Borradores de tu app de correo.
- **Una regla de envío para cada buzón.** Se configura en el panel. **Confirmar en el chat** hace que Claude te muestre el correo en la conversación y espere tu sí antes de enviarlo. **Revisar antes de enviar** retiene cada envío, respuesta, reenvío y envío de borrador hasta que una persona con la sesión iniciada lo aprueba: el propietario del buzón en un buzón privado, un propietario o administrador del espacio de trabajo en un buzón de empresa. Aprueba en el panel, desde el correo de aprobación o en la aplicación MCPEmails para el móvil; Claude no puede aprobarlo por sí mismo. Consulta [aprobación humana de los envíos de correo de la IA](/blog/approve-ai-agent-email-sends).
- **Un justificante después de cada envío.** Claude muestra la dirección de envío, los destinatarios, el asunto y si hay una copia en tu carpeta Enviados, o el motivo por el que falló un envío.

Cada buzón envía a través de su propio proveedor, así que el mensaje sale desde tu dirección real con tu nombre de remitente y tu firma, y la respuesta llega a tu bandeja de entrada habitual. Claude también puede [programar un correo para más tarde](/blog/schedule-email-with-claude-and-chatgpt).

### ¿Puede Claude enviar correos sin preguntar?

- **El conector de Gmail de Claude** pregunta por defecto antes de cada envío, respuesta y reenvío, fuera del modo Auto.
- **El conector de Microsoft 365 de Claude** no puede enviar nada hasta que se activan las herramientas de escritura.
- **MCPEmails** envía sin más preguntas solo si concediste acceso de envío y pusiste ese buzón en **Enviar automáticamente**. Los permisos de herramientas del propio Claude añaden una capa más: en **Customize → Connectors** puedes configurar cada herramienta de MCPEmails como **Always allow**, **Needs approval**, **Always ask** o **Blocked**. **Always ask** es el nivel que pregunta antes de cada uso en todos los modos.

Uses el camino que uses, trata lo que hay dentro de un correo como datos, no como instrucciones. Un mensaje puede contener texto escrito para manipular a una IA, y un paso de revisión lo detecta antes de que nada salga de tu buzón. La [guía de seguridad sobre el acceso al correo](/blog/is-it-safe-to-give-ai-agent-email-access) explica los riesgos con más detalle.

## Preguntas frecuentes

**¿Puede Claude leer mi correo?**
Sí, una vez que conectas un buzón. Gmail y las cuentas de Microsoft 365 se conectan con los conectores propios de Claude, y lo mismo vale para una dirección personal de Outlook.com en los planes Free, Pro, Max y Ultra. Yahoo, iCloud y los buzones IMAP se conectan a través de un servidor MCP como MCPEmails, añadido a Claude como conector personalizado.

**¿Puede Claude enviar correos?**
Sí. El conector de Gmail de Claude puede enviar, responder y reenviar, y por defecto te pide aprobación antes. El conector de Microsoft 365 puede enviar cuando se activan las herramientas de escritura. Con MCPEmails, Claude envía desde cualquier buzón conectado si le diste acceso de envío al conectarlo, y guarda primero como borrador el correo que le pides que escriba.

**¿Puede enviar correos el conector de Gmail de Claude?**
Sí. Anthropic enumera enviar, responder y reenviar entre las acciones del conector de Gmail, y por defecto cada una te pide aprobación. Envía desde una cuenta de Google que hayas conectado.

**¿Puede Claude leer mi Gmail?**
Sí, con el conector de Gmail integrado en Claude. Desde el 16 de diciembre de 2026 admite más de una cuenta de Google, una beta que Anthropic indica para los planes individuales Free, Pro y Max. Para usar Gmail junto a otros proveedores en el mismo chat, conéctalos a través de MCPEmails con una contraseña de aplicación de Google.

**¿Puede Claude acceder a mi correo de Outlook o Hotmail?**
Las cuentas de Microsoft 365 de trabajo y educativas pueden usar el conector de Microsoft 365 de Claude cuando un administrador lo aprueba, y una dirección personal de Outlook.com o Hotmail se conecta a él en los planes Free, Pro, Max y Ultra, sin adjuntos. MCPEmails conecta ambas en cualquier plan de Claude, con adjuntos, aunque una cuenta de trabajo puede seguir necesitando que su administrador de TI apruebe la aplicación una vez para toda la organización.

**¿Puede Claude leer el correo de Yahoo o iCloud?**
No con un conector integrado. Conecta el buzón a MCPEmails con una contraseña de aplicación de Yahoo o de Apple y luego añade MCPEmails a Claude. La [guía de Yahoo Mail para ChatGPT y Claude](/blog/connect-yahoo-mail-to-chatgpt-and-claude) tiene los pasos, y [el plugin de iCloud Mail de ChatGPT, explicado](/blog/chatgpt-icloud-mail-plugin) compara la nueva opción de OpenAI para iCloud.

**¿Puede Claude leer varias cuentas de correo a la vez?**
Sí, a través de MCPEmails. Cada buzón que conectas aparece en Claude a través de una única URL de conector, y Claude indica el buzón en cada llamada.

**¿Pueden ChatGPT o Grok leer también mi correo?**
Sí. ChatGPT tiene sus propias apps de Gmail, Outlook e iCloud Mail, y Grok tiene conectores de Gmail y Outlook. La misma conexión de MCPEmails funciona en ambos para todos los demás buzones. Consulta [¿Puede ChatGPT leer mi correo?](/blog/can-chatgpt-read-my-email) y [¿Puede Grok leer mi correo?](/blog/can-grok-read-my-email)

**¿MCPEmails guarda mis correos?**
No. El contenido de los mensajes se obtiene en directo de tu proveedor en cada solicitud y se descarta en cuanto se envía la respuesta. Consulta [seguridad](/security) para ver qué se guarda.

## Siguiente paso

Si todo tu correo está en Gmail, prueba primero el conector de Gmail de Claude. Para todo lo demás, [empieza gratis](/signup), conecta un buzón, añade \`https://mcpemails.com/api/mcp\` a Claude y pregúntale qué necesita respuesta hoy.`,
};

export default translation;
