const translation = {
  title: 'Cómo usar un buzón compartido en ChatGPT o Claude',
  description:
    'Conecta el buzón de soporte por IMAP, deja que el equipo prepare borradores en ChatGPT o Claude y decide quién puede enviar. Comprueba los permisos paso a paso.',
  coverAlt: 'Un asistente de IA clasifica los mensajes recibidos para su revisión',
  content: `Dos personas atienden support@. Por la mañana, una clasifica las solicitudes de reembolso y prepara borradores. Por la tarde, la responsable comprueba los pedidos y envía las respuestas. Con MCPEmails Business, cada una usa ChatGPT o Claude con su propia cuenta. Solo la responsable necesita permiso para enviar desde support@.

Si una sola persona lleva varias direcciones, consulta [cómo usar varias cuentas en Claude y ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt). Aquí dos personas necesitan permisos distintos sobre el mismo buzón.

## ¿Tiene support@ su propia bandeja de entrada?

Pregunta al administrador dónde llegan los mensajes dirigidos a support@.

- **Buzón con acceso propio.** Confirma los [ajustes de IMAP y SMTP](/connect/imap) con tu proveedor. Conecta el buzón una sola vez en MCPEmails. No escribas la contraseña en el chat.
- **Alias o reenvío.** Si support@ entrega en la bandeja de quien fundó la empresa, compartirla podría exponer todo lo demás que hay en ella. Pide al proveedor un buzón independiente antes de dar acceso al equipo.
- **Buzón compartido de Microsoft 365 con acceso delegado.** En **Conectar bandeja**, elige **Outlook**, marca **Buzón compartido o delegado**, introduce la dirección del buzón e inicia sesión con tu propia cuenta de trabajo de Microsoft 365. Necesitas Full Access para leerlo, y Send As o Send on Behalf para enviar. Revisa los [requisitos de Microsoft 365](/connect/office365) con el administrador.

## Configura dos niveles de acceso

1. [Prueba un buzón gratis](/signup). Conecta un buzón de prueba y sigue la guía de [ChatGPT](/blog/connect-chatgpt-to-email) o [Claude](/blog/connect-claude-to-email). Comprueba que el asistente encuentra un mensaje de prueba sin datos sensibles.
2. [Consulta el precio de Business](/pricing) antes de invitar a nadie. Si gestionas varios clientes, crea [un espacio de trabajo por cliente](/blog/ai-email-for-agencies-and-client-work) antes de conectar su correo.
3. En Bandejas de entrada, abre support@. En **Quién puede usarlo**, elige **Toda la empresa**. En ese momento cualquiera del espacio de trabajo puede enviar desde esa dirección. Empieza en un espacio vacío si hay miembros que nunca deban tener ese acceso.
4. En Miembros, abre **Buzones de empresa**, selecciona support@ y pon **Compartido con** en **Solo personas elegidas**. Guarda la restricción antes de invitar al equipo. Asigna **Puede leer** al turno de mañana para buscar y preparar borradores, y **Puede enviar** a la responsable. Guarda y pide a cada persona que conecte su propia cuenta.
5. Si el propietario o un administrador debe verificar las respuestas, pon la **Regla de envío** de support@ en **Revisar antes de enviar** ([revisión de envíos](/blog/approve-ai-agent-email-sends)).

En [atención al cliente](/for/customer-support), acuerda quién gestiona los reembolsos al cambiar de turno. En una [tienda online](/for/ecommerce), busca el número de pedido para comprobar si alguien ya prometió el reembolso.

## Prueba un cambio de turno

Deja un mensaje titulado «Reembolso 482» en support@ y otro distinto en un buzón privado. Abre una conversación nueva desde la cuenta del turno de mañana.

> Enumera los buzones a los que tengo acceso. Busca Reembolso 482 en support@. Prepara un borrador de respuesta para pedir la fecha del pedido. Muéstrame el remitente y deja el mensaje sin enviar.

Comprueba que el buzón privado de la otra persona no figura en la lista. Pide a la responsable que abra el borrador en el buzón y revise el remitente. Antes de enviar, decide con tu equipo quién responde. Si un compañero ya respondió en las últimas 24 horas, el asistente recibe el aviso antes de enviar, y la respuesta puede salir igualmente. Un propietario o administrador puede dar a todos los buzones de empresa las mismas indicaciones y la misma firma en **Ajustes**, **Buzones de la empresa**: **Instrucciones para todas las IA** y **Firma de la empresa**.

Si vais a añadir sales@ y billing@, [comparad las opciones individuales y de equipo](/for/business) y repetid la prueba en cada buzón.`,
};

export default translation;
