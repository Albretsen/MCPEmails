const translation = {
  title: "Cómo conectar varias cuentas de Microsoft 365 a Claude",
  description: "Usa dos cuentas de trabajo en Claude. Inicia sesión en cada cuenta de Microsoft 365 y comprueba los permisos y el buzón donde busca Claude.",
  coverAlt: "Buzones de Microsoft 365 conectados mediante MCPEmails",
  content: `Si gestionas ventas desde una cuenta y renovaciones desde otra, conecta cada buzón a MCPEmails con su propio inicio de sesión de Microsoft. Añade MCPEmails una sola vez a Claude e indica en qué dirección quieres buscar.

## Comprueba qué tienes en Outlook

Abre Outlook y comprueba cómo cambias de dirección. Conviene distinguirlo antes de elegir un plan.

- **Dos cuentas con inicios de sesión distintos.** Sigue los pasos de más abajo. Comprueba que tu [plan de MCPEmails](/pricing) admite las dos bandejas y que tu organización permite el acceso a través de Claude.
- **Dos alias en una misma cuenta.** Conecta una sola vez el buzón receptor. Pide a Claude que revise la línea Para de un mensaje de prueba. Si una regla de reenvío reescribe esa cabecera, filtrar por la dirección original puede dejar correo sin encontrar.
- **Un buzón compartido al que accedes con tu cuenta.** Un buzón delegado no tiene credenciales propias. En **Conectar bandeja**, selecciona Outlook, marca **Buzón compartido o delegado**, introduce su dirección e inicia sesión con tu propia cuenta de trabajo. Leer requiere Full Access a ese buzón, y enviar requiere Send As o Send on Behalf. Si TI ya aprobó MCPEmails antes, tiene que aprobar una vez más para los buzones compartidos.
- **Clientes distintos.** Usa un [espacio de trabajo por cliente](/blog/ai-email-for-agencies-and-client-work) y una conversación aparte para cada proyecto.

## Conecta las dos cuentas de trabajo

1. En MCPEmails abre las bandejas de entrada, elige conectar otra y selecciona Outlook para [Microsoft 365](/connect/office365).
2. Inicia sesión en Microsoft con la primera cuenta y comprueba la dirección al volver al panel.
3. Añade otra conexión y selecciona la segunda cuenta en Microsoft. Verifica que aparezcan dos direcciones distintas.
4. Si Microsoft 365 pide la aprobación de un administrador, envía [estas instrucciones](/docs/microsoft-365-admin-consent) al administrador de TI. Cada organización debe dar su propio consentimiento. Continúa cuando lo recibas.
5. Sigue los [pasos para Claude](/docs/claude). Verifica el espacio de trabajo y concede solo acceso de lectura para la prueba. Si tu organización controla los conectores, consulta al responsable de Claude.

## Prueba cada buzón por separado

Desde Outlook envíate dos mensajes. Usa «Venta 421» para ventas@example.com y «Renovación 872» para renovaciones@example.com. Sustituye los ejemplos por tus direcciones.

> Muestra las direcciones disponibles en MCPEmails. Busca «Venta 421» únicamente en ventas@example.com. Indica buzón, asunto y fecha. Deja el mensaje intacto.

Repite la prueba con la otra dirección y el otro asunto. Si falta una cuenta, revisa el espacio de trabajo y los permisos. Si falta el mensaje, consulta las carpetas y las reglas de Outlook.

## Revisa las dos cuentas cada mañana

> Revisa por separado ventas@example.com y renovaciones@example.com desde el lunes. Enumera las consultas con vencimiento esta semana. Incluye buzón, remitente, asunto y la frase exacta con la fecha límite. Señala fechas ambiguas. No cambies nada.

Pide una propuesta de respuesta en el chat. Antes de usarla, revisa el hilo y el remitente en Outlook. Si habilitas el envío, configura la [aprobación humana](/blog/approve-ai-agent-email-sends) en cada buzón.

Consulta también [cómo combinar proveedores en Claude y ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) y [cómo compartir buzones en equipo](/for/teams).`,
};

export default translation;
