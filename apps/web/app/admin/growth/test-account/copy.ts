const en = {
  heading: 'Test account', refresh: 'Refresh', info: 'Test data only. No email or push delivery.',
  working: 'Working…', loaded: 'Loaded', saved: 'Saved', error: 'Couldn’t verify the account. Refresh before retrying.',
  attention: 'Attention', pending: 'Pending', failed: 'Failed', disconnected: 'Disconnected', connected: 'Connected',
  arrival: 'Trigger approval', failure: 'Simulate failed send', clear: 'Clear Attention', reset: 'Reset account',
  arrivalHint: 'Add or replace the artwork review in the first inbox.',
  failureHint: 'Add a failed send to the fourth inbox without retrying.',
  clearHint: 'Clear pending requests and failures, then reconnect all inboxes.',
  resetHint: 'Restore the original profile, inboxes, preferences, three approvals and one failure.',
  confirm: 'Confirm', cancel: 'Cancel', profile: 'Profile', name: 'Display name', workspace: 'Workspace',
  boxes: 'Mailboxes', label: 'Mailbox name', status: 'Connection', policy: 'Send review', save: 'Save',
  notifications: 'Notifications', yes: 'On', no: 'Off', preview: 'Preview', private: 'Private', rich: 'Detailed',
  dashboard: 'Dashboard', inline: 'Review card', chat: 'Chat',
};

export type Copy = typeof en;
const nb: Copy = {
  heading: 'Testkonto', refresh: 'Oppdater', info: 'Kun testdata. Ingen e-post eller pushvarsler sendes.',
  working: 'Jobber…', loaded: 'Hentet', saved: 'Lagret', error: 'Kunne ikke bekrefte kontoen. Oppdater før du prøver igjen.',
  attention: 'Krever oppfølging', pending: 'Venter', failed: 'Mislyktes', disconnected: 'Frakoblet', connected: 'Tilkoblet',
  arrival: 'Be om godkjenning', failure: 'Simuler sendefeil', clear: 'Tøm listen', reset: 'Tilbakestill konto',
  arrivalHint: 'Legg til eller erstatt forespørselen om korrektur i første innboks.',
  failureHint: 'Legg til en sendefeil i fjerde innboks uten nye forsøk.',
  clearHint: 'Fjern ventende forespørsler og feil, og koble til alle innboksene igjen.',
  resetHint: 'Gjenopprett profil, innbokser, innstillinger, tre forespørsler og én feil.',
  confirm: 'Bekreft', cancel: 'Avbryt', profile: 'Profil', name: 'Visningsnavn', workspace: 'Arbeidsområde',
  boxes: 'Postbokser', label: 'Navn på postboks', status: 'Tilkobling', policy: 'Godkjenning', save: 'Lagre',
  notifications: 'Varsler', yes: 'På', no: 'Av', preview: 'Forhåndsvisning', private: 'Privat', rich: 'Detaljert',
  dashboard: 'Kontrollpanel', inline: 'Godkjenningskort', chat: 'Chat',
};
const es: Copy = {
  heading: 'Cuenta de prueba', refresh: 'Actualizar', info: 'Solo datos de prueba. No se envían correos ni notificaciones push.',
  working: 'Procesando…', loaded: 'Cargado', saved: 'Guardado', error: 'No se pudo verificar la cuenta. Actualiza antes de reintentar.',
  attention: 'Requiere atención', pending: 'Pendientes', failed: 'Errores', disconnected: 'Sin conexión', connected: 'Con conexión',
  arrival: 'Solicitar aprobación', failure: 'Simular envío fallido', clear: 'Vaciar la lista', reset: 'Restablecer cuenta',
  arrivalHint: 'Añade o reemplaza la solicitud de revisión del diseño en el primer buzón.',
  failureHint: 'Añade un envío fallido al cuarto buzón sin reintentos.',
  clearHint: 'Elimina solicitudes pendientes y errores, y reconecta todos los buzones.',
  resetHint: 'Restaura el perfil, los buzones, las preferencias, tres solicitudes y un error.',
  confirm: 'Confirmar', cancel: 'Cancelar', profile: 'Perfil', name: 'Nombre visible', workspace: 'Espacio de trabajo',
  boxes: 'Buzones', label: 'Nombre del buzón', status: 'Conexión', policy: 'Revisión de envío', save: 'Guardar',
  notifications: 'Notificaciones', yes: 'Sí', no: 'No', preview: 'Vista previa', private: 'Privada', rich: 'Detallada',
  dashboard: 'Panel', inline: 'Tarjeta de revisión', chat: 'Chat',
};
const fr: Copy = {
  heading: 'Compte de test', refresh: 'Actualiser', info: 'Données de test uniquement. Aucun envoi de courriel ni de notification push.',
  working: 'En cours…', loaded: 'Chargé', saved: 'Enregistré', error: 'Vérification impossible. Actualisez avant de réessayer.',
  attention: 'À traiter', pending: 'En attente', failed: 'Échecs', disconnected: 'Hors ligne', connected: 'En ligne',
  arrival: 'Demander une approbation', failure: 'Simuler un échec d’envoi', clear: 'Vider la liste', reset: 'Réinitialiser le compte',
  arrivalHint: 'Ajoutez ou remplacez la demande de validation du visuel dans la première boîte.',
  failureHint: 'Ajoutez un échec d’envoi à la quatrième boîte sans nouvelle tentative.',
  clearHint: 'Supprimez les demandes en attente et les erreurs, puis reconnectez toutes les boîtes.',
  resetHint: 'Restaurez le profil, les boîtes, les préférences, trois demandes et une erreur.',
  confirm: 'Confirmer', cancel: 'Annuler', profile: 'Profil', name: 'Nom affiché', workspace: 'Espace de travail',
  boxes: 'Boîtes mail', label: 'Nom de la boîte', status: 'Connexion', policy: 'Validation', save: 'Enregistrer',
  notifications: 'Notifications', yes: 'Oui', no: 'Non', preview: 'Aperçu', private: 'Privé', rich: 'Détaillé',
  dashboard: 'Tableau de bord', inline: 'Carte de validation', chat: 'Chat',
};
export function panelCopy(locale: string) {
  return locale === 'nb' ? nb : locale === 'es' ? es : locale === 'fr' ? fr : en;
}
