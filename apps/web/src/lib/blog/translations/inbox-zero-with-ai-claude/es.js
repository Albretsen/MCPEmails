const translation = {
  title: 'Inbox zero con IA: Claude en tu bandeja de entrada real',
  description:
    'Llega al inbox zero con IA: Claude clasifica, archiva, etiqueta y redacta respuestas en tu Gmail, Outlook o IMAP por MCP. Con una rutina y los prompts exactos.',
  coverAlt: 'Llega al inbox zero con IA: Claude clasifica, archiva y redacta respuestas en tu bandeja real a través de MCP',
  content: `El inbox zero siempre ha tenido el mismo problema: alcanzarlo te cuesta una hora que no tienes, y mañana vuelves a tener cincuenta sin leer. Un agente de IA cambia las cuentas. En lugar de ordenar tú los mensajes uno a uno, le dices a Claude qué significa "gestionado" y se ocupa de toda la bandeja a la vez: clasifica, archiva, etiqueta y redacta respuestas sobre tu correo *real*, en directo.

Esta guía es la rutina: un bucle repetible que puedes ejecutar cada mañana, los prompts exactos que lo impulsan y la única regla que lo mantiene seguro (el correo que lee Claude nunca se almacena). Da por hecho que Claude ya puede ver tu bandeja de entrada. Si todavía no puede, empieza por [cómo conectar Gmail con Claude](/blog/connect-gmail-to-claude) (o la [guía de Outlook y Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp)), que lleva unos dos minutos, y luego vuelve. Si usas iCloud, Fastmail u otro servidor IMAP, sigue en su lugar la [guía para conectar el correo a Claude](/blog/connect-claude-to-email).

## Por qué el "inbox zero" por fin es realista con IA

El inbox zero se derrumba por la suma de volumen y criterio. La mayoría de los mensajes necesitan una *decisión* (archivar, responder, posponer, eliminar), y tomar cincuenta pequeñas decisiones es agotador. Claude es bueno precisamente en eso: leer el mensaje, aplicar tus reglas, ejecutar la acción. No se aburre con el cuadragésimo boletín.

El cambio clave es que dejas de *procesar* el correo y pasas a *supervisarlo*. Tú fijas la política ("archiva todos los boletines, marca cualquier cosa de un cliente, redacta respuestas que yo pueda aprobar") y Claude la ejecuta sobre toda la bandeja en una sola pasada.

## La rutina matinal, en cinco prompts

Ejecútalos en orden. Cada uno es una frase normal: Claude lo asigna a la herramienta correcta (\`email_read\`, \`email_organize\`, \`draft\`) entre bastidores.

**1. Hazte una idea del panorama.**

> "Resume mis correos sin leer de las últimas 24 horas. Agrúpalos en: necesita respuesta, para tu información y ruido."

Claude lista y lee tu correo sin leer y te entrega una visión clasificada en lugar de un muro de asuntos. Ahora sabes a qué te enfrentas en un párrafo.

**2. Elimina el ruido.**

> "Archiva todos los boletines y correos promocionales de esa lista. No toques nada de una persona real."

Aquí \`email_organize\` hace el trabajo aburrido: archiva en masa para que tu bandeja solo contenga cosas que podrían necesitarte. Aquí suele desaparecer la mitad de la bandeja.

**3. Etiqueta lo que queda.**

> "Etiqueta como 'Prioritario' cualquier cosa de un cliente o sobre una factura, y como 'Para tu información' aquello en lo que solo estoy en copia."

Ahora los supervivientes están ordenados. Claude aplica etiquetas de Gmail (o carpetas en Outlook e IMAP) para que los hilos importantes queden agrupados visualmente antes de que dediques un segundo de atención.

**4. Redacta las respuestas, pero no las envíes.**

> "Por cada correo que necesite respuesta, escribe un borrador breve con mi tono. Guárdalos como borradores; no envíes nada."

Esta es la parte que de verdad te ahorra la hora. Claude crea borradores reales (con \`draft\`) que quedan en tu bandeja, listos para que los revises, ajustes y envíes. Mantienes el control de cada mensaje saliente; consulta [OAuth frente a claves de API](/blog/oauth-vs-api-keys-ai-email-access) si prefieres conceder solo lectura y que nunca pueda enviar.

**5. Pospón el resto.**

> "Pospón los dos hilos que no he decidido hasta mañana a las 08:00."

Todo lo que no puedas resolver se pospone con la herramienta \`reminder\`: sale de la bandeja y vuelve a la hora que fijes, así que sale de tu cabeza sin quedar olvidado. Posponer y los recordatorios de seguimiento están en los planes Pro y Business. Eso es el inbox zero: nada sin gestionar, nada olvidado.

## Conviértelo en un hábito, no en una tarea pesada

La rutina anterior dura unos cinco minutos una vez que Claude hace el trabajo duro. Algunas formas en que la gente la mantiene constante:

- **Una frase desencadenante.** Guarda toda la secuencia como un único mensaje: *"Ejecuta mi clasificación matinal de la bandeja."* Claude recuerda los pasos dentro de una conversación, así que una sola línea arranca el bucle.
- **Ajusta las reglas con el tiempo.** Cuando Claude archive algo que no debería, díselo una vez ("nunca archives nada de mi jefe") e incorpóralo a tus instrucciones permanentes.
- **Limpieza a fondo semanal.** Una vez por semana: *"Encuentra todos los correos sin leer de más de un mes y archívalos o elimínalos."* La cola larga es donde el inbox zero suele morir; deja que Claude la despeje. Para más patrones, consulta [las mejores formas de dejar que Claude gestione tu bandeja](/blog/best-ways-to-let-claude-manage-your-inbox) y el [manual de clasificar y resumir](/blog/ai-agent-triage-summarize-inbox).

## La única regla que mantiene esto seguro

Entregar toda tu bandeja a una IA suena arriesgado hasta que sabes adónde van los datos: **a ninguna parte.** Con MCPEmails, cada uno de esos prompts obtiene tu correo en directo desde Gmail, Outlook o IMAP, se lo entrega a Claude para esa única acción y lo descarta de inmediato. Los cuerpos, los asuntos y los archivos adjuntos del correo que lee Claude nunca se almacenan. Por cada bandeja se guarda un token cifrado para que pueda producirse la siguiente llamada, además de los pocos datos que necesita una función que actives, como un mensaje programado que espera a enviarse. Esa es la diferencia entre darle a un agente una *llave* y darle una *copia permanente de todo*; aquí tienes [por qué importa que "el correo nunca se almacena"](/blog/why-email-never-stored-matters), y el [desglose completo de seguridad](/blog/is-it-safe-to-give-ai-agent-email-access) si quieres el modelo de amenazas.

También mantienes una línea firme respecto al envío: los borradores siguen siendo borradores hasta que los apruebas, y puedes conceder acceso de solo lectura para que Claude literalmente no pueda enviar.

## Llega a cero hoy mismo

No necesitas una nueva aplicación de correo ni un sistema de productividad, solo tu bandeja de entrada actual y un agente que pueda actuar sobre ella. Conecta tu bandeja una vez, pega el endpoint en Claude y ejecuta los cinco prompts de arriba. El plan Gratis no necesita tarjeta y conecta una bandeja, para siempre.

[Conecta tu bandeja gratis](/signup) y pídele a Claude que clasifique tu correo sin leer. Inbox zero, supervisado en lugar de sufrido.`,
};

export default translation;
