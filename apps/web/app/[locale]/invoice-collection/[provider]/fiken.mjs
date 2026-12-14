const fiken = {
  meta: {
    title: 'Send fakturaer fra e-post til Fiken automatisk',
    description: 'Finn leverandørfakturaer i Gmail, Outlook og IMAP. Se hvordan du sender PDF-vedlegg til Innboks i Fiken og velger hvilke bilag du vil sjekke først.',
  },
  eyebrow: 'Bilagsinnsamling for Fiken',
  title: 'Fra innboksen',
  accent: 'til Fiken.',
  lead: 'MCPEmails finner fakturaer i Gmail, Outlook og andre IMAP-kontoer og sender PDF-vedleggene til Innboks i Fiken. E-posttråden blir igjen hos deg.',
  cta: 'Finn bilag gratis',
  note: 'Du kan se resultatet gratis. Du trenger et betalt abonnement for å sende bilag.',
  stepsTitle: 'Slik sender du bilag til Fiken',
  steps: [
    ['Kopier adressen fra Fiken', 'Velg riktig foretak i Fiken og åpne Innboks. Kopier hele e-postadressen som slutter på @bilag.fiken.no. Hvert foretak har sin egen adresse.'],
    ['Finn fakturaene i e-posten', 'Koble til Gmail, Outlook eller en IMAP-konto i MCPEmails. Velg postkassene der dere får fakturaer, skriv inn foretaksnavnet slik det står på fakturaene, og start søket.'],
    ['Send det første bilaget', 'Lim inn Fiken-adressen som mottaker i MCPEmails. Velg én faktura og send den manuelt. Når du har sjekket at den kom frem, kan du bekrefte adressen og slå på automatisk sending for nye fakturaer.'],
  ],
  checkTitle: 'Sjekk det første bilaget i Fiken',
  check: 'Åpne Innboks i Fiken og sjekk leverandør, fakturanummer og beløp mot originalen. Får du også EHF fra leverandøren? Sjekk om fakturaen allerede ligger i Fiken før du registrerer kjøpet.',
  faqTitle: 'Vanlige spørsmål om bilag i Fiken',
  faq: [
    ['Blir fakturaene bokført automatisk?', 'MCPEmails sender vedlegget til Fiken på e-post. Du eller regnskapsføreren håndterer bokføring og betaling i Fiken.'],
    ['Hvilke bilag må jeg sjekke selv?', 'Skannede fakturaer, bilder av kvitteringer og mulige duplikater venter på godkjenning. Det samme gjelder hvis MCPEmails er usikker på avsenderen eller hvilket foretak fakturaen gjelder.'],
    ['Kan jeg sende eldre fakturaer til Fiken?', 'Ja. Velg en periode, søk i innboksen og send bilagene du mangler. Du bestemmer hvilke eldre fakturaer som skal sendes, selv om automatisk sending er på.'],
  ],
  sourceLabel: 'Fikens veiledning om opplasting av bilag',
  sourceUrl: 'https://hjelp.fiken.no/dokumentasjon-i-et-regnskap',
  backLabel: 'Tilbake til bilagsinnsamling',
  linkTitle: 'Send fakturaer fra e-post til Fiken',
  linkText: 'Finn foretakets bilagsadresse og prøv med én faktura før du slår på automatisk sending.',
};

export default fiken;
