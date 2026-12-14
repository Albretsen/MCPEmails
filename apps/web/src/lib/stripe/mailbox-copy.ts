const messages = {
  en: {
    title: 'Add a paid mailbox?', cancel: 'Cancel', today: 'Due today', renews: 'Renews',
    year: 'per year', month: 'per month', pay: 'Connect and pay', continue: 'Continue and pay on connection',
    detail: 'Business includes 10 mailboxes across your workspaces. Connecting the same address in another workspace counts again.',
    notice: 'When a new inbox connects, we charge your saved payment method immediately for the rest of this billing period. Removing it does not refund the charge. Reconnecting an existing inbox is free.',
    unavailable: 'We could not verify the price. No inbox was added. Please try again.',
    owner: 'Only the subscription owner can approve an extra paid mailbox.',
  },
  nb: {
    title: 'Legge til en betalt postkasse?', cancel: 'Avbryt', today: 'Å betale i dag', renews: 'Fornyes',
    year: 'per år', month: 'per måned', pay: 'Koble til og betal', continue: 'Fortsett og betal ved tilkobling',
    detail: 'Business inkluderer 10 postkasser på tvers av arbeidsområdene dine. Samme adresse i to arbeidsområder teller som to postkasser.',
    notice: 'Når du kobler til en ny postkasse, belaster vi den lagrede betalingsmåten med én gang for resten av perioden. Du får ikke beløpet tilbake hvis du fjerner postkassen. Det er gratis å koble til en eksisterende postkasse på nytt.',
    unavailable: 'Vi kunne ikke bekrefte prisen. Ingen postkasse ble lagt til. Prøv igjen.',
    owner: 'Bare den som eier abonnementet, kan godkjenne en ekstra betalt postkasse.',
  },
  es: {
    title: '¿Añadir un buzón de pago?', cancel: 'Cancelar', today: 'Total de hoy', renews: 'Renovación',
    year: 'al año', month: 'al mes', pay: 'Conectar y pagar', continue: 'Continuar y pagar al conectar',
    detail: 'Business incluye 10 buzones entre todos tus espacios de trabajo. La misma dirección en dos espacios cuenta como dos buzones.',
    notice: 'Al conectar un buzón nuevo, cobraremos de inmediato el resto del periodo en tu método de pago guardado. Eliminarlo no genera un reembolso. Volver a conectar un buzón existente es gratis.',
    unavailable: 'No pudimos verificar el precio. No se añadió ningún buzón. Inténtalo de nuevo.',
    owner: 'Solo el titular de la suscripción puede aprobar un buzón de pago adicional.',
  },
  fr: {
    title: 'Ajouter une boîte payante ?', cancel: 'Annuler', today: 'À payer aujourd’hui', renews: 'Renouvellement le',
    year: 'par an', month: 'par mois', pay: 'Connecter et payer', continue: 'Continuer et payer à la connexion',
    detail: 'Business inclut 10 boîtes pour tous vos espaces de travail. La même adresse dans deux espaces compte pour deux boîtes.',
    notice: 'Dès la connexion d’une nouvelle boîte, nous débitons votre moyen de paiement enregistré pour le reste de la période. La suppression ne donne pas lieu à un remboursement. Reconnecter une boîte existante est gratuit.',
    unavailable: 'Impossible de vérifier le prix. Aucune boîte ajoutée. Veuillez réessayer.',
    owner: 'Seul le titulaire de l’abonnement peut approuver une boîte payante supplémentaire.',
  },
  de: {
    title: 'Kostenpflichtiges Postfach hinzufügen?', cancel: 'Abbrechen', today: 'Heute fällig', renews: 'Verlängerung am',
    year: 'pro Jahr', month: 'pro Monat', pay: 'Verbinden und bezahlen', continue: 'Weiter und beim Verbinden bezahlen',
    detail: 'Business enthält 10 Postfächer für alle Arbeitsbereiche zusammen. Dieselbe Adresse in zwei Arbeitsbereichen zählt doppelt.',
    notice: 'Beim Verbinden eines neuen Postfachs belasten wir sofort das gespeicherte Zahlungsmittel für den restlichen Abrechnungszeitraum. Beim Entfernen erfolgt keine Erstattung. Ein bestehendes Postfach erneut zu verbinden ist kostenlos.',
    unavailable: 'Preisprüfung fehlgeschlagen. Kein Postfach hinzugefügt. Bitte erneut versuchen.',
    owner: 'Nur der Abonnementinhaber kann ein zusätzliches kostenpflichtiges Postfach genehmigen.',
  },
};

export function mailboxCopy(language?: string | null) {
  const code = language?.toLowerCase().split(/[-,;]/)[0];
  const locale = code === 'nb' || code === 'no' ? 'nb' : code === 'es' || code === 'fr' || code === 'de' ? code : 'en';
  return { locale, ...messages[locale] };
}
