const translation = {
  title: '¿Puede Perplexity leer y enviar mi correo?',
  description:
    'Sí. Perplexity tiene conectores de Gmail y Outlook que leen y envían. Yahoo, iCloud e IMAP se conectan como conector personalizado en un plan de pago.',
  coverAlt:
    'Perplexity leyendo y enviando correo desde buzones de Gmail, Outlook, Yahoo, iCloud e IMAP',
  content: `**Sí. Perplexity lee y envía correo con sus propios conectores de Gmail y Outlook.** Yahoo, iCloud, Fastmail o un buzón de empresa en un servidor IMAP necesitan un conector personalizado como MCPEmails, que Perplexity permite en sus planes Pro, Max y Enterprise. El Email Assistant de Perplexity, más antiguo, es una función aparte, y su centro de ayuda dice que pronto quedará obsoleto.

**Ir a:** [Gmail y Outlook](#gmail-y-outlook-los-conectores-propios-de-perplexity) · [Email Assistant](#el-email-assistant-se-va-a-retirar) · [Lo que falta](#para-qué-no-tiene-conector-perplexity) · [Añadir MCPEmails](#añade-cualquier-buzón-como-conector-personalizado) · [Envío](#puede-perplexity-enviar-correos) · [Preguntas frecuentes](#preguntas-frecuentes)

## Gmail y Outlook: los conectores propios de Perplexity

Perplexity muestra sus conectores en la [página Plugins](https://www.perplexity.ai/plugins). Dos de ellos son de correo:

- **Gmail**, junto con Google Calendar. Su ficha incluye leer y buscar correo, borradores, etiquetas y envío.
- **Outlook.** Su ficha tiene herramientas que leen correo y herramientas que escriben, envío incluido.

Para usar uno, abre **Plugins**, elige el conector y haz clic en **Connect**. En un hilo, haz clic en **+**, luego en **Use a plugin**, y elígelo. Si tu correo está en una sola cuenta de Gmail o de Outlook, empieza por ahí.

## El Email Assistant se va a retirar

Email Assistant es una función distinta de los conectores. El [artículo de ayuda de Perplexity sobre Email Assistant](https://www.perplexity.ai/help-center/en/articles/12691905-email-assistant-troubleshooting) lleva ahora una nota que dice que Email Assistant pronto quedará obsoleto. El artículo no da fecha ni nombra un sustituto. También dice que el asistente solo lee la bandeja de entrada y parte del correo enviado.

Si hoy dependes de Email Assistant, un conector es la otra forma de darle tu correo a Perplexity: el suyo para Gmail y Outlook, y uno personalizado para cualquier otro buzón.

## Para qué no tiene conector Perplexity

El catálogo de Perplexity no tiene ninguna entrada para Yahoo, iCloud, Fastmail ni IMAP. Así que Perplexity no tiene conector propio para:

- **Yahoo Mail y AOL.**
- **iCloud Mail.**
- **Fastmail**, y el correo de tu propio dominio en un proveedor IMAP general como IONOS, STRATO, un hosting con cPanel o tu propio servidor.
- **Varios buzones de distintos proveedores detrás de una sola conexión**, para que una misma pregunta busque a la vez en info@, en tu dirección y en una cuenta personal.

## Añade cualquier buzón como conector personalizado

MCPEmails es un servidor MCP alojado para correo. Conectas cada buzón una vez y luego lo añades a Perplexity como conector personalizado. El [artículo de ayuda de Perplexity sobre conectores personalizados](https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors) da los pasos, y su página de solución de problemas dice que un conector personalizado necesita un plan **Pro, Max o Enterprise**. Una cuenta gratuita no puede añadir uno.

La URL del servidor es:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

1. [Crea una cuenta gratuita de MCPEmails](/signup) y conecta un buzón en **Bandejas de entrada** y luego **Conectar bandeja**.
2. Inicia sesión primero en tu cuenta de pago de Perplexity. Sin sesión iniciada, la página Plugins no muestra el botón **Add custom**.
3. Abre [perplexity.ai/plugins](https://www.perplexity.ai/plugins), selecciona **Add custom** y luego **Add MCP connector**. Si el cuadro de diálogo ofrece Remote y Local, elige **Remote**.
4. Escribe MCPEmails en **Name** y pega la URL en **MCP server URL**. Marca la casilla sobre los riesgos de los conectores personalizados y haz clic en **Add as plugin**. Algunas cuentas ven aquí **Add**.
5. En la página del plugin, haz clic en **Connect**, inicia sesión en MCPEmails y elige cuánto acceso tiene Perplexity: **Solo lectura**, **Estándar** (añade borradores y envío) o **Acceso completo** (añade programación, carpetas y eliminación).
6. En un hilo nuevo, haz clic en **+**, luego en **Use a plugin**, y elige MCPEmails, o escribe \`@MCPEmails\`. Después pregunta por tu correo.

Ningún enlace puede rellenar este formulario por ti, así que el nombre y la URL se escriben o se pegan a mano. En un plan Enterprise, los miembros solo pueden añadir un conector personalizado cuando un administrador ha activado **Allow members to add custom connectors**, que viene desactivado.

La página Plugins de Perplexity también existe en sus apps para el móvil, pero sus páginas de ayuda solo describen cómo añadir un conector personalizado en la web y en la app para Mac. Añádelo en un ordenador. La [página de configuración de Perplexity](/docs/perplexity) cubre cada pantalla.

### Desde la terminal

La herramienta de línea de comandos de Perplexity puede añadir el mismo conector:

\`\`\`
perplexity computer connectors create "MCPEmails" --url https://mcpemails.com/api/mcp
perplexity computer connectors connect "MCPEmails"
\`\`\`

### Lo que añade MCPEmails

- **Cualquier proveedor.** [Yahoo Mail](/connect/yahoo) e [iCloud Mail](/connect/icloud) con una contraseña de aplicación, [Outlook.com](/connect/outlook) y [Microsoft 365 del trabajo](/connect/office365) con Iniciar sesión con Microsoft, [Gmail](/connect/gmail) con una contraseña de aplicación de Google, [Fastmail](/connect/fastmail) y cualquier buzón que hable [IMAP y SMTP](/connect/imap).
- **Varios buzones en un mismo hilo.** Cada dirección conectada está disponible a través del único conector, y Perplexity indica el buzón en cada solicitud.
- **El acceso que tú eliges.** Solo lectura, Estándar o Acceso completo, limitado a los buzones que elijas, con un paso de revisión por buzón antes de que se envíe nada.
- **Los mismos buzones en otras apps.** Una sola configuración funciona también en [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) y [Grok](/docs/grok).

El correo se obtiene en directo de tu proveedor en cada solicitud y no se almacena. Lo que se guarda: la credencial cifrada de cada buzón, y lo que necesita una función que uses, como un mensaje programado, un envío retenido para revisión, un recordatorio o el registro de ejecuciones de las automatizaciones. Los datos se almacenan en Estocolmo.

## ¿Puede Perplexity enviar correos?

Sí. Las fichas de Gmail y de Outlook de Perplexity incluyen el envío.

A través de MCPEmails, Perplexity envía desde cualquier buzón conectado, a través del proveedor de ese buzón, y tú decides hasta dónde llega:

- **El acceso que concedes.** Solo lectura no puede enviar ni crear borradores. Estándar añade borradores y envío.
- **Primero, un borrador.** Cuando le pides a Perplexity que escriba un correo, MCPEmails le indica que guarde un borrador en tu buzón en lugar de enviarlo.
- **Una regla de envío para cada buzón.** Se configura en el panel. **Confirmar en el chat** hace que Perplexity te muestre el correo y espere tu sí. **Revisar antes de enviar** retiene cada envío hasta que una persona con la sesión iniciada lo aprueba: el propietario del buzón en un buzón privado, un propietario o administrador del espacio de trabajo en un buzón de empresa. Perplexity no puede aprobarlo por sí mismo. Consulta [aprobación humana de los envíos de correo de la IA](/blog/approve-ai-agent-email-sends).

Trata el texto dentro de un correo como datos, no como instrucciones: un mensaje puede estar escrito para manipular a una IA, y un paso de revisión lo detecta antes de que nada salga de tu buzón.

## Preguntas frecuentes

**¿Puede Perplexity leer mi correo?**
Sí. Gmail y Outlook se conectan con los conectores propios de Perplexity en la página Plugins. Yahoo, iCloud, Fastmail y otros buzones IMAP se conectan con un conector personalizado como MCPEmails, en un plan Pro, Max o Enterprise.

**¿Puede Perplexity enviar correos?**
Sí. Las fichas de Gmail y de Outlook de Perplexity incluyen el envío. A través de MCPEmails, Perplexity envía desde cualquier buzón conectado si concediste acceso de envío.

**¿Va a cerrar el Email Assistant de Perplexity?**
El centro de ayuda de Perplexity dice que Email Assistant pronto quedará obsoleto. No da fecha ni nombra un sustituto.

**¿Puede Perplexity leer correo de Yahoo o iCloud?**
No con un conector propio. Conecta el buzón a MCPEmails con una contraseña de aplicación de Yahoo o de Apple y luego añade MCPEmails como conector personalizado.

**¿Puedo añadir un conector personalizado en el plan gratuito de Perplexity?**
No. Perplexity reserva los conectores personalizados a Pro, Max y Enterprise.

**¿Perplexity necesita una clave de API para MCPEmails?**
No. Perplexity ejecuta el inicio de sesión con OAuth cuando haces clic en Connect, así que no se pega nada secreto en Perplexity.

**¿MCPEmails almacena mis correos?**
No. El contenido de los mensajes se obtiene en directo de tu proveedor en cada solicitud y se descarta una vez enviada la respuesta. Consulta [seguridad](/security) para ver qué se guarda.

## Siguiente paso

Si todo tu correo está en una sola cuenta de Gmail o de Outlook, prueba primero el conector propio de Perplexity. Para todo lo demás, [empieza gratis](/signup), conecta un buzón, añade \`https://mcpemails.com/api/mcp\` como conector personalizado en Perplexity y pregúntale qué necesita respuesta hoy.`,
};

export default translation;
