const messages = {
  en: {
    enable:'Allow change requests', disable:'Switch to read only',
    up:'Use the saved CalDAV password to check access. Choose each writable calendar separately afterward. Every change still needs approval.',
    down:'This account will only allow reading and availability checks. Existing calendar selections stay the same.',
    grants:'Remove change permission from every calendar before switching this account to read only.',
    confirm:'Confirm account access', davReadOnly:'No editable calendar was found for this account.',
  },
  nb: {
    enable:'Tillat endringsforespørsler', disable:'Bytt til kun lesetilgang',
    up:'Bruk det lagrede CalDAV-passordet for å sjekke tilgangen. Velg deretter hver kalender som kan endres. Du må fortsatt godkjenne hver endring.',
    down:'Kontoen vil bare tillate lesing og sjekk av ledig tid. Valgte kalendere beholdes.',
    grants:'Fjern tillatelsen til å be om endringer for alle kalendere før du bytter til kun lesetilgang.',
    confirm:'Bekreft kontotilgang', davReadOnly:'Vi fant ingen redigerbare kalendere for denne kontoen.',
  },
  es: {
    enable:'Permitir solicitudes de cambios', disable:'Cambiar a solo lectura',
    up:'Usa la contraseña de CalDAV guardada para comprobar el acceso. Después elige cada calendario editable por separado. Cada cambio seguirá requiriendo tu aprobación.',
    down:'Esta cuenta solo permitirá la lectura y la consulta de disponibilidad. Se conservarán los calendarios seleccionados.',
    grants:'Retira el permiso de solicitar cambios de todos los calendarios antes de pasar a solo lectura.',
    confirm:'Confirmar el acceso a la cuenta', davReadOnly:'No se encontró ningún calendario editable en esta cuenta.',
  },
  fr: {
    enable:'Autoriser les demandes de modification', disable:'Passer en lecture seule',
    up:'Utilisez le mot de passe CalDAV enregistré pour vérifier les accès. Choisissez ensuite chaque calendrier modifiable. Chaque modification reste soumise à votre approbation.',
    down:'Ce compte permettra uniquement la lecture et la consultation des disponibilités. Les calendriers sélectionnés seront conservés.',
    grants:'Retirez le droit de demander des modifications sur tous les calendriers avant de passer en lecture seule.',
    confirm:'Confirmer l’accès au compte', davReadOnly:'Aucun calendrier modifiable trouvé pour ce compte.',
  },
  de: {
    enable:'Änderungsanfragen erlauben', disable:'Auf Lesezugriff beschränken',
    up:'Prüfen Sie den Zugriff mit dem gespeicherten CalDAV-Passwort. Wählen Sie danach jeden bearbeitbaren Kalender einzeln aus. Jede Änderung erfordert weiterhin Ihre Zustimmung.',
    down:'Dieses Konto erlaubt nur noch das Lesen und das Prüfen der Verfügbarkeit. Die Kalenderauswahl bleibt erhalten.',
    grants:'Entfernen Sie zuerst bei allen Kalendern die Berechtigung für Änderungsanfragen.',
    confirm:'Kontozugriff bestätigen', davReadOnly:'Für dieses Konto wurde kein bearbeitbarer Kalender gefunden.',
  },
  zh: {
    enable: '允许请求更改',
    disable: '切换为只读',
    up: '用已保存的 CalDAV 密码检查访问权限。之后再逐个选择可以更改的日历。每项更改仍然需要你批准。',
    down: '这个账户将只允许读取和查询忙闲。已选择的日历保持不变。',
    grants: '请先移除所有日历的更改权限，再把这个账户切换为只读。',
    confirm: '确认账户访问权限',
    davReadOnly: '这个账户下没有可编辑的日历。',
  },
};
export const davAccessCopy = locale => messages[locale] ?? messages.en;
