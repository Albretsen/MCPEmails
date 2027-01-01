const es = {
  calendar: {
    title: 'Servidor MCP de calendarios para Claude y ChatGPT',
    description: 'Consulta varios calendarios en Claude o ChatGPT y prepara una respuesta con horas disponibles sin revelar los títulos de tus eventos privados.',
    h1: 'Busca un hueco antes de responder',
    intro: 'Un cliente quiere reunirse el jueves. Pide a tu asistente que consulte los calendarios que elijas y redacte una respuesta con dos horarios posibles.',
    prompt: 'Consulta Trabajo y Familia para el jueves por la tarde. Busca dos huecos de media hora en horario de Londres y prepara una respuesta para Sam.',
    answer: 'Borrador guardado. «Hola, Sam. El jueves puedo a las 14 o a las 16, hora de Londres. ¿Te viene bien alguna de las dos?»',
    steps: [
      'Abre Calendarios y selecciona la conexión que usa tu asistente. Elige un proveedor disponible en tu espacio de trabajo e inicia sesión.',
      'Selecciona los calendarios que quieras consultar. Elige Solo disponibilidad para mantener privados los títulos y las descripciones. Deja los demás calendarios desactivados.',
      'Actualiza las herramientas del asistente. Indica la duración, la fecha y la zona horaria. Para guardar una respuesta, dale también acceso a los borradores del buzón correspondiente.',
    ],
    caveat: 'Un horario sugerido sigue libre hasta que alguien lo reserve. Consultar la disponibilidad no envía invitaciones.',
    faq: [
      ['¿Puedo consultar a la vez mi calendario personal y el del trabajo?', 'Sí. Conecta ambos a la misma clave y selecciona los calendarios. El asistente puede buscar huecos que encajen en los dos.'],
      ['¿Qué muestra Solo disponibilidad?', 'El asistente ve qué calendario consulta y qué horas tienes ocupadas. Para preguntar de qué trata una reunión, permite también el acceso a los detalles de ese calendario.'],
      ['¿Al conectar el correo se incluye mi calendario?', 'No. El acceso al correo permite leer la hora propuesta en un mensaje. Para comprobar si coincide con otra cita, concede acceso al calendario por separado.'],
      ["¿Puedo modificar eventos en Google Calendar?", "Sí, si no tienen invitados. Permite solicitar cambios en ese calendario, aprueba cada propuesta en su enlace y pide al asistente que la aplique."],
    ],
  },
  contacts: {
    title: 'Servidor MCP de contactos para Claude y ChatGPT',
    description: 'Busca contactos guardados y direcciones de mensajes recientes desde el chat. Distingue entre nombres parecidos y redacta el correo desde el buzón adecuado.',
    h1: 'Escribe a alguien por primera vez',
    intro: 'La semana pasada guardaste en el móvil la dirección de Priya. Ahora puedes pedir al asistente que la busque en tu agenda mientras redactas el mensaje de presentación.',
    prompt: 'Busca a Priya en mis contactos guardados. Necesito el correo de la arquitecta para presentarle un proyecto.',
    answer: 'Hay dos coincidencias. ¿Uso priya@studio.example o priya@hill.example?',
    steps: [
      'Abre Contactos y elige la conexión que usas en el chat. Selecciona el proveedor que guarda tus contactos, aunque uses otro para el correo.',
      'Conecta la libreta de direcciones con permiso de lectura. Actualiza las herramientas del asistente y busca a alguien por nombre o correo electrónico.',
      'Comprueba la dirección antes de pedir un borrador. Si hay varias coincidencias, elige la persona e indica desde qué buzón quieres escribir.',
    ],
    caveat: 'El correo permite buscar en mensajes recientes. La libreta de direcciones también incluye personas a las que nunca has escrito. La búsqueda deja intacta la ficha.',
    faq: [
      ['¿Qué pasa si dos personas se llaman igual?', 'Pide ver las coincidencias. MCPEmails solo elige automáticamente una dirección guardada si la búsqueda está completa y hay una única coincidencia exacta.'],
      ['¿Por qué no encuentro un contacto del móvil?', 'Comprueba en qué cuenta se guardó. El móvil puede mostrar varias cuentas juntas. Los contactos guardados únicamente en el dispositivo quedan fuera de la agenda en la nube.'],
      ['¿Puedo buscar sin dar permiso de edición?', 'Contactos de Google es de solo lectura. Puedes buscar nombres y correos guardados. Para editar un contacto, abre Contactos de Google.'],
    ],
  },
  labels: ['Calendario', 'Contactos', 'Ejemplo de conversación', 'Tú', 'Asistente', 'Configuración', 'Elige tu proveedor', 'Preguntas frecuentes', 'Instrucciones del proveedor', 'Abrir Calendarios', 'Abrir Contactos', 'Tú decides qué compartir y puedes desconectar la cuenta cuando quieras.', 'Guías relacionadas'],
  providers: {
    "icloud/calendar": {
      "title": "Conecta el Calendario de iCloud a tu IA con MCP",
      "description": "Busca huecos en tus calendarios de iCloud desde el chat. Comparte tu disponibilidad sin mostrar los títulos de las citas.",
      "h1": "Consulta tu calendario de iCloud con tu asistente",
      "intro": "El iPhone puede mostrar calendarios de varias cuentas. Comprueba cuáles pertenecen a iCloud antes de compartir las horas ocupadas de tu calendario familiar.",
      "prompt": "¿Cabe una llamada de 45 minutos mañana de 15 a 17 en Familia, hora de Londres?",
      "answer": "Sí. Tienes una cita hasta las 15:30. Puedes llamar de 15:30 a 16:15, hora de Londres.",
      "steps": [
        "En account.apple.com, abre Inicio de sesión y seguridad y crea una contraseña específica para MCPEmails.",
        "En Calendarios, selecciona tu clave MCP y Apple iCloud. Introduce el correo de tu cuenta de Apple y la contraseña específica.",
        "Elige Solo disponibilidad para Familia, guarda los permisos y actualiza las herramientas del asistente."
      ],
      "caveat": "El asistente ve el nombre de la cuenta y del calendario. Usa un nombre neutro si revela información privada.",
      "faq": [
        [
          "¿Por qué falta mi calendario del trabajo?",
          "Comprueba la cuenta en Calendario de Apple. Si pertenece a Outlook, conecta Outlook por separado con la misma clave."
        ],
        [
          "¿Por qué se desconectó al cambiar mi contraseña?",
          "Apple revoca las contraseñas específicas al cambiar o restablecer la principal. Crea otra y vuelve a conectar la cuenta."
        ]
      ]
    },
    "icloud/contacts": {
      "title": "Busca contactos de iCloud con IA mediante CardDAV",
      "description": "Conecta Contactos de iCloud por CardDAV y busca direcciones desde el chat. Comprueba dónde se guardan las fichas que faltan.",
      "h1": "Busca direcciones en Contactos de iCloud",
      "intro": "El iPhone reúne fichas de varias cuentas. Comprueba qué lista de iCloud contiene a la persona que buscas.",
      "prompt": "Busca a Riley en iCloud y enséñame las coincidencias antes de elegir destinatario.",
      "answer": "Encontré a Riley Hart (riley@example.org) y Riley Shah (shah@example.org). ¿A quién te refieres?",
      "steps": [
        "Si tienes CardDAV, abre Libretas de direcciones, elige tu clave MCP y asigna una etiqueta única.",
        "Crea una contraseña específica en account.apple.com. Apple exige autenticación de doble factor.",
        "Elige CardDAV y Apple iCloud. Introduce el correo de tu cuenta de Apple y la contraseña específica. Conecta y actualiza las herramientas."
      ],
      "caveat": "CardDAV busca en todas las libretas accesibles desde la cuenta, incluso fuera de la lista que veías en el iPhone.",
      "faq": [
        [
          "¿Tengo que escribir la dirección del servidor?",
          "La opción Apple iCloud busca automáticamente en contacts.icloud.com. Introduce tus credenciales en el panel."
        ],
        [
          "¿Por qué falta una ficha guardada?",
          "Comprueba que incluya una dirección de correo y que esté guardada en iCloud. Una ficha con solo un teléfono no aporta una dirección."
        ]
      ]
    },
    "outlook/calendar": {
      "title": "Conecta el calendario de Outlook a Claude y ChatGPT",
      "description": "Consulta reuniones de Outlook desde el chat. Detecta citas que coinciden y elige qué detalles puede leer tu asistente.",
      "h1": "Detecta reuniones que coinciden en Outlook",
      "intro": "Si tienes dos reuniones a la vez, el asistente puede indicar cuáles son cuando le permites leer sus detalles.",
      "prompt": "Consulta mis reuniones del jueves antes del mediodía en Outlook, hora de Nueva York. ¿Coincide alguna?",
      "answer": "La revisión de diseño dura de 9 a 10 y la planificación de 9:45 a 10:30. Coinciden 15 minutos.",
      "steps": [
        "Abre Calendarios, elige la clave MCP de tu asistente y selecciona Microsoft Outlook.",
        "Elige lectura, inicia sesión con la cuenta de Microsoft adecuada y revisa los permisos.",
        "Permite leer eventos en el calendario elegido. Guarda y actualiza las herramientas del asistente."
      ],
      "caveat": "Tras iniciar sesión en Microsoft, los calendarios siguen siendo privados hasta que les asignes permisos individuales.",
      "faq": [
        [
          "¿Por qué veo un conflicto sin nombres?",
          "Solo disponibilidad muestra los intervalos ocupados. Permite leer eventos en ese calendario para identificar las reuniones."
        ],
        [
          "¿Basta con conectar el correo de Outlook?",
          "El calendario requiere un permiso independiente. Abre Calendarios para autorizar el acceso mediante Microsoft Graph."
        ]
      ]
    },
    "outlook/contacts": {
      "title": "Busca contactos de Outlook con Claude y ChatGPT",
      "description": "Busca correos guardados en Outlook, incluye subcarpetas y decide si quieres consultar el directorio de tu organización.",
      "h1": "Encuentra contactos en las carpetas de Outlook",
      "intro": "Empieza por la carpeta de contactos predeterminada. Si organizas a tus clientes en subcarpetas, puedes incluirlas al conectar Outlook.",
      "prompt": "Busca a Marin en mis contactos de Outlook, incluidas las subcarpetas conectadas. Muéstrame las direcciones.",
      "answer": "Hay dos coincidencias, Marin Cole (cole@example.org) y Marin Bell (bell@example.org).",
      "steps": [
        "En Libretas de direcciones, elige tu clave MCP, Microsoft Outlook y una etiqueta única.",
        "Incluye las subcarpetas que necesites. Para una agenda personal, deja desactivadas las opciones de directorio.",
        "Inicia sesión en Microsoft, revisa los permisos y actualiza las herramientas. Busca un nombre guardado en una subcarpeta."
      ],
      "caveat": "La búsqueda tiene límites. Si hay muchas carpetas, comprueba en Outlook que el contacto no exista antes de crear otra ficha.",
      "faq": [
        [
          "¿Cómo encuentro a un compañero que nunca guardé?",
          "Si tu cuenta profesional o educativa lo permite, activa el directorio. Microsoft recibe la consulta."
        ],
        [
          "¿Quién autoriza los contactos de la organización?",
          "El administrador de Microsoft debe aprobar el acceso a esos contactos. Es independiente de los perfiles de usuario y las carpetas personales."
        ]
      ]
    },
    "caldav": {
      "title": "Conecta un calendario CalDAV a Claude y ChatGPT",
      "description": "Configura tu servidor CalDAV por HTTPS, elige un calendario y consulta tu disponibilidad desde el chat.",
      "h1": "Consulta tu calendario CalDAV desde el chat",
      "intro": "Si tu proveedor ofrece CalDAV, usa la dirección del servidor para que el asistente pueda buscar huecos entre citas.",
      "prompt": "Busca dos horas libres en Estudio el viernes entre las 9 y las 16, hora de Berlín.",
      "answer": "Estudio está libre el viernes de 11 a 13, hora de Berlín.",
      "steps": [
        "Pide a tu proveedor la URL HTTPS pública de CalDAV y una contraseña de aplicación. Verifica el dominio.",
        "En Calendarios, elige tu clave y Otro servidor CalDAV. Introduce la URL, el usuario y la contraseña de aplicación. Añade el correo del calendario si el usuario no es un correo.",
        "Conecta, permite consultar la disponibilidad de un calendario y guarda. Actualiza las herramientas y comprueba un día con una cita conocida."
      ],
      "caveat": "El servidor debe aceptar conexiones HTTPS públicas por el puerto estándar. El acceso limitado a una red doméstica o VPN impide detectar calendarios.",
      "faq": [
        [
          "¿Basta con el dominio y https://?",
          "MCPEmails prueba /.well-known/caldav. Si el proveedor usa otra ruta, introduce su URL HTTPS completa."
        ],
        [
          "¿Sirve un enlace de suscripción ICS?",
          "ICS proporciona eventos. La conexión necesita un servidor CalDAV que permita enumerar los calendarios de tu cuenta."
        ]
      ]
    },
    "carddav": {
      "title": "Conecta tus contactos CardDAV a Claude y ChatGPT",
      "description": "Configura una libreta de direcciones CardDAV por HTTPS y comprueba una dirección de correo guardada desde el chat.",
      "h1": "Busca direcciones en tu servidor CardDAV",
      "intro": "Asigna una etiqueta a cada cuenta para que el asistente sepa dónde buscar, sobre todo si usas varias agendas.",
      "prompt": "Busca lee@example.org solo en la conexión CardDAV Club. ¿Qué nombre figura?",
      "answer": "En Club, lee@example.org figura como Sam Lee.",
      "steps": [
        "En Libretas de direcciones, selecciona tu clave MCP, escribe una etiqueta única y elige CardDAV.",
        "Para un servidor propio, elige Otro CardDAV e introduce la URL HTTPS pública de confianza, tu usuario y una contraseña de aplicación específica.",
        "Conecta y actualiza las herramientas. Busca una dirección completa y compara el resultado con la ficha del servidor."
      ],
      "caveat": "Al conectar se comprueba que el servidor pueda enumerar las libretas. Para buscar, también debe admitir consultas de contactos.",
      "faq": [
        [
          "¿Qué URL debo usar?",
          "Con https://dav.example.org se prueba /.well-known/carddav. Introduce la ruta completa si el administrador indica otra."
        ],
        [
          "¿Puedo compartir una sola libreta?",
          "Se consultan todas las libretas accesibles desde la cuenta. Para limitar el acceso, usa una cuenta que solo pueda abrir la libreta elegida."
        ]
      ]
    },
    "yahoo/contacts": {
      "title": "Busca contactos de Yahoo con IA y CardDAV",
      "description": "Conecta tu agenda de Yahoo mediante CardDAV y busca direcciones guardadas desde el chat con una contraseña de aplicación.",
      "h1": "Consulta tus contactos de Yahoo",
      "intro": "Conecta la agenda de Yahoo por separado para buscar a personas que guardaste aunque nunca les hayas escrito.",
      "prompt": "Busca a Kim en Yahoo. Muestra nombres y correos sin preparar ningún borrador.",
      "answer": "Encontré a Kim Rey (kim@example.org) y Pat Kim (pat@example.org).",
      "steps": [
        "En Seguridad de la cuenta de Yahoo, genera una contraseña para aplicaciones de terceros.",
        "En Libretas de direcciones, elige una clave MCP y una etiqueta única. Selecciona CardDAV y Yahoo e introduce tu correo completo y la contraseña de aplicación.",
        "Conecta, actualiza las herramientas y prueba con una dirección que veas en Contactos de Yahoo."
      ],
      "caveat": "Si Yahoo bloquea CardDAV y tienes habilitada la importación, puedes usar un archivo vCard compatible como copia de solo lectura. Convierte antes los archivos CSV.",
      "faq": [
        [
          "¿Por qué puedo leer el correo de Yahoo pero no veo los contactos?",
          "Son conexiones independientes. Comprueba que la libreta de Yahoo esté vinculada a la clave del asistente."
        ],
        [
          "¿Se actualizan los contactos importados al editar Yahoo?",
          "La importación conserva los nombres y correos del archivo. Para reflejar cambios, sustituye la copia con una nueva importación."
        ]
      ]
    },
    "google/calendar": {
      "title": "Conecta Google Calendar a Claude y ChatGPT con MCP",
      "description": "Busca huecos en Google Calendar y revisa cada cambio en eventos sin invitados antes de que tu asistente lo aplique.",
      "h1": "Organiza el día con Google Calendar",
      "intro": "Busca media hora libre y reserva tiempo para concentrarte. Puedes compartir solo cuándo estás ocupado o permitir propuestas de cambios en eventos sin invitados.",
      "prompt": "Busca media hora libre mañana entre las 13 y las 16 en mi calendario principal de Google, hora de París.",
      "answer": "El primer hueco disponible es de 13:30 a 14, hora de París.",
      "steps": [
        "En Calendarios, elige Google Calendar y una clave MCP o Todas mis claves. Las conexiones nuevas permiten ver detalles y solicitar cambios de forma predeterminada. Puedes elegir solo lectura.",
        "Decide si quieres compartir el calendario principal antes de iniciar sesión en Google. Los demás empiezan como privados. Ajusta el acceso de cada calendario y actualiza las herramientas del asistente.",
        "Pide un cambio. Abre el enlace de revisión, comprueba el calendario, la zona horaria y los detalles y aprueba una vez. Vuelve al chat y pide al asistente que aplique el cambio en los 10 minutos siguientes a la propuesta."
      ],
      "caveat": "La aprobación por sí sola no modifica el calendario. Puedes crear, editar, reprogramar y cancelar eventos sin invitados. No se pueden enviar ni responder invitaciones.",
      "faq": [
        [
          "¿Se conecta también Gmail?",
          "No. Google concede acceso a eventos a nivel de cuenta. Cada clave MCP solo tiene el acceso que le das a cada calendario."
        ],
        [
          "¿Por qué mi asistente solo puede leer eventos?",
          "Las conexiones existentes conservan sus permisos. Activa los cambios con revisión en los ajustes de la cuenta, autoriza el acceso en Google si te lo pide y permite solicitar cambios para ese calendario en tu clave."
        ]
      ]
    },
    "google/contacts": {
      "title": "Busca en Contactos de Google con Claude y ChatGPT",
      "description": "Busca nombres y direcciones de correo en Contactos de Google. Conecta tu libreta en modo de solo lectura por separado de Gmail.",
      "h1": "Encuentra la dirección correcta en Contactos de Google",
      "intro": "Busca a alguien que guardaste en el móvil aunque nunca le hayas escrito. El asistente tiene acceso de solo lectura a los nombres y correos guardados.",
      "prompt": "Busca a Alex en Contactos de Google y deja que elija la dirección.",
      "answer": "Encontré a Alex Day (day@example.org) y Alex Park (park@example.org). ¿Qué dirección uso?",
      "steps": [
        "Abre Contactos y luego Libretas de direcciones. Añade una libreta y elige Contactos de Google.",
        "Elige una clave MCP o Todas mis claves. El nombre de la cuenta es opcional. Pulsa Conectar e inicia sesión en la cuenta de Google donde guardas los contactos.",
        "Actualiza las herramientas del asistente. Pídele que busque por nombre o correo en tus contactos guardados de Google y te muestre los resultados."
      ],
      "caveat": "El asistente no puede añadir, editar ni eliminar contactos de Google. Gmail y Google Calendar se conectan por separado.",
      "faq": [
        [
          "¿Por qué falta una dirección que conozco?",
          "Solo se buscan contactos guardados. Se excluyen Otros contactos y el directorio de Google Workspace. Guarda primero a la persona en Contactos de Google."
        ],
        [
          "¿Tendrán acceso las nuevas claves?",
          "No. Todas mis claves incluye las claves personales aptas que ya tienes. Comparte la libreta por separado con las claves que crees después."
        ]
      ]
    },
    "fastmail/calendar": {
      "title": "Conecta el calendario de Fastmail a tu IA con CalDAV",
      "description": "Compara tus calendarios de Fastmail en el chat. Configura una contraseña de aplicación y comparte solo tu disponibilidad.",
      "h1": "Consulta varios calendarios de Fastmail",
      "intro": "Antes de aceptar una llamada de trabajo, comprueba si coincide con una cita personal sin mostrar los detalles de ninguna de las dos.",
      "prompt": "Consulta Trabajo y Casa en Fastmail. ¿Puedo atender una llamada el lunes de 14 a 15, hora de Sídney?",
      "answer": "Trabajo está libre, pero Casa está ocupado hasta las 14:15. Ambos están libres de 14:15 a 15.",
      "steps": [
        "Crea una contraseña de aplicación de Fastmail con acceso al calendario. Dale un nombre reconocible.",
        "En Calendarios, elige tu clave MCP y Fastmail. Introduce tu usuario completo de Fastmail y la contraseña de aplicación.",
        "Permite consultar la disponibilidad de ambos calendarios y guarda. Actualiza las herramientas del asistente antes de buscar coincidencias."
      ],
      "caveat": "Fastmail Basic excluye CalDAV y las contraseñas de aplicación. Comprueba tu plan si no puedes generar una.",
      "faq": [
        [
          "¿Sirve una contraseña solo para correo?",
          "Para detectar los calendarios necesitas una contraseña de aplicación con permiso de calendario."
        ],
        [
          "¿Por qué falta una cita de Casa?",
          "Comprueba que Casa y Trabajo compartan al menos su disponibilidad con la misma clave. Menciona ambos en la consulta."
        ]
      ]
    },
    "fastmail/contacts": {
      "title": "Conecta tus contactos de Fastmail por CardDAV",
      "description": "Busca correos guardados en Fastmail desde el chat. Usa una etiqueta para indicar al asistente en qué cuenta debe buscar.",
      "h1": "Busca contactos en la cuenta de Fastmail adecuada",
      "intro": "Si tienes varias cuentas en Fastmail, una etiqueta te ayuda a distinguir la agenda de tus clientes de la personal.",
      "prompt": "Busca a Robin solo en mi cuenta de Fastmail con la etiqueta Freelance. ¿Qué dirección figura?",
      "answer": "En Freelance figura Robin May (robin@example.org).",
      "steps": [
        "Crea una contraseña de aplicación de Fastmail con acceso a contactos. Introdúcela solo en el panel de configuración y mantenla fuera del chat.",
        "En Libretas de direcciones, selecciona tu clave, asigna una etiqueta única y elige CardDAV y Fastmail.",
        "Introduce tu usuario completo y la contraseña de aplicación. Conecta, actualiza las herramientas y busca usando la etiqueta."
      ],
      "caveat": "Fastmail Basic excluye CardDAV. Si tu plan lo incluye y falla el acceso, revisa el permiso de contactos de la contraseña de aplicación.",
      "faq": [
        [
          "¿Qué dirección de Fastmail debo usar?",
          "Usa el nombre de usuario completo con el dominio. Un alias de correo puede no servir para iniciar sesión."
        ],
        [
          "¿Una etiqueta selecciona una sola libreta?",
          "La etiqueta identifica la conexión de la cuenta. La búsqueda puede abarcar todas las libretas accesibles desde ella."
        ]
      ]
    },
    "nextcloud/calendar": {
      "title": "Conecta el calendario de Nextcloud con MCP",
      "description": "Configura Nextcloud mediante una URL HTTPS pública y una contraseña de dispositivo. Consulta huecos en el calendario desde el chat.",
      "h1": "Busca tiempo libre en Nextcloud",
      "intro": "Si tu instalación de Nextcloud es accesible desde Internet, puedes compartir solo la disponibilidad de un calendario concreto.",
      "prompt": "Busca una hora libre en Taller de Nextcloud el martes entre las 8 y las 12, hora de Oslo.",
      "answer": "Taller está libre el martes de 10 a 11, hora de Oslo.",
      "steps": [
        "En los ajustes de seguridad de Nextcloud, crea una contraseña de dispositivo y cópiala mientras esté visible.",
        "En Calendarios, elige tu clave y Nextcloud. Introduce la URL de instalación, el usuario y la contraseña de dispositivo. Si usas un nombre corto, añade el correo del calendario.",
        "Conecta, permite consultar la disponibilidad de Taller, guarda y actualiza las herramientas del asistente."
      ],
      "caveat": "Una dirección de red privada fallará aunque funcione en tu navegador. MCPEmails necesita una URL HTTPS pública con un certificado de confianza.",
      "faq": [
        [
          "¿Qué URL uso si Nextcloud está en un subdirectorio?",
          "Para https://cloud.example.org/cloud/ se usa /cloud/remote.php/dav/. Omite la ruta de la aplicación de calendario."
        ],
        [
          "¿Debo desactivar la autenticación de dos factores?",
          "Déjala activada. Nextcloud admite contraseñas de dispositivo con esta protección."
        ]
      ]
    },
    "nextcloud/contacts": {
      "title": "Busca contactos de Nextcloud mediante CardDAV",
      "description": "Conecta las libretas compartidas de Nextcloud por CardDAV y busca direcciones de tu equipo en Claude o ChatGPT.",
      "h1": "Consulta los contactos de tu equipo en Nextcloud",
      "intro": "Comprueba qué libretas comparte tu equipo con tu cuenta. El asistente puede buscar en las que tengas disponibles.",
      "prompt": "Busca a Kai en los contactos de mi equipo de Nextcloud. Enséñame los nombres y direcciones que coincidan.",
      "answer": "Encontré a Kai Lin (lin@example.org) y Kai Fox (fox@example.org).",
      "steps": [
        "En Nextcloud, revisa las libretas y crea una contraseña de dispositivo en Seguridad.",
        "En Libretas de direcciones, elige tu clave MCP, añade una etiqueta única y selecciona CardDAV y Nextcloud.",
        "Introduce la URL HTTPS pública de instalación, tu usuario y la contraseña de dispositivo. Conecta, actualiza las herramientas y busca una ficha conocida."
      ],
      "caveat": "La opción Nextcloud añade remote.php/dav/ a la URL de instalación. El enlace a la interfaz web de Contactos usa otra ruta.",
      "faq": [
        [
          "¿Por qué falta una libreta compartida?",
          "Entra en Nextcloud con el mismo usuario y revisa los permisos y el correo de la ficha. Solo se consultan libretas accesibles para ese usuario."
        ],
        [
          "¿Cómo revoco solo esta conexión?",
          "Usa una contraseña exclusiva para la conexión. Revócala en Seguridad de Nextcloud y desconecta la cuenta correspondiente en MCPEmails."
        ]
      ]
    }
  },
};

export default es;
