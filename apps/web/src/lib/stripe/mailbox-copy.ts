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
  zh: {
    title: '添加付费邮箱？', cancel: '取消', today: '今日应付', renews: '下次续费日',
    year: '每年', month: '每月', pay: '连接并付款', continue: '继续，连接时付款',
    detail: 'Business 包含 10 个邮箱，所有工作区合并计算。同一个地址在另一个工作区连接，会再算一个。',
    notice: '新邮箱连接后，我们会立即从你保存的付款方式扣取本计费周期剩余时间的费用。之后移除邮箱不会退款。重新连接已有的邮箱不收费。',
    unavailable: '无法确认价格，没有添加邮箱。请重试。',
    owner: '只有订阅所有者可以批准增加付费邮箱。',
  },
};

export function mailboxCopy(language?: string | null) {
  const code = language?.toLowerCase().split(/[-,;]/)[0];
  const locale = code === 'nb' || code === 'no' ? 'nb' : code === 'es' || code === 'fr' || code === 'de' || code === 'zh' ? code : 'en';
  return { locale, ...messages[locale] };
}
