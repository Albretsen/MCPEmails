const keys = [
  'davRoot','davPrincipal','davHome','davInput','davSave','davDenied','davResponse',
  'locked','contacts','check','checking','healthy','unshared','partial','expired','permissionDenied','rateLimited','stale',
  'delegateDenied','wrongAccount','reconnected','revoked','reconnect','repair','renew','recover','revoke','privacy',
  'sharedAccess','shareConsent','delegate','delegateHelp','delegated','sharingHelp','sharedHint','owner','noTeams',
  'help','flow','graphHelp','googleHelp','nextHelp','davHelp','privacyHelp','checked','missing','disconnectHelp',
  'confirmDisconnect','confirmRevoke','accountActions','unverified','active','reauthorize','providerLimit'
];
const rows = {
  en: [
    'Account discovery','Calendar home lookup','Calendar listing',
    'Check the server address, login, email and password.','Could not save this connection. Check whether it already exists.','Check the account region, login and app password.','The CalDAV server returned incomplete or unsupported calendar data.',
    'Remove access to the current delegated calendar before changing mailboxes.',
    'Contacts','Check connection','Checking calendars…','Connected','Connected. Select calendars to share.','Some calendar permissions have changed. Review your selections.',
    'Sign-in expired or the password was rejected. Reconnect this account.','Calendar access denied. Check provider permissions.','The provider is busy. Try again later.','Permissions changed. Refresh this page.',
    'Delegated calendar unavailable. Check the address and sharing permissions.','Use the same account and key. Refresh the page and reconnect.',
    'Reconnected. Your saved calendar permissions are unchanged.','Calendar access removed. The account is still connected.','Reconnect','Reconnect and privacy','Update password',
    'Reconnect the same account to keep your calendar selections. Pending approvals will expire.','Remove all calendar access','Remove permissions without disconnecting. This cancels pending reviews.',
    'Shared Microsoft calendars','Authorize shared calendars','Delegated mailbox email (optional)','Enter one mailbox address for its default calendar. Leave blank for calendars already added to Outlook.',
    'Delegated','Accept invitations in Outlook first. Microsoft must grant shared access. Choose each calendar after sign-in.','Include shared calendars in Outlook','Owner','Teams meetings unavailable',
    'Setup and privacy','Choose an MCP key and sign in. Select permissions for each calendar, save, then refresh tools in your MCP client.',
    'Outlook shows Teams when your calendar supports it. Shared calendars require extra consent.',
    'For Google Calendar, allow both requested permissions. Google Meet availability depends on the selected calendar.',
    'For Nextcloud, enter the HTTPS installation address and an app password. Provide a scheduling email if you use a username.',
    'For other CalDAV servers, use a public HTTPS discovery URL and a calendar app password. A server on a private network cannot connect.',
    'Availability shares busy and free times only. Read access includes event details and guests. Changes require your approval. A connection check reads calendar names and permissions without opening events.',
    'Calendars found','Permissions to review','Disconnecting removes the saved credentials and cancels approvals for this key. To revoke provider access, also remove the app or app password at the provider.',
    'Confirm disconnect','Confirm removal','Account options','Unchecked','Calendars accessible to this key','Sign in again','Provider permissions limit which calendars you can edit.'
  ],
  nb: [
    'Kontosøk','Søk etter kalendermappe','Henting av kalenderliste',
    'Kontroller serveradresse, brukernavn, e-post og passord.','Kunne ikke lagre tilkoblingen. Sjekk om den allerede finnes.','Kontroller region, brukernavn og app-passord.','CalDAV-serveren returnerte ufullstendige kalenderdata eller et format som ikke støttes.',
    'Fjern tilgangen til den delegerte kalenderen før du bytter postboks.',
    'Kontakter','Kontroller tilkoblingen','Kontrollerer kalendere…','Tilkoblet','Tilkoblet. Velg kalendere du vil dele.','Noen kalenderrettigheter er endret. Se gjennom valgene.',
    'Påloggingen er utløpt eller passordet ble avvist. Koble til på nytt.','Tilgang avvist. Sjekk rettighetene hos leverandøren.','Leverandøren er opptatt. Prøv igjen senere.','Rettighetene er endret. Last inn siden på nytt.',
    'Den delegerte kalenderen er utilgjengelig. Kontroller adressen og delingen.','Bruk samme konto og nøkkel. Last siden på nytt og koble til igjen.',
    'Tilkoblet på nytt. Kalenderrettighetene er uendret.','Kalendertilgangen er fjernet. Kontoen er fortsatt tilkoblet.','Koble til på nytt','Tilkobling og personvern','Oppdater passord',
    'Koble til samme konto for å beholde kalendervalget. Ventende godkjenninger utløper.','Fjern all kalendertilgang','Fjern tilgangen uten å koble fra. Ventende forespørsler avbrytes.',
    'Delte Microsoft-kalendere','Godkjenn delte kalendere','E-postadresse til delegert postboks (valgfritt)','Oppgi én postboks for å få tilgang til standardkalenderen. La feltet stå tomt for kalendere som allerede finnes i Outlook.',
    'Delegert','Godta invitasjoner i Outlook først. Microsoft må gi tilgang til delte kalendere. Velg kalendere etter pålogging.','Ta med delte kalendere i Outlook','Eier','Teams-møter er ikke tilgjengelige',
    'Oppsett og personvern','Velg en MCP-nøkkel og logg inn. Velg tilgang for hver kalender, lagre og oppdater verktøyene i MCP-klienten.',
    'Outlook viser Teams når kalenderen støtter det. Delte kalendere krever ekstra samtykke.',
    'Gi begge tillatelsene for Google Kalender. Valgt kalender avgjør om Google Meet er tilgjengelig.',
    'For Nextcloud bruker du HTTPS-adressen til installasjonen og et app-passord. Oppgi e-postadressen for møter hvis du bruker et brukernavn.',
    'For andre CalDAV-servere må du bruke en offentlig HTTPS-adresse og et app-passord for kalender. Servere på private nettverk støttes ikke.',
    'Tilgjengelighet deler bare ledig og opptatt tid. Lesetilgang inkluderer detaljer og deltakere. Endringer krever godkjenning. Tilkoblingskontrollen leser kalendernavn og rettigheter uten å åpne avtaler.',
    'Kalendere funnet','Rettigheter som bør sjekkes','Når du kobler fra, slettes lagret påloggingsinformasjon og godkjenninger for denne nøkkelen. Fjern også appen eller app-passordet hos leverandøren for å trekke tilbake tilgangen.',
    'Bekreft frakobling','Bekreft fjerning','Kontovalg','Ikke kontrollert','Kalendere nøkkelen har tilgang til','Logg inn igjen','Rettighetene hos leverandøren avgjør hvilke kalendere du kan endre.'
  ],
  de: [
    'Kontosuche','Kalenderordner suchen','Kalenderliste laden',
    'Prüfe Serveradresse, Benutzername, E-Mail und Passwort.','Verbindung konnte nicht gespeichert werden. Prüfe, ob sie schon besteht.','Prüfe die Kontoregion, den Benutzernamen und das App-Passwort.','Der CalDAV-Server lieferte unvollständige oder nicht unterstützte Kalenderdaten.',
    'Entferne den Zugriff auf den delegierten Kalender, bevor du das Postfach wechselst.',
    'Kontakte','Verbindung testen','Kalender werden geprüft…','Verbunden','Verbunden. Wähle die freizugebenden Kalender.','Einige Kalenderrechte haben sich geändert. Prüfe deine Auswahl.',
    'Anmeldung abgelaufen oder Passwort abgelehnt. Verbinde das Konto erneut.','Kalenderzugriff verweigert. Prüfe die Rechte beim Anbieter.','Der Anbieter ist ausgelastet. Versuche es später erneut.','Berechtigungen geändert. Lade die Seite neu.',
    'Delegierter Kalender nicht verfügbar. Prüfe Adresse und Freigabe.','Verwende dasselbe Konto und denselben Schlüssel. Lade die Seite neu und verbinde dich erneut.',
    'Erneut verbunden. Deine Kalenderrechte bleiben erhalten.','Kalenderzugriff entfernt. Das Konto bleibt verbunden.','Erneut verbinden','Verbindung und Datenschutz','Passwort aktualisieren',
    'Verbinde dasselbe Konto erneut, um die Auswahl zu behalten. Offene Genehmigungen verfallen.','Gesamten Kalenderzugriff entfernen','Entfernt die Rechte ohne Trennung. Offene Anfragen werden abgebrochen.',
    'Geteilte Microsoft-Kalender','Geteilte Kalender autorisieren','E-Mail des delegierten Postfachs (optional)','Gib ein Postfach für dessen Standardkalender ein. Für bereits in Outlook hinzugefügte Kalender leer lassen.',
    'Delegiert','Nimm die Einladungen zuerst in Outlook an. Microsoft muss die Freigabe erlauben. Wähle die Kalender nach der Anmeldung.','Geteilte Outlook-Kalender einbeziehen','Eigentümer','Teams-Besprechungen nicht verfügbar',
    'Einrichtung und Datenschutz','Wähle einen MCP-Schlüssel und melde dich an. Lege Rechte für jeden Kalender fest, speichere und aktualisiere die Tools im MCP-Client.',
    'Outlook zeigt Teams bei unterstützten Kalendern an. Geteilte Kalender erfordern zusätzliche Zustimmung.',
    'Erlaube bei Google Kalender beide Berechtigungen. Der ausgewählte Kalender bestimmt, ob Google Meet verfügbar ist.',
    'Nutze für Nextcloud die HTTPS-Adresse der Installation und ein App-Passwort. Gib bei einem Benutzernamen auch die E-Mail-Adresse für Termine an.',
    'Nutze für andere CalDAV-Server eine öffentliche HTTPS-Adresse und ein Kalender-App-Passwort. Server in privaten Netzen werden nicht unterstützt.',
    'Verfügbarkeit teilt nur freie und belegte Zeiten. Lesezugriff umfasst Details und Gäste. Änderungen erfordern deine Zustimmung. Der Verbindungstest liest Kalendernamen und Rechte, ohne Termine zu öffnen.',
    'Gefundene Kalender','Zu prüfende Rechte','Beim Trennen werden die gespeicherten Anmeldedaten und Genehmigungen für diesen Schlüssel gelöscht. Entferne die App oder das App-Passwort auch beim Anbieter, um den Zugriff zu widerrufen.',
    'Trennung bestätigen','Entfernen bestätigen','Kontooptionen','Ungeprüft','Für diesen Schlüssel verfügbare Kalender','Erneut anmelden','Die Rechte beim Anbieter bestimmen, welche Kalender du bearbeiten kannst.'
  ],
  fr: [
    'Recherche du compte','Recherche du dossier des calendriers','Liste des calendriers',
    'Vérifiez le serveur, l’identifiant, l’adresse e-mail et le mot de passe.','Impossible d’enregistrer cette connexion. Vérifiez si elle existe déjà.','Vérifiez la région du compte, l’identifiant et le mot de passe d’application.','Le serveur CalDAV a renvoyé des données incomplètes ou non prises en charge.',
    'Retirez l’accès au calendrier délégué actuel avant de changer de boîte.',
    'Contacts','Tester la connexion','Vérification des calendriers…','Connecté','Connecté. Choisissez les calendriers à partager.','Certains droits ont changé. Vérifiez votre sélection.',
    'Session expirée ou mot de passe refusé. Reconnectez le compte.','Accès refusé. Vérifiez les droits chez le fournisseur.','Le fournisseur est occupé. Réessayez plus tard.','Les droits ont changé. Actualisez la page.',
    'Calendrier délégué indisponible. Vérifiez l’adresse et le partage.','Utilisez le même compte et la même clé. Actualisez la page et reconnectez-vous.',
    'Compte reconnecté. Vos droits restent inchangés.','Accès aux calendriers supprimé. Le compte reste connecté.','Reconnecter','Connexion et confidentialité','Mettre à jour le mot de passe',
    'Reconnectez le même compte pour conserver votre sélection. Les approbations en attente expireront.','Supprimer tous les accès aux calendriers','Retirez les droits sans déconnecter le compte. Les demandes en attente seront annulées.',
    'Calendriers Microsoft partagés','Autoriser les calendriers partagés','E-mail de la boîte déléguée (facultatif)','Indiquez une boîte pour accéder à son calendrier par défaut. Laissez vide pour les calendriers déjà ajoutés à Outlook.',
    'Délégué','Acceptez les invitations dans Outlook au préalable. Microsoft doit autoriser le partage. Choisissez les calendriers après connexion.','Inclure les calendriers Outlook partagés','Propriétaire','Réunions Teams indisponibles',
    'Configuration et confidentialité','Choisissez une clé MCP et connectez-vous. Définissez les droits par calendrier, enregistrez et actualisez les outils du client MCP.',
    'Outlook affiche Teams si le calendrier le permet. Les calendriers partagés exigent un consentement supplémentaire.',
    'Pour Google Agenda, accordez les deux autorisations demandées. Google Meet dépend du calendrier sélectionné.',
    'Pour Nextcloud, indiquez l’adresse HTTPS de votre installation et un mot de passe d’application. Avec un identifiant, précisez l’e-mail des invitations.',
    'Pour les autres serveurs CalDAV, utilisez une adresse HTTPS publique et un mot de passe d’application pour le calendrier. Les réseaux privés ne sont pas pris en charge.',
    'La disponibilité indique seulement les créneaux libres et occupés. La lecture inclut les détails et les invités. Chaque modification exige votre accord. Le test lit les noms et droits des calendriers sans ouvrir les événements.',
    'Calendriers trouvés','Droits à vérifier','La déconnexion supprime les identifiants enregistrés et les approbations pour cette clé. Supprimez aussi l’application ou son mot de passe chez le fournisseur pour révoquer l’accès.',
    'Confirmer la déconnexion','Confirmer la suppression','Options du compte','Non vérifié','Calendriers accessibles à cette clé','Se reconnecter','Les droits chez le fournisseur déterminent quels calendriers sont modifiables.'
  ],
  es: [
    'Búsqueda de cuenta','Búsqueda de la carpeta de calendarios','Lista de calendarios',
    'Comprueba el servidor, el usuario, el correo y la contraseña.','No se pudo guardar la conexión. Comprueba si ya existe.','Comprueba la región de la cuenta, el usuario y la contraseña de aplicación.','El servidor CalDAV devolvió datos incompletos o incompatibles.',
    'Quita el acceso al calendario delegado actual antes de cambiar de buzón.',
    'Contactos','Comprobar conexión','Comprobando calendarios…','Conectado','Conectado. Elige los calendarios que quieres compartir.','Han cambiado algunos permisos. Revisa tu selección.',
    'La sesión ha caducado o se rechazó la contraseña. Vuelve a conectar la cuenta.','Acceso denegado. Comprueba los permisos en el proveedor.','Proveedor ocupado. Inténtalo más tarde.','Los permisos cambiaron. Actualiza la página.',
    'Calendario delegado no disponible. Comprueba la dirección y los permisos.','Usa la misma cuenta y clave. Actualiza la página y vuelve a conectarte.',
    'Cuenta reconectada. Se mantienen tus permisos.','Acceso a calendarios eliminado. La cuenta sigue conectada.','Volver a conectar','Conexión y privacidad','Actualizar contraseña',
    'Vuelve a conectar la misma cuenta para conservar la selección. Las aprobaciones pendientes caducarán.','Retirar todo el acceso al calendario','Quita los permisos sin desconectar la cuenta. Se cancelarán las solicitudes pendientes.',
    'Calendarios de Microsoft compartidos','Autorizar calendarios compartidos','Correo del buzón delegado (opcional)','Escribe la dirección de un buzón para acceder a su calendario predeterminado. Déjalo vacío para los calendarios ya añadidos a Outlook.',
    'Delegado','Acepta las invitaciones en Outlook primero. Microsoft debe autorizar el acceso compartido. Elige los calendarios tras iniciar sesión.','Incluir calendarios compartidos de Outlook','Propietario','Reuniones de Teams no disponibles',
    'Configuración y privacidad','Elige una clave MCP e inicia sesión. Define permisos por calendario, guarda y actualiza las herramientas del cliente MCP.',
    'Outlook muestra Teams si el calendario lo admite. Los calendarios compartidos requieren consentimiento adicional.',
    'En Google Calendar, concede ambos permisos. La disponibilidad de Google Meet depende del calendario elegido.',
    'Para Nextcloud, usa la dirección HTTPS de la instalación y una contraseña de aplicación. Si usas un nombre de usuario, añade el correo para invitaciones.',
    'Para otros servidores CalDAV, usa una URL HTTPS pública y una contraseña de aplicación para calendario. No se admiten servidores de redes privadas.',
    'La disponibilidad solo muestra horas libres y ocupadas. El permiso de lectura incluye detalles e invitados. Los cambios requieren tu aprobación. La prueba consulta nombres y permisos sin abrir eventos.',
    'Calendarios encontrados','Permisos que debes revisar','Al desconectar se borran las credenciales guardadas y las aprobaciones para esta clave. Para revocar el acceso en el proveedor, elimina también la aplicación o su contraseña.',
    'Confirmar desconexión','Confirmar eliminación','Opciones de cuenta','Sin comprobar','Calendarios accesibles con esta clave','Volver a iniciar sesión','Los permisos del proveedor determinan qué calendarios puedes editar.'
  ]
};
export function healthCopy(locale) {
  const values = rows[locale] ?? rows.en;
  return Object.fromEntries(keys.map((key, index) => [key, values[index]]));
}

export function connectionMessage(t, result) {
  const status = typeof result === 'string' ? result : result?.status;
  const message = Object.hasOwn(t, status) && typeof t[status] === 'string' ? t[status] : t.error;
  if (!['davRoot','davPrincipal','davHome'].includes(result?.stage)) return message;
  const http = Number.isInteger(result.http) && result.http >= 100 && result.http <= 599 ? result.http : null;
  const guidance = http === 401 ? t.davDenied : http === 207 ? t.davResponse : message;
  return [t[result.stage], http && 'HTTP ' + http, guidance].filter(Boolean).join(' · ');
}
