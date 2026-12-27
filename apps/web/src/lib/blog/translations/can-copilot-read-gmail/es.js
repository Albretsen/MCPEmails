const translation = {
  title: '¿Puede Copilot leer Gmail? Una respuesta para cada Copilot',
  description:
    'Sí en la app personal de Copilot, que tiene conector de Gmail. Outlook, Microsoft 365 Copilot, Copilot Studio y GitHub Copilot funcionan cada uno a su manera.',
  coverAlt:
    'La app de Copilot, Outlook, Microsoft 365 Copilot y GitHub Copilot junto a un buzón de Gmail',
  content: `**Sí, la app personal de Copilot puede leer Gmail.** Tiene un conector de Gmail, con Google Calendar y Contactos, en tu perfil y luego Connectors. Los demás Copilot son distintos: Copilot en el nuevo Outlook para Windows funciona con una cuenta de Gmail si tienes una suscripción de Microsoft 365 que coincida, Microsoft 365 Copilot en el trabajo depende de lo que apruebe tu administrador, y GitHub Copilot lee Gmail mediante un servidor MCP como MCPEmails.

**Ir a:** [App de Copilot](#la-app-de-copilot) · [Copilot en Outlook](#copilot-en-outlook) · [Microsoft 365 Copilot](#microsoft-365-copilot-en-el-trabajo) · [Copilot Studio](#copilot-studio) · [GitHub Copilot](#github-copilot) · [Otros buzones](#yahoo-icloud-y-otros-buzones) · [Preguntas frecuentes](#preguntas-frecuentes)

## La app de Copilot

**Respuesta corta: sí, con el conector de Gmail de Microsoft.**

Es el Copilot de copilot.com, de Windows y de las apps para iPhone y Android, usado con una cuenta personal de Microsoft. La [página de Microsoft sobre cómo conectar Copilot a otros servicios](https://support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services) enumera cuatro conectores: OneDrive, Outlook.com, Google Drive, y Gmail con Google Calendar y Contactos.

1. Haz clic en tu perfil y luego en **Connectors**.
2. Haz clic en **Connect** junto a Gmail, luego en **Continue to Gmail**, e inicia sesión en Google.
3. En un chat, haz clic en el botón del signo más, luego en **Use connectors**, y pregunta por tu correo.

Microsoft describe buscar y recuperar correos y datos de contacto. Su página no menciona redactar ni enviar correo de Gmail desde Copilot.

La lista es fija. La página no describe ninguna forma de añadir otro servicio de correo, una dirección de servidor o un conector personalizado, así que MCPEmails [no se puede añadir a la app personal de Copilot](/docs/copilot).

## Copilot en Outlook

**Respuesta corta: sí, para una cuenta de Gmail en el nuevo Outlook para Windows, con una suscripción de Microsoft 365 en una cuenta que coincida.**

La [página de Microsoft sobre cuentas que no son de Microsoft en Outlook](https://support.microsoft.com/en-us/outlook/link-non-microsoft-email-accounts-to-your-existing-microsoft-subscription-for-premium-benefits) dice que las cuentas de Gmail, Yahoo e iCloud pueden usar las funciones de Copilot en el nuevo Outlook para Windows. La condición: tu suscripción de Microsoft 365 Personal, Familia o Premium está en una cuenta de Microsoft con la misma dirección de correo que ese buzón.

Para configurarlo, abre **View** y luego **View settings** (o **File** y luego **Account info**), ve a **Accounts**, **Your accounts**, elige la cuenta, haz clic en **Manage** y luego en **Add Account**.

## Microsoft 365 Copilot en el trabajo

**Respuesta corta: solo si tu organización ha aprobado una vía de acceso.**

Microsoft 365 Copilot es el producto para el trabajo y los centros educativos. Lee el buzón de Outlook de tu cuenta de trabajo. Para Gmail, el catálogo de plugins de Microsoft para Microsoft 365 Copilot incluye un plugin de Gmail publicado por Microsoft, y un administrador decide qué plugins puede usar la gente de la organización. Pregunta a tu administrador de TI si está activado.

## Copilot Studio

**Respuesta corta: sí, cuando la persona que crea el agente añade un servidor MCP.**

Copilot Studio es donde una empresa crea sus propios agentes. A un agente se le puede dar un servidor MCP en **Tools**, **Add a tool**, **New tool**, **Model Context Protocol**, con **OAuth 2.0** y **Dynamic discovery** como inicio de sesión. Con MCPEmails como ese servidor, el agente llega a Gmail y a cualquier otro buzón conectado, y se puede publicar en Teams y en Microsoft 365 Copilot. La [página de configuración de Copilot Studio](/docs/copilot-studio) tiene cada paso.

## GitHub Copilot

**Respuesta corta: por sí solo no, y con un servidor MCP sí.**

GitHub Copilot es el asistente de programación de VS Code, Visual Studio, la app de GitHub Copilot y la terminal. La lista de conectores verificados de GitHub no tiene ninguno para Gmail, Yahoo, iCloud ni correo IMAP. Sí admite servidores MCP, y MCPEmails es uno:

1. [Crea una cuenta gratuita de MCPEmails](/signup) y conecta tu Gmail en **Bandejas de entrada** y luego **Conectar bandeja**. Gmail se conecta con una [contraseña de aplicación de Google](/connect/gmail).
2. En VS Code, abre la Command Palette y ejecuta **Chat: Open Customizations**. Selecciona **MCP Servers** y luego **Add Server (+)**, elige **HTTP**, pega \`https://mcpemails.com/api/mcp\` y ponle el nombre \`mcpemails\`. Selecciona **Global** y luego **Copilot Global**.
3. Aprueba el aviso de inicio de sesión y elige en el navegador qué puede hacer Copilot: **Solo lectura**, **Estándar** (añade borradores y envío) o **Acceso completo**.

En [Copilot CLI](/docs/copilot-cli) lo mismo son dos líneas:

\`\`\`
copilot mcp add --transport http mcpemails https://mcpemails.com/api/mcp
/mcp auth mcpemails
\`\`\`

La primera línea se ejecuta en tu shell. La segunda se ejecuta dentro de \`copilot\`, si \`/mcp\` muestra que el servidor necesita un inicio de sesión.

Dos cosas que conviene saber. En Visual Studio, las herramientas de un servidor nuevo empiezan desactivadas, así que actívalas. En Copilot Business y Enterprise, la directiva **MCP servers in Copilot** está desactivada hasta que un administrador la activa. Las páginas de configuración de [GitHub Copilot](/docs/github-copilot) y [VS Code](/docs/vscode) tienen cada paso.

## Yahoo, iCloud y otros buzones

La misma división se aplica al correo que no es de Gmail:

- **La app de Copilot** solo conecta Outlook.com y Gmail.
- **Copilot en el nuevo Outlook para Windows** también cubre las cuentas de Yahoo e iCloud, con la regla de suscripción de arriba. La página de Microsoft nombra esos tres tipos de cuenta y ningún otro buzón IMAP.
- **GitHub Copilot y Copilot Studio** llegan a cualquier buzón que conectes a MCPEmails: [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com](/connect/outlook), [Microsoft 365 del trabajo](/connect/office365), [Fastmail](/connect/fastmail) y cualquier buzón que hable [IMAP y SMTP](/connect/imap), varios a la vez.

Con MCPEmails, el correo se obtiene en directo de tu proveedor en cada solicitud y no se almacena. Lo que se guarda: la credencial cifrada de cada buzón, y lo que necesita una función que uses, como un mensaje programado, un envío retenido para revisión, un recordatorio o el registro de ejecuciones de las automatizaciones. Los datos se almacenan en Estocolmo.

## ¿Puede Copilot enviar desde Gmail?

Para la app de Copilot, la página de Microsoft describe buscar y recuperar correos y no menciona el envío.

A través de MCPEmails, en GitHub Copilot o en un agente de Copilot Studio, Copilot puede enviar desde cualquier buzón conectado, y tú decides hasta dónde llega:

- **El acceso que concedes.** Solo lectura no puede enviar ni crear borradores. Estándar añade borradores y envío.
- **Primero, un borrador.** Cuando le pides a Copilot que escriba un correo, MCPEmails le indica que guarde un borrador en tu buzón en lugar de enviarlo.
- **Una regla de envío para cada buzón.** Se configura en el panel. **Confirmar en el chat** hace que Copilot te muestre el correo y espere tu sí. **Revisar antes de enviar** retiene cada envío hasta que una persona con la sesión iniciada lo aprueba: el propietario del buzón en un buzón privado, un propietario o administrador del espacio de trabajo en un buzón de empresa. Copilot no puede aprobarlo por sí mismo. Consulta [aprobación humana de los envíos de correo de la IA](/blog/approve-ai-agent-email-sends).

## Preguntas frecuentes

**¿Puede Copilot leer Gmail?**
La app personal de Copilot sí, con su conector de Gmail, en tu perfil y luego Connectors. Copilot en el nuevo Outlook para Windows sí, con una suscripción de Microsoft 365 en una cuenta de Microsoft con la misma dirección. GitHub Copilot sí, mediante un servidor MCP como MCPEmails.

**¿Cómo conecto Gmail a Copilot?**
En la app de Copilot, haz clic en tu perfil, luego en Connectors, luego en Connect junto a Gmail, luego en Continue to Gmail, e inicia sesión en Google.

**¿Puede Copilot enviar correo desde Gmail?**
La página de Microsoft sobre la app de Copilot describe buscar y recuperar correos y no menciona el envío. A través de MCPEmails, GitHub Copilot y los agentes de Copilot Studio pueden redactar y enviar desde un Gmail conectado si concediste acceso de envío.

**¿Puedo añadir un conector personalizado o un servidor MCP a la app de Copilot?**
No. La app personal de Copilot tiene una lista fija de conectores. Los servidores MCP se pueden añadir en GitHub Copilot y en Copilot Studio.

**¿Puede Copilot leer correo de Yahoo o iCloud?**
Copilot en el nuevo Outlook para Windows sí, con la misma regla de suscripción que Gmail. La app de Copilot no. GitHub Copilot sí, mediante MCPEmails.

**¿MCPEmails almacena mis correos?**
No. El contenido de los mensajes se obtiene en directo de tu proveedor en cada solicitud y se descarta una vez enviada la respuesta. Consulta [seguridad](/security) para ver qué se guarda.

## Siguiente paso

Para Gmail en la app de Copilot, usa el conector de Microsoft. Para Gmail junto a otros buzones en GitHub Copilot o en un agente de Copilot Studio, [empieza gratis](/signup), conecta un buzón y añade \`https://mcpemails.com/api/mcp\` como servidor MCP.`,
};

export default translation;
