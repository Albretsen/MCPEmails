// One source for the web review and the PDFs. Each block is one printed page.
// Bump the edition and run node scripts/build-questionnaire.mjs when changing
// answers. Keep published PDFs in public/legal for customers' review records.
const edition = 2;
const date = '2026-12-27';
export function questionnaire(locale) {
  const language = Object.hasOwn(copy, locale) ? locale : 'en';
  const [title, ...blocks] = copy[language].trim().split('\n\n');
  const sections = blocks.map((block) => {
    const [heading, ...lines] = block.split('\n');
    const items = lines.map((line) => {
      const [q, a] = line.split('|');
      return { q, a };
    });
    return { title: heading, items };
  });
  return { title, date, edition, href: `/legal/security-questionnaire-${date}-v${edition}-${language}.pdf`, sections };
}

const copy = {
  en: `Security questionnaire

Data protection
Who processes our mail?|Albretsen AS in Norway operates MCPEmails (Any Mailbox). You control your mailbox data. We process it on your instructions.
Which plans include the data processing agreement (DPA)?|All plans, including Free and Personal. The DPA applies when you accept the terms.
How do we get a signed copy?|Sign in at /dpa/sign to sign electronically where available. For special requests, contact privacy@mcpemails.com. The English text governs.
Can we connect a mailbox with health data?|The DPA covers special categories. Before connecting, assess your legal basis, the applicable GDPR Article 9 exception and professional secrecy rules.
Does the DPA cover ChatGPT or IONOS?|You select the AI client and mail provider separately. Review each provider’s terms and settings.

Locations and transfers
Where is data stored?|Our database in Stockholm, Sweden holds encrypted credentials, settings, logs and the content retained for specific features.
Where do you process mail and attachments?|Mailbox connections run in Frankfurt, Germany. Web server functions run in Stockholm. Your AI provider has its own processing locations.
Who are the subprocessors for mailbox data?|Supabase hosts the database and mailbox functions. Vercel handles web requests. Hetzner can relay encrypted mail connections in Germany.
Why does the DPA mention the US?|Vercel is US-based. Support access and network transit can extend outside the EEA. See DPA §6 for safeguards and earlier US storage of approval notices.
Will we hear about changes?|We email the account owner at least 30 days before adding or replacing a subprocessor. DPA §5 explains objections.

Access and permissions
Who has production access?|One operator bound by confidentiality has production access. We cannot promise that technical access is impossible.
Can the service use my password?|Yes. Our servers decrypt credentials in memory for requests and enabled background tasks. At rest we use AES-256-GCM with a separate key.
Can we start in read-only mode?|Yes. Grant only read and search access to selected mailboxes. Read-only IMAP connections use EXAMINE.
Can we block deletion?|Yes. Withhold delete permission on each AI connection and API key. Check other integrations separately.
Can we review every AI send?|Enable approval holds for each mailbox and remove exceptions. Free and Personal include individual review.

Retention and AI
Do you train AI on mail or attachments?|No. Check the separate training and retention settings for the AI service receiving your results.
Do you keep a copy of messages you read?|Ordinary reads and searches are live. Features such as reminders, automations and file uploads retain specific data. See DPA §8 and Security.
How long do you keep held sends?|We clear content seven days after a decision or expiry. The approval record, including encrypted recipients and subject, lasts 90 days.
What does the activity log retain?|Tool, mailbox, timing and status, without message bodies. Retention is 90 days on Free and Personal and two years on Pro and Business.
What happens when we disconnect?|We erase live mailbox credentials immediately. Encrypted backups can retain them for up to eight more days.

Assurance and continuity
Is there an independent audit report?|We offer no independent audit report, SOC 2 report or ISO 27001 certificate. DPA §9 describes customer audit rights.
Can we export an audit log?|Workspace owners and admins can export the audit log as CSV on every plan.
When will you report a personal data breach?|We email the account owner without undue delay, within 48 hours of becoming aware. We follow up as details emerge.
What if the service closes?|Mail remains with your provider. Keep direct access and a separate backup. The terms describe notice, and DPA §8 covers deletion.
How do we report a vulnerability?|Email security@mcpemails.com. Omit passwords and customer data. Send privacy questions to privacy@mcpemails.com.`,
  fr: `Questionnaire de sécurité

Protection des données
Qui traite nos e-mails ?|Albretsen AS, en Norvège, exploite MCPEmails (Any Mailbox). Vous êtes responsable du traitement. Nous agissons sur vos instructions.
Quelles offres incluent l’accord de traitement des données (DPA) ?|Toutes, y compris Free et Personal. Le DPA s’applique dès l’acceptation des conditions.
Comment obtenir une copie signée ?|Après connexion, signez sur /dpa/sign si disponible. Pour tout besoin particulier, écrivez à privacy@mcpemails.com. Le texte anglais fait foi.
Peut-on connecter une boîte contenant des données de santé ?|Le DPA couvre les données sensibles. Vérifiez au préalable votre base légale, la dérogation applicable au titre de l’article 9 du RGPD et le secret professionnel.
Le DPA couvre-t-il ChatGPT ou IONOS ?|Vous choisissez séparément votre assistant IA et votre fournisseur de messagerie. Vérifiez leurs conditions et leurs réglages.

Localisation et transferts
Où les données sont-elles stockées ?|Notre base à Stockholm, en Suède, contient les identifiants chiffrés, les réglages, les journaux et les contenus conservés pour certaines fonctions.
Où sont traités les messages et pièces jointes ?|Les connexions aux boîtes passent par Francfort, en Allemagne. Les fonctions web tournent à Stockholm. Vérifiez aussi les lieux de traitement de votre fournisseur d’IA.
Quels sont les sous-traitants ultérieurs ?|Supabase héberge la base et les fonctions de messagerie. Vercel traite les requêtes web. Hetzner peut relayer les connexions chiffrées en Allemagne.
Pourquoi le DPA cite-t-il les États-Unis ?|Vercel y a son siège. Le support et le transit peuvent dépasser l’EEE. Le §6 du DPA décrit les garanties et le stockage antérieur de notifications d’approbation aux États-Unis.
Serons-nous avertis des changements ?|Le titulaire reçoit un e-mail au moins 30 jours avant l’ajout ou le remplacement d’un sous-traitant. Le §5 précise le droit d’opposition.

Accès et autorisations
Qui a accès à la production ?|Un seul opérateur, tenu à la confidentialité. Un accès technique reste possible.
Le service peut-il utiliser mon mot de passe ?|Oui. Nos serveurs déchiffrent les identifiants en mémoire pour les requêtes et tâches activées. Au repos, le chiffrement AES-256-GCM utilise une clé distincte.
Peut-on commencer en lecture seule ?|Oui. Limitez les droits à la lecture et à la recherche dans les boîtes choisies. En IMAP, ce mode utilise EXAMINE.
Peut-on bloquer la suppression ?|Oui. Retirez ce droit à chaque connexion IA et clé API. Vérifiez les autres intégrations séparément.
Peut-on valider chaque envoi de l’IA ?|Activez la mise en attente pour approbation sur chaque boîte et supprimez les exceptions. La validation individuelle est incluse dans Free et Personal.

Conservation et IA
Entraînez-vous des modèles sur nos messages et pièces jointes ?|Non. Vérifiez les paramètres d’entraînement et de conservation du service d’IA qui reçoit les résultats.
Conservez-vous les messages consultés ?|La lecture et la recherche se font en direct. Les rappels, automatisations et fichiers importés ont des durées propres. Consultez le §8 du DPA et la page Sécurité.
Combien de temps conservez-vous les envois en attente ?|Le contenu est effacé sept jours après décision ou expiration. Le registre avec destinataires et objet chiffrés est conservé 90 jours.
Que contient le journal d’activité ?|L’outil, la boîte, les horaires et le statut, sans le corps des messages. Conservation de 90 jours sur Free et Personal et de deux ans sur Pro et Business.
Que se passe-t-il à la déconnexion d’une boîte ?|Les identifiants actifs sont effacés aussitôt. Les sauvegardes chiffrées peuvent les conserver huit jours de plus.

Garanties et continuité
Existe-t-il un rapport d’audit indépendant ?|Nous ne fournissons ni rapport d’audit indépendant ou SOC 2 ni certificat ISO 27001. Le §9 du DPA décrit votre droit d’audit.
Peut-on exporter le journal d’audit ?|Le propriétaire et les administrateurs de l’espace peuvent l’exporter en CSV avec toutes les offres.
Quand signalez-vous une violation de données personnelles ?|Nous informons le titulaire par e-mail sans délai injustifié et sous 48 heures après en avoir pris connaissance. Les précisions suivent.
Et si le service ferme ?|Vos e-mails restent chez votre fournisseur. Gardez un accès direct et une sauvegarde. Consultez les conditions pour le préavis et le §8 du DPA pour l’effacement.
Comment signaler une faille ?|Écrivez à security@mcpemails.com sans mot de passe ni données client. Pour la confidentialité, contactez privacy@mcpemails.com.`,
  de: `Fragebogen zur Sicherheit

Datenschutz
Wer verarbeitet unsere E-Mails?|Albretsen AS in Norwegen betreibt MCPEmails (Any Mailbox). Sie sind für die Daten verantwortlich. Wir handeln nach Ihren Weisungen.
Für welche Tarife gilt der Auftragsverarbeitungsvertrag (DPA)?|Für alle, einschließlich Free und Personal. Der DPA gilt mit der Annahme der Nutzungsbedingungen.
Wie erhalten wir ein unterschriebenes Exemplar?|Melden Sie sich an und unterschreiben Sie, falls verfügbar, elektronisch unter /dpa/sign. Sonderfälle an privacy@mcpemails.com. Es gilt die englische Fassung.
Dürfen wir ein Postfach mit Gesundheitsdaten verbinden?|Der DPA erfasst besondere Datenkategorien. Prüfen Sie vorab die Rechtsgrundlage, die einschlägige Ausnahme nach Art. 9 DSGVO und die Schweigepflicht.
Gilt der DPA für ChatGPT oder IONOS?|Sie wählen KI- und E-Mail-Anbieter selbst. Prüfen Sie deren Bedingungen und Einstellungen separat.

Standorte und Übermittlungen
Wo speichern Sie Daten?|Unsere Datenbank in Stockholm, Schweden, enthält verschlüsselte Zugangsdaten, Einstellungen, Protokolle und Inhalte für bestimmte Funktionen.
Wo verarbeiten Sie E-Mails und Anhänge?|Die Postfachverbindungen laufen in Frankfurt am Main, die Webfunktionen in Stockholm. Für Ihren KI-Anbieter gelten eigene Standorte.
Welche Unterauftragsverarbeiter gibt es für E-Mails?|Supabase betreibt Datenbank und Postfachfunktionen. Vercel verarbeitet Webanfragen. Hetzner kann verschlüsselte Verbindungen in Deutschland weiterleiten.
Warum nennt der DPA die USA?|Vercel hat dort seinen Sitz. Support und Datenverkehr können über den EWR hinausreichen. DPA §6 beschreibt Schutzmaßnahmen und frühere Speicherung von Freigabemitteilungen in den USA.
Erfahren wir von Änderungen?|Wir benachrichtigen den Kontoinhaber mindestens 30 Tage vor Aufnahme oder Austausch eines Unterauftragsverarbeiters per E-Mail. Zum Widerspruch siehe DPA §5.

Zugriff und Berechtigungen
Wer hat Zugriff auf die Produktivumgebung?|Eine zur Vertraulichkeit verpflichtete Person. Ein technischer Zugriff ist möglich.
Kann der Dienst mein Passwort nutzen?|Ja. Für Anfragen und aktivierte Hintergrundaufgaben entschlüsseln Server die Zugangsdaten im Arbeitsspeicher. Gespeichert sind sie mit AES-256-GCM und separatem Schlüssel verschlüsselt.
Können wir mit Lesezugriff beginnen?|Ja. Geben Sie für ausgewählte Postfächer nur Lesen und Suchen frei. Im Lesemodus verwendet IMAP den Befehl EXAMINE.
Lässt sich das Löschen verhindern?|Ja. Entziehen Sie jeder KI-Verbindung und jedem API-Schlüssel das Löschrecht. Prüfen Sie andere Integrationen gesondert.
Können wir jeden KI-Versand freigeben?|Aktivieren Sie die Freigabepflicht je Postfach und entfernen Sie Ausnahmen. Free und Personal enthalten die Einzelprüfung.

Speicherung und KI
Trainieren Sie KI mit unseren E-Mails oder Anhängen?|Nein. Prüfen Sie die Trainings- und Speichereinstellungen des KI-Dienstes, der Ihre Ergebnisse erhält.
Speichern Sie gelesene E-Mails?|Lesen und Suchen erfolgen live. Erinnerungen, Automatisierungen und Uploads speichern bestimmte Daten. Siehe DPA §8 und die Sicherheitsseite.
Wie lange speichern Sie zurückgehaltene Nachrichten?|Inhalte werden sieben Tage nach Entscheidung oder Ablauf gelöscht. Das Freigabeprotokoll mit verschlüsselten Empfängern und Betreff bleibt 90 Tage.
Was enthält das Aktivitätsprotokoll?|Werkzeug, Postfach, Zeiten und Status ohne Nachrichtentext. Aufbewahrung bei Free und Personal für 90 Tage, bei Pro und Business für zwei Jahre.
Was geschieht beim Trennen eines Postfachs?|Wir löschen aktive Zugangsdaten sofort. In verschlüsselten Sicherungen verbleiben sie bis zu acht weitere Tage.

Nachweise und Kontinuität
Liegt ein unabhängiger Prüfbericht vor?|Wir stellen weder einen unabhängigen Prüfbericht noch einen SOC 2-Bericht oder ein ISO 27001-Zertifikat bereit. DPA §9 regelt Ihre Prüfrechte.
Ist das Auditprotokoll exportierbar?|Inhaber und Administratoren des Arbeitsbereichs können es in jedem Tarif als CSV exportieren.
Wann melden Sie eine Datenschutzverletzung?|Wir informieren den Kontoinhaber per E-Mail unverzüglich, spätestens 48 Stunden nach Kenntnisnahme. Weitere Details folgen.
Was passiert bei Einstellung des Dienstes?|Ihre E-Mails bleiben beim Anbieter. Bewahren Sie direkten Zugang und eine Sicherung. Für Ankündigungen gelten die Nutzungsbedingungen, für Löschung DPA §8.
Wie melden wir eine Schwachstelle?|Schreiben Sie an security@mcpemails.com ohne Passwörter oder Kundendaten. Für Datenschutzfragen nutzen Sie privacy@mcpemails.com.`,
  nb: `Spørsmål om sikkerhet

Personvern
Hvem behandler e-posten vår?|Albretsen AS i Norge driver MCPEmails (Any Mailbox). Dere er behandlingsansvarlige. Vi behandler data etter deres instrukser.
Hvilke abonnementer omfatter databehandleravtalen (DPA)?|Alle, også Free og Personal. Avtalen gjelder når dere godtar vilkårene.
Hvordan får vi en signert kopi?|Logg inn og signer elektronisk på /dpa/sign hvis mulig. Kontakt privacy@mcpemails.com ved særskilte behov. Den engelske teksten gjelder.
Kan vi koble til en postkasse med helseopplysninger?|Avtalen omfatter særlige kategorier. Vurder først behandlingsgrunnlag, relevant unntak etter personvernforordningen artikkel 9 og taushetsplikt.
Gjelder avtalen for ChatGPT eller IONOS?|Dere velger selv KI-tjeneste og e-postleverandør. Sjekk vilkår og innstillinger hos begge.

Lagringssted og overføringer
Hvor lagres dataene?|Databasen i Stockholm i Sverige inneholder kryptert påloggingsinformasjon, innstillinger, logger og innhold som enkelte funksjoner må lagre.
Hvor behandles e-post og vedlegg?|Tilkoblinger til postkassen går via Frankfurt i Tyskland. Nettfunksjoner kjører i Stockholm. Sjekk også hvor KI-leverandøren behandler data.
Hvilke underleverandører behandler postkassedata?|Supabase drifter databasen og postkassefunksjonene. Vercel håndterer nettforespørsler. Hetzner kan videresende krypterte forbindelser i Tyskland.
Hvorfor nevner avtalen USA?|Vercel holder til der. Support og nettverkstrafikk kan gå utenfor EØS. Punkt 6 beskriver garantier og tidligere lagring av godkjenningsvarsler i USA.
Får vi varsel ved endringer?|Vi sender kontoeieren e-post minst 30 dager før vi legger til eller bytter en underleverandør. Se punkt 5 om innsigelser.

Tilgang og rettigheter
Hvem har tilgang til produksjonsmiljøet?|Én driftsansvarlig med taushetsplikt. Teknisk tilgang er mulig.
Kan tjenesten bruke passordet mitt?|Ja. Serverne dekrypterer påloggingsinformasjonen i minnet for forespørsler og aktiverte bakgrunnsoppgaver. Vi lagrer den kryptert med AES-256-GCM og separat nøkkel.
Kan vi starte med bare lesetilgang?|Ja. Gi kun lese- og søketilgang til utvalgte postkasser. IMAP bruker EXAMINE i lesemodus.
Kan vi blokkere sletting?|Ja. Fjern slettetilgang for hver KI-tilkobling og API-nøkkel. Sjekk andre integrasjoner separat.
Kan vi godkjenne hver e-post KI sender?|Krev godkjenning for hver postkasse og fjern unntak. Individuell godkjenning er inkludert i Free og Personal.

Lagringstid og KI
Trener dere KI på e-post og vedlegg?|Nei. Sjekk egne innstillinger for trening og lagring hos KI-tjenesten som mottar resultatene.
Beholder dere en kopi av e-post dere leser?|Vanlige søk og lesing skjer direkte. Påminnelser, automatiseringer og opplastinger lagrer enkelte data. Se punkt 8 og sikkerhetssiden.
Hvor lenge lagres e-post som venter på godkjenning?|Innhold slettes sju dager etter avgjørelse eller utløp. Godkjenningsloggen med krypterte mottakere og emne beholdes i 90 dager.
Hva inneholder aktivitetsloggen?|Verktøy, postkasse, tid og status uten meldingstekst. Lagringstiden er 90 dager på Free og Personal og to år på Pro og Business.
Hva skjer når vi kobler fra postkassen?|Aktiv påloggingsinformasjon slettes straks. Krypterte sikkerhetskopier kan inneholde den i opptil åtte dager til.

Dokumentasjon og kontinuitet
Finnes det en uavhengig revisjonsrapport?|Vi tilbyr ingen uavhengig revisjonsrapport, SOC 2-rapport eller ISO 27001-sertifikat. Se punkt 9 om kundenes revisjonsrett.
Kan vi eksportere revisjonsloggen?|Eiere og administratorer av arbeidsområdet kan eksportere loggen som CSV på alle abonnementer.
Når varsler dere om brudd på personopplysningssikkerheten?|Vi sender kontoeieren e-post uten ugrunnet opphold, senest 48 timer etter at vi ble kjent med bruddet. Vi ettersender detaljer.
Hva om tjenesten legges ned?|E-posten blir hos leverandøren. Behold direkte tilgang og egen sikkerhetskopi. Se vilkårene om varsel og punkt 8 i avtalen om sletting.
Hvordan melder vi fra om en sårbarhet?|Skriv til security@mcpemails.com uten passord eller kundedata. Send personvernspørsmål til privacy@mcpemails.com.`,
  es: `Cuestionario de seguridad

Protección de datos
¿Quién trata nuestro correo?|Albretsen AS, de Noruega, opera MCPEmails (Any Mailbox). Ustedes son responsables del tratamiento. Actuamos según sus instrucciones.
¿Qué planes incluyen el acuerdo de tratamiento de datos (DPA)?|Todos, incluidos Free y Personal. El DPA se aplica al aceptar las condiciones.
¿Cómo obtenemos una copia firmada?|Inicia sesión y firma electrónicamente en /dpa/sign si está disponible. Para casos especiales escribe a privacy@mcpemails.com. Rige la versión inglesa.
¿Podemos conectar un buzón con datos de salud?|El DPA contempla categorías especiales. Evalúen antes la base jurídica, la excepción aplicable del artículo 9 del RGPD y el secreto profesional.
¿Cubre el DPA a ChatGPT o IONOS?|Eligen por separado el servicio de IA y el proveedor de correo. Revisen las condiciones y la configuración de ambos.

Ubicaciones y transferencias
¿Dónde se guardan los datos?|La base de datos de Estocolmo, Suecia, contiene credenciales cifradas, ajustes, registros y contenido que conservan ciertas funciones.
¿Dónde se procesan el correo y los adjuntos?|Las conexiones al buzón se ejecutan en Fráncfort, Alemania, y las funciones web en Estocolmo. Consulten también las ubicaciones del servicio de IA.
¿Qué subencargados tratan los datos del buzón?|Supabase aloja la base de datos y las funciones del buzón. Vercel gestiona solicitudes web. Hetzner puede retransmitir conexiones cifradas en Alemania.
¿Por qué menciona el DPA a Estados Unidos?|Vercel tiene allí su sede. El soporte y el tránsito pueden salir del EEE. La sección 6 explica las garantías y el antiguo almacenamiento de avisos de aprobación en EE. UU.
¿Se nos avisará de los cambios?|Avisamos al titular por correo al menos 30 días antes de añadir o sustituir a un subencargado. La sección 5 explica cómo oponerse.

Acceso y permisos
¿Quién tiene acceso al entorno de producción?|Una sola persona sujeta a confidencialidad. El acceso técnico es posible.
¿Puede el servicio usar mi contraseña?|Sí. Los servidores descifran las credenciales en memoria para solicitudes y tareas habilitadas en segundo plano. Las almacenamos con AES-256-GCM y una clave separada.
¿Podemos empezar en modo de solo lectura?|Sí. Limiten los permisos a leer y buscar en buzones concretos. IMAP usa EXAMINE en este modo.
¿Podemos impedir el borrado?|Sí. Retiren el permiso de borrado de cada conexión de IA y clave API. Revisen las demás integraciones aparte.
¿Podemos revisar cada envío de la IA?|Activen la retención para aprobación en cada buzón y eliminen las excepciones. Free y Personal incluyen la revisión individual.

Conservación e IA
¿Entrenan modelos con correos o adjuntos?|No. Revisen los ajustes de entrenamiento y conservación del servicio de IA que recibe los resultados.
¿Guardan los mensajes leídos?|Las lecturas y búsquedas son en directo. Los recordatorios, automatizaciones y cargas de archivos conservan ciertos datos. Consulten la sección 8 del DPA y la página de seguridad.
¿Cuánto conservan los envíos retenidos?|Borramos el contenido siete días después de la decisión o el vencimiento. Guardamos el registro de aprobación con destinatarios y asunto cifrados durante 90 días.
¿Qué incluye el registro de actividad?|Herramienta, buzón, tiempos y estado, sin el cuerpo del mensaje. Se conserva 90 días en Free y Personal y dos años en Pro y Business.
¿Qué ocurre al desconectar un buzón?|Borramos las credenciales activas de inmediato. Las copias cifradas pueden conservarlas hasta ocho días más.

Garantías y continuidad
¿Hay un informe de auditoría independiente?|No ofrecemos informe de auditoría independiente, informe SOC 2 ni certificado ISO 27001. La sección 9 del DPA detalla los derechos de auditoría.
¿Podemos exportar el registro de auditoría?|El titular y los administradores del espacio pueden exportarlo en CSV con cualquier plan.
¿Cuándo notifican una violación de datos personales?|Avisamos al titular por correo sin demora indebida y en un máximo de 48 horas desde que tenemos conocimiento. Enviamos los detalles conforme se conocen.
¿Qué ocurre si cierra el servicio?|El correo queda con su proveedor. Mantengan el acceso directo y una copia de seguridad. Consulten las condiciones sobre avisos y la sección 8 del DPA sobre borrado.
¿Cómo comunicamos una vulnerabilidad?|Escriban a security@mcpemails.com sin contraseñas ni datos de clientes. Para privacidad, contacten con privacy@mcpemails.com.`,
  pt: `Questionário de segurança

Proteção de dados
Quem trata os e-mails?|A Albretsen AS, na Noruega, opera o MCPEmails (Any Mailbox). Sua organização controla os dados da caixa. Seguimos as instruções dela.
Quais planos incluem o acordo de tratamento de dados (DPA)?|Todos, inclusive Free e Personal. O DPA se aplica quando você aceita os termos.
Como obter uma cópia assinada?|Entre na conta e assine eletronicamente em /dpa/sign se disponível. Para casos especiais, escreva para privacy@mcpemails.com. Vale a versão em inglês.
Podemos conectar uma caixa com dados de saúde?|O DPA cobre categorias especiais. Antes de conectar, avalie a base legal, a exceção aplicável do artigo 9 do RGPD e o sigilo profissional.
O DPA cobre o ChatGPT ou a IONOS?|Você escolhe o serviço de IA e o provedor de e-mail separadamente. Verifique os termos e as configurações de cada um.

Locais e transferências
Onde os dados ficam armazenados?|Nosso banco em Estocolmo, Suécia, contém credenciais criptografadas, configurações, registros e conteúdo retido para funções específicas.
Onde processam e-mails e anexos?|As conexões com a caixa são executadas em Frankfurt, Alemanha, e as funções web em Estocolmo. Verifique os locais de processamento do serviço de IA.
Quais suboperadores tratam dados da caixa?|A Supabase hospeda o banco e as funções de e-mail. A Vercel processa requisições web. A Hetzner pode retransmitir conexões criptografadas na Alemanha.
Por que o DPA cita os EUA?|A Vercel tem sede nos EUA. Suporte e trânsito podem ocorrer fora do EEE. A seção 6 detalha as salvaguardas e o armazenamento anterior de avisos de aprovação nos EUA.
Receberemos avisos de mudanças?|Avisamos o titular por e-mail pelo menos 30 dias antes de incluir ou substituir um suboperador. A seção 5 explica como se opor.

Acesso e permissões
Quem acessa o ambiente de produção?|Uma pessoa responsável pela operação, sob dever de confidencialidade. O acesso técnico é possível.
O serviço pode usar minha senha?|Sim. Nossos servidores descriptografam as credenciais na memória para requisições e tarefas em segundo plano ativadas. Usamos AES-256-GCM com chave separada no armazenamento.
Podemos começar no modo somente leitura?|Sim. Permita apenas leitura e pesquisa nas caixas selecionadas. Nesse modo, as conexões IMAP usam EXAMINE.
Podemos bloquear exclusões?|Sim. Remova a permissão de exclusão em cada conexão de IA e chave de API. Verifique outras integrações à parte.
Podemos revisar cada envio da IA?|Exija aprovação em cada caixa e remova as exceções. Free e Personal incluem revisão individual.

Retenção e IA
Treinam modelos com e-mails ou anexos?|Não. Confira as configurações de treinamento e retenção do serviço de IA que recebe os resultados.
Guardam uma cópia das mensagens lidas?|Leitura e busca ocorrem em tempo real. Lembretes, automações e uploads retêm dados específicos. Consulte a seção 8 do DPA e a página de segurança.
Quanto tempo guardam os envios retidos?|Apagamos o conteúdo sete dias após a decisão ou o vencimento. Mantemos o registro de aprovação com destinatários e assunto criptografados por 90 dias.
O que consta no registro de atividades?|Ferramenta, caixa, horários e status, sem corpo de mensagem. A retenção é de 90 dias no Free e Personal e dois anos no Pro e Business.
O que ocorre ao desconectar a caixa?|Apagamos as credenciais ativas imediatamente. Os backups criptografados podem retê-las por mais oito dias.

Garantias e continuidade
Há relatório de auditoria independente?|Não oferecemos relatório de auditoria independente, relatório SOC 2 ou certificado ISO 27001. A seção 9 do DPA descreve os direitos de auditoria.
Podemos exportar o registro de auditoria?|O proprietário e os administradores do espaço podem exportar o registro em CSV em todos os planos.
Quando informam uma violação de dados pessoais?|Avisamos o titular por e-mail sem demora indevida, em até 48 horas após tomarmos conhecimento. Enviamos mais detalhes conforme surgem.
E se o serviço encerrar as atividades?|Os e-mails ficam com o provedor. Mantenha acesso direto e backup próprio. Consulte os termos sobre avisos e a seção 8 do DPA sobre exclusão.
Como comunicar uma vulnerabilidade?|Escreva para security@mcpemails.com sem senhas ou dados de clientes. Para privacidade, contate privacy@mcpemails.com.`,
  it: `Questionario sulla sicurezza

Protezione dei dati
Chi tratta la nostra posta?|Albretsen AS, in Norvegia, gestisce MCPEmails (Any Mailbox). Siete titolari del trattamento. Operiamo su vostre istruzioni.
Quali piani includono l’accordo sul trattamento dei dati (DPA)?|Tutti, inclusi Free e Personal. Il DPA si applica quando accettate le condizioni.
Come otteniamo una copia firmata?|Accedi e firma elettronicamente su /dpa/sign se disponibile. Per richieste particolari scrivi a privacy@mcpemails.com. Fa fede il testo inglese.
Possiamo collegare una casella con dati sanitari?|Il DPA comprende le categorie particolari. Prima del collegamento valutate la base giuridica, la deroga applicabile ai sensi dell’articolo 9 del GDPR e il segreto professionale.
Il DPA copre ChatGPT o IONOS?|Scegliete separatamente il servizio di IA e il fornitore di posta. Verificate le condizioni e le impostazioni di ciascuno.

Ubicazione e trasferimenti
Dove conservate i dati?|Il database a Stoccolma, in Svezia, contiene credenziali cifrate, impostazioni, registri e contenuti conservati per funzioni specifiche.
Dove trattate messaggi e allegati?|Le connessioni alla casella avvengono a Francoforte, in Germania. Le funzioni web operano a Stoccolma. Verificate anche le sedi di trattamento del servizio di IA.
Chi sono i sub-responsabili per i dati della casella?|Supabase ospita il database e le funzioni di posta. Vercel elabora le richieste web. Hetzner può inoltrare connessioni cifrate in Germania.
Perché il DPA cita gli Stati Uniti?|Vercel ha sede negli USA. L’assistenza e il transito possono avvenire fuori dal SEE. La sezione 6 illustra le garanzie e la precedente conservazione degli avvisi di approvazione negli USA.
Saremo avvisati delle modifiche?|Scriviamo al titolare dell’account almeno 30 giorni prima di aggiungere o sostituire un sub-responsabile. La sezione 5 spiega come opporsi.

Accesso e autorizzazioni
Chi accede all’ambiente di produzione?|Una sola persona vincolata alla riservatezza. L’accesso tecnico è possibile.
Il servizio può usare la mia password?|Sì. I server decifrano le credenziali in memoria per richieste e attività in background abilitate. Per conservarle usiamo AES-256-GCM con chiave separata.
Possiamo iniziare in sola lettura?|Sì. Concedete solo lettura e ricerca nelle caselle scelte. Le connessioni IMAP in sola lettura usano EXAMINE.
Possiamo impedire l’eliminazione?|Sì. Rimuovete il permesso di eliminazione da ogni connessione IA e chiave API. Verificate le altre integrazioni separatamente.
Possiamo approvare ogni invio dell’IA?|Richiedete l’approvazione su ogni casella e rimuovete le eccezioni. Free e Personal includono la revisione individuale.

Conservazione e IA
Addestrate modelli con i messaggi o gli allegati?|No. Controllate le impostazioni di addestramento e conservazione del servizio di IA che riceve i risultati.
Conservate i messaggi letti?|Lettura e ricerca avvengono in tempo reale. Promemoria, automazioni e caricamenti conservano alcuni dati. Consultate la sezione 8 del DPA e la pagina sulla sicurezza.
Quanto conservate gli invii in attesa?|Cancelliamo il contenuto sette giorni dopo la decisione o la scadenza. Il registro di approvazione con destinatari e oggetto cifrati rimane per 90 giorni.
Cosa contiene il registro attività?|Strumento, casella, tempi e stato, senza il corpo dei messaggi. Si conserva 90 giorni su Free e Personal e due anni su Pro e Business.
Cosa succede scollegando la casella?|Cancelliamo subito le credenziali attive. I backup cifrati possono conservarle per altri otto giorni al massimo.

Garanzie e continuità
È disponibile un rapporto di audit indipendente?|Non forniamo rapporti di audit indipendenti, rapporti SOC 2 o certificati ISO 27001. La sezione 9 del DPA descrive il diritto di audit.
Possiamo esportare il registro di audit?|Il proprietario e gli amministratori dello spazio possono esportarlo in CSV con tutti i piani.
Quando segnalate una violazione dei dati personali?|Avvisiamo il titolare dell’account via e-mail senza ingiustificato ritardo, entro 48 ore dalla scoperta. Comunichiamo ulteriori dettagli appena disponibili.
Cosa succede se il servizio chiude?|La posta resta presso il fornitore. Mantenete accesso diretto e un backup separato. Consultate le condizioni sul preavviso e la sezione 8 del DPA sulla cancellazione.
Come segnaliamo una vulnerabilità?|Scrivete a security@mcpemails.com senza password o dati dei clienti. Per la privacy contattate privacy@mcpemails.com.`,
  zh: `安全调查问卷

数据保护
谁处理我们的邮件？|挪威公司 Albretsen AS 运营 MCPEmails（Any Mailbox）。您是数据控制者，我们根据您的指示处理邮箱数据。
哪些方案包含数据处理协议（DPA）？|所有方案均包含，包括 Free 和 Personal。接受服务条款后，DPA 自动适用。
如何获取签署副本？|登录后，如已开通电子签署功能，可在 /dpa/sign 签署。如有特殊需求，请联系 privacy@mcpemails.com。以英文协议为准。
可以连接含健康数据的邮箱吗？|DPA 涵盖特殊类别的个人数据。连接前请评估处理的法律依据、GDPR 第 9 条适用的例外情形及职业保密义务。
DPA 是否涵盖 ChatGPT 或 IONOS？|您自行选择 AI 服务和邮件提供商。请分别核查各自的条款与设置。

数据位置与传输
数据存储在哪里？|位于瑞典斯德哥尔摩的数据库存储加密凭据、设置、日志及特定功能需要保留的内容。
在哪里处理邮件和附件？|邮箱连接在德国法兰克福运行，网站服务端功能在斯德哥尔摩运行。请另行核查 AI 提供商的处理地点。
哪些分处理者参与处理邮箱数据？|Supabase 托管数据库及邮箱功能。Vercel 处理网页请求。Hetzner 可在德国中继加密的邮件连接。
为什么 DPA 提到美国？|Vercel 总部位于美国。技术支持和网络传输可能涉及欧洲经济区以外的地区。DPA 第 6 节说明了保障措施及早期审批通知在美国存储的情况。
变更前会通知我们吗？|新增或更换分处理者前至少 30 天，我们会向账户所有者发送邮件。提出异议的方式见 DPA 第 5 节。

访问与权限
谁能访问生产环境？|仅一名负有保密义务的运营人员拥有权限，技术上存在访问的可能。
服务能使用我的密码吗？|能。服务器在内存中解密凭据，以处理请求和已启用的后台任务。存储时采用 AES-256-GCM 加密，密钥单独保管。
能先使用只读模式吗？|可以。仅授予所选邮箱的读取和搜索权限。只读 IMAP 连接使用 EXAMINE 命令。
能阻止删除吗？|可以。请撤销每个 AI 连接和 API 密钥的删除权限，并分别检查其他集成。
可以逐封审批 AI 发出的邮件吗？|请对每个邮箱启用发送前审批，并移除所有例外规则。Free 和 Personal 均提供个人审批功能。

数据保留与 AI
你们用邮件或附件训练 AI 吗？|不会。请另行核查接收结果的 AI 服务的数据训练和保留设置。
会保留已读取邮件的副本吗？|常规读取和搜索实时进行。提醒、自动化和文件上传等功能会保留特定数据。详见 DPA 第 8 节及安全页面。
待审批邮件保留多久？|审批决定作出或审批期限届满七天后，邮件内容将被删除。含加密收件人和主题的审批记录保留 90 天。
活动日志记录什么？|记录工具、邮箱、时间和状态，不含邮件正文。Free 和 Personal 保留 90 天，Pro 和 Business 保留两年。
断开邮箱连接后会怎样？|我们立即删除在线系统中的邮箱凭据。加密备份可能再保留最多八天。

安全保障与业务连续性
是否提供独立审计报告？|我们不提供独立审计报告、SOC 2 报告或 ISO 27001 证书。客户的审计权见 DPA 第 9 节。
可以导出审计日志吗？|所有方案的工作区所有者和管理员均可将审计日志导出为 CSV。
发生个人数据泄露时何时通知？|我们将在获悉后及时向账户所有者发送邮件，最迟不超过 48 小时。后续详情将另行通知。
如果服务终止怎么办？|邮件仍由您的邮件提供商保管。请保留直接访问权限和独立备份。通知安排见服务条款，数据删除见 DPA 第 8 节。
如何报告安全漏洞？|请发邮件至 security@mcpemails.com，切勿附上密码或客户数据。隐私问题请联系 privacy@mcpemails.com。`,
  ja: `セキュリティ質問票

データ保護
メールを処理するのは誰ですか？|ノルウェーの Albretsen AS が MCPEmails（Any Mailbox）を運営しています。データ管理者であるお客様の指示に従って処理します。
データ処理契約（DPA）が適用されるプランは？|Free と Personal を含む全プランです。利用規約への同意と同時に適用されます。
署名済みの契約書を入手するには？|ログイン後、利用可能な場合は /dpa/sign で電子署名できます。特別なご要望は privacy@mcpemails.com までご連絡ください。英文が優先されます。
健康データを含むメールボックスを接続できますか？|DPA は特別な種類の個人データも対象としています。接続前に法的根拠、GDPR 第9条の該当する例外、職業上の守秘義務をご確認ください。
ChatGPT や IONOS も DPA の対象ですか？|AI サービスとメール事業者はお客様が個別に選びます。それぞれの規約と設定をご確認ください。

データの所在地と移転
データの保存先は？|スウェーデンのストックホルムにあるデータベースに、暗号化した認証情報、設定、ログ、特定の機能で必要な内容を保存します。
メールや添付ファイルの処理場所は？|メール接続はドイツのフランクフルトで、ウェブのサーバー機能はストックホルムで動作します。AI 事業者の処理場所は別途ご確認ください。
メールデータの再委託先は？|Supabase がデータベースとメール機能を運用し、Vercel がウェブリクエストを処理します。ドイツの Hetzner が暗号化通信を中継する場合があります。
DPA に米国とある理由は？|Vercel は米国企業です。サポートや通信の経路が欧州経済領域外に及ぶ場合があります。保護措置と過去の承認通知の米国保管は DPA 第6節をご覧ください。
変更時に通知はありますか？|再委託先の追加・変更の少なくとも30日前に、アカウント所有者にメールで通知します。異議の申し立ては DPA 第5節をご覧ください。

アクセスと権限
本番環境にアクセスできるのは誰ですか？|守秘義務を負う運用担当者1名です。技術的にはアクセスが可能です。
サービスはパスワードを使用できますか？|はい。リクエストと有効なバックグラウンド処理のためにサーバー上のメモリで復号します。保存時は AES-256-GCM で暗号化し、鍵を別に保管します。
読み取り専用で始められますか？|はい。選択したメールボックスに読み取りと検索だけを許可してください。読み取り専用の IMAP 接続では EXAMINE を使います。
削除を禁止できますか？|はい。各 AI 接続と API キーから削除権限を外し、他の連携も個別に確認してください。
AI からの送信を毎回確認できますか？|メールボックスごとに承認待ちを有効にし、例外を削除してください。Free と Personal でも個別に承認できます。

データの保持と AI
メールや添付ファイルを AI の学習に使いますか？|使いません。結果を受け取る AI サービスの学習と保持の設定は別途ご確認ください。
読み取ったメールのコピーを保存しますか？|通常の読み取りと検索はリアルタイムです。リマインダー、自動化、アップロードなどでは一部のデータを保持します。DPA 第8節とセキュリティページをご覧ください。
承認待ちのメールはいつ削除されますか？|決定または期限切れの7日後に内容を削除します。暗号化した宛先と件名を含む承認記録の保持期間は90日です。
アクティビティログの内容は？|ツール、メールボックス、時刻、処理時間、状態を記録し、本文は含めません。Free と Personal は90日、Pro と Business は2年間保持します。
接続を解除するとどうなりますか？|稼働中のシステムから認証情報を直ちに削除します。暗号化バックアップにはさらに最長8日間残ることがあります。

監査と事業継続
独立監査報告書はありますか？|独立監査報告書、SOC 2 報告書、ISO 27001 認証書は提供していません。お客様の監査権は DPA 第9節に記載しています。
監査ログを出力できますか？|全プランでワークスペースの所有者と管理者が CSV 形式で出力できます。
個人データ侵害の通知はいつ届きますか？|認識後、不当に遅れることなく、遅くとも48時間以内にアカウント所有者へメールで通知します。詳細は判明次第お知らせします。
サービスが終了した場合は？|メールはメール事業者に残ります。直接アクセスする手段と独自のバックアップを確保してください。通知は利用規約、削除は DPA 第8節をご覧ください。
脆弱性を報告するには？|パスワードや顧客情報を除いて security@mcpemails.com にご連絡ください。プライバシーに関する窓口は privacy@mcpemails.com です。`,
  ko: `보안 질문서

개인정보 보호
누가 이메일을 처리하나요?|노르웨이의 Albretsen AS가 MCPEmails(Any Mailbox)를 운영합니다. 고객이 데이터 관리자로서 내린 지시에 따라 처리합니다.
데이터 처리 계약(DPA)이 적용되는 요금제는 무엇인가요?|Free와 Personal을 포함한 모든 요금제입니다. 이용약관에 동의하면 DPA가 적용됩니다.
서명된 사본은 어떻게 받나요?|로그인 후 전자 서명이 지원되면 /dpa/sign 에서 서명하세요. 별도 요청은 privacy@mcpemails.com으로 보내 주세요. 영문 계약이 우선합니다.
건강 정보가 있는 메일함을 연결할 수 있나요?|DPA는 특별 범주의 개인정보를 포함합니다. 연결 전 법적 근거와 GDPR 제9조의 해당 예외, 직업상 비밀유지 의무를 검토하세요.
ChatGPT나 IONOS에도 DPA가 적용되나요?|AI 서비스와 이메일 제공업체는 고객이 별도로 선택합니다. 각각의 약관과 설정을 확인하세요.

데이터 위치와 이전
데이터는 어디에 저장되나요?|스웨덴 스톡홀름의 데이터베이스에 암호화된 인증 정보, 설정, 로그 및 특정 기능에 필요한 내용을 보관합니다.
메일과 첨부 파일은 어디에서 처리하나요?|메일함 연결은 독일 프랑크푸르트에서, 웹 서버 기능은 스톡홀름에서 실행됩니다. AI 제공업체의 처리 위치는 별도로 확인하세요.
메일함 데이터의 재수탁자는 누구인가요?|Supabase는 데이터베이스와 메일 기능을 운영합니다. Vercel은 웹 요청을 처리합니다. Hetzner는 독일에서 암호화된 연결을 중계할 수 있습니다.
DPA에 미국이 언급된 이유는 무엇인가요?|Vercel은 미국 회사입니다. 기술 지원이나 네트워크 경로가 유럽경제지역 밖까지 이어질 수 있습니다. 보호 조치와 과거 승인 알림의 미국 저장 이력은 DPA 제6절을 참조하세요.
변경 시 안내를 받나요?|재수탁자 추가 또는 교체 최소 30일 전에 계정 소유자에게 이메일을 보냅니다. 이의 제기는 DPA 제5절을 참조하세요.

접근 및 권한
누가 운영 환경에 접근할 수 있나요?|비밀유지 의무를 지는 운영자 한 명에게 권한이 있으며 기술적으로 접근이 가능합니다.
서비스에서 제 비밀번호를 사용할 수 있나요?|예. 서버는 요청과 활성화된 백그라운드 작업을 위해 메모리에서 인증 정보를 복호화합니다. 저장 시 별도 키로 AES-256-GCM 암호화를 적용합니다.
읽기 전용으로 시작할 수 있나요?|예. 선택한 메일함에 읽기와 검색 권한만 부여하세요. 읽기 전용 IMAP 연결은 EXAMINE을 사용합니다.
삭제를 막을 수 있나요?|예. 각 AI 연결과 API 키의 삭제 권한을 해제하세요. 다른 연동도 별도로 점검하세요.
AI가 보낼 때마다 승인할 수 있나요?|메일함마다 승인 대기를 활성화하고 예외를 제거하세요. Free와 Personal에도 개별 검토 기능이 포함됩니다.

데이터 보관 및 AI
이메일이나 첨부 파일로 AI를 학습시키나요?|아니요. 결과를 받는 AI 서비스의 학습 및 보관 설정은 따로 확인하세요.
읽은 메일의 사본을 저장하나요?|일반 읽기와 검색은 실시간으로 처리합니다. 미리 알림, 자동화, 파일 업로드 등은 일부 데이터를 보관합니다. DPA 제8절과 보안 페이지를 참조하세요.
승인 대기 메일은 얼마나 보관하나요?|결정 또는 만료 후 7일이 지나면 내용을 삭제합니다. 암호화된 수신자와 제목을 포함한 승인 기록은 90일간 유지합니다.
활동 로그에는 무엇이 기록되나요?|본문을 제외한 도구, 메일함, 시간 및 상태입니다. Free와 Personal은 90일, Pro와 Business는 2년간 보관합니다.
메일함 연결을 해제하면 어떻게 되나요?|활성 인증 정보를 즉시 삭제합니다. 암호화된 백업에는 최대 8일 더 남을 수 있습니다.

감사 및 업무 연속성
독립 감사 보고서가 있나요?|독립 감사 보고서, SOC 2 보고서 또는 ISO 27001 인증서는 제공하지 않습니다. 고객의 감사 권리는 DPA 제9절에 명시되어 있습니다.
감사 로그를 내보낼 수 있나요?|모든 요금제에서 워크스페이스 소유자와 관리자는 CSV 파일로 내보낼 수 있습니다.
개인정보 침해 사실은 언제 알리나요?|인지 후 부당한 지체 없이 늦어도 48시간 안에 계정 소유자에게 이메일로 알립니다. 세부 사항은 확인되는 대로 전달합니다.
서비스가 종료되면 어떻게 되나요?|메일은 제공업체에 남습니다. 직접 접근할 방법과 별도 백업을 유지하세요. 통지는 이용약관, 삭제는 DPA 제8절을 참조하세요.
취약점은 어떻게 신고하나요?|비밀번호와 고객 정보를 제외하고 security@mcpemails.com으로 보내세요. 개인정보 문의는 privacy@mcpemails.com으로 보내세요.`,
};

export const QUESTIONNAIRE_LOCALES = Object.keys(copy);
