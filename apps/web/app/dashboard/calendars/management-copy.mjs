const labels = {
  en: ['Pending changes', 'Expires', 'Search accounts or keys', 'Search calendars', 'No matches', 'Clear search', 'Refresh', 'Hide connection form'],
  nb: ['Endringer til vurdering', 'Utløper', 'Søk etter kontoer eller nøkler', 'Søk i kalendere', 'Ingen treff', 'Tøm søket', 'Oppdater', 'Skjul tilkoblingsskjema'],
  es: ['Cambios pendientes', 'Caduca', 'Buscar cuentas o claves', 'Buscar calendarios', 'Sin resultados', 'Borrar búsqueda', 'Actualizar', 'Ocultar formulario de conexión'],
  fr: ['Modifications en attente', 'Expire à', 'Rechercher un compte ou une clé', 'Rechercher un calendrier', 'Aucun résultat', 'Effacer la recherche', 'Actualiser', 'Masquer le formulaire de connexion'],
  de: ['Ausstehende Änderungen', 'Läuft ab um', 'Konten oder Schlüssel suchen', 'Kalender suchen', 'Keine Treffer', 'Suche löschen', 'Aktualisieren', 'Verbindungsformular ausblenden'],
  zh: ['待审核的更改', '到期时间', '搜索账号或密钥', '搜索日历', '没有匹配项', '清除搜索', '刷新', '隐藏连接表单'],
};

export function managementCopy(locale) {
  const [pending, expires, findAccount, findCalendar, noMatches, clear, reload, hide] = labels[locale] ?? labels.en;
  return {pending, expires, findAccount, findCalendar, noMatches, clear, reload, hide};
}
