const translation = {
  title: 'Gestiona varias cuentas de correo con un solo agente de IA',
  description:
    'Gestiona tus buzones de trabajo, personales y de negocio con un agente de IA: cómo los descubre, cómo acotar cada solicitud y la revisión de envíos por buzón.',
  coverAlt:
    'Un agente de IA conectado a cuentas de correo de trabajo, personales y de negocio paralelo con MCPEmails',
  content: `Casi nadie tiene un solo buzón. Tienes una dirección de trabajo, una personal y al menos una más para un negocio paralelo o para un dominio que todavía conservas. Cada pregunta que cruza dos cuentas se convierte en una búsqueda manual en dos sitios.

Un solo agente de IA sobre todas ellas elimina el cambio constante, pero solo si el agente sabe qué buzón es cuál y si las respuestas salen desde la dirección correcta.

**Ir a:** [Descubrimiento](#el-agente-encuentra-los-buzones-por-su-cuenta) · [Acotar una solicitud](#limita-una-solicitud-a-un-solo-buzón) · [Límites del plan](#dónde-caen-los-límites-del-plan)

## Por qué un solo agente supera cambiar de cliente de correo

Un cliente de correo te muestra cuentas. No responde preguntas. «¿En cuál de mis cuentas llegó el recibo de Stripe?» es una búsqueda en tres buzones más una valoración. Un agente con acceso a todos los buzones hace eso en una sola solicitud, y dejas de hacer tú de intermediario. La segunda ventaja: un único conjunto de hábitos, porque las mismas herramientas están detrás de cada cuenta. [Conectar varias cuentas de Gmail a Claude y ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) explica la configuración del conector en las dos apps.

## El agente encuentra los buzones por su cuenta

Nunca pegas el identificador de un buzón en un prompt. El agente llama a \`inbox_list\`, que devuelve todos los buzones que tu clave puede usar, cada uno con su UUID, su dirección de correo, su nombre visible, su proveedor, una marca de servicio opcional y un objeto de capacidades. Todas las demás herramientas toman o bien \`inbox_id\` (un UUID, o una dirección) o bien \`inbox\` (una dirección), rellenado a partir de ese resultado.

Dos detalles que conviene conocer:

- **El descubrimiento es gratis.** \`inbox_list\` no se contabiliza nunca, así que un agente puede reorientarse sin coste alguno.
- **Los selectores contradictorios se rechazan, no se adivinan.** Una llamada que lleva un \`inbox_id\` de un buzón y una dirección \`inbox\` de otro distinto se rechaza, y el error nombra los dos. La causa habitual es un identificador antiguo arrastrado desde antes en la conversación. Dile al agente que lo reintente solo con la dirección.

## Limita una solicitud a un solo buzón

Nombra la cuenta. Las direcciones funcionan en todos los sitios donde funciona un identificador, así que basta con lenguaje llano:

> Solo en jane@acme.com, lista todo lo no leído de los dos últimos días y dime qué necesita respuesta hoy. No toques mis otras cuentas.

También puedes imponer el alcance fuera del prompt. En el panel, cada clave de API tiene un ajuste **Acceso a bandejas**: todos los buzones, o una lista explícita. Una clave limitada al buzón de tu negocio paralelo no puede leer los otros dos, diga lo que diga un prompt.

## Buscar en todos los buzones a la vez

En Pro y Business, una sola llamada puede listar o buscar en todos los buzones conectados y devolver un único resultado combinado. En los planes Gratis y Personal, **una llamada llega a un solo buzón**, así que «busca en todas mis cuentas» es el agente ejecutando la búsqueda una vez por buzón y combinando él mismo los resultados. Leer un mensaje, mover y eliminar están acotados a un único buzón en todos los planes. Tres cosas ayudan en cualquier caso:

- Deja que llame primero a \`inbox_list\`, o dile cuántas cuentas tienes. Si supone que hay una, informará con total seguridad sobre una sola.
- Pide una respuesta combinada («una sola lista, etiquetada con la cuenta de la que viene»), o puede que recibas tres informes separados.
- En los planes Gratis y Personal, el volumen crece con el número de buzones. Un triaje de tres buzones son al menos tres llamadas, no una.

## Nombres e identidad de remitente

Un solo campo hace tres trabajos. Cada buzón tiene un nombre visible: es la **Etiqueta** en la lista de tu panel, el \`display_name\` que el agente lee de \`inbox_list\`, y el nombre que los destinatarios ven en la cabecera From, delante de la dirección.

Por eso «work2» es un mal nombre por partida doble: el agente no puede saber para qué sirve el buzón, y algún cliente de correo mostrará «work2» junto a tu dirección. Usa algo que un desconocido pueda leer, como «Jane Doe (Acme)» o «Northside Studio». Configúralo en el panel, en el **Nombre del remitente** del buzón, o con \`signature_set\`, y consúltalo con \`signature_get\`. Los nombres tienen un límite de 100 caracteres.

Enviar desde un alias funciona, pero solo desde direcciones que hayas demostrado que son tuyas:

- Tu propia dirección conectada siempre funciona como valor de From, en todos los proveedores.
- En un buzón IMAP (iCloud, Yahoo, Gmail conectado con contraseña de aplicación, cualquier servidor SMTP), una dirección **distinta** funciona en cuanto se verifica. Añádela en los ajustes de ese buzón en el panel y luego introduce el código que MCPEmails envía a esa dirección. Las direcciones verificadas aparecen en \`sender_identities\` dentro de la entrada de ese buzón en \`inbox_list\`.
- Outlook envía desde la dirección conectada.
- Una dirección From que no esté verificada para el buzón se rechaza en lugar de reescribirse en silencio.

Las firmas también son por buzón: una formal en la dirección de trabajo, ninguna en la personal. Consulta [firmas de correo para Claude](/blog/email-signatures-for-claude).

## Revisión de envíos por buzón

La revisión se configura buzón a buzón. Abre el buzón en el panel y elige su **Regla de envío**: **Revisar antes de enviar** (nada sale hasta que una persona con la sesión iniciada lo aprueba; marca **Mostrar tarjeta de revisión en el chat** para ver además el correo en la conversación), **Confirmar en el chat** (el asistente te muestra el correo y te pide un sí en el chat, lo cual no es una aprobación con la sesión iniciada) o **Enviar automáticamente** (sin confirmación habitual; los bloqueos de seguridad se mantienen).

Eso es lo que hace cómoda una configuración mixta: deja el buzón del negocio paralelo en **Enviar automáticamente** y retén para revisión cada envío del trabajo. Con **Revisar antes de enviar** el correo se prepara pero no se entrega hasta que alguien lo aprueba, con la sesión iniciada: el propietario del buzón en un buzón privado, un propietario o administrador del espacio de trabajo en un buzón de empresa. Aprueba en la página **Aprobaciones**, desde el correo de aprobación o en la aplicación MCPEmails para el móvil. La tarjeta del chat puede rechazar un envío, pero no aprobarlo. [Aprobación humana para los envíos de correo de un agente de IA](/blog/approve-ai-agent-email-sends) profundiza en el tema.

## Tres rutinas entre buzones que merece la pena copiar

**Un solo triaje matinal de todos los buzones.** Pide una única lista ordenada, no un resumen por cuenta:

> Revisa todos mis buzones conectados. Dame una sola lista combinada de lo que necesita respuesta hoy, de más reciente a más antiguo, etiquetada con la cuenta en la que llegó. No muevas, envíes ni elimines nada.

El [manual de triaje de la bandeja de entrada](/blog/ai-agent-triage-summarize-inbox) tiene rúbricas para pegar en ese prompt.

**Encontrar un hilo cuando olvidas la cuenta.**

> Busca la factura de Hetzner de agosto. Busca en todos los buzones conectados y dime en qué cuenta está y cuál es el importe.

**Mover una conversación entre roles.** Cuando un contacto personal se convierte en cliente, reenvía el hilo al buzón del negocio y haz que la respuesta se redacte desde la dirección del negocio. Pide al agente que confirme primero desde qué buzón está enviando.

## Qué cambia cuando mezclas Gmail, Outlook e IMAP

Las configuraciones mixtas son lo normal, y los proveedores no se ponen de acuerdo sobre qué es una carpeta.

- **Gmail tiene etiquetas.** Un movimiento añade una etiqueta y quita el mensaje de la bandeja de entrada. Las demás etiquetas siguen puestas, así que un mensaje puede estar en varios sitios a la vez.
- **IMAP tiene carpetas.** Un movimiento es un movimiento: el mensaje sale de una carpeta y llega a otra.
- **Outlook tiene carpetas anidadas.** Un movimiento es un movimiento, como en IMAP, y las carpetas pueden estar dentro de otras carpetas. Outlook no tiene etiquetas, así que la acción de etiqueta de una automatización aplica una categoría de Outlook.
- **Los nombres de carpeta cambian.** Archive, All Mail, Spam, Junk y los nombres localizados varían según el proveedor. Haz que el agente llame a \`folder_list\` en el buzón que va a tocar.
- **El alcance por carpetas es por buzón.** Restringir una búsqueda a un conjunto de carpetas se aplica dentro de un solo buzón, así que indica el buzón cuando acotes una búsqueda a carpetas.

[Etiquetas de Gmail frente a carpetas IMAP](/blog/gmail-labels-vs-imap-folders-ai-agents) explica qué significa de verdad «archivar» en cada lado.

## Dónde caen los límites del plan

Los buzones conectados son lo que marca el precio de los planes:

- **Gratis.** Un buzón conectado.
- **Personal.** Unos cuantos buzones para una sola persona, un límite de ráfaga más alto y soporte prioritario por correo.
- **Pro.** Más buzones para una persona que lleva un negocio, una sola búsqueda en todos los buzones, recordatorios de seguimiento y posponer, un resumen matinal, tus propias instrucciones para la IA en cada buzón, webhooks de correo nuevo, un límite de ráfaga aún mayor y un historial de analíticas más largo.
- **Business.** Para un equipo, con miembros sin coste adicional: cada persona conecta sus propios buzones en privado, las direcciones compartidas son de toda la empresa, hay un bloque de buzones incluido con un precio por buzón a partir de ahí, roles, administradores que aprueban los envíos retenidos y un espacio de trabajo separado por cliente o negocio.

En los planes Gratis y Personal, una rutina entre buzones es una llamada por buzón, así que tu número de buzones marca el volumen tanto como tus hábitos. Los precios y el número de buzones actuales están en [precios](/pricing).

## Preguntas frecuentes

**¿Cómo sabe el agente a qué buzón me refiero?**
Por \`inbox_list\`, que devuelve la dirección y el nombre visible de cada buzón que puede usar. Nombra la dirección en tu solicitud. Un identificador de buzón y una dirección que no coinciden se rechazan, no se adivinan.

**¿Saldrán las respuestas desde la dirección correcta?**
Sí, cuando envías desde el buzón al que pertenece esa dirección: cada buzón envía a través de su propio proveedor, su nombre visible y su firma. Una dirección From distinta funciona en un buzón IMAP una vez que la verificas con un código enviado a esa dirección. Outlook envía desde la dirección conectada, y una dirección From sin verificar se rechaza.

**¿Puedo dejar que el agente envíe libremente desde un buzón y retener otro?**
Sí. La **Regla de envío** se configura por buzón, así que un buzón puede enviar automáticamente mientras otro espera una aprobación con la sesión iniciada.

**¿Se almacena en algún sitio el correo de todas esas cuentas?**
El correo que lee tu agente, no: se obtiene en tiempo real de tu proveedor en cada solicitud y luego se descarta. Se conserva la credencial cifrada del proveedor, además de lo que necesita una función que actives, como un correo programado o un envío a la espera de aprobación. Consulta [seguridad](/security).

## Siguiente paso

[Empieza gratis](/signup), conecta tu buzón más activo y pregunta a tu agente qué necesita respuesta hoy. Añade la segunda y la tercera cuenta cuando quieras una sola respuesta en vez de tres. La [documentación](/docs) tiene la referencia completa de herramientas, y los [detalles por proveedor](/docs/providers) cubren lo que admite cada tipo de buzón.`,
};

export default translation;
