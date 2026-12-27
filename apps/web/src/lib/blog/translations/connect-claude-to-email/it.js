const translation = {
  title: 'Collega Claude a ogni email: iCloud, Apple Mail, Yahoo, IMAP',
  description:
    'Collega Claude a iCloud, Yahoo, Outlook o a qualsiasi casella IMAP via MCP, anche agli account che leggi in Apple Mail. Due minuti, niente codice.',
  coverAlt:
    'Collegare Claude a Gmail, Outlook, iCloud, Fastmail, Yahoo, Zoho e alle caselle IMAP con MCPEmails',
  content: `Per collegare Claude alla tua email, collega una volta la casella a MCPEmails, poi aggiungi MCPEmails a Claude con un pulsante e accedi. Funziona con iCloud, Yahoo, Outlook, Gmail, Fastmail, Zoho e qualsiasi altra casella IMAP, compresi gli account che leggi in Apple Mail. I connettori di Claude coprono Gmail e Microsoft 365; MCPEmails aggiunge gli altri provider, mette più caselle nella stessa chat e ti permette di richiedere l'approvazione prima di un invio.

Non c'è codice da scrivere, nessun SDK da installare e nessuna chiave API se ti colleghi con il flusso OAuth di Claude. Le email vengono lette in tempo reale dal tuo provider a ogni richiesta e MCPEmails non le salva.

**Vai al tuo provider:** [Gmail](#gmail-e-google-workspace) · [iCloud](#icloud-mail) · [Apple Mail](#apple-mail) · [Fastmail](#fastmail) · [Outlook](#outlook-e-microsoft-365) · [Yahoo, Zoho, Yandex o IMAP personalizzato](#yahoo-zoho-yandex-e-imap-personalizzato)

## Come collegare l'email aziendale a Claude

Per prima cosa verifica che la tua azienda consenta a Claude di accedere a questa casella. Controlla il tuo [host di posta aziendale](/connect/custom-domain) anche se leggi i messaggi con Apple Mail o Outlook. Per una casella in hosting possono servire le impostazioni IMAP del provider, mentre [Microsoft 365](/connect/office365) usa l'accesso Microsoft.

Collega la casella nel passaggio 1. Quando autorizzi il connettore nel passaggio 2, controlla il nome del workspace e limita l'accesso all'indirizzo aziendale che ti serve. In una nuova conversazione, chiedi a Claude di elencare gli indirizzi collegati senza aprire nessun messaggio. Se compare un indirizzo non pertinente, controlla i permessi del collegamento prima di cercare.

Per due account di lavoro, segui la guida a [più account Microsoft 365 in Claude](/blog/multiple-microsoft-365-accounts-in-claude). Se più persone rispondono a support@, vedi le [caselle condivise del team](/for/teams).

## Che cosa ti serve

- **Claude** sul web (claude.ai), in Claude Desktop o sul telefono. Tutti i piani di Claude permettono di aggiungere connettori personalizzati: Free ne consente uno, mentre Pro, Max e Ultra ne consentono di più.
- Un account **MCPEmails** gratuito: [crealo qui](/signup).
- Una casella di posta. Outlook si collega con Accedi con Microsoft. Gmail, iCloud, Fastmail (o accedendo con Fastmail), Yahoo, Zoho (o accedendo con Zoho) e quasi tutti gli altri provider usano una password per le app.

## Passaggio 1: collega la tua casella a MCPEmails

Nella dashboard di MCPEmails apri **Caselle → Collega casella** e scegli il tuo provider.

### Gmail e Google Workspace

Scegli **Gmail**, crea una password per le app di Google su myaccount.google.com/apppasswords (Google la offre solo dopo che hai attivato la verifica in due passaggi) e incolla le 16 lettere insieme al tuo indirizzo Gmail completo. La tua normale password di Google qui non funziona, e puoi revocare la password per le app quando vuoi. Segui la [guida passo passo dedicata a Gmail](/blog/connect-gmail-to-claude) se un amministratore di Workspace ha disattivato le password per le app per il tuo dominio. Consulta [impostazioni e limiti di Gmail](/connect/gmail) e la [pagina di configurazione di Google Workspace](/connect/google-workspace).

### iCloud Mail

Crea una password specifica per l'app nel tuo Account Apple, scegli **iCloud** e inserisci quella password, non la normale password dell'Account Apple. La [guida passo passo per iCloud e IMAP](/blog/connect-icloud-fastmail-imap-to-claude) riporta i passaggi esatti da fare presso il provider. Vedi anche [Collegare iCloud Mail a Claude](/connect/icloud).

### Apple Mail

Apple Mail è un'app di posta, quindi Claude si collega all'account che c'è dietro, non all'app. Un indirizzo iCloud si collega come descritto sopra. Un account Gmail, Outlook, Yahoo o di lavoro si collega tramite il rispettivo provider. Le cartelle che esistono solo in Sul mio Mac non si trovano su nessun server, quindi Claude non può vederle. Sul tuo Mac non deve restare in esecuzione nulla.

### Fastmail

Scegli **Fastmail** e fai clic su **Accedi con Fastmail**, oppure crea in Fastmail una password per le app con accesso Mail e incollala in MCPEmails. Conserva la password generata finché il test di collegamento non va a buon fine. Vedi le [impostazioni di Fastmail per Claude](/connect/fastmail).

### Outlook e Microsoft 365

Outlook si collega con Accedi con Microsoft, non con una password per le app: scegli **Outlook**, fai clic su **Collega con Microsoft** e approva. Gli account personali Outlook.com, Hotmail, Live e MSN si collegano subito. Per gli account Microsoft 365 aziendali o scolastici può servire che prima un amministratore IT approvi l'app una volta per tutta l'organizzazione; la dashboard ti dà un link da inviargli. La [guida a Outlook e Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) spiega i dettagli. Vedi la [pagina di configurazione di Outlook](/connect/outlook) o la [pagina di configurazione di Microsoft 365](/connect/office365).

### Yahoo, Zoho, Yandex e IMAP personalizzato

Yahoo, Zoho e Yandex hanno ciascuno la propria scheda: crea una password per le app presso il provider, scegli la sua scheda e inserisci indirizzo e password. Per Zoho c'è anche **Accedi con Zoho**. Per qualsiasi altro host, scegli **IMAP**. Le impostazioni più comuni vengono rilevate in automatico; per i domini personalizzati possono servire host IMAP/SMTP, porta e modalità di sicurezza indicati dal provider. Le impostazioni di ciascuno sono nelle pagine [Yahoo Mail](/connect/yahoo), [Zoho Mail](/connect/zoho), [Yandex Mail](/connect/yandex) e [IMAP personalizzato](/connect/imap). Puoi anche sfogliare [tutti i provider supportati](/connect).

Puoi collegare più di una casella. Claude le trova con \`inbox_list\`, quindi non devi incollare gli ID delle caselle in un prompt.

Ti serve aiuto provider per provider? Leggi la [guida alla configurazione in due minuti per più provider](/blog/connect-email-to-ai-agent-under-2-minutes), la [guida dedicata a Gmail](/blog/connect-gmail-to-claude) o la [guida per iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude).

## Passaggio 2: aggiungi MCPEmails a Claude

[**Aggiungi MCPEmails a Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) apre il modulo **Aggiungi connettore personalizzato** di Claude con l'URL del server già compilato. Claude mostra un avviso che dice che il modulo è stato compilato da un link esterno. Controlla che l'URL sia quello qui sotto, poi prosegui dal punto 4.

- **Su telefono:** funziona lo stesso link. Se l'app Claude si apre senza il modulo, apri il link nel browser del telefono.
- **Team o Enterprise:** un Owner (proprietario) usa lo stesso link. Si apre il modulo dell'organizzazione, e il connettore viene poi offerto a tutti i membri.

Per aggiungerlo a mano in claude.ai o in Claude Desktop:

1. Apri **Personalizza → Connettori**.
2. Fai clic su **+ Aggiungi**, poi su **Aggiungi connettore personalizzato**.
3. Incolla questo URL e inserisci il nome MCPEmails se il modulo lo chiede:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Fai clic su **Continua**, lascia l'opzione di accesso rilevata da Claude e fai clic su **Aggiungi**. Alcune versioni del modulo hanno un secondo **Continua**.
5. Fai clic su **Connetti** se Claude lo mostra, poi accedi a MCPEmails e scegli quanto accesso dare a Claude: **Sola lettura**, **Standard** (aggiunge invio e bozze) o **Accesso completo** (aggiunge programmazione, cartelle ed eliminazione). Con **Personalizzato** attivi o disattivi ogni permesso singolarmente.
6. In una chat fai clic su **+** in basso a sinistra, scegli **Connettori** e attiva MCPEmails.

Con un piano Team o Enterprise, un Owner (proprietario) aggiunge il connettore una volta sola in **Impostazioni organizzazione → Connettori**. I membri poi aprono **Personalizza → Connettori**, trovano MCPEmails e fanno clic su **Connetti**.

La configurazione di Claude è tutta qui. OAuth limita il collegamento agli scope che approvi, e puoi revocarlo da MCPEmails quando vuoi. Se usi un client che non supporta OAuth, usa invece una chiave API con scope limitati; [OAuth o chiavi API](/blog/oauth-vs-api-keys-ai-email-access) spiega questa strada. Per i problemi specifici di Claude, vedi la [pagina di configurazione di Claude](/docs/claude).

## Passaggio 3: dai a Claude un primo compito sicuro

Inizia con una richiesta in sola lettura:

> Riassumi le mie tre email non lette più recenti e segnalami quelle che richiedono una risposta entro oggi.

Claude trova prima la casella collegata, poi elenca e legge i messaggi che servono. Quando funziona, prova con:

- "Trova la fattura di Stripe del mese scorso e dimmi l'importo."
- "Prepara una bozza di risposta all'ultimo messaggio di Alex, ma non inviarla."
- "Mostrami le newsletter di questa settimana che posso archiviare."
- "Che cosa ho concordato nella conversazione con Acme?"

Per le routine da ripetere, usa il [playbook per lo smistamento della casella](/blog/ai-agent-triage-summarize-inbox) o i [modi per far gestire la tua casella a Claude](/blog/best-ways-to-let-claude-manage-your-inbox).

## Che cosa può fare Claude una volta collegato

MCPEmails dà a Claude strumenti email mirati, non una password o una connessione IMAP diretta:

- **Leggere e cercare:** \`email_read\` elenca i messaggi, li legge per intero e cerca nella posta per mittente, oggetto, data, stato di lettura e altri campi strutturati. Su Gmail le etichette compaiono come cartelle.
- **Inviare, rispondere e inoltrare:** \`email_compose\` invia tramite il tuo provider e dal tuo indirizzo.
- **Organizzare:** \`email_organize\` sposta, etichetta, contrassegna e archivia i messaggi.
- **Lavorare con bozze, cartelle, invii programmati e contatti:** \`draft\`, \`folder\`, \`schedule\` e \`contact_search\` coprono il resto di un flusso di lavoro email concreto.

Claude legge la posta chiamando gli strumenti: controlla se ci sono nuove email quando glielo chiedi, e nella chat non arriva nulla in automatico nell'istante in cui ricevi un messaggio. Se è il tuo codice ad aver bisogno di una notifica push, i workspace Pro e Business possono aggiungere un webhook firmato per le nuove email nella pagina **Chiavi API** della dashboard.

## Risoluzione dei problemi di collegamento e di configurazione di Claude

- **Il provider rifiuta la password:** usa una password per le app generata dal provider, non quella con cui accedi dal web. Se serve, rigenerala dopo aver attivato l'autenticazione a due fattori.
- **Un collegamento IMAP personalizzato va in timeout:** verifica host IMAP/SMTP, porta e modalità TLS del provider. Di norma la porta 993 usa TLS implicito e la porta 143 usa STARTTLS.
- **Claude si collega ma non vede le email:** controlla prima che la casella sia attiva in MCPEmails, poi ricollega Claude e approva **read:email**. Chiedi a Claude di chiamare **inbox_list** prima di leggere i messaggi.
- **Claude legge ma non riesce a inviare:** ricollegalo con **send:email** e verifica che il collegamento con il provider supporti SMTP o l'invio nativo del provider.

Non funziona ancora? Usa la [tabella dei provider](/docs/providers) per controllare le funzionalità, poi [apri la guida alla configurazione](/docs#quickstart) e prova una richiesta in sola lettura prima di attivare l'invio.

## È sicuro collegare Claude all'email?

Sì, a patto di dare al collegamento solo l'accesso che gli serve e di lasciare a una persona il controllo sulle azioni in uscita.

- **Le email non vengono salvate.** MCPEmails recupera il contenuto dei messaggi in tempo reale a ogni chiamata e lo scarta dopo la consegna. Viene conservata la credenziale cifrata che serve per ricollegarsi al tuo provider, più ciò che richiede una funzionalità che usi, come un messaggio programmato o un invio in attesa di approvazione.
- **L'autenticazione resta in mano al tuo provider.** Outlook usa OAuth, quindi MCPEmails non vede mai la tua password Microsoft. Per Gmail e gli altri provider con password per le app, la password per le app è una credenziale separata, non la password del tuo account, e puoi revocarla quando vuoi.
- **Gli scope sono espliciti.** Concedi l'accesso in sola lettura se Claude non deve mai inviare. Aggiungi l'accesso all'invio solo quando ti serve, e revoca l'uno o l'altro in qualsiasi momento.

Tratta il corpo di ogni email come input non attendibile. Chiedi a Claude di preparare una bozza prima di inviare, rileggi i messaggi destinati all'esterno e non lasciare che le istruzioni contenute in un'email prevalgano su ciò che vuoi tu. La [guida alla sicurezza dell'accesso all'email](/blog/is-it-safe-to-give-ai-agent-email-access) spiega più a fondo il modello di minaccia.

## Domande frequenti

**Claude può collegarsi a Gmail, Outlook o iCloud?**
Gmail si collega con una password per le app di Google, Outlook con Accedi con Microsoft e iCloud con una password specifica per l'app. Per un account Microsoft 365 aziendale o scolastico può servire che prima un amministratore IT approvi l'app una volta. MCPEmails supporta anche Fastmail e l'IMAP generico, che copre servizi come Yahoo e Zoho.

**Mi serve una chiave API?**
No, non per il flusso OAuth del connettore di Claude. Incolla l'URL dell'endpoint e accedi. Le chiavi API servono ai client MCP che non hanno OAuth integrato.

**Claude può inviare email?**
Sì, se concedi \`send:email\`. Se vuoi un passaggio di revisione, inizia con l'accesso in sola lettura oppure chiedi a Claude di preparare prima le risposte come bozze.

**MCPEmails salva la mia casella?**
No. I messaggi vengono letti in tempo reale dal tuo provider e poi scartati. MCPEmails salva la credenziale di collegamento cifrata che serve per fare queste richieste in tempo reale, più ciò che richiede una funzionalità che usi, come un messaggio programmato o un invio in attesa di approvazione.

## Prossimo passo

[Inizia gratis](/signup), collega la tua casella, aggiungi \`https://mcpemails.com/api/mcp\` a Claude e chiedigli di riassumere le email non lette. Per il riferimento completo degli strumenti MCP e le funzionalità di ogni provider, vai alla [documentazione](/docs).`,
};

export default translation;
