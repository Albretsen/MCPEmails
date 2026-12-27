// Copy for /trust, the one-page summary for business buyers (MCPE-14).
//
// Kept next to the page rather than in messages/: a messages/ namespace is
// serialised into every marketing page, and this copy is only read here.
// en, nb, es, fr, de and zh are written out; other locales render English and
// are left out of hreflang and the sitemap (TRUST_LOCALES) until they have a text.
//
// EVERY CLAIM HERE IS CHECKED AGAINST THE CODE (2026-12-08). Change the code
// and this copy together:
// - mail: mcp-server reads mail live; stored exceptions are scheduled/held
//   sends, follow-ups and attachment uploads (see /security#access-vs-store).
// - region: storage is the Supabase project in eu-north-1 (Stockholm); edge
//   functions run in Frankfurt and Vercel functions in Stockholm. Both vendors'
//   global networks can carry a request through a location outside the EU.
// - credentials: AES-256-GCM with a server-secret key; API keys SHA-256.
// - access: personal mailboxes are hidden from owners and admins (MCPE-3/4).
// - audit: /api/security/audit-log, CSV for owners and admins, no plan gate.
// - leaving: keys, AI app tokens and per-mailbox grants are revoked on leave.
// - deletion: the schedule at /security#deletion (MCPE-18).
// Never add SOC 2, ISO, SSO or MFA claims: none of them is true.

export const TRUST_LINKS = {
  cards: {
    mail: '/security#access-vs-store',
    region: '/security#subprocessors',
    credentials: '/security#credentials',
    deletion: '/security#deletion',
    code: 'https://github.com/Albretsen/MCPEmails',
  },
  docs: {
    // dpa is filled by the page from DPA_PDF_PATH.
    subprocessors: '/security#subprocessors',
    security: '/security',
    report: '/security#report-a-vulnerability',
  },
};

const TRUST_PAGE_COPY = {
  "en": {
    "meta": {
      "title": "Trust: how we handle your company's email",
      "description": "What MCPEmails reads, what it stores and where. Encryption, workspace access, audit log, deletion, plus the DPA and subprocessor list."
    },
    "eyebrow": "Trust",
    "title": "Is MCPEmails safe for our email?",
    "lead": "The facts a business buyer or IT reviewer needs to answer that question: what we read, what we store, where it lives and who can see it.",
    "cards": [
      {
        "id": "mail",
        "title": "Your mail is read live, not stored",
        "body": "Email is fetched from the mailbox when your AI assistant asks for it. We keep no copy of the mail it reads. The exceptions are a few features that must remember part of a message while you use them: scheduled and held sends, follow-ups, the automation run log, invoice collection, and a file you upload to attach.",
        "link": "What we access and what we store"
      },
      {
        "id": "region",
        "title": "Stored in one region: Stockholm",
        "body": "Customer data is stored in one region: Stockholm, Sweden (EU). While a request runs, mail is processed on servers in the EU (Frankfurt and Stockholm). It is not stored there. A request can pass through a network location outside the EU on its way to them.",
        "link": "See the subprocessor list"
      },
      {
        "id": "credentials",
        "title": "Credentials are encrypted",
        "body": "Mailbox passwords and access tokens are encrypted at rest with AES-256-GCM. The key is a server secret kept apart from the database. API keys are stored only as a SHA-256 hash, and all traffic uses TLS 1.2 or higher.",
        "link": "How credentials are protected"
      },
      {
        "id": "access",
        "title": "Personal mailboxes stay private",
        "body": "In a team workspace each mailbox is either personal or shared with the company. A personal mailbox stays private to the person who connected it. The workspace owner and admins cannot see it either."
      },
      {
        "id": "audit",
        "title": "Audit log on every plan",
        "body": "Owners and admins see an audit log of activity in the workspace. They can export it as CSV. This is included on every plan."
      },
      {
        "id": "leaving",
        "title": "Access ends when someone leaves",
        "body": "When someone leaves the workspace, their API keys, AI app connections and per-mailbox access are revoked at once. Their personal mailboxes leave with them. Company mailboxes stay with the company."
      },
      {
        "id": "deletion",
        "title": "Deletion on a published schedule",
        "body": "When an account is deleted, everything is erased on a published schedule. You get an email when the erasure is complete.",
        "link": "See the deletion schedule"
      },
      {
        "id": "code",
        "title": "Open source",
        "body": "The MCP server is open source under AGPL-3.0. The hosted service runs the same code, so you can read it or host it yourself.",
        "link": "Read the source code"
      }
    ],
    "docsTitle": "Documents for your review",
    "docs": [
      {
        "id": "dpa",
        "label": "Data Processing Agreement",
        "note": "Part of our terms and applies to every customer. Download it as a PDF."
      },
      {
        "id": "subprocessors",
        "label": "Subprocessors",
        "note": "Every subprocessor we use. No AI provider is on the list."
      },
      {
        "id": "security",
        "label": "Security",
        "note": "The full security page, with the detail behind each point above."
      },
      {
        "id": "report",
        "label": "Report a vulnerability",
        "note": "Write to our security address. The details are also in security.txt."
      }
    ],
    "contactTitle": "A question this page does not answer?",
    "contactBody": "Send security questions and questionnaires to"
  },
  "nb": {
    "meta": {
      "title": "Tillit: slik håndterer vi bedriftens e-post",
      "description": "Hva MCPEmails leser, hva som lagres og hvor. Kryptering, tilgang i arbeidsområdet, revisjonslogg, sletting, databehandleravtale og underleverandører."
    },
    "eyebrow": "Tillit",
    "title": "Er MCPEmails trygt for e-posten vår?",
    "lead": "Her er det innkjøpere og IT trenger for å svare på det: hva vi leser, hva vi lagrer, hvor det ligger og hvem som kan se det.",
    "cards": [
      {
        "id": "mail",
        "title": "E-posten leses direkte og lagres ikke",
        "body": "E-post hentes fra postkassen når AI-assistenten din ber om den. Vi beholder ingen kopi av e-posten den leser. Unntakene er noen få funksjoner som må huske deler av en melding mens du bruker dem: planlagte og tilbakeholdte utsendelser, oppfølginger, kjøreloggen for automatiseringer, bilagsinnsamling og filer du laster opp som vedlegg.",
        "link": "Hva vi har tilgang til og hva vi lagrer"
      },
      {
        "id": "region",
        "title": "Lagret i én region: Stockholm",
        "body": "Kundedata lagres i én region: Stockholm, Sverige (EU). Mens en forespørsel pågår, behandles e-posten på servere i EU (Frankfurt og Stockholm). Den lagres ikke der. En forespørsel kan passere et nettverkspunkt utenfor EU på vei dit.",
        "link": "Se listen over underleverandører"
      },
      {
        "id": "credentials",
        "title": "Påloggingsdata er kryptert",
        "body": "Passord og tilgangstokener til postkasser lagres kryptert med AES-256-GCM. Nøkkelen er en serverhemmelighet som holdes atskilt fra databasen. API-nøkler lagres kun som en SHA-256-hash, og all trafikk bruker TLS 1.2 eller nyere.",
        "link": "Slik beskyttes påloggingsdata"
      },
      {
        "id": "access",
        "title": "Personlige postkasser forblir private",
        "body": "I et arbeidsområde for team er hver postkasse enten personlig eller delt med bedriften. En personlig postkasse er privat for den som koblet den til. Heller ikke eieren eller administratorene av arbeidsområdet kan se den."
      },
      {
        "id": "audit",
        "title": "Revisjonslogg i alle abonnementer",
        "body": "Eiere og administratorer ser en revisjonslogg over aktiviteten i arbeidsområdet. De kan eksportere den som CSV. Dette er med i alle abonnementer."
      },
      {
        "id": "leaving",
        "title": "Tilgangen stenges når noen slutter",
        "body": "Når noen forlater arbeidsområdet, trekkes API-nøklene, AI-app-tilkoblingene og tilgangen til hver enkelt postkasse tilbake med en gang. De personlige postkassene følger med personen. Bedriftens postkasser blir hos bedriften."
      },
      {
        "id": "deletion",
        "title": "Sletting etter en publisert tidsplan",
        "body": "Når en konto slettes, fjernes alt etter en publisert tidsplan. Du får en e-post når slettingen er fullført.",
        "link": "Se tidsplanen for sletting"
      },
      {
        "id": "code",
        "title": "Åpen kildekode",
        "body": "MCP-serveren er åpen kildekode under AGPL-3.0. Den driftede tjenesten kjører den samme koden, så du kan lese den eller drifte den selv.",
        "link": "Les kildekoden"
      }
    ],
    "docsTitle": "Dokumenter til gjennomgangen",
    "docs": [
      {
        "id": "dpa",
        "label": "Databehandleravtale",
        "note": "En del av vilkårene og gjelder for alle kunder. Last den ned som PDF."
      },
      {
        "id": "subprocessors",
        "label": "Underleverandører",
        "note": "Alle underleverandørene vi bruker. Ingen AI-leverandør står på listen."
      },
      {
        "id": "security",
        "label": "Sikkerhet",
        "note": "Hele sikkerhetssiden, med detaljene bak hvert punkt over."
      },
      {
        "id": "report",
        "label": "Meld fra om en sårbarhet",
        "note": "Skriv til sikkerhetsadressen vår. Detaljene står også i security.txt."
      }
    ],
    "contactTitle": "Fant du ikke svaret her?",
    "contactBody": "Send sikkerhetsspørsmål og spørreskjemaer til"
  },
  "es": {
    "meta": {
      "title": "Confianza: cómo tratamos el correo de tu empresa",
      "description": "Qué lee MCPEmails, qué guarda y dónde. Cifrado, acceso en el espacio de trabajo, registro de auditoría, eliminación, DPA y subencargados."
    },
    "eyebrow": "Confianza",
    "title": "¿Es MCPEmails seguro para nuestro correo?",
    "lead": "Lo que compras y TI necesitan para responder a esa pregunta: qué leemos, qué guardamos, dónde está y quién puede verlo.",
    "cards": [
      {
        "id": "mail",
        "title": "Tu correo se lee en directo y no se guarda",
        "body": "El correo se obtiene del buzón cuando tu asistente de IA lo pide. No conservamos ninguna copia del correo que lee. Las excepciones son unas pocas funciones que deben recordar parte de un mensaje mientras las usas: envíos programados y retenidos, seguimientos, el registro de ejecuciones de las automatizaciones, la recopilación de facturas y los archivos que subes para adjuntar.",
        "link": "A qué accedemos y qué guardamos"
      },
      {
        "id": "region",
        "title": "Guardado en una sola región: Estocolmo",
        "body": "Los datos de los clientes se guardan en una sola región: Estocolmo, Suecia (UE). Mientras se procesa una solicitud, el correo se trata en servidores de la UE (Fráncfort y Estocolmo). No se guarda allí. Una solicitud puede pasar por un punto de red fuera de la UE de camino a ellos.",
        "link": "Ver la lista de subencargados"
      },
      {
        "id": "credentials",
        "title": "Las credenciales están cifradas",
        "body": "Las contraseñas y los tokens de acceso de los buzones se cifran en reposo con AES-256-GCM. La clave es un secreto del servidor que se mantiene separado de la base de datos. Las claves de API solo se guardan como hash SHA-256 y todo el tráfico usa TLS 1.2 o superior.",
        "link": "Cómo se protegen las credenciales"
      },
      {
        "id": "access",
        "title": "Los buzones personales siguen siendo privados",
        "body": "En un espacio de trabajo de equipo, cada buzón es personal o compartido con la empresa. Un buzón personal es privado para quien lo conectó. Tampoco pueden verlo el propietario ni los administradores del espacio de trabajo."
      },
      {
        "id": "audit",
        "title": "Registro de auditoría en todos los planes",
        "body": "Los propietarios y administradores ven un registro de auditoría de la actividad del espacio de trabajo. Pueden exportarlo en CSV. Está incluido en todos los planes."
      },
      {
        "id": "leaving",
        "title": "El acceso termina cuando alguien se va",
        "body": "Cuando alguien sale del espacio de trabajo, sus claves de API, sus conexiones con apps de IA y su acceso a cada buzón se revocan al instante. Sus buzones personales se van con esa persona. Los buzones de la empresa se quedan en la empresa."
      },
      {
        "id": "deletion",
        "title": "Eliminación según un calendario publicado",
        "body": "Cuando se elimina una cuenta, todo se borra según un calendario publicado. Recibes un correo cuando el borrado ha terminado.",
        "link": "Ver el calendario de eliminación"
      },
      {
        "id": "code",
        "title": "Código abierto",
        "body": "El servidor MCP es de código abierto con licencia AGPL-3.0. El servicio alojado ejecuta el mismo código, así que puedes leerlo o alojarlo por tu cuenta.",
        "link": "Leer el código fuente"
      }
    ],
    "docsTitle": "Documentos para tu revisión",
    "docs": [
      {
        "id": "dpa",
        "label": "Acuerdo de tratamiento de datos (DPA)",
        "note": "Forma parte de los términos y se aplica a todos los clientes. Descárgalo en PDF."
      },
      {
        "id": "subprocessors",
        "label": "Subencargados",
        "note": "Todos los subencargados que usamos. No hay ningún proveedor de IA en la lista."
      },
      {
        "id": "security",
        "label": "Seguridad",
        "note": "La página de seguridad completa, con el detalle de cada punto anterior."
      },
      {
        "id": "report",
        "label": "Informar de una vulnerabilidad",
        "note": "Escribe a nuestra dirección de seguridad. Los datos también están en security.txt."
      }
    ],
    "contactTitle": "¿Te queda alguna pregunta?",
    "contactBody": "Envía tus preguntas y cuestionarios de seguridad a"
  },
  "fr": {
    "meta": {
      "title": "Confiance : le traitement des e-mails de votre entreprise",
      "description": "Ce que MCPEmails lit, ce qu'il stocke et où. Chiffrement, accès dans l'espace de travail, journal d'audit, suppression, DPA et sous-traitants."
    },
    "eyebrow": "Confiance",
    "title": "MCPEmails est-il sûr pour nos e-mails ?",
    "lead": "Ce dont les acheteurs et les équipes informatiques ont besoin pour répondre à cette question : ce que nous lisons, ce que nous stockons, où, et qui peut le voir.",
    "cards": [
      {
        "id": "mail",
        "title": "Vos e-mails sont lus en direct, pas stockés",
        "body": "Les e-mails sont récupérés dans la boîte au moment où votre assistant IA les demande. Nous ne gardons aucune copie des e-mails qu'il lit. Font exception quelques fonctions qui doivent retenir une partie d'un message pendant que vous les utilisez : les envois programmés et mis en attente, les relances, le journal d'exécution des automatisations, la collecte de factures et les fichiers que vous importez pour les joindre.",
        "link": "Ce à quoi nous accédons et ce que nous stockons"
      },
      {
        "id": "region",
        "title": "Stockage dans une seule région : Stockholm",
        "body": "Les données des clients sont stockées dans une seule région : Stockholm, Suède (UE). Pendant le traitement d'une requête, les e-mails sont traités sur des serveurs situés dans l'UE (Francfort et Stockholm). Ils n'y sont pas stockés. Une requête peut transiter par un point du réseau situé hors de l'UE avant de les atteindre.",
        "link": "Voir la liste des sous-traitants"
      },
      {
        "id": "credentials",
        "title": "Les identifiants sont chiffrés",
        "body": "Les mots de passe et les jetons d'accès des boîtes mail sont chiffrés au repos avec AES-256-GCM. La clé est un secret serveur conservé à l'écart de la base de données. Les clés d'API ne sont stockées que sous forme de hachage SHA-256, et tout le trafic utilise TLS 1.2 ou une version supérieure.",
        "link": "Comment les identifiants sont protégés"
      },
      {
        "id": "access",
        "title": "Les boîtes personnelles restent privées",
        "body": "Dans un espace de travail d'équipe, chaque boîte mail est soit personnelle, soit partagée avec l'entreprise. Une boîte personnelle reste privée pour la personne qui l'a connectée. Le propriétaire et les administrateurs de l'espace de travail ne peuvent pas la voir non plus."
      },
      {
        "id": "audit",
        "title": "Journal d'audit dans toutes les offres",
        "body": "Les propriétaires et les administrateurs consultent un journal d'audit de l'activité de l'espace de travail. Ils peuvent l'exporter au format CSV. Il est inclus dans toutes les offres."
      },
      {
        "id": "leaving",
        "title": "L'accès prend fin au départ d'un membre",
        "body": "Quand une personne quitte l'espace de travail, ses clés d'API, ses connexions aux applications d'IA et ses accès à chaque boîte mail sont révoqués immédiatement. Ses boîtes personnelles partent avec elle. Les boîtes de l'entreprise restent à l'entreprise."
      },
      {
        "id": "deletion",
        "title": "Suppression selon un calendrier publié",
        "body": "Quand un compte est supprimé, tout est effacé selon un calendrier publié. Vous recevez un e-mail une fois l'effacement terminé.",
        "link": "Voir le calendrier de suppression"
      },
      {
        "id": "code",
        "title": "Open source",
        "body": "Le serveur MCP est open source, sous licence AGPL-3.0. Le service hébergé exécute le même code : vous pouvez le lire ou l'héberger vous-même.",
        "link": "Lire le code source"
      }
    ],
    "docsTitle": "Documents pour votre évaluation",
    "docs": [
      {
        "id": "dpa",
        "label": "Accord de traitement des données (DPA)",
        "note": "Il fait partie de nos conditions et s'applique à tous les clients. Téléchargez-le en PDF."
      },
      {
        "id": "subprocessors",
        "label": "Sous-traitants",
        "note": "Tous les sous-traitants auxquels nous faisons appel. Aucun fournisseur d'IA n'y figure."
      },
      {
        "id": "security",
        "label": "Sécurité",
        "note": "La page sécurité complète, avec le détail de chaque point ci-dessus."
      },
      {
        "id": "report",
        "label": "Signaler une vulnérabilité",
        "note": "Écrivez à notre adresse sécurité. Les informations figurent aussi dans security.txt."
      }
    ],
    "contactTitle": "Une question restée sans réponse ?",
    "contactBody": "Envoyez vos questions et questionnaires de sécurité à"
  },
  "de": {
    "meta": {
      "title": "Vertrauen: So gehen wir mit Ihren Firmen-E-Mails um",
      "description": "Was MCPEmails liest, was es speichert und wo. Verschlüsselung, Zugriff im Workspace, Audit-Log, Löschung, AV-Vertrag und Unterauftragsverarbeiter."
    },
    "eyebrow": "Vertrauen",
    "title": "Ist MCPEmails sicher für unsere E-Mails?",
    "lead": "Was Einkauf und IT brauchen, um diese Frage zu beantworten: was wir lesen, was wir speichern, wo es liegt und wer es sehen kann.",
    "cards": [
      {
        "id": "mail",
        "title": "Ihre E-Mails werden live gelesen, nicht gespeichert",
        "body": "E-Mails werden aus dem Postfach abgerufen, wenn Ihr KI-Assistent danach fragt. Von den E-Mails, die er liest, behalten wir keine Kopie. Ausnahmen sind einige Funktionen, die sich einen Teil einer Nachricht merken müssen, solange Sie sie nutzen: geplante und zurückgehaltene E-Mails, Erinnerungen zum Nachfassen, das Ausführungsprotokoll der Automatisierungen, die Rechnungssammlung und eine Datei, die Sie als Anhang hochladen.",
        "link": "Worauf wir zugreifen und was wir speichern"
      },
      {
        "id": "region",
        "title": "Gespeichert in einer Region: Stockholm",
        "body": "Kundendaten werden in einer Region gespeichert: Stockholm, Schweden (EU). Während eine Anfrage läuft, werden E-Mails auf Servern in der EU verarbeitet (Frankfurt und Stockholm). Gespeichert werden sie dort nicht. Auf dem Weg dorthin kann eine Anfrage einen Netzwerkstandort außerhalb der EU durchlaufen.",
        "link": "Liste der Unterauftragsverarbeiter ansehen"
      },
      {
        "id": "credentials",
        "title": "Zugangsdaten sind verschlüsselt",
        "body": "Postfach-Passwörter und Zugriffstoken werden mit AES-256-GCM verschlüsselt gespeichert. Der Schlüssel ist ein Server-Geheimnis, das getrennt von der Datenbank aufbewahrt wird. API-Schlüssel werden nur als SHA-256-Hash gespeichert, und der gesamte Datenverkehr läuft über TLS 1.2 oder höher.",
        "link": "Wie Zugangsdaten geschützt sind"
      },
      {
        "id": "access",
        "title": "Persönliche Postfächer bleiben privat",
        "body": "In einem Team-Workspace ist jedes Postfach entweder persönlich oder mit dem Unternehmen geteilt. Ein persönliches Postfach bleibt privat für die Person, die es verbunden hat. Auch der Inhaber und die Admins des Workspace können es nicht sehen."
      },
      {
        "id": "audit",
        "title": "Audit-Log in jedem Tarif",
        "body": "Inhaber und Admins sehen ein Audit-Log der Aktivität im Workspace. Sie können es als CSV exportieren. Das ist in jedem Tarif enthalten."
      },
      {
        "id": "leaving",
        "title": "Der Zugriff endet, wenn jemand geht",
        "body": "Verlässt jemand den Workspace, werden seine API-Schlüssel, seine Verbindungen zu KI-Apps und sein Zugriff auf jedes einzelne Postfach sofort widerrufen. Seine persönlichen Postfächer gehen mit ihm. Firmenpostfächer bleiben beim Unternehmen."
      },
      {
        "id": "deletion",
        "title": "Löschung nach einem veröffentlichten Zeitplan",
        "body": "Wird ein Konto gelöscht, wird alles nach einem veröffentlichten Zeitplan gelöscht. Sie bekommen eine E-Mail, wenn die Löschung abgeschlossen ist.",
        "link": "Zeitplan für die Löschung ansehen"
      },
      {
        "id": "code",
        "title": "Open Source",
        "body": "Der MCP-Server ist Open Source unter AGPL-3.0. Der gehostete Dienst läuft mit demselben Code, Sie können ihn also lesen oder selbst hosten.",
        "link": "Quellcode lesen"
      }
    ],
    "docsTitle": "Dokumente für Ihre Prüfung",
    "docs": [
      {
        "id": "dpa",
        "label": "Auftragsverarbeitungsvertrag",
        "note": "Teil unserer Bedingungen und gilt für jeden Kunden. Laden Sie ihn als PDF herunter."
      },
      {
        "id": "subprocessors",
        "label": "Unterauftragsverarbeiter",
        "note": "Jeder Unterauftragsverarbeiter, den wir einsetzen. Kein KI-Anbieter steht auf der Liste."
      },
      {
        "id": "security",
        "label": "Sicherheit",
        "note": "Die vollständige Sicherheitsseite, mit den Details zu jedem Punkt oben."
      },
      {
        "id": "report",
        "label": "Sicherheitslücke melden",
        "note": "Schreiben Sie an unsere Sicherheitsadresse. Die Angaben stehen auch in security.txt."
      }
    ],
    "contactTitle": "Eine Frage, die diese Seite nicht beantwortet?",
    "contactBody": "Senden Sie Sicherheitsfragen und Fragebögen an"
  },
  "zh": {
    "meta": {
      "title": "信任：我们如何处理你公司的邮件",
      "description": "把公司邮件交给 MCPEmails 之前，IT 和采购需要的事实：邮件实时读取、不留副本，客户数据只存储在瑞典斯德哥尔摩，凭据以 AES-256-GCM 加密。另有审计日志、数据删除时间表、数据处理协议（DPA）和子处理方名单。"
    },
    "eyebrow": "信任",
    "title": "把公司邮件交给 MCPEmails 安全吗？",
    "lead": "企业采购或 IT 审核人员回答这个问题所需的事实：我们读取什么、存储什么、数据存在哪里、谁能看到。",
    "cards": [
      {
        "id": "mail",
        "title": "邮件实时读取，不存储",
        "body": "AI 助手提出请求时，邮件才从邮箱中取出。它读过的邮件，我们不保留任何副本。例外是少数几项功能，使用期间需要记住邮件的部分内容：定时邮件和待审批的邮件、跟进提醒、自动化运行记录、发票收集，以及你上传用作附件的文件。",
        "link": "我们访问什么、存储什么"
      },
      {
        "id": "region",
        "title": "只存储在一个区域：斯德哥尔摩",
        "body": "客户数据只存储在一个区域：瑞典斯德哥尔摩（欧盟）。请求处理期间，邮件在欧盟境内的服务器（法兰克福和斯德哥尔摩）上处理，但不在那里存储。请求在到达这些服务器的途中，可能经过欧盟以外的网络节点。",
        "link": "查看子处理方名单"
      },
      {
        "id": "credentials",
        "title": "凭据均已加密",
        "body": "邮箱密码和访问令牌使用 AES-256-GCM 静态加密。密钥是服务器端的机密，与数据库分开保管。API 密钥只以 SHA-256 哈希的形式存储，所有流量都使用 TLS 1.2 或更高版本。",
        "link": "凭据的保护方式"
      },
      {
        "id": "access",
        "title": "私人邮箱只有本人能用",
        "body": "团队工作区中的每个邮箱，要么是私人邮箱，要么与公司共享。私人邮箱只属于连接它的人，工作区所有者和管理员也看不到。"
      },
      {
        "id": "audit",
        "title": "所有套餐都有审计日志",
        "body": "所有者和管理员可以查看工作区活动的审计日志，并导出为 CSV。所有套餐都包含这项功能。"
      },
      {
        "id": "leaving",
        "title": "成员离开后，访问权限随即终止",
        "body": "有人离开工作区时，他的 API 密钥、AI 应用连接和各个邮箱的访问权限会立即撤销。他的私人邮箱随本人一起离开，公司邮箱留在公司。"
      },
      {
        "id": "deletion",
        "title": "按公开的时间表删除",
        "body": "账户删除后，所有数据按公开的时间表清除。清除完成后，你会收到一封邮件。",
        "link": "查看删除时间表"
      },
      {
        "id": "code",
        "title": "开源",
        "body": "MCP 服务器以 AGPL-3.0 许可证开源。托管服务运行的是同一份代码，你可以阅读源码，也可以自行部署。",
        "link": "阅读源代码"
      }
    ],
    "docsTitle": "供审核的文件",
    "docs": [
      {
        "id": "dpa",
        "label": "数据处理协议（DPA）",
        "note": "属于服务条款的一部分，适用于每一位客户。可下载 PDF。"
      },
      {
        "id": "subprocessors",
        "label": "子处理方",
        "note": "我们使用的全部子处理方。名单中没有 AI 服务商。"
      },
      {
        "id": "security",
        "label": "安全",
        "note": "完整的安全页面，包含以上每一点的细节。"
      },
      {
        "id": "report",
        "label": "报告漏洞",
        "note": "请写信至我们的安全邮箱。详细信息也写在 security.txt 中。"
      }
    ],
    "contactTitle": "这个页面没有回答你的问题？",
    "contactBody": "安全方面的问题和问卷请发送至"
  }
};

/** The languages this page is written in. */
export const TRUST_LOCALES = Object.keys(TRUST_PAGE_COPY);

export function trustPageCopy(locale) {
  return TRUST_PAGE_COPY[locale] ?? TRUST_PAGE_COPY.en;
}
