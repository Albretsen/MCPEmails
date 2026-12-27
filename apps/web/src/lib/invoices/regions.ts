// ISO regions are recommendations for finding the right guide. They do not
// geofence delivery, grant permission to send, or establish mailbox ownership.
// Only list dedicated intake domains documented by the vendor. Never derive
// addresses from company names, and never accept arbitrary subdomains.
type Provider = {
  id: string;
  name: string;
  countries: string[];
  domains: string[];
  guide: string;
  hints: Record<string, string>;
};

const providers: Provider[] = [
  {
    id: 'quickbooks', name: 'QuickBooks Online', countries: ['US', 'CA'], domains: ['assist.intuit.com'],
    guide: 'https://quickbooks.intuit.com/learn-support/en-us/help-article/accounts-payable/email-receipts-bills-quickbooks-online/L7r2LAQ7C_US_en_US',
    hints: {
      en: 'Set up a forwarding address under Receipts. Check that your sending mailbox has permission to submit bills.',
      nb: 'Opprett en videresendingsadresse under Receipts. Sjekk at avsenderen har lov til å sende inn bilag.',
      fr: 'Créez une adresse de transfert dans Reçus et vérifiez que la boîte d’envoi est autorisée à transmettre des factures.',
      es: 'Crea una dirección de reenvío en Recibos y comprueba que la cuenta de origen tenga permiso para enviar facturas.',
      de: 'Richte unter Receipts eine Weiterleitungsadresse ein und prüfe, ob das Absenderkonto Belege einreichen darf.',
      zh: '在 Receipts 中设置转发地址，并确认用来转发的邮箱有权提交发票。',
    },
  },
  {
    id: 'xero', name: 'Xero', countries: ['GB', 'AU', 'NZ', 'IE', 'US', 'CA', 'ZA', 'SG'], domains: ['xerofiles.com'],
    // Domain reference https://developer.xero.com/documentation/api/files/folders
    guide: 'https://central.xero.com/0/article/Email-PDF-bills-into-your-Xero-organisation',
    hints: {
      en: 'Copy the forwarding address under Purchases → Bills → New bill. Xero creates a draft bill for each attachment.',
      nb: 'Kopier e-postadressen fra Bills to pay. Xero lager et fakturautkast for hvert vedlegg.',
      fr: 'Copiez l’adresse e-mail dans Bills to pay. Xero crée un brouillon de facture pour chaque pièce jointe.',
      es: 'Copia la dirección de correo de Bills to pay. Xero crea un borrador de factura por cada archivo adjunto.',
      de: 'Kopiere die Adresse aus Bills to pay. Xero legt pro Anhang einen Rechnungsentwurf an.',
      zh: '在 Purchases → Bills → New bill 中复制转发地址。Xero 会为每个附件生成一张账单草稿。',
    },
  },
  {
    id: 'fiken', name: 'Fiken', countries: ['NO'], domains: ['bilag.fiken.no'],
    // Domain reference https://blogg.fiken.no/regnskapsprogram-for-lag-og-foreninger/
    guide: 'https://hjelp.fiken.no/dokumentasjon-i-et-regnskap',
    hints: {
      en: 'Open Innboks and copy the email address for the business that should receive these documents.',
      nb: 'Åpne Innboks i Fiken og kopier e-postadressen til foretaket som skal motta bilagene.',
      fr: 'Dans Innboks, copiez l’adresse e-mail de l’entreprise qui doit recevoir les justificatifs.',
      es: 'En Innboks, copia la dirección de correo de la empresa que debe recibir los documentos.',
      de: 'Öffne Innboks und kopiere die E-Mail-Adresse des Unternehmens, das die Belege erhalten soll.',
      zh: '打开 Innboks，复制接收单据的那家公司的邮箱地址。',
    },
  },
  {
    id: 'tripletex', name: 'Tripletex', countries: ['NO'], domains: ['ebilag.com'],
    guide: 'https://hjelp.tripletex.no/hc/no/articles/17758675898129-Slik-legger-du-inn-e-postadresse-for-bilagsmottaket',
    hints: {
      en: 'Go to Bilag → Bilagsmottak and copy the e-bilag address at the top. Tripletex accepts PDF, JPG and PNG.',
      nb: 'Gå til Bilag → Bilagsmottak og kopier e-bilagsadressen øverst. Tripletex tar imot PDF, JPG og PNG.',
      fr: 'Dans Bilag → Bilagsmottak, copiez l’adresse e-bilag en haut de la page. Tripletex accepte les fichiers PDF, JPG et PNG.',
      es: 'En Bilag → Bilagsmottak, copia la dirección de e-bilag de la parte superior. Tripletex acepta PDF, JPG y PNG.',
      de: 'Kopiere unter Bilag → Bilagsmottak oben die E-Bilag-Adresse. Tripletex akzeptiert PDF, JPG und PNG.',
      zh: '打开 Bilag → Bilagsmottak，复制页面顶部的 e-bilag 地址。Tripletex 接受 PDF、JPG 和 PNG 文件。',
    },
  },
  {
    id: 'pennylane', name: 'Pennylane', countries: ['FR'], domains: ['suppliers.pennylane.com'],
    guide: 'https://help.pennylane.com/fr/articles/185021-importer-des-factures-par-transfert-d-e-mail',
    hints: {
      en: 'Choose the forwarding address for supplier invoices. Pennylane has a separate address for sales.',
      nb: 'Velg adressen for leverandørfakturaer. Pennylane har en egen adresse for salg.',
      fr: 'Copiez l’adresse de transfert des factures fournisseurs. Pennylane utilise une autre adresse pour les factures clients.',
      es: 'Copia la dirección de reenvío para facturas de proveedores. Pennylane usa otra para las ventas.',
      de: 'Wähle die Weiterleitungsadresse für Lieferantenrechnungen. Pennylane verwendet für Verkäufe eine eigene Adresse.',
      zh: '选择供应商发票的转发地址。Pennylane 的销售发票使用另一个地址。',
    },
  },
  {
    id: 'holded', name: 'Holded', countries: ['ES'], domains: ['holdedbox.com'],
    guide: 'https://help.holded.com/es/articles/6908905-escaner-utilizar-la-bandeja-de-entrada',
    hints: {
      en: 'Copy your Inbox address from the Holded scanner. Each attachment is processed separately.',
      nb: 'Kopier innboksadressen fra skanneren i Holded. Hvert vedlegg behandles separat.',
      fr: 'Copiez l’adresse Inbox du scanner Holded. Chaque pièce jointe est traitée séparément.',
      es: 'Copia la dirección de tu bandeja de entrada en el Escáner de Holded. Cada adjunto se procesa por separado.',
      de: 'Kopiere die Inbox-Adresse im Holded-Scanner. Jeder Anhang wird einzeln verarbeitet.',
      zh: '在 Holded 的扫描功能中复制 Inbox 地址。每个附件会单独处理。',
    },
  },
  {
    id: 'lexware', name: 'Lexware Office', countries: ['DE'], domains: ['inbox.lexware.email'],
    guide: 'https://help.lexware.de/de-form/articles/617947-belege-per-e-mail-an-lexware-office-senden-anleitung-fur-belegsender',
    hints: {
      en: 'Activate Belegempfang and authorize the sending mailbox before using the document address.',
      nb: 'Aktiver Belegempfang og godkjenn avsenderadressen før du bruker bilagsadressen.',
      fr: 'Activez Belegempfang et autorisez l’adresse d’envoi avant de transmettre des justificatifs.',
      es: 'Activa Belegempfang y autoriza la dirección de origen antes de enviar documentos.',
      de: 'Aktiviere den Belegempfang und bestätige die Absenderadresse, bevor du Belege weiterleitest.',
      zh: '先开启 Belegempfang，并授权用来转发的邮箱，再使用单据地址。',
    },
  },
  {
    id: 'fortnox', name: 'Fortnox', countries: ['SE'], domains: ['arkivplats.se'],
    guide: 'https://support.fortnox.se/produkthjalp/bokforing/ta-emot-e-postfaktura-direkt-i-fortnox',
    hints: {
      en: 'Use the supplier invoice email address starting with inbox.lev. in Fortnox.',
      nb: 'Bruk adressen for leverandørfakturaer i Fortnox. Den begynner med inbox.lev.',
      fr: 'Utilisez l’adresse des factures fournisseurs qui commence par inbox.lev. dans Fortnox.',
      es: 'Usa la dirección de facturas de proveedores de Fortnox que empieza por inbox.lev.',
      de: 'Nutze in Fortnox die Adresse für Lieferantenrechnungen, die mit inbox.lev. beginnt.',
      zh: '使用 Fortnox 中以 inbox.lev. 开头的供应商发票地址。',
    },
  },
  {
    id: 'dext', name: 'Dext', countries: ['GB', 'US', 'CA', 'FR', 'AU', 'NZ', 'ZA', 'IE'], domains: ['dext.cc'],
    guide: 'https://help.dext.com/en/articles/416754-how-to-submit-documents-to-dext-via-email',
    hints: {
      en: 'Copy the Extract by Email address for Costs. Use the single-document address for individual invoices.',
      nb: 'Kopier adressen for Costs under Extract by Email. Bruk adressen for enkeltdokumenter.',
      fr: 'Dans Extract by Email, copiez l’adresse des achats pour les fichiers contenant une seule facture.',
      es: 'En Extract by Email, copia la dirección de gastos para archivos con una sola factura.',
      de: 'Kopiere unter Extract by Email die Adresse für Kosten mit einem Beleg pro Datei.',
      zh: '在 Extract by Email 中复制 Costs 的地址。一个文件只有一张发票时，使用单张单据的地址。',
    },
  },
];

export const recognizedDomains: string[] = providers.flatMap(p => p.domains);

const countries = [...new Set(providers.flatMap(p => p.countries))];
const defaults: Record<string, string> = { en: 'US', nb: 'NO', fr: 'FR', es: 'ES', de: 'DE', sv: 'SE' };

export function invoiceCountry(locale: string): string {
  const [lang, country] = locale.split('-');
  return countries.includes(country) ? country : defaults[lang] ?? 'US';
}

export function invoiceCountries(locale: string) {
  const names = new Intl.DisplayNames([locale], { type: 'region' });
  return countries.map(code => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));
}

export function invoiceProviders(locale: string, country = invoiceCountry(locale)) {
  const lang = locale.split('-')[0];
  return providers.map(({ hints, ...provider }) => ({ ...provider, hint: hints[lang] ?? hints.en }))
    .sort((a, b) => Number(b.countries.includes(country)) - Number(a.countries.includes(country)));
}
