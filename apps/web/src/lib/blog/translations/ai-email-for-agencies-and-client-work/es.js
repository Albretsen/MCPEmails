const translation = {
  title: 'Buzones de clientes en ChatGPT y Claude para agencias',
  description:
    'Gestiona el correo de varios clientes en ChatGPT o Claude. Separa los espacios de trabajo, limita el acceso y revisa las respuestas con MCPEmails Business.',
  coverAlt:
    'Un agente de IA trabajando sobre buzones de clientes separados con acceso acotado, MCPEmails',
  content: `Si gestionas el correo de más de un cliente, vives con una regla: nada del cliente A puede aparecer en un hilo del cliente B. Un agente de IA no cambia la regla, solo hace que sea más fácil romperla. Un único agente con una única credencial que alcanza todos los buzones que administras está a un descuido de citar la factura equivocada a la persona equivocada.

Hay tres fallos contra los que conviene diseñar: la **fuga entre clientes**, cuando una credencial demasiado amplia permite que una búsqueda encuentre el buzón que no era; el **colaborador que se va**, cuyo portátil sigue guardando una clave de API que funciona; y el **envío sin revisar**, cuando un agente responde al cliente de tu cliente con educación y con datos incorrectos. Si construyes la separación dentro del propio acceso, el agente no puede cruzar la frontera ni aunque una instrucción se lo pida.

**Ir a:** [Un espacio de trabajo por cliente](#un-espacio-de-trabajo-por-cliente) · [Claves de API acotadas](#claves-de-api-acotadas-por-encargo) · [La aprobación previa al envío](#la-aprobación-previa-al-envío)

## Un espacio de trabajo por cliente

El espacio de trabajo es la unidad de separación. Las bandejas, los miembros, las claves de API y la actividad viven dentro de uno, y la frontera se aplica en la base de datos con seguridad a nivel de fila, no filtrando con cuidado en el código de la aplicación. Una clave emitida en el espacio de Acme no puede leer un buzón de Bolt, diga lo que diga la instrucción.

Acme y Bolt tienen cada uno su buzón support@. Antes de la reunión con Acme, abre un chat nuevo con solo la conexión de Acme activa y pide la lista de buzones disponibles. Si aparece Bolt, revisa la conexión y el espacio de trabajo antes de pedir un resumen. Usa otro chat para Bolt para evitar que las respuestas anteriores se mezclen con el siguiente informe.

Tener más de un espacio de trabajo es una función de **Business**. Los miembros no cuestan nada extra. Hay un bloque de buzones incluido, con un precio por buzón para cada uno adicional. La suscripción va asociada a tu cuenta y no a un espacio concreto, así que una sola suscripción Business cubre todos los espacios de cliente que crees. Ponle a cada uno el nombre del cliente, conecta dentro solo los buzones de ese cliente y cambia entre ellos desde la barra lateral del panel.

Por debajo de Business, los planes son de una persona en un espacio: **Pro** para quien lleva un negocio con varias bandejas, **Personal** para unas pocas y **Gratis** para una. Sale más barato, y todos los buzones comparten el mismo radio de impacto. Los precios y el número de bandejas actuales están en [precios](/pricing), y la [matriz de proveedores](/docs/providers) cubre cada proveedor.

## Gestiona los buzones de varios clientes en ChatGPT

En una [agencia](/for/agencies), haz una prueba por cliente.

1. Abre el espacio del cliente, conecta los buzones acordados y envía desde el correo web un asunto de prueba distinto a cada uno.
2. Sigue la [guía de ChatGPT](/blog/connect-chatgpt-to-email). Comprueba el espacio y concede solo lectura a las direcciones acordadas.
3. En un chat nuevo pide a ChatGPT que enumere las direcciones y busque los mensajes de prueba. Detente si aparece otro cliente.
4. Usa una autorización distinta para el siguiente cliente. Si solo puedes tener una conexión activa, desconecta la anterior antes de cambiar. Abrir otro chat no cambia los permisos.

> Busca preguntas pendientes sobre el pedido 842 en soporte y facturación. Agrupa por buzón e indica el asunto y el último remitente. No cambies nada.

## Miembros y roles

Tres roles: **owner** (propietario), **admin** y **member**. Solo el propietario puede cambiar roles. Los admins pueden invitar y quitar miembros, pero no pueden quitar a otro admin. El acceso se define por buzón: los buzones propios de cada persona son privados, y un propietario o admin comparte un buzón de empresa con personas elegidas como **puede leer** o **puede enviar**. Se comprueba en cada llamada, así que una clave o un cliente de IA nunca va más allá del acceso de su dueño: con puede leer, lee, busca y redacta borradores, pero no puede enviar, mover ni eliminar.

Añadir personas es en sí una función de Business, porque Gratis, Personal y Pro son planes de una sola persona. El montaje que funciona: quien lleva la cuenta de un cliente es admin en el espacio de ese cliente y no es miembro de ningún otro, quien hace triaje tiene puede leer en los buzones del cliente que clasifica, y nadie salvo tú tiene un acceso que abarque toda tu cartera.

## Claves de API acotadas por encargo

La clave de API es lo que usa tu agente cuando el cliente MCP no habla OAuth. Hay dos mandos para estrecharla. Gira los dos.

**Permisos.** Una clave lleva una lista explícita de este vocabulario: \`read:email\`, \`search:email\`, \`send:email\`, \`manage:folders\`, \`delete:email\`, \`manage:drafts\`, \`manage:contacts\`, \`schedule:email\`, \`manage:automations\`. Una clave de triaje necesita \`read:email\` y nada más. Trata \`manage:automations\` como el más fuerte de todos: una automatización sigue actuando cuando nadie mira.

**Bandejas.** Una clave alcanza todas las bandejas del espacio, incluidas las que conectes más adelante, o queda restringida a una lista explícita. Para el trabajo con clientes, restríngela.

Emite una clave por encargo o por automatización, con el nombre del trabajo, para que revocarla sea una decisión sobre ese trabajo y no sobre todo tu montaje. La clave en claro se muestra una sola vez, porque solo se guarda un hash SHA-256.

Si la herramienta del cliente habla OAuth, como Claude y la mayoría de clientes MCP, usa esa vía y añade el endpoint:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

La pantalla de consentimiento ofrece una concesión de solo lectura, una estándar y una completa, además de una opción permiso a permiso. [OAuth frente a claves de API](/blog/oauth-vs-api-keys-ai-email-access) explica cuál elegir.

## Primero solo lectura, el envío más tarde

Empieza cada encargo en solo lectura. Un agente que puede leer, buscar y resumir ya cubre el triaje, los informes y el "qué le prometimos en marzo", que es la mayor parte del valor.

> Resume el correo sin leer del buzón de soporte de Acme de los dos últimos días laborables. Agrúpalo en: necesita respuesta hoy, pendiente del cliente y ruido. No envíes, muevas ni borres nada.

Añade capacidad permiso a permiso, cuando una tarea lo necesite. Quedarte corto tiene arreglo: una llamada a la que le falta un permiso devuelve una respuesta clara de permiso insuficiente, así que el cliente puede pedir ese permiso concreto y reintentar.

## La aprobación previa al envío

Para el correo que llega al cliente de un cliente, pon la regla de envío de ese buzón en **Revisar antes de enviar**. Retiene el envío del asistente hasta que una persona con la sesión iniciada lo aprueba, y **Mostrar tarjeta de revisión en el chat** añade una tarjeta en la conversación. **Confirmar en el chat** por sí sola deja la decisión de enviar en manos del asistente.

En un buzón de empresa decide el propietario del espacio o un administrador. En uno privado decide solo su titular. Da acceso al buzón de empresa a quien deba revisar, para que pueda examinar el contenido.

A quien revisa y tiene acceso al buzón, la pantalla de revisión le muestra el remitente, los destinatarios en Para y Cc, el número de destinatarios en Cco, el asunto, los adjuntos y el texto, con el HTML mostrado como código fuente, sin renderizar. Una solicitud pendiente caduca al cabo de 1 día, salvo que un propietario o administrador lo cambie en **Ajustes**, en la página **Aprobaciones**. La retención funciona en todos los planes, incluido el plan Gratis. Más información en [aprobación antes del envío](/blog/approve-ai-agent-email-sends).

## Buzones compartidos como support@ y billing@

Si support@ o billing@ tiene acceso IMAP propio, conecta el buzón en el espacio del cliente con la contraseña normal o de aplicación que exija el proveedor. Si es un alias, comprueba qué buzón recibe los mensajes antes de compartirlo. El nombre visible del remitente es un ajuste por buzón, así que las respuestas salen como "Acme Support" y no como tú.

Si dos personas atienden la misma dirección, [configura un buzón compartido en ChatGPT o Claude](/blog/shared-inbox-chatgpt-claude).

Indica la dirección completa en cada consulta y comprueba el remitente antes de pedir una respuesta.

Deja clara una expectativa desde el principio: MCPEmails funciona por consulta. El agente comprueba el correo nuevo cuando se lo pides, o cuando se ejecuta una automatización programada, así que "respondemos en 60 segundos" no es una promesa que permita esta arquitectura.

## Traspaso y cierre de accesos

Ensáyalo antes de necesitarlo. Cada punto es una acción en el panel.

- **Revocar una clave.** Deja de funcionar al instante, en todos los sitios donde estuviera pegada.
- **Quitar a un miembro.** Eso revoca también las claves de API que esa persona creó en el espacio, y el mismo desmontaje ocurre cuando alguien se va por su cuenta.
- **Pasarlo a puede leer.** En un buzón de empresa, puede leer retira al momento enviar, mover y eliminar, para todas sus claves y clientes de IA, y deja la lectura como estaba.
- **Desconectar el buzón.** Revisa las tareas pendientes al terminar el encargo.
- **Revocar también en el proveedor.** Pide al cliente que borre la contraseña de aplicación o retire la concesión de Microsoft. Ese camino no pasa por ti, y por eso tranquiliza.

Puedes entregar un espacio de trabajo al terminar un proyecto. En la página **Miembros**, elige a la persona del cliente en **Nuevo propietario** y haz clic en **Hacer propietario**. Pasas a ser administrador y entonces puedes salir. Acuerda antes quién paga el plan. El cliente que prefiera empezar de cero abre su propia cuenta y conecta sus propios buzones.

## Qué puedes y qué no puedes prometer a un cliente

Muestra al cliente a qué direcciones llega la conexión y quién revisa los envíos. El cliente de IA recibe los mensajes que consulta. Revisad el [tratamiento y conservación de datos](/security), incluidos los envíos programados y pendientes de aprobación. Pide al cliente que compruebe las condiciones de su proveedor de IA antes de conectar correo confidencial.

## Preguntas frecuentes

**¿Necesito una cuenta de MCPEmails distinta para cada cliente?**  
No. Una cuenta, una suscripción Business y un espacio de trabajo por cliente. La suscripción sigue a tu usuario, así que cada espacio hereda el plan.

**¿Puede un cliente ver el correo de otro?**  
No, si los buzones de cada cliente viven en su propio espacio. La separación se aplica con seguridad a nivel de fila, y una clave emitida en un espacio no puede leer los buzones de otro.

**¿Qué pasa el día que se va un colaborador?**  
Quítalo del espacio de trabajo, lo que revoca en la misma acción las claves que creó allí. Si se queda pero debe dejar de enviar, ponlo en puede leer en los buzones del cliente.

**¿Funciona con un cliente que usa Microsoft 365?**  
Sí. Un buzón de Microsoft 365 se conecta con Iniciar sesión con Microsoft, sin contraseña de aplicación. Muchas organizaciones exigen que un administrador de TI apruebe la aplicación una sola vez para toda la organización antes de que nadie pueda conectarse; el panel te da un enlace para enviar al administrador de TI de tu cliente, y después cada buzón se conecta con normalidad.

## Siguiente paso

[Crea una cuenta gratis](/signup), conecta un buzón de cliente en solo lectura y lanza una instrucción de triaje antes de tocar nada más. Cuando la separación importe, pasa a Business desde la [página de precios](/pricing). La [documentación](/docs) tiene la referencia completa de herramientas y permisos, y [/security](/security) es la página que le pasas a quien revise la seguridad en casa del cliente.`,
};

export default translation;
