const fattureInCloud = {
  meta: {
    title: 'Importare le fatture PDF dalle email in Fatture in Cloud',
    description: 'Trova le fatture di acquisto in Gmail, Outlook e IMAP, scaricale in un archivio ZIP e carica i singoli PDF in Fatture in Cloud.',
  },
  eyebrow: 'Fatture di acquisto · Fatture in Cloud',
  title: 'Dalle email',
  accent: 'a Fatture in Cloud.',
  lead: 'MCPEmails raccoglie le fatture PDF ricevute via email in un unico archivio ZIP. Estrai i file e carica in Fatture in Cloud solo le spese che devi ancora registrare.',
  cta: 'Trova le fatture gratis',
  note: 'La ricerca è gratuita. Per scaricare lo ZIP serve un piano a pagamento di MCPEmails.',
  document: 'Fattura',
  status: 'Da caricare in',
  source: 'Da',
  stepsTitle: 'Come importare le fatture PDF in Fatture in Cloud',
  steps: [
    ['Cerca nelle caselle email', 'Collega Gmail, Outlook o una casella IMAP a MCPEmails. Seleziona le caselle e il periodo da controllare, inserisci la ragione sociale e avvia la ricerca.'],
    ['Scarica ed estrai lo ZIP', 'Seleziona fino a 25 documenti per volta e scarica lo ZIP. Estrai i PDF sul computer. Nel file CSV trovi il riepilogo per confrontare le fatture con le spese già registrate.'],
    ['Carica un PDF alla volta', 'In Fatture in Cloud apri Acquisti, poi Spese e seleziona + Spesa. Carica il PDF nel riquadro a sinistra, controlla i dati e salva la spesa.'],
  ],
  checkTitle: 'Hai già ricevuto la fattura tramite SdI?',
  check: 'Prima di registrare la spesa, confronta fornitore, numero e importo con le fatture elettroniche ricevute in Fatture in Cloud. Se trovi la stessa fattura, usa quella ricevuta tramite SdI per evitare una doppia registrazione.',
  faqTitle: 'Domande sul caricamento dei PDF',
  faq: [
    ['MCPEmails invia le fatture direttamente a Fatture in Cloud?', 'No. MCPEmails prepara lo ZIP. Sei tu a estrarre i PDF e a caricarli in Fatture in Cloud.'],
    ['I campi della spesa si compilano da soli?', 'Con le licenze Premium, Premium Plus e Complete, Fatture in Cloud può leggere alcuni dati dal PDF. Con la licenza Standard devi inserirli a mano.'],
    ['Posso caricare una sola fattura senza scaricare lo ZIP?', 'Sì. Scarica il PDF originale dalla tua casella email e caricalo in Acquisti, nella sezione Spese di Fatture in Cloud.'],
  ],
  sourceLabel: 'Guida di Fatture in Cloud al caricamento manuale',
  sourceUrl: 'https://help.fattureincloud.it/help/articolo/702',
  backLabel: 'Torna alla raccolta delle fatture',
  linkTitle: 'Importare le fatture PDF in Fatture in Cloud',
  linkText: 'Raccogli le fatture in uno ZIP e carica i singoli PDF nella sezione Spese.',
};

export default fattureInCloud;
