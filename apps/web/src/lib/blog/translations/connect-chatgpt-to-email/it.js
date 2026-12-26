const translation = {
  title: "Collega a ChatGPT l'email di lavoro sul tuo dominio",
  description:
    "Collega a ChatGPT una casella di lavoro sul tuo dominio con Any Mailbox: trova il provider di posta, inserisci i dati IMAP, limita l'accesso e fai una prova.",
  coverAlt:
    'Collegare ChatGPT e OpenAI Codex a Gmail, Outlook, iCloud, Fastmail e alle caselle IMAP con MCPEmails',
  content: `Per collegare a ChatGPT l'email di lavoro sul tuo dominio, aggiungi la casella a MCPEmails con le impostazioni IMAP e SMTP del tuo provider di posta, poi apri [Any Mailbox in ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e), seleziona **Connect** (Collega) e accedi. Any Mailbox è il plugin di MCPEmails nella directory dei plugin di ChatGPT e si installa con qualsiasi piano ChatGPT. I plugin Gmail e Outlook di ChatGPT raggiungono le caselle ospitate da Google e Microsoft, quindi per un indirizzo presso un provider di hosting o sul tuo server serve questa strada.

Questa guida è per un indirizzo come orders@example.com. Per un indirizzo personale Outlook.com, Hotmail, Yahoo, iCloud o Gmail, usa la [pagina di configurazione di ChatGPT](/docs/chatgpt), che rimanda a una guida per ciascuno.

**Vai a:** [Trova il provider di posta](#passaggio-1-scopri-chi-ospita-la-casella) · [Collega la casella](#passaggio-2-collega-la-casella-a-mcpemails) · [Aggiungila a ChatGPT](#passaggio-3-apri-any-mailbox-in-chatgpt) · [Risoluzione dei problemi](#risoluzione-dei-problemi)

## Come collegare la tua email di lavoro a ChatGPT

Per prima cosa controlla quali app consente la tua azienda. Se hai già accesso a un'app email approvata in ChatGPT, provala prima con un messaggio di prova. Per un indirizzo come orders@example.com ospitato fuori da Gmail o Outlook, [individua il tuo provider di posta](/connect/custom-domain) e collega la casella che riceve i messaggi nel passaggio 2. Scegli il [collegamento a ChatGPT](#passaggio-3-apri-any-mailbox-in-chatgpt) che il tuo workspace consente.

Limita il primo collegamento a una sola casella di lavoro. Se orders@ inoltra al tuo indirizzo personale, collegare quella casella potrebbe esporre anche messaggi che non c'entrano. Chiedi al reparto IT una casella separata prima di [configurare una coda condivisa](/for/customer-support).

## Che cosa ti serve

- **ChatGPT, con qualsiasi piano.** Any Mailbox si installa con qualsiasi piano ChatGPT, compresi Free, Go e Plus. In un workspace Business o Enterprise può servire che prima un amministratore lo consenta.
- **Un account MCPEmails gratuito.** [Crealo qui](/signup). Il piano gratuito include una casella collegata e non richiede carta di credito.
- **I dati di accesso della casella.** L'indirizzo email completo, la sua password o una password per le app, e i nomi dei server IMAP e SMTP del tuo provider di posta.

## Passaggio 1: scopri chi ospita la casella

Il dominio del tuo indirizzo non dice dove si trova la casella. Tre casi coprono la maggior parte degli indirizzi aziendali:

- **Google Workspace.** La casella è una casella Gmail, e il plugin Gmail di ChatGPT può bastarti, se il tuo workspace lo consente. Per usarla con Any Mailbox, collegala con una password per le app di Google. Vedi la [configurazione di Google Workspace](/connect/google-workspace).
- **Microsoft 365.** OpenAI descrive il proprio plugin Outlook per gli account di lavoro e della scuola, con l'approvazione di un amministratore. Con Any Mailbox, scegli **Outlook** e fai clic su **Collega con Microsoft**. Per un account Microsoft 365 di lavoro o della scuola può servire che un amministratore IT approvi l'app una volta per tutta l'organizzazione; la dashboard ti dà un link da inviargli. Vedi la [configurazione di Microsoft 365](/connect/office365).
- **Un provider di hosting o un tuo server.** Una casella presso IONOS, STRATO, un hosting cPanel o un server di posta gestito dalla tua azienda è una casella IMAP. ChatGPT non ha un plugin suo per questo caso. Il resto della guida riguarda proprio questo.

Se non sai quale dei tre è il tuo, scrivi l'indirizzo nella [ricerca delle impostazioni IMAP e SMTP](/tools/email-settings-lookup). Legge i record MX del dominio e mostra quale provider gestisce la casella, con i nomi dei server e le porte.

## Passaggio 2: collega la casella a MCPEmails

Nella dashboard di MCPEmails apri **Caselle**, poi **Collega casella**. Scegli **IMAP / SMTP**, poi **Inserisci le credenziali**. Controlla i nomi dei server e le porte con le impostazioni del tuo provider. Usa la password della casella o una password per le app, a seconda di ciò che viene richiesto. In **Impostazioni avanzate** puoi inserire un nome utente diverso o scegliere **Solo ricezione**.

La [pagina del connettore IMAP per ChatGPT](/connect/imap/chatgpt) spiega ogni campo, e [IONOS](/connect/ionos/chatgpt) e [STRATO](/connect/strato/chatgpt) hanno pagine con i loro nomi di server. Tutti gli altri provider sono nelle [guide di configurazione](/connect) e nella [tabella dei provider](/docs/providers).

Collega più di una casella, se il tuo piano lo consente. ChatGPT le trova con \`inbox_list\`, quindi non devi mai incollare l'ID di una casella in un prompt.

## Passaggio 3: apri Any Mailbox in ChatGPT

[**Apri Any Mailbox in ChatGPT**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) e seleziona **Connect** (Collega), oppure prima **Install plugin** (Installa plugin), se lo vedi. Se non hai effettuato l'accesso, ChatGPT ti chiede di accedere e ti riporta alla stessa pagina. Il link funziona anche su telefono. Nell'app desktop, apri **Plugins** nella barra laterale e cerca Any Mailbox.

In un workspace Business o Enterprise può servire che prima un amministratore consenta Any Mailbox. Se il workspace non lo consente, un amministratore può aggiungere MCPEmails come server MCP personalizzato. OpenAI offre i [server MCP personalizzati](https://help.openai.com/en/articles/12584461) ai workspace Business, Enterprise ed Edu, solo su chatgpt.com:

1. Su chatgpt.com apri **Plugins**, seleziona il pulsante più e scegli **Add custom MCP server** (Aggiungi server MCP personalizzato).
2. Chiamalo MCPEmails e incolla questo URL in **Connection** (Connessione):

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. Scegli **OAuth**, spunta **I understand and want to continue** (Ho capito e voglio continuare) e fai clic su **Create as a plugin** (Crea come plugin).
4. Accedi con MCPEmails e approva.
5. In una chat digita **@** e scegli MCPEmails. La scelta vale per quel messaggio, quindi menziona di nuovo MCPEmails con @ quando una richiesta successiva riguarda la tua email.

OpenAI sposta questi menu di tanto in tanto, quindi controlla il percorso aggiornato nella [pagina di configurazione di ChatGPT](/docs/chatgpt).

## Passaggio 4: limita ChatGPT alla casella di lavoro

La schermata di consenso è nostra, non di OpenAI. Per ChatGPT si apre su **Accesso completo**, perché ChatGPT non torna a chiedere altri permessi in un secondo momento. Per un primo collegamento scegli **Sola lettura** e **Caselle specifiche**, togli la spunta a tutte le caselle tranne l'indirizzo di lavoro, poi fai clic su **Consenti l'accesso**. **Sola lettura** basta per smistare, riassumere e trovare le cose, ed esclude ogni azione irreversibile. **Personalizza i permessi** elenca tutti e nove i permessi (lettura, ricerca, invio, cartelle, eliminazione, bozze, contatti, programmazione e automazioni).

Concedere troppo poco non è un problema: si rimedia. Quando a uno strumento serve un permesso che il collegamento di ChatGPT non ha, il risultato dello strumento dice quale manca e chiede a ChatGPT di ricollegarsi. Il proprietario di una casella può anche richiedere l'[approvazione di una persona](/blog/approve-ai-agent-email-sends) nella dashboard, che mette in attesa ogni invio, risposta, inoltro, invio di una bozza e invio programmato finché qualcuno non lo sblocca.

## Passaggio 5: verifica con un messaggio

Invia all'indirizzo di lavoro un messaggio di prova da Outlook o dalla webmail, con un oggetto unico, poi prova questo in una nuova chat.

> Cerca solo in orders@example.com “Test ordine 218”. Mostra mittente, data e oggetto. Lascia il messaggio dov'è e non modificare nulla.

Se ChatGPT risponde senza guardare la tua posta, digita **@** e scegli Any Mailbox. Quando la ricerca funziona, prova con:

- "Trova la fattura di Stripe del mese scorso e dimmi l'importo."
- "Prepara una risposta all'ultimo messaggio di Alex, ma lasciala come bozza."
- "Mostrami le newsletter di questa settimana che potrei archiviare e aspetta la mia conferma."

Per le routine da ripetere, parti dal [playbook per lo smistamento della casella](/blog/ai-agent-triage-summarize-inbox) o dalla [raccolta di prompt per i workflow](/blog/ai-agent-email-workflows-and-prompts).

## Che cosa può fare ChatGPT una volta collegato

Prova questi compiti nell'ordine. Ciascuno richiede i permessi corrispondenti.

- **Sola lettura**. Chiedi quali caselle sono collegate, poi cerca in un indirizzo un mittente e un oggetto. Chiedi il testo di un allegato in un formato supportato.
- **Standard**. Salva una risposta come bozza e rileggila nella tua app di posta. Per inviare serve anche SMTP.
- **Accesso completo o permessi personalizzati**. Sposta un messaggio in una cartella esistente o programma una risposta. Controlla le impostazioni di approvazione della casella prima di contare sulla consegna automatica.

Un limite di cui tenere conto: in una chat, ChatGPT controlla se ci sono nuove email quando glielo chiedi, non nel momento in cui arriva un messaggio. Nel connettore non c'è nulla che attivi ChatGPT in autonomia. (Il tuo codice invece può essere avvisato: i workspace Pro e Business possono aggiungere in Chiavi API un webhook che invia una richiesta POST al tuo URL quando arriva una nuova email.)

## Risoluzione dei problemi

- **ChatGPT risponde senza toccare la tua posta.** Digita **@** e seleziona **Any Mailbox**, oppure il nome che hai scelto per il tuo server personalizzato.
- **Any Mailbox non si può installare nel tuo workspace.** In un workspace Business o Enterprise è un amministratore a decidere quali plugin possono usare i membri. Chiedigli di consentirlo.
- **Manca l'opzione per aggiungere un server MCP personalizzato.** I server MCP personalizzati si aggiungono su chatgpt.com da un browser, non dalle app per telefono, e OpenAI li offre ai workspace Business, Enterprise ed Edu. In un workspace Business solo un amministratore o un proprietario può crearne uno.
- **Il provider rifiuta la tua password.** Controlla il nome utente e verifica se il tuo provider richiede una password per le app. Alcuni provider la rilasciano solo dopo che hai attivato l'autenticazione a due fattori.
- **Un collegamento IMAP personalizzato va in timeout.** Verifica host, porta e modalità TLS. Di norma la porta 993 usa TLS implicito e la porta 143 usa STARTTLS.
- **ChatGPT si collega ma non vede nessuna email.** Controlla che la casella sia attiva nella dashboard, verifica che il collegamento abbia \`read:email\` e chiedi a ChatGPT di chiamare prima \`inbox_list\`.
- **ChatGPT legge la posta ma non riesce a inviare.** Controlla che SMTP sia collegato per la casella e che il collegamento abbia il permesso di invio. Se la casella richiede l'approvazione, cerca in Approvazioni, nella dashboard, un invio in attesa.

## Domande frequenti

**Posso collegare la mia email aziendale a ChatGPT?**
Sì. Collega la casella a MCPEmails, apri Any Mailbox in ChatGPT e accedi. Funziona per un indirizzo sul tuo dominio, che la casella sia presso un provider di hosting, su Google Workspace o su Microsoft 365.

**ChatGPT funziona con le caselle IMAP?**
Da solo no. I plugin di posta di ChatGPT sono per Gmail, Outlook e iCloud Mail. Any Mailbox collega qualsiasi casella che parli IMAP e SMTP.

**Mi serve una chiave API per ChatGPT?**
No. Any Mailbox accede con OAuth, e lo stesso fa un server MCP personalizzato quando scegli OAuth. Le chiavi API servono agli script e ai client che non possono eseguire un accesso nel browser. OpenAI Codex ha la sua [pagina di configurazione](/docs/codex).

**Le mie email vengono salvate sui vostri server?**
MCPEmails legge i messaggi dal tuo provider quando vengono richiesti. Cifra le credenziali della casella e può conservare i contenuti necessari a funzioni come le approvazioni in attesa e gli invii programmati. ChatGPT riceve i risultati degli strumenti secondo le impostazioni sui dati del tuo workspace.

**Quanto costa?**
Il piano Free include una casella collegata. I piani a pagamento aggiungono altre caselle; vedi la [pagina dei prezzi](/pricing).

## Prossimo passo

[Inizia gratis](/signup), aggiungi la casella e apri Any Mailbox in ChatGPT. Chiedigli a quali caselle può accedere. Per altre caselle, vedi la [guida alla configurazione di ChatGPT](/docs/chatgpt) o il [riferimento degli strumenti](/docs).`,
};

export default translation;
