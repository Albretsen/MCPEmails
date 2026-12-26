const translation = {
  title: 'Reglas automáticas de triaje de correo sin modelo de IA',
  description:
    'Automatizaciones de MCPEmails: una búsqueda guardada y una acción fija, con cadencia y sin modelo que lea tu correo. Previsualiza, activa y revisa el registro.',
  coverAlt:
    'Reglas de triaje de correo desatendidas en MCPEmails: una búsqueda guardada más una acción fija según un calendario',
  content: `Cada mañana le pides a tu agente que despeje el ruido: archivar las notificaciones de compilación, marcar los recibos como leídos, reenviar las facturas a tu contable. Funciona. También cuesta una llamada al modelo cada vez, y el martes hace algo ligeramente distinto de lo que hizo el lunes.

MCPEmails tiene una segunda superficie para exactamente ese correo. Una **automatización** es una búsqueda guardada más una acción fija, evaluada con una cadencia y sin ningún modelo de por medio. El correo se compara, nunca se interpreta.

**Ir a:** [Qué es una regla](#qué-es-realmente-una-automatización) · [Crea una](#crea-una-previsualiza-crea-activa) · [Qué puede y qué no](#lo-que-una-regla-puede-y-no-puede-hacer) · [Cuándo no escribirla](#cuándo-no-escribir-una-regla)

## Qué es realmente una automatización

Tres partes, y nada más.

- **Un filtro.** Los mismos criterios estructurados que acepta una búsqueda: \`from\`, \`to\`, \`cc\`, \`subject\`, \`body\`, \`text\`, \`unread\`, \`has_attachment\`, \`flagged\`, \`since\`, \`before\`. Se exige al menos un criterio. Un filtro vacío se rechaza de plano: con una cadencia rápida procesaría todo tu buzón, algo que es mucho más probable que sea una errata que una intención.
- **Una acción.** Exactamente una, de un conjunto cerrado, fijada al crear la regla.
- **Una cadencia.** \`interval_minutes\`, tomada de una escala fija: 15, 30, 60, 180, 360, 720 o 1440 minutos. Una escala en vez de un entero libre, porque una regla de un minuto no consigue nada salvo que te limiten la tasa de llamadas.

Define también \`max_messages_per_run\` (25 por defecto, 200 como máximo): es el radio de impacto por ejecución y limita cuánto correo puede tocar un filtro defectuoso antes de que una persona vea el registro de ejecuciones. Una regla se ejecuta con la credencial que la creó, y sus permisos se vuelven a comprobar en cada ejecución, así que revocar la clave detiene la regla en su siguiente ejecución.

## Por qué una regla supera a pedírselo al agente cada mañana

- **Coste.** Una regla no gasta tokens. La conversación matutina los gasta a diario, sobre correo cuyo tratamiento decidiste hace meses.
- **Repetibilidad.** El mismo filtro produce la misma acción. No hay un «hoy decidió otra cosa» porque no hay ninguna decisión.
- **Sin movimientos alucinados.** Una regla no puede inventarse una carpeta, improvisar un destinatario ni actuar según una instrucción encontrada dentro del cuerpo de un correo.
- **Se ejecuta mientras duermes.** MCPEmails funciona por lo demás con sondeo: el agente comprueba si hay correo nuevo cuando se lo pides. La regla es la parte que no hay que pedir.

## El triaje con agente y las reglas desatendidas hacen cosas distintas

Las reglas se ocupan del correo identificable por su sobre: un remitente conocido, un prefijo de asunto estable, una marca de no leído, un adjunto. La conversación se ocupa del correo que requiere criterio. No expreses criterio como un filtro: una regla que adivina la intención a partir de una línea de asunto se equivocará sin supervisión, a escala y durante semanas. Si la decisión exige entender el cuerpo, mantenla en una conversación y usa el [manual de triaje y resumen](/blog/ai-agent-triage-summarize-inbox).

## Crea una: previsualiza, crea, activa

Tres pasos en ese orden. El orden es la propiedad de seguridad. La página **Automatizaciones** del panel hace lo mismo sin un chat: haz clic en **Nueva automatización**, previsualiza las coincidencias y guarda. Una automatización nueva empieza en pausa.

### Paso 1: prueba en seco el filtro

\`automation_read\` con la acción \`preview\` es una prueba en seco. Informa de lo que un filtro encuentra ahora mismo, no aplica nada, no envía nada y no reclama ningún mensaje en el registro de deduplicación, así que nunca consume correo que debería ver una ejecución real posterior. Previsualiza un \`filter\` sin guardar, o una regla guardada mediante \`automation_id\`. Una regla actúa solo sobre el correo que llega después de que la actives por primera vez. Pon \`include_past_mail\` en true, en la previsualización y en la regla, si también debe ocuparse del correo coincidente que ya está en el buzón.

> Previsualiza un filtro de automatización en mi buzón de trabajo: correo no leído de notifications@github.com. Muéstrame qué encontraría ahora mismo. No crees ni cambies nada.

Lee las coincidencias. Si algo de esa lista no debería moverse, el filtro está mal: ajústalo y previsualiza otra vez.

### Paso 2: crea la regla

\`automation\` con la acción \`create\` necesita cuatro cosas: \`name\`, \`filter\`, \`rule_action\` e \`interval_minutes\`. Fíjate en las dos claves, porque es fácil confundirlas. En la herramienta, \`action\` selecciona la operación (create, update, enable, disable, delete). \`rule_action\` es lo que la **regla** le hace al correo coincidente.

> Crea una automatización llamada «GitHub notifications» en mi buzón de trabajo. Filtro: de notifications@github.com. Acción de la regla: mover a la carpeta Notifications. Intervalo: 60 minutos.

La regla se crea **desactivada**, y eso no es un indicador que puedas cambiar en la misma llamada. Activarla es siempre un acto aparte y explícito, de modo que ningún trabajo desatendido sobre el buzón arranca como efecto secundario de crear una regla.

### Paso 3: actívala

\`automation\` con la acción \`enable\`. La regla pasa a estar pendiente de inmediato y luego sigue su cadencia. Actúa sobre el correo que llega a partir de ahora, y sobre el que ya está en el buzón solo si \`include_past_mail\` está activado. Este es el momento en que el servidor empieza a tocar tu buzón sin que nadie mire, y por eso tiene su propio paso. \`delete\` elimina una regla pero conserva su historial de ejecuciones.

## Lo que una regla puede y no puede hacer

Las cinco acciones de regla:

- **move** a una carpeta que tú indiques.
- **label**, aplicada como etiqueta de Gmail, categoría de Outlook o palabra clave IMAP. En IMAP una etiqueta es un átomo, así que los espacios se convierten en guiones bajos.
- **mark_read**.
- **forward** hasta a diez destinatarios, con una nota breve opcional. Un reenvío queda retenido para [aprobación humana](/blog/approve-ai-agent-email-sends), diga lo que diga la regla de envío del buzón: esa regla significa «una persona vigila los envíos de este buzón», y un ejecutor desatendido es justo lo que rompe esa premisa. La única excepción es una regla sin aprobación, que un propietario o administrador del espacio de trabajo añade en la página **Automatizaciones** para direcciones exactas. Debe cubrir todas las direcciones a las que va el reenvío, y ningún asistente ni clave de API puede añadir una. En un buzón privado solo cuenta una regla creada por su titular. Un reenvío retenido espera al menos 7 días, y uno caducado se puede enviar con **Reenviar de nuevo**.
- **draft_reply**, que solo escribe un borrador y nunca envía. Su plantilla sustituye \`{{sender_name}}\`, \`{{sender_email}}\`, \`{{subject}}\` y \`{{date}}\`, y nada más. Los cuerpos de los mensajes no se interpolan nunca.

Lo que una regla no puede hacer:

- **Borrar correo.** Borrar no está disponible para una automatización. Mover a la Papelera también se rechaza, en cualquier idioma: todos los proveedores la vacían con un temporizador, así que archivar ahí es un borrado con mecha retardada. Archiva en una carpeta tuya y bórrala tú mismo cuando hayas leído el registro de ejecuciones. Correo no deseado y Spam sí están permitidos, porque archivar ahí el correo que no quieres es un motivo habitual para crear una regla.
- **Interpretar nada.** Ni resúmenes ni «si suena urgente».
- **Encadenar dos acciones.** Etiquetar y marcar como leído son dos reglas sobre el mismo filtro.

## Seguimiento del historial de ejecuciones

\`automation_read\` con la acción \`runs\` lista las ejecuciones recientes y sus contadores: coincidencias, procesados, correctos, fallidos y omitidos. La acción \`list\` devuelve todas las reglas del espacio de trabajo con su calendario, su acción y su estado de salud; \`get\` lee una al completo, filtro y estado de fallos incluidos.

El contador que conviene entender es el de omitidos (**skipped**). Un recuento alto de omitidos frente a un recuento bajo de procesados no es un problema: significa que una ejecución solapada se deduplicó correctamente. Cada regla reclama un mensaje antes de actuar sobre él, así que una ejecución relanzada no puede mover el mismo correo dos veces. Las reglas además se detienen solas tras cinco ejecuciones fallidas consecutivas, en lugar de seguir chocando eternamente contra un nombre de carpeta incorrecto. El propietario del espacio de trabajo recibe un correo con la causa, y la regla sigue desactivada hasta que alguien la vuelve a activar. Los rechazos temporales del proveedor de correo no cuentan.

## Cuándo no escribir una regla

- La decisión exige leer y entender el cuerpo. Mantenla en una conversación.
- El remitente no es estable. Un filtro sobre un blanco móvil envejece mal.
- Es una limpieza puntual. Pide al agente que ejecute \`email_search_and_move\` una vez y obsérvalo.
- No la has previsualizado. Una regla sin prueba en seco es una conjetura programada.

## Una bandeja realista: unas pocas reglas y una conversación

Cuatro reglas que despejan todo lo mecánico, más una conversación matutina sobre lo que queda:

1. Notificaciones de despliegue de un remitente conocido, movidas a una carpeta, cada 60 minutos.
2. Recibos y confirmaciones de pedido, etiquetados, cada 180 minutos.
3. Facturas de una dirección de facturación conocida, reenviadas a tu contable y retenidas para tu aprobación, cada 720 minutos.
4. Un remitente de boletines que conservas pero nunca lees, marcado como leído, cada 1440 minutos.

Después preguntas a tu agente por los treinta mensajes que quedan en lugar de por los ciento ochenta que llegaron. Las reglas no intentan ser listas. Retiran todo lo que nunca necesitó inteligencia.

## Las reglas cuentan para el uso de tu plan

Cada acción que aplica una regla se contabiliza igual que una interactiva, porque el efecto sobre el buzón es el mismo. Si un espacio de trabajo **Gratis** alcanza su límite mensual, la regla se **pausa** en lugar de fallar: sigue activada y su siguiente ejecución se traslada al momento en que el límite se reinicia. Los planes de pago y sus límites están en la [página de precios](/pricing).

## Preguntas frecuentes

**¿Una automatización usa un LLM?**  
No. Una regla es una búsqueda guardada más una acción fija. El correo se compara, nunca se interpreta, y los cuerpos de los mensajes nunca se copian en nada de lo que produce una regla.

**¿Puede una regla borrar mi correo?**  
No. Borrar no está disponible para las automatizaciones, y mover correo a la Papelera se rechaza por la misma razón. Moverlo a Correo no deseado o Spam sí está permitido.

**¿Qué permiso hace falta?**  
Toda acción de automatización requiere \`manage:automations\`, una concesión distinta de la de leer o enviar, porque tenerla significa que un cliente puede crear reglas permanentes que tocan tu buzón sin supervisión.

**¿Una regla de reenvío enviará correo por su cuenta?**  
Solo donde una persona lo haya permitido. Un reenvío queda retenido para aprobación humana diga lo que diga la regla de envío de tu buzón, salvo que una regla sin aprobación añadida por un propietario o administrador del espacio de trabajo cubra todas las direcciones a las que va. Una regla \`draft_reply\` solo escribe un borrador.

## Siguiente paso

[Crea una cuenta gratuita](/signup), conecta un buzón y pide a tu agente que previsualice un filtro antes de guardar nada. Cuando las coincidencias tengan buena pinta, crea la regla, actívala y lee mañana el registro de ejecuciones. La [documentación](/docs) tiene la referencia completa de herramientas.`,
};

export default translation;
