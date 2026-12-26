const labels = {
  en: ['Pending changes', 'Expires', 'Search accounts or keys', 'Search calendars', 'No matches', 'Clear search', 'Refresh', 'Hide connection form'],
  nb: ['Endringer til vurdering', 'Utløper', 'Søk etter kontoer eller nøkler', 'Søk i kalendere', 'Ingen treff', 'Tøm søket', 'Oppdater', 'Skjul tilkoblingsskjema'],
  es: ['Cambios pendientes', 'Caduca', 'Buscar cuentas o claves', 'Buscar calendarios', 'Sin resultados', 'Borrar búsqueda', 'Actualizar', 'Ocultar formulario de conexión'],
  fr: ['Modifications en attente', 'Expire à', 'Rechercher un compte ou une clé', 'Rechercher un calendrier', 'Aucun résultat', 'Effacer la recherche', 'Actualiser', 'Masquer le formulaire de connexion'],
  de: ['Ausstehende Änderungen', 'Läuft ab um', 'Konten oder Schlüssel suchen', 'Kalender suchen', 'Keine Treffer', 'Suche löschen', 'Aktualisieren', 'Verbindungsformular ausblenden'],
  zh: ['待审核的更改', '过期时间', '搜索账户或密钥', '搜索日历', '没有匹配项', '清除搜索', '刷新', '隐藏连接表单'],
};

export function managementCopy(locale) {
  const [pending, expires, findAccount, findCalendar, noMatches, clear, reload, hide] = labels[locale] ?? labels.en;
  const [intro, loading, batch, off, availability, read, write, save, discard, settings, explanation,
    retry, noAccess, pick, connectAccount, accessLabel, sharingNote, success, saveError] = access[locale] ?? access.en;
  return {pending, expires, findAccount, findCalendar, noMatches, clear, reload, hide, intro, loading,
    batch, off, availability, read, write, save, discard, settings, explanation, retry, noAccess, pick,
    connectAccount, accessLabel, sharingNote, success, saveError};
}

const access = {
  en: [
    'Choose what your AI assistant can see and do on each calendar. Changes to events always need your approval.',
    'Loading calendars…','Add account','Private','See when I’m busy','See event details','See details and request changes',
    'Save changes','Discard','Account settings','What can my assistant see?','Try again','No calendars are shared with this key yet.',
    'Choose a provider','Connect account','Calendar access','Your assistant can only use calendars you share below.',
    'Access saved','Calendar access has changed. Reload the page before saving again.',
  ],
  nb: [
    'Velg hva KI-assistenten kan se og gjøre i hver kalender. Du må alltid godkjenne endringer i avtaler.',
    'Henter kalendere…','Legg til konto','Privat','Se når jeg er opptatt','Se avtaledetaljer','Se detaljer og foreslå endringer',
    'Lagre endringer','Forkast','Kontoinnstillinger','Hva kan assistenten se?','Prøv igjen','Ingen kalendere er delt med denne nøkkelen ennå.',
    'Velg leverandør','Koble til konto','Kalendertilgang','Assistenten kan bare bruke kalendere du deler nedenfor.',
    'Tilgang lagret','Kalendertilgangen er endret. Last siden på nytt før du lagrer igjen.',
  ],
  es: [
    'Elige qué puede ver y hacer tu asistente de IA en cada calendario. Los cambios en los eventos siempre requieren tu aprobación.',
    'Cargando calendarios…','Añadir cuenta','Privado','Ver cuándo estoy ocupado','Ver detalles de eventos','Ver detalles y solicitar cambios',
    'Guardar cambios','Descartar','Ajustes de la cuenta','¿Qué puede ver mi asistente?','Reintentar','Aún no compartes calendarios con esta clave.',
    'Elige un proveedor','Conectar cuenta','Acceso al calendario','Tu asistente solo puede usar los calendarios que compartas aquí.',
    'Acceso guardado','El acceso ha cambiado. Recarga la página antes de volver a guardar.',
  ],
  fr: [
    'Choisissez ce que votre assistant IA peut voir et faire dans chaque agenda. Toute modification d’un événement nécessite votre accord.',
    'Chargement des agendas…','Ajouter un compte','Privé','Voir mes disponibilités','Voir les détails des événements','Voir les détails et proposer des modifications',
    'Enregistrer','Annuler','Paramètres du compte','Que peut voir mon assistant ?','Réessayer','Aucun agenda partagé avec cette clé pour le moment.',
    'Choisir un fournisseur','Connecter un compte','Accès aux agendas','Votre assistant peut uniquement utiliser les agendas que vous partagez ci-dessous.',
    'Accès enregistré','Les droits ont changé. Actualisez la page avant de réessayer.',
  ],
  de: [
    'Legen Sie für jeden Kalender fest, was Ihr KI-Assistent sehen und tun darf. Änderungen an Terminen erfordern immer Ihre Zustimmung.',
    'Kalender werden geladen…','Konto hinzufügen','Privat','Belegte Zeiten sehen','Termindetails sehen','Details sehen und Änderungen anfragen',
    'Änderungen speichern','Verwerfen','Kontoeinstellungen','Was kann mein Assistent sehen?','Erneut versuchen','Für diesen Schlüssel sind noch keine Kalender freigegeben.',
    'Anbieter auswählen','Konto verbinden','Kalenderzugriff','Ihr Assistent kann nur die unten freigegebenen Kalender nutzen.',
    'Zugriff gespeichert','Die Zugriffsrechte haben sich geändert. Laden Sie die Seite vor dem Speichern neu.',
  ],
  zh: [
    '为每个日历选择 AI 助手可以看到什么、做什么。更改日程始终需要你批准。',
    '正在加载日历…','添加账户','私密','查看忙碌时间','查看日程详情','查看详情并请求更改',
    '保存更改','放弃','账户设置','助手可以看到什么？','重试','还没有日历共享给这个密钥。',
    '选择服务商','连接账户','日历访问权限','助手只能使用你在下面共享的日历。',
    '权限已保存','日历权限有变化，请刷新页面后再保存。',
  ],
};
