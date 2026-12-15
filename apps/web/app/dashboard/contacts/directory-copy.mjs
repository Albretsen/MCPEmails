const labels = {
  tools: ['Tools','Verktøy','Herramientas','Outils','Werkzeuge'],
  contacts: ['Contacts','Kontakter','Contactos','Contacts','Kontakte'],
  calendar: ['Calendars','Kalendere','Calendarios','Calendriers','Kalender'],
  all: ['All address books','Alle adressebøker','Todas las libretas','Tous les carnets','Alle Adressbücher'],
  access: ['All permissions','Alle tilganger','Todos los permisos','Tous les accès','Alle Berechtigungen'],
  read: ['Read only','Skrivebeskyttet','Solo lectura','Lecture seule','Schreibgeschützt'],
  edit: ['Editable','Kan redigeres','Editable','Modifiable','Bearbeitbar'],
  search: ['Search by name or email','Søk etter navn eller e-post','Buscar por nombre o correo','Rechercher un nom ou un e-mail','Name oder E-Mail suchen'],
  remote: ['Search provider directories','Søk i leverandørenes kataloger','Buscar en directorios de proveedores','Rechercher dans les annuaires des fournisseurs','In Anbieterverzeichnissen suchen'],
  select: ['Select all matches','Velg alle treff','Seleccionar todos los resultados','Sélectionner tous les résultats','Alle Treffer auswählen'],
  selected: ['selected','valgt','seleccionados','sélectionnés','ausgewählt'],
  clear: ['Clear','Nullstill','Borrar','Effacer','Zurücksetzen'],
  export: ['Export vCard','Eksporter vCard','Exportar vCard','Exporter en vCard','vCard exportieren'],
  delete: ['Delete','Slett','Eliminar','Supprimer','Löschen'],
  name: ['Name','Navn','Nombre','Nom','Name'],
  book: ['Address book','Adressebok','Libreta de direcciones','Carnet d’adresses','Adressbuch'],
  save: ['Save changes','Lagre endringer','Guardar cambios','Enregistrer','Änderungen speichern'],
  cancel: ['Cancel','Avbryt','Cancelar','Annuler','Abbrechen'],
  none: ['No matching contacts','Ingen treff','No hay coincidencias','Aucun contact trouvé','Keine Treffer'],
  empty: ['Connect an address book to see your contacts.','Koble til en adressebok for å se kontaktene dine.','Conecta una libreta para ver tus contactos.','Connectez un carnet pour voir vos contacts.','Verbinde ein Adressbuch, um Kontakte zu sehen.'],
  refresh: ['Refresh','Oppdater','Actualizar','Actualiser','Aktualisieren'],
  loading: ['Loading contacts…','Henter kontakter…','Cargando contactos…','Chargement des contacts…','Kontakte werden geladen…'],
  partial: ['Some contacts could not be loaded','Enkelte kontakter kunne ikke hentes','No se pudieron cargar algunos contactos','Certains contacts n’ont pas pu être chargés','Einige Kontakte konnten nicht geladen werden'],
  failed: ['Changes not confirmed. Check the contact and permissions in the provider app before retrying.','Endringer ikke bekreftet. Sjekk kontakt og tilgang hos leverandøren før du prøver igjen.','Cambios sin confirmar. Comprueba el contacto y los permisos en el proveedor antes de reintentar.','Modifications non confirmées. Vérifiez le contact et les droits chez le fournisseur avant de réessayer.','Änderungen unbestätigt. Prüfe Kontakt und Rechte beim Anbieter vor dem nächsten Versuch.'],
  done: ['Changes saved','Endringer lagret','Cambios guardados','Modifications enregistrées','Änderungen gespeichert'],
  more: ['Show more','Vis flere','Mostrar más','Afficher plus','Mehr anzeigen'],
  disconnect: ['Disconnect this address book?','Koble fra denne adresseboken?','¿Desconectar esta libreta?','Déconnecter ce carnet ?','Dieses Adressbuch trennen?'],
};
export function directoryCopy(locale) {
  const i = Math.max(0,['en','nb','es','fr','de'].indexOf(locale));
  return Object.fromEntries(Object.entries(labels).map(([key,values]) => [key,values[i]]));
}
