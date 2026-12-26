const translation = {
  title: "Cómo aprobar correos de la IA antes del envío",
  description: "Exige aprobación antes de que ChatGPT o Claude envíen correo. Prueba el rechazo y comprueba quién revisa los mensajes en buzones privados y de empresa.",
  coverAlt: "Cómo aprobar correos de la IA antes del envío",
  content: `Puedes exigir que una persona apruebe los correos que ChatGPT o Claude intentan enviar mediante MCPEmails. Pon la regla de envío del buzón en **Revisar antes de enviar**. Cuando el asistente intenta enviar, el mensaje espera en **Aprobaciones** hasta que una persona con la sesión iniciada lo aprueba o lo rechaza.

## Las tres reglas de envío

Cada buzón tiene una regla de envío. Abre **Bandejas de entrada**, haz clic en el buzón y abre la pestaña **Regla de envío** en el panel lateral. Solo los propietarios y administradores del espacio de trabajo pueden cambiarla.

- **Revisar antes de enviar.** Los envíos, respuestas, reenvíos, envíos de borradores y envíos programados que hace un asistente o una clave de API esperan hasta que una persona con la sesión iniciada los aprueba. Marca **Mostrar tarjeta de revisión en el chat** para recibir además cada envío retenido como una tarjeta en los chats compatibles.
- **Confirmar en el chat.** El asistente te muestra el mensaje y te pide un sí en el chat, y luego envía ese mensaje exacto. Es una confirmación en el chat. No es una aprobación con la sesión iniciada. Evita que un asistente bienintencionado envíe demasiado pronto, y nada más.
- **Enviar automáticamente.** Sin confirmación habitual. Se mantienen las reglas del espacio de trabajo y los bloqueos de seguridad.

Haz clic en **Guardar ajuste de revisión** para guardar tu elección.

## Qué cambia cuando el envío requiere aprobación

Con **Revisar antes de enviar**, una solicitud de envío se convierte en una acción propuesta en lugar de un envío inmediato. MCPEmails guarda la solicitud cifrada y la muestra en la página **Aprobaciones**. Quien revisa ve el mensaje completo, la firma y cada archivo adjunto por su nombre, y luego la aprueba o la rechaza. Un asistente o una clave de API nunca pueden aprobar. La tarjeta del chat puede rechazar una solicitud, y aprobar abre mcpemails.com, donde debes tener la sesión iniciada.

El correo sale justo después de la aprobación. Un mensaje programado sale a su hora, o de inmediato si esa hora ya ha pasado. Una solicitud que cambia después de que la abrieras debe revisarse de nuevo.

La aprobación es, a propósito, un ajuste del buzón, no otra convención de prompt que el agente tenga que recordar. Decirle a un agente «no envíes todavía» es útil, pero sigue siendo una instrucción. Un requisito de aprobación es un control del producto que se aplica incluso cuando un flujo de trabajo se complica o un prompt es imperfecto.

## Prueba la aprobación del correo de trabajo

1. Abre **Bandejas de entrada** en MCPEmails y haz clic en un buzón de prueba que controles. En la pestaña **Regla de envío**, elige **Revisar antes de enviar** y haz clic en **Guardar ajuste de revisión**.
2. Usa una conexión del asistente con permiso de envío desde ese buzón. Pídele que te envíe un correo con el asunto «Prueba de aprobación». Guardar un borrador por sí solo no genera una solicitud.
3. Abre **Aprobaciones** y haz clic en **Revisar y aprobar** para revisar remitente, destinatarios y contenido. Rechaza la prueba y comprueba el estado antes de repetir la configuración en los demás buzones de trabajo.
4. En un [buzón compartido](/for/teams), pide a la persona encargada de revisar que abra también la solicitud de prueba. En un buzón de empresa, quien revisa debe ser propietario o administrador del espacio de trabajo. Si no tiene acceso a ese buzón puede decidir, pero no ve el texto del mensaje.

Un [equipo de contabilidad](/for/accountants) puede hacer esta prueba antes de permitir recordatorios de facturas. Contrasta siempre el destinatario y el número de factura con tus registros.

## Dónde apruebas

Todas las vías terminan con una persona con la sesión iniciada que toma la decisión.

- **La página Aprobaciones** del panel. Haz clic en **Revisar y aprobar** y luego en **Aprobar y enviar**, o haz clic en **Rechazar**.
- **El correo de aprobación.** Alrededor de un minuto después de que se retenga un envío, las personas que pueden decidirlo reciben un correo con botones para aprobar y para rechazar. Cada botón abre una página donde confirmas con la sesión iniciada. Los enlaces dejan de funcionar cuando el envío se decide o caduca. Los reenvíos de una automatización llegan en un correo por automatización, con un enlace a **Aprobaciones** en lugar de botones.
- **Slack**, para los buzones de empresa compartidos con todo el espacio de trabajo. Un propietario o administrador abre **Aprobaciones**, luego **Ajustes**, **Canal de Slack** y **Conectar**, y pega una URL del webhook entrante de Slack. El canal recibe un mensaje por cada envío retenido, con botones que abren MCPEmails. Los envíos de buzones privados y de buzones compartidos con personas elegidas nunca se publican en Slack.
- **La aplicación MCPEmails** para iPhone y Android. Revisa, edita, aprueba o rechaza un envío retenido, de uno en uno o varios a la vez, con notificaciones push opcionales. La aplicación es gratuita y los enlaces están al pie de todas las páginas de mcpemails.com.

## ¿Quién decide si sale el mensaje?

En un buzón privado, solo su titular puede ver la solicitud y decidir. Nadie más ve la solicitud, ni siquiera el propietario del espacio de trabajo y los administradores. En uno de empresa, decide un propietario o administrador del espacio de trabajo. Los miembros pueden ver la solicitud, pero no decidirla.

Además, así es más fácil razonar sobre la revisión. Un mensaje tiene uno de unos pocos estados claros: pendiente, aprobado y en cola de entrega, rechazado, cancelado o caducado. El objetivo no es convertir cada correo en una reunión de comité. Es poner un punto de control deliberado delante de los envíos en los que importa el criterio.

## Cuánto espera un envío retenido

Un envío retenido espera 1 día salvo que lo cambies. Un propietario o administrador del espacio de trabajo puede abrir **Aprobaciones**, luego **Ajustes**, y poner **Los envíos retenidos caducan tras** en 1, 3, 7 o 14 días. El nuevo plazo se aplica a los envíos retenidos después del cambio. Cuando se agota el plazo, la solicitud caduca y no se envía nada. Pide al asistente que prepare el correo de nuevo si todavía lo quieres.

## Envíos que esperan diga lo que diga la regla de envío

Tres cosas pueden retener un envío incluso en un buzón puesto en **Enviar automáticamente**.

- **Reenvíos de automatizaciones.** Un reenvío hecho por una [automatización](/blog/automated-email-triage-rules) espera la aprobación durante al menos 7 días. Si caduca o falla, usa **Reenviar de nuevo** en **Decididos recientemente**. La excepción es una regla sin aprobación: un propietario o administrador del espacio de trabajo hace clic en **Añadir regla** en la página **Automatizaciones** e indica hasta 20 direcciones exactas. Entonces un reenvío sale sin aprobación cuando una regla cubre todas las direcciones a las que va. Ningún asistente ni clave de API puede añadir una regla. El correo que no superó la comprobación DKIM o DMARC, el que llegó antes de que la regla estuviera activa y todo lo que supere el límite diario de la regla siguen esperando. Con **Solo remitentes verificados** activado, que es lo predeterminado, también espera el correo cuyo remitente no se puede verificar. En un buzón privado solo cuenta una regla creada por su titular.
- **Destinatarios externos, en el plan Business.** En **Ajustes**, **Espacio de trabajo**, **Avanzado**, un propietario o administrador puede rellenar **Dominios de destinatario permitidos**. Entonces el correo a cualquier persona fuera de esos dominios espera la aprobación. En un buzón de empresa lo aprueba un propietario o administrador del espacio de trabajo; en un buzón privado, su titular.
- **Bloqueos de seguridad.** Cuando un mismo mensaje idéntico va a muchos destinatarios en una hora, las copias siguientes esperan la aprobación. Un mensaje programado que lleva un día o más de retraso también pasa a **Aprobaciones**.

## Una forma útil de repartir el trabajo

El flujo más limpio es sencillo:

1. Deja que el agente lea, busque y resuma el buzón.
2. Pídele que prepare una respuesta o un seguimiento cuando convenga.
3. Revisa solo los mensajes que están listos para salir de la empresa.
4. Aprueba los correctos. Rechaza los que necesiten cambios y pide una versión revisada.

Por ejemplo, un responsable de soporte puede pedir: «Redacta respuestas para los cinco clientes que más tiempo llevan esperando, en nuestro tono conciso habitual». Cuando el responsable pide al agente que envíe esas respuestas desde un buzón puesto en **Revisar antes de enviar**, las solicitudes entran en la cola. El responsable abre **Aprobaciones**, revisa el pequeño conjunto de mensajes finales y les da salida. Nadie tiene que copiar texto entre herramientas ni ceder acceso de envío sin supervisión.

## Cuándo activarla

Elige **Revisar antes de enviar** para un buzón cuando se cumpla alguna de estas condiciones:

- El agente escribe a clientes, clientes potenciales, proveedores o candidatos.
- Varias personas comparten la responsabilidad de la dirección.
- El buzón representa una función regulada o sensible.
- Todavía estás aprendiendo cómo se comporta un agente con tu correo real.

Para recordatorios personales de bajo riesgo, puedes decidir que **Enviar automáticamente** es adecuado. MCPEmails te deja tomar esa decisión buzón por buzón en lugar de imponer una misma postura de seguridad a todas las cuentas.

## Aprobar no es lo mismo que tener menos capacidades

Las mejores barreras no vuelven inútil a un agente. Tu agente puede seguir identificando mensajes urgentes, usar un [flujo repetible para clasificar el correo](/blog/ai-agent-email-workflows-and-prompts), preparar respuestas en el hilo correcto y programar un envío para más tarde. La aprobación solo separa la preparación del compromiso.

Esa separación ayuda sobre todo si es la primera vez que das acceso al correo a una IA. Empieza con una clave de API de solo lectura y luego permite redactar o enviar con la aprobación activada. Cuando confíes en el flujo, mantén el paso de aprobación en los buzones de más riesgo y elige una configuración más ligera en los demás. Para el modelo de seguridad más amplio, lee la [guía de acceso seguro al correo](/blog/is-it-safe-to-give-ai-agent-email-access). Cómo gestionan el envío los conectores propios de Claude para Gmail y Microsoft 365 se compara en [¿puede Claude enviar correos?](/blog/can-claude-read-my-email#can-claude-send-emails)

## Mantén al agente centrado, no sobrecargado

La aprobación forma parte del diseño general de MCPEmails: una superficie de correo compacta con acciones claras, no un montón de herramientas solapadas y rituales de seguridad. El agente recibe un conjunto pequeño de verbos de correo; el producto aplica la política de aprobación donde cuenta. Obtienes una automatización más segura sin hacer más difícil de usar cada flujo.

¿Quieres probarlo? Conecta un buzón, pon su regla de envío en **Revisar antes de enviar** y deja que tu agente prepare la siguiente tanda de respuestas para revisarlas.`,
};

export default translation;
