// Only rendered on the staging-only integration pages. Safety limits refer
// to review requests and potential guest notifications, independent of billing.
const labels = {
  en: {
    summary: 'Setup, privacy and limits', usage: 'Usage', history: 'Activity log',
    providers: 'Available connections', calendar: 'MCPEmails may read events to calculate free time. Availability shares only busy and free times with your AI client. Read access also shares event details and guests.',
    contacts: 'MCPEmails reads address books to match names and email addresses. Results go to your AI client. Check the recipient before sending or inviting.',
    storage: 'Credentials are encrypted. Disconnecting removes saved access here. It cannot erase data already shared with your client. Revoke the app or app password at the provider too.',
    limits: 'Availability covers up to 12 calendars and 31 days per request. Video links depend on provider support.',
    writes: 'Reviews expire after 10 minutes. Only the two staging test mailboxes can receive invitations.',
    safety: 'Proposals per key · 30/min, 180/h. Changes that may notify guests per workspace · 10/min, 60/h.',
    search: 'One search checks up to 6 connections and returns up to 50 matches. Results can be incomplete.',
    visibility: 'The activity log shows tool calls according to your workspace role.',
  },
  nb: {
    summary: 'Oppsett, personvern og grenser', usage: 'Bruk', history: 'Aktivitetslogg',
    providers: 'Tilgjengelige tilkoblinger', calendar: 'MCPEmails kan lese hendelser for å beregne ledig tid. Tilgjengelighet deler bare ledige og opptatte tider med KI-klienten. Lesetilgang deler også detaljer og deltakere.',
    contacts: 'MCPEmails leser adressebøker for å finne navn og e-postadresser. Resultatene deles med KI-klienten. Sjekk mottakeren før du sender eller inviterer.',
    storage: 'Innloggingsopplysninger er kryptert. Når du kobler fra, fjernes lagret tilgang her. Data som allerede er delt med klienten, blir ikke slettet. Fjern også tilgangen eller app-passordet hos leverandøren.',
    limits: 'Du kan sjekke opptil 12 kalendere og 31 dager om gangen. Videolenker krever støtte hos leverandøren.',
    writes: 'Forespørsler om godkjenning utløper etter 10 minutter. Bare de to testpostboksene kan motta invitasjoner.',
    safety: 'Forslag per nøkkel · 30/min, 180/time. Endringer som kan varsle deltakere per arbeidsområde · 10/min, 60/time.',
    search: 'Ett søk sjekker opptil 6 tilkoblinger og gir opptil 50 treff. Resultatene kan være ufullstendige.',
    visibility: 'Rollen din i arbeidsområdet avgjør hvilke verktøykall du ser i aktivitetsloggen.',
  },
  es: {
    summary: 'Configuración, privacidad y límites', usage: 'Uso', history: 'Registro de actividad',
    providers: 'Conexiones disponibles', calendar: 'MCPEmails puede leer eventos para calcular los huecos libres. La disponibilidad solo comparte las horas libres y ocupadas con tu cliente de IA. El permiso de lectura también comparte detalles e invitados.',
    contacts: 'MCPEmails consulta las libretas de direcciones para buscar nombres y correos. Tu cliente de IA recibe los resultados. Comprueba el destinatario antes de enviar o invitar.',
    storage: 'Las credenciales están cifradas. Al desconectar se elimina el acceso guardado aquí. Los datos ya compartidos con tu cliente se conservan. Revoca también el acceso o la contraseña de aplicación en el proveedor.',
    limits: 'Puedes consultar hasta 12 calendarios y 31 días por solicitud. Los enlaces de vídeo dependen del proveedor.',
    writes: 'Las solicitudes de aprobación caducan a los 10 minutos. Solo los dos buzones de prueba pueden recibir invitaciones.',
    safety: 'Propuestas por clave · 30/min, 180/h. Cambios que pueden avisar a los invitados por espacio de trabajo · 10/min, 60/h.',
    search: 'Cada búsqueda consulta hasta 6 conexiones y devuelve hasta 50 coincidencias. Los resultados pueden ser parciales.',
    visibility: 'Tu rol en el espacio de trabajo determina qué llamadas a herramientas ves en el registro.',
  },
  fr: {
    summary: 'Configuration, confidentialité et limites', usage: 'Utilisation', history: 'Journal d’activité',
    providers: 'Connexions disponibles', calendar: 'MCPEmails peut lire les événements pour calculer les disponibilités. Seuls les créneaux libres et occupés sont alors transmis à votre client IA. L’accès en lecture partage aussi les détails et les invités.',
    contacts: 'MCPEmails consulte les carnets d’adresses pour rechercher des noms et des adresses e-mail. Votre client IA reçoit les résultats. Vérifiez le destinataire avant tout envoi ou invitation.',
    storage: 'Les identifiants sont chiffrés. La déconnexion supprime l’accès enregistré ici. Elle ne supprime pas les données déjà transmises au client. Révoquez aussi l’accès ou le mot de passe d’application chez le fournisseur.',
    limits: 'Chaque demande couvre jusqu’à 12 calendriers et 31 jours. Les liens vidéo dépendent du fournisseur.',
    writes: 'Les demandes d’approbation expirent après 10 minutes. Seules les deux boîtes de test peuvent recevoir des invitations.',
    safety: 'Propositions par clé · 30/min, 180/h. Modifications pouvant avertir les invités par espace de travail · 10/min, 60/h.',
    search: 'Chaque recherche consulte jusqu’à 6 connexions et renvoie jusqu’à 50 résultats. Les résultats peuvent être partiels.',
    visibility: 'Votre rôle dans l’espace de travail détermine les appels d’outils visibles dans le journal.',
  },
  de: {
    summary: 'Einrichtung, Datenschutz und Grenzen', usage: 'Nutzung', history: 'Aktivitätsprotokoll',
    providers: 'Verfügbare Verbindungen', calendar: 'MCPEmails kann Termine lesen, um freie Zeiten zu berechnen. Bei der Verfügbarkeit sieht dein KI-Client nur freie und belegte Zeiten. Mit Lesezugriff sieht er auch Details und Gäste.',
    contacts: 'MCPEmails durchsucht Adressbücher nach Namen und E-Mail-Adressen. Dein KI-Client erhält die Ergebnisse. Prüfe den Empfänger vor dem Versand einer Nachricht oder Einladung.',
    storage: 'Zugangsdaten sind verschlüsselt. Beim Trennen wird der hier gespeicherte Zugriff entfernt. Bereits an den Client übermittelte Daten bleiben erhalten. Widerrufe auch den Zugriff oder das App-Passwort beim Anbieter.',
    limits: 'Die Verfügbarkeit umfasst bis zu 12 Kalender und 31 Tage pro Anfrage. Videolinks hängen vom Anbieter ab.',
    writes: 'Freigabeanfragen laufen nach 10 Minuten ab. Nur die beiden Testpostfächer können Einladungen erhalten.',
    safety: 'Vorschläge pro Schlüssel · 30/min, 180/h. Änderungen mit möglichen Benachrichtigungen pro Arbeitsbereich · 10/min, 60/h.',
    search: 'Eine Suche prüft bis zu 6 Verbindungen und liefert bis zu 50 Treffer. Die Ergebnisse können unvollständig sein.',
    visibility: 'Deine Rolle im Arbeitsbereich bestimmt, welche Tool-Aufrufe du im Protokoll siehst.',
  },
};
export function guideCopy(locale) {
  return Object.hasOwn(labels,locale) ? labels[locale] : labels.en;
}
