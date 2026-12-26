/**
 * Copy for Settings > Cloud storage (CloudStorageSection.jsx, MCPE-33): connect
 * Google Drive or OneDrive so an AI app can save attachments there through
 * MCPEmails.
 *
 * A module next to the component rather than a `messages/` namespace, per
 * apps/web/CLAUDE.md. Full locales plus German and Chinese; any other dashboard language
 * shows English. `{provider}` and `{email}` are filled in by the component.
 *
 * STYLE. Straight quotes, no em dashes, no angle brackets. "Google Drive" and
 * "OneDrive" are product names and stay as they are.
 */

export const CLOUD_STORAGE_LOCALES = /** @type {const} */ (['en', 'nb', 'es', 'fr', 'de', 'zh']);

export const CLOUD_STORAGE_COPY = {
  en: {
    title: 'Cloud storage',
    sub: 'Let Claude, Cursor and other MCP apps save attachments and emails to your own Google Drive or OneDrive. Files are copied by MCPEmails and never pass through the chat.',
    connect: 'Connect',
    disconnect: 'Disconnect',
    reconnect: 'Reconnect',
    connectedAs: 'Connected as {email}',
    connected: 'Ready to save files',
    notConnected: 'Not connected',
    needsReconnect: 'Access expired. Reconnect to keep saving here.',
    loading: 'Loading...',
    loadFailed: 'Could not load your connections.',
    connectedNow: "Connecting {provider} does not save a file. To continue, return to the original chat and confirm the save.",
    resume: "Save the previously requested file to {provider} once, with the same name and folder. Skip it if already saved.",
    unavailable: "Unavailable in this deployment",
    disconnected: '{provider} is disconnected.',
    disconnectFailed: 'Could not disconnect. Try again.',
    errorCancelled: 'The connection was cancelled.',
    errorScope: 'Allow access to files on the consent screen to connect.',
    errorGeneric: 'The connection did not finish. Try again.',
    scopeNote: "Google Drive access covers files created by MCPEmails. OneDrive grants read and write access to your files.",
  },
  nb: {
    title: 'Skylagring',
    sub: 'La Claude, Cursor og andre MCP-apper lagre vedlegg og e-poster i din egen Google Drive eller OneDrive. MCPEmails kopierer filene, og de går aldri via chatten.',
    connect: 'Koble til',
    disconnect: 'Koble fra',
    reconnect: 'Koble til på nytt',
    connectedAs: 'Tilkoblet som {email}',
    connected: 'Klar til å lagre filer',
    notConnected: 'Ikke koblet til',
    needsReconnect: 'Tilgangen er utløpt. Koble til på nytt for å lagre her igjen.',
    loading: 'Laster...',
    loadFailed: 'Kunne ikke laste tilkoblingene dine.',
    connectedNow: "Tilkobling til {provider} lagrer ingen fil. Gå tilbake til den opprinnelige chatten og bekreft lagringen.",
    resume: "Lagre filen jeg ba om i {provider} én gang med samme navn og mappe. Hopp over hvis den allerede er lagret.",
    unavailable: "Ikke tilgjengelig her",
    disconnected: '{provider} er koblet fra.',
    disconnectFailed: 'Kunne ikke koble fra. Prøv igjen.',
    errorCancelled: 'Tilkoblingen ble avbrutt.',
    errorScope: 'Gi tilgang til filer på samtykkesiden for å koble til.',
    errorGeneric: 'Tilkoblingen ble ikke fullført. Prøv igjen.',
    scopeNote: "Google Drive gir tilgang til filer opprettet av MCPEmails. OneDrive gir lese- og skrivetilgang til filene dine.",
  },
  es: {
    title: 'Almacenamiento en la nube',
    sub: 'Deja que Claude, Cursor y otras apps MCP guarden adjuntos y correos en tu propio Google Drive o OneDrive. MCPEmails copia los archivos y nunca pasan por el chat.',
    connect: 'Conectar',
    disconnect: 'Desconectar',
    reconnect: 'Reconectar',
    connectedAs: 'Conectado como {email}',
    connected: 'Listo para guardar archivos',
    notConnected: 'No conectado',
    needsReconnect: 'El acceso ha caducado. Vuelve a conectar para seguir guardando aquí.',
    loading: 'Cargando...',
    loadFailed: 'No se pudieron cargar tus conexiones.',
    connectedNow: "Conectar {provider} no guarda ningún archivo. Vuelve al chat original y confirma que quieres guardarlo.",
    resume: "Guarda el archivo que pedí en {provider} una sola vez con el mismo nombre y carpeta. Si ya se guardó, omite este paso.",
    unavailable: "No disponible aquí",
    disconnected: '{provider} se ha desconectado.',
    disconnectFailed: 'No se pudo desconectar. Inténtalo de nuevo.',
    errorCancelled: 'Se canceló la conexión.',
    errorScope: 'Permite el acceso a los archivos en la pantalla de consentimiento para conectar.',
    errorGeneric: 'La conexión no se completó. Inténtalo de nuevo.',
    scopeNote: "Google Drive permite el acceso a archivos creados por MCPEmails. OneDrive permite leer y escribir tus archivos.",
  },
  fr: {
    title: 'Stockage en ligne',
    sub: "Laissez Claude, Cursor et les autres apps MCP enregistrer pièces jointes et e-mails dans votre propre Google Drive ou OneDrive. MCPEmails copie les fichiers, qui ne passent jamais par le chat.",
    connect: 'Connecter',
    disconnect: 'Déconnecter',
    reconnect: 'Reconnecter',
    connectedAs: 'Connecté en tant que {email}',
    connected: 'Prêt à enregistrer des fichiers',
    notConnected: 'Non connecté',
    needsReconnect: "L'accès a expiré. Reconnectez-vous pour continuer à enregistrer ici.",
    loading: 'Chargement...',
    loadFailed: 'Impossible de charger vos connexions.',
    connectedNow: "La connexion à {provider} ne sauvegarde aucun fichier. Revenez à la conversation initiale pour confirmer.",
    resume: "Enregistre le fichier demandé une seule fois dans {provider}, avec le même nom et le même dossier. Ignore cette demande si le fichier est déjà enregistré.",
    unavailable: "Indisponible ici",
    disconnected: '{provider} est déconnecté.',
    disconnectFailed: 'Impossible de déconnecter. Réessayez.',
    errorCancelled: 'La connexion a été annulée.',
    errorScope: "Autorisez l'accès aux fichiers sur l'écran de consentement pour connecter.",
    errorGeneric: "La connexion n'a pas abouti. Réessayez.",
    scopeNote: "Google Drive donne accès aux fichiers créés par MCPEmails. OneDrive donne accès à vos fichiers en lecture et en écriture.",
  },
  de: {
    title: 'Cloud-Speicher',
    sub: 'Lassen Sie Claude, Cursor und andere MCP-Apps Anhänge und E-Mails in Ihrem eigenen Google Drive oder OneDrive speichern. MCPEmails kopiert die Dateien, sie laufen nie durch den Chat.',
    connect: 'Verbinden',
    disconnect: 'Trennen',
    reconnect: 'Neu verbinden',
    connectedAs: 'Verbunden als {email}',
    connected: 'Bereit zum Speichern von Dateien',
    notConnected: 'Nicht verbunden',
    needsReconnect: 'Der Zugriff ist abgelaufen. Verbinden Sie neu, um hier weiter zu speichern.',
    loading: 'Wird geladen...',
    loadFailed: 'Ihre Verbindungen konnten nicht geladen werden.',
    connectedNow: "Das Verbinden mit {provider} speichert keine Datei. Kehren Sie zum ursprünglichen Chat zurück und bestätigen Sie den Speichervorgang.",
    resume: "Speichere die angeforderte Datei einmal in {provider} mit demselben Namen und Ordner. Überspringe bereits gespeicherte Dateien.",
    unavailable: "Hier nicht verfügbar",
    disconnected: '{provider} ist getrennt.',
    disconnectFailed: 'Trennen fehlgeschlagen. Bitte erneut versuchen.',
    errorCancelled: 'Die Verbindung wurde abgebrochen.',
    errorScope: 'Erlauben Sie auf der Zustimmungsseite den Zugriff auf Dateien, um zu verbinden.',
    errorGeneric: 'Die Verbindung wurde nicht abgeschlossen. Bitte erneut versuchen.',
    scopeNote: "Google Drive erlaubt Zugriff auf von MCPEmails erstellte Dateien. OneDrive erlaubt Lese- und Schreibzugriff auf Ihre Dateien.",
  },
  zh: {
    title: '云存储',
    sub: '让 Claude、Cursor 和其他 MCP 应用把附件和邮件保存到你自己的 Google Drive 或 OneDrive。文件由 MCPEmails 复制，不经过对话。',
    connect: '连接',
    disconnect: '断开连接',
    reconnect: '重新连接',
    connectedAs: '已连接：{email}',
    connected: '可以保存文件',
    notConnected: '未连接',
    needsReconnect: '访问权限已过期。重新连接后才能继续保存到这里。',
    loading: '正在加载…',
    loadFailed: '连接信息加载失败。',
    connectedNow: '连接 {provider} 不会保存文件。请回到原来的对话，确认保存。',
    resume: '把之前要保存的文件保存到 {provider}，只保存一次，名称和文件夹不变。如果已经保存，就跳过。',
    unavailable: '当前部署不支持',
    disconnected: '{provider} 已断开连接。',
    disconnectFailed: '断开连接失败，请重试。',
    errorCancelled: '连接已取消。',
    errorScope: '需要在授权页面允许访问文件，才能连接。',
    errorGeneric: '连接没有完成，请重试。',
    scopeNote: 'Google Drive 的权限只包括 MCPEmails 创建的文件。OneDrive 会授予对你的文件的读写权限。',
  },
};

export const CLOUD_PROVIDER_NAMES = { google_drive: 'Google Drive', onedrive: 'OneDrive' };

/** The copy for a dashboard locale; English for anything not listed. */
export function cloudStorageCopy(locale) {
  const base = String(locale ?? '').toLowerCase().split('-')[0];
  return CLOUD_STORAGE_COPY[base] ?? CLOUD_STORAGE_COPY.en;
}

/** `{name}` placeholders filled from `values`. */
export function fill(template, values = {}) {
  return template.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
}

/** What a return from the connect flow says, read from the settings URL. */
export function cloudReturnStatus(search) {
  let params;
  try { params = new URLSearchParams(search ?? ''); } catch { return null; }
  const connected = params.get('cloud_connected');
  if (connected && Object.hasOwn(CLOUD_PROVIDER_NAMES, connected)) return { kind: 'connected', provider: connected };
  const error = params.get('cloud_error');
  if (!error) return null;
  if (error === 'cancelled') return { kind: 'error', key: 'errorCancelled' };
  if (error === 'scope_missing') return { kind: 'error', key: 'errorScope' };
  return { kind: 'error', key: 'errorGeneric' };
}
