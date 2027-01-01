const labels = {
  en: ['Name (optional)', 'Choose an MCP key to continue.', 'All my keys', 'Each current key gets its own connection. Future keys are excluded.', 'Sign in', 'Share my primary calendar with the selected keys. Other calendars stay private.', 'Share the calendar only if this account has just one calendar.', 'Existing connections keep their permissions.'],
  nb: ['Navn (valgfritt)', 'Velg en MCP-nøkkel for å fortsette.', 'Alle nøklene mine', 'Hver av dagens nøkler får en egen tilkobling. Nye nøkler får ikke tilgang.', 'Logg inn', 'Del hovedkalenderen min med valgte nøkler. Andre kalendere forblir private.', 'Del kalenderen bare hvis kontoen har én kalender.', 'Eksisterende tilkoblinger beholder tilgangene sine.'],
  es: ['Nombre (opcional)', 'Elige una clave MCP para continuar.', 'Todas mis claves', 'Cada clave actual tendrá su propia conexión. Se excluyen las futuras.', 'Iniciar sesión', 'Compartir mi calendario principal con las claves elegidas. Los demás seguirán privados.', 'Compartir solo si la cuenta tiene un único calendario.', 'Se conservan los permisos de las conexiones existentes.'],
  fr: ['Nom (facultatif)', 'Choisissez une clé MCP pour continuer.', 'Toutes mes clés', 'Chaque clé actuelle aura sa propre connexion. Les futures clés sont exclues.', 'Se connecter', 'Partager mon agenda principal avec les clés choisies. Les autres restent privés.', 'Partager uniquement si le compte contient un seul agenda.', 'Les connexions existantes conservent leurs droits.'],
  de: ['Name (optional)', 'Wähle einen MCP-Schlüssel aus.', 'Alle meine Schlüssel', 'Jeder aktuelle Schlüssel erhält eine eigene Verbindung. Neue Schlüssel sind ausgeschlossen.', 'Anmelden', 'Hauptkalender mit den ausgewählten Schlüsseln teilen. Andere Kalender bleiben privat.', 'Nur teilen, wenn das Konto genau einen Kalender hat.', 'Bestehende Verbindungen behalten ihre Rechte.'],
  zh: ['名称（可选）', '请选择一个 MCP 密钥以继续。', '我的全部密钥', '每个现有密钥都有独立连接，未来的密钥不包括在内。', '登录', '与所选密钥共享主日历。其他日历保持私密。', '仅当账户只有一个日历时共享。', '现有连接保留原有权限。'],
};
export function setupCopy(locale) {
  const [name,needKey,all,scope,signIn,primary,sole,existing]=labels[locale] ?? labels.en;
  return {name,needKey,all,scope,signIn,primary,sole,existing};
}
