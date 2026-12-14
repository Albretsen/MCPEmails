const lexware = {
  meta: {
    title: 'Lexware Office XL | Belegempfang per E-Mail einrichten',
    description: 'Gib dein Postfach in Lexware Office frei und sende eine PDF-Rechnung aus Gmail, Outlook oder IMAP zur Prüfung an deine Belegadresse.',
  },
  eyebrow: 'Belegempfang in Lexware Office XL',
  title: 'Vom Postfach',
  accent: 'zu Lexware Office.',
  lead: 'MCPEmails findet Eingangsrechnungen in deinen Postfächern und sendet den PDF-Anhang an deine Lexware-Adresse. Den Beleg prüfst du direkt in Lexware Office.',
  cta: 'Belege kostenlos finden',
  note: 'Die Vorschau ist kostenlos. Für den Versand brauchst du einen kostenpflichtigen MCPEmails-Tarif und für den E-Mail-Empfang Lexware Office XL.',
  stepsTitle: 'So richtest du den Belegempfang ein',
  steps: [
    ['Belegadresse anlegen', 'Öffne in Lexware Office XL die Einstellungen und wähle „Belegempfang“. Klicke auf „Jetzt einrichten“ und lege deine Zieladresse an. Kopiere die vollständige Adresse mit der Endung @inbox.lexware.email.'],
    ['Dein Postfach freigeben', 'Trage als Belegsender die Adresse des Postfachs ein, aus dem MCPEmails den Anhang verschickt. Erhältst du Rechnungen zum Beispiel unter rechnungen@beispiel.de, gib genau diese Adresse frei.'],
    ['Eine Rechnung zur Probe senden', 'Verbinde Gmail, Outlook oder ein IMAP-Postfach mit MCPEmails. Suche nach Rechnungen und wähle „Vorher prüfen“. Hinterlege die Lexware-Adresse als E-Mail-Ziel und aktiviere die Sammlung. Öffne eine PDF-Rechnung und klicke auf „Jetzt senden“.'],
  ],
  checkTitle: 'Ist die Rechnung angekommen?',
  check: 'Öffne in Lexware Office die Belegliste und schau unter „Zu prüfen“ nach. Vergleiche Rechnungsnummer, Lieferant und Betrag mit dem PDF. Prüfe vor dem Buchen, ob der Lieferant denselben Beleg schon direkt eingereicht hat.',
  faqTitle: 'Fragen zum Versand an Lexware Office',
  faq: [
    ['Welche Adresse gebe ich bei mehreren Postfächern frei?', 'Gib jedes verbundene Postfach, aus dem du Belege senden möchtest, einzeln in Lexware Office frei. Die Adresse des Lieferanten allein reicht für den Versand über dein Postfach nicht aus.'],
    ['Kann ich neue Rechnungen automatisch senden?', 'Ja. Wähle nach dem Test in MCPEmails „Automatisch“, gib deinen Firmennamen wie auf der Rechnung ein und bestätige die Zieladresse. Scans und mögliche Duplikate bleiben zur Prüfung liegen.'],
    ['Was mache ich bei einem Downloadlink?', 'MCPEmails öffnet keine Lieferantenportale. Lade die Rechnung selbst beim Anbieter herunter und lade die Datei in Lexware Office hoch. Für den Belegempfang per E-Mail braucht Lexware einen Dateianhang.'],
  ],
  sourceLabel: 'Lexware-Hilfe zum Versand von Belegen per E-Mail',
  sourceUrl: 'https://help.lexware.de/de-form/articles/617947-belege-per-e-mail-an-lexware-office-senden-anleitung-fur-belegsender',
  backLabel: 'Zurück zur Rechnungssammlung',
  linkTitle: 'Belege per E-Mail an Lexware Office senden',
  linkText: 'Richte den Belegempfang in Lexware Office XL ein und teste die Freigabe mit einer PDF-Rechnung.',
};

export default lexware;
