const translation = {
  title: 'Por qué importa que «el correo nunca se almacene»',
  description:
    'Que el correo nunca se almacene significa que MCPEmails lo lee en vivo y lo descarta, sin guardar una copia de tu buzón. Por qué es mejor que copiarlo todo.',
  coverAlt: 'Correo obtenido en vivo y descartado frente a una segunda copia almacenada en la base de datos de un proveedor',
  content: `Cuando conectas un agente de IA a tu bandeja de entrada, la pregunta más importante de todas es dónde acaba tu correo. Con MCPEmails la respuesta es: en ningún sitio. Cada llamada a una herramienta obtiene tu correo en vivo desde Gmail, Microsoft Graph o tu servidor IMAP, se lo entrega al agente y lo desecha. Lo que conservamos por bandeja es un token cifrado, para que la siguiente llamada pueda producirse, además de los pocos datos que necesita una función que actives, como un mensaje programado que espera a enviarse.

Eso suena a un detalle de implementación menor. No lo es. Es la diferencia entre darle a un agente una *llave de tu casa* y darle una *fotocopia de todo lo que hay en tu casa*, guardada para siempre en el archivador de otra persona. Muchas herramientas de «IA para el correo» hacen lo segundo sin decirlo. Esta publicación trata de por qué eso importa y de cómo difiere de verdad la arquitectura.

## Dos formas de darle tu correo a un agente

En realidad solo hay dos diseños, y la mayoría de los productos encajan claramente en uno de los dos bandos.

**Copiarlo todo (sincronizar y almacenar).** La herramienta se conecta a tu buzón una vez y luego vuelca tus mensajes en su propia base de datos, a menudo de forma continua. Tu bandeja queda reflejada en su infraestructura para poder indexarse, incrustarse en un almacén vectorial, alimentar a un modelo o servirse de vuelta con rapidez. El agente lee de *su* copia, no de tu proveedor.

**Obtención en vivo (nunca almacenado).** La herramienta guarda una credencial, no una copia de tu buzón. Cuando el agente necesita un mensaje, el servidor llama a tu proveedor en tiempo real, devuelve el resultado y descarta el cuerpo. Así lee MCPEmails tu correo.

El modelo de copiarlo todo es popular porque es fácil de construir y hace que la búsqueda parezca instantánea. Pero cambia lo que realmente aceptas cuando haces clic en «Conectar». No estás concediendo acceso. Estás autorizando un duplicado.

## Qué acumula de verdad una bandeja «sincronizada»

Una vez que una herramienta copia tu correo, ocurren cuatro cosas, las anuncie el proveedor o no.

### Una segunda copia de tu correo que no controlas

Tu bandeja real vive en Google, Microsoft o Fastmail, detrás de sus equipos de seguridad y su historial de brechas. Una herramienta de sincronización crea una segunda copia completa y fiel en otro sitio: la instancia de Postgres de una startup, un bucket de S3, un índice de búsqueda. Cada enlace de restablecimiento de contraseña, hilo legal, resultado médico y código de respaldo de doble factor que hayas recibido pasa a existir en un lugar que no examinaste y que no puedes auditar.

### Una superficie de brecha mayor

Esta es la parte que la gente subestima. Si la base de datos del proveedor se filtra, el atacante no obtiene tus *credenciales*: obtiene tu *correo*, ya descifrado e indexado, listo para leer. No hace falta iniciar sesión en tu cuenta. La parte más dañina de una brecha de correo es el correo en sí, y una herramienta que lo copia todo lo ha reunido amablemente en un solo lugar. Heredas su postura de seguridad encima de la de tu proveedor.

### Una retención que tienes que tener en cuenta

¿A dónde va la copia cuando te desconectas? En una herramienta de sincronización bien gestionada, el borrado es una tarea en segundo plano que *debería* ejecutarse. En una mal gestionada, tus mensajes se quedan en las copias de seguridad y en las incrustaciones mucho después de que te hayas ido. Con un diseño de obtención en vivo no hay ninguna copia del buzón que borrar, porque no se hizo ninguna. Desconectar la bandeja en el panel borra también la credencial guardada.

### Riesgo de entrenamiento y «mejora del producto»

Un corpus almacenado de correo real es irresistible. Resulta tentador usarlo para mejorar el ranking de búsqueda, afinar un modelo o entrenar un clasificador. Incluso con buenas intenciones, una vez que tu correo está en una base de datos, la pregunta «¿podría esto usarse para algo a lo que no me apunté?» queda abierta para siempre. Si los datos nunca se almacenaron, la pregunta ni siquiera surge.

## Cómo funciona de verdad la obtención en vivo

Este es el recorrido que hace una sola llamada \`email_read\` (acción \`read\`) a través de MCPEmails:

\`\`\`
agente  →  servidor MCP  →  conexión con el proveedor
                              ↓ descifra el token (en memoria)
                         tu proveedor (Gmail / Graph / IMAP)
                              ↓ cuerpo del mensaje
agente  ←  resultado analizado  ←  servidor MCP
                         (cuerpo descartado, no guardado)
\`\`\`

La credencial es el único secreto que queda en reposo, y está cifrada con **AES-256-GCM**. Se descifra en nuestros servidores solo cuando una petición lo necesita y nunca se envía a tu agente, y la clave de cifrado se guarda como secreto del servidor, separada de la base de datos, de modo que un volcado de la base de datos por sí solo no sirve de nada. Un mensaje que lee tu agente nunca toca el almacenamiento duradero. Se analiza, se devuelve a tu agente y desaparece. Lo que sí guardamos es lo que tú nos pides guardar: un correo programado o un envío a la espera de aprobación se almacena cifrado hasta que sale, y funciones como los recordatorios y el registro de ejecuciones de las automatizaciones conservan unos pocos datos, que figuran en la [página de seguridad](/security).

El envío funciona igual y añade una garantía más: el correo saliente pasa por *tu* proveedor: Gmail u otro proveedor por SMTP, o Microsoft Graph para Outlook. Nunca lo retransmitimos desde nuestro propio dominio, así que tu entregabilidad y la reputación de tu dominio siguen siendo enteramente tuyas. No hay ningún grupo de envío compartido que te haga caer en la reputación de spam de otra persona.

Si quieres la mecánica más profunda del modelo de credenciales (tokens de OAuth frente a contraseñas de aplicación, y por qué ambos siguen cifrados), lo expliqué en [OAuth frente a claves de API para el acceso de la IA al correo](/blog/oauth-vs-api-keys-ai-email-access).

## El compromiso

Lo de nunca almacenar no sale gratis. Hay un coste real, y prefiero nombrarlo a fingir que no existe.

Como no tenemos un índice local, la búsqueda se ejecuta contra la búsqueda de tu proveedor cada vez. Obtienes una [búsqueda estructurada](/docs) (remitente, asunto, fechas, no leído y más) traducida a la búsqueda propia de tu proveedor, que es potente, pero es su latencia y su semántica de consultas, no un índice a medida ajustado por nosotros. Y el push es limitado: no vigilamos una copia sincronizada, así que un agente dentro de un chat reacciona al correo nuevo consultando periódicamente (por ejemplo, \`email_read\` con la acción \`list\` y \`unread: true\` de forma programada). Para tu propio código, los espacios de trabajo Pro y Business pueden añadir un webhook de correo nuevo, que lleva IDs de mensaje, nunca el cuerpo del mensaje.

Para la mayoría de la gente es un intercambio fácil. Una búsqueda algo más lenta y un bucle de sondeo, a cambio de no crear nunca una segunda copia de tus datos más sensibles. Yo lo acepto encantado.

## Qué preguntarle a cualquier herramienta de IA para el correo

Antes de conectar nada a tu bandeja, hazle al proveedor cuatro preguntas directas. Las respuestas te dicen en qué bando está.

- **¿Almacenas el contenido de mi correo o lo obtienes en vivo en cada petición?** «Obtenerlo en vivo, descartarlo de inmediato» es la respuesta que quieres.
- **¿Qué se persiste exactamente?** Debería ser una credencial cifrada y una lista breve y publicada de lo que guardan las funciones, como un mensaje que programaste. No una copia de tu buzón.
- **¿La credencial está cifrada en reposo y dónde vive la clave?** Separada de la base de datos es la respuesta correcta.
- **¿El envío pasa por mi proveedor o por el tuyo?** Si pasa por el tuyo, proteges la reputación de tu dominio; si pasa por el suyo, la mezclas con la de desconocidos.

Si una herramienta no puede responder a esto con claridad, eso también es información. Esta es la misma lente que aplicaría a la pregunta más amplia sobre seguridad en [¿Es seguro darle a un agente de IA acceso a tu correo?](/blog/is-it-safe-to-give-ai-agent-email-access): la arquitectura que hay bajo el marketing es lo que de verdad determina tu riesgo.

## Dónde encaja esto

El modelo de nunca almacenar es una pieza de una decisión más grande: cómo conectar un agente a una bandeja real sin hacer algo de lo que te arrepentirás. La [guía completa de 2026 para darle acceso al correo a tu agente de IA](/blog/how-to-give-your-ai-agent-email-access) cubre el panorama entero, y si estás sopesando ejecutar tu propio servidor, [Gmail MCP alojado frente a autoalojado](/blog/hosted-vs-self-hosted-gmail-mcp-server) entra en quién tiene la clave de cifrado en cada caso.

No tienes que elegir entre darle a tu agente un acceso útil a la bandeja y mantener tu correo fuera de la base de datos de un tercero. Con la obtención en vivo consigues ambas cosas. [Conecta una bandeja](/signup) y podrás revocar el acceso con un solo clic; cuando lo hagas, no quedará atrás ninguna copia de tu buzón.`,
};

export default translation;
