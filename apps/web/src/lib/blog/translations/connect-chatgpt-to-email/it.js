const translation = {
  title: 'Collega ChatGPT alla tua email: Yahoo, iCloud, Outlook, IMAP',
  description:
    'Collega Gmail, Outlook, iCloud o qualsiasi casella IMAP a ChatGPT con un connettore MCP e a OpenAI Codex con una chiave limitata. Nessuna email salvata.',
  coverAlt:
    'Collegare ChatGPT e OpenAI Codex a Gmail, Outlook, iCloud, Fastmail e alle caselle IMAP con MCPEmails',
  content: `ChatGPT non può raggiungere una casella di posta da solo. Gli serve un server MCP davanti alla tua email, e MCPEmails è quel server: colleghi una casella una volta sola, indichi a ChatGPT un unico URL e avrà gli stessi strumenti email, che la posta sia su Gmail, Outlook o Microsoft 365, iCloud, Fastmail, Yahoo, Zoho o un server IMAP in self-hosting.

Sono coinvolti due prodotti OpenAI, e si autenticano in modo diverso. ChatGPT esegue un flusso OAuth nel browser, quindi non c'è nessuna chiave API da incollare. OpenAI Codex gira nel terminale e usa invece una chiave bearer con scope limitati. Stesso endpoint, stessi strumenti.

**Vai a:** [Configurazione di ChatGPT](#passaggio-2-aggiungi-il-connettore-in-chatgpt) · [OpenAI Codex](#openai-codex-nel-terminale) · [Risoluzione dei problemi](#risoluzione-dei-problemi)

## Che cosa ti serve

- **Un piano ChatGPT a pagamento, sul web.** La [pagina di aiuto di OpenAI sui server MCP personalizzati](https://help.openai.com/en/articles/12584461) li elenca per i workspace Business ed Enterprise/Edu su chatgpt.com, con i soli strumenti di lettura e recupero su Pro; non menziona Go né Plus. Non puoi aggiungerne uno dall'app mobile. Su Business ed Enterprise è un amministratore o un proprietario ad aggiungerlo e pubblicarlo per il workspace.
- **Un account MCPEmails gratuito.** [Crealo qui](/signup). Il piano gratuito include una casella collegata e non richiede carta di credito.
- **Una casella di posta.** Gmail, Outlook o Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex o qualsiasi servizio che parli IMAP e SMTP.

Se il tuo piano ChatGPT non permette di aggiungere un server MCP personalizzato, la stessa casella e lo stesso URL funzionano già in [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) e negli altri [client supportati](/docs/clients).

## Passaggio 1: collega la tua casella a MCPEmails

Nella dashboard di MCPEmails apri **Caselle**, poi **Collega casella**, poi scegli il tuo provider.

### Gmail e Google Workspace

Gmail si collega con una password per le app di Google via IMAP. Attiva la verifica in due passaggi, crea la password per le app su myaccount.google.com/apppasswords e incolla le 16 lettere insieme al tuo indirizzo Gmail completo; la tua normale password di Google non funziona. Un amministratore di Google Workspace può disattivare le password per le app per il dominio, quindi chiedi a lui se l'opzione non compare. La [guida passo passo per Gmail](/blog/connect-gmail-to-claude) riporta i passaggi.

### iCloud, Fastmail, Yahoo e Zoho

Questi provider vogliono una password per le app, non quella che digiti sul web. Creala presso il provider, scegli il provider in MCPEmails e incollala. La [guida per iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude) riporta i passaggi esatti.

### Outlook e Microsoft 365

Outlook si collega con Accedi con Microsoft, non con una password per le app: scegli **Outlook**, fai clic su **Collega con Microsoft** e approva. Gli account personali Outlook.com, Hotmail, Live e MSN si collegano subito. Per gli account Microsoft 365 aziendali o scolastici può servire che prima un amministratore IT approvi l'app una volta per tutta l'organizzazione; la dashboard ti dà un link da inviargli. La [guida a Outlook e Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) spiega i dettagli.

### Qualsiasi altra casella IMAP

Scegli **IMAP** e inserisci l'indirizzo e la password per le app. Le impostazioni più comuni vengono rilevate in automatico; per un dominio personalizzato possono servire host, porta e modalità di sicurezza indicati dal tuo provider. La [tabella dei provider](/docs/providers) elenca che cosa supporta ciascuno, e c'è una pagina per ogni provider sotto [connect](/connect), tra cui [Gmail](/connect/gmail), [Outlook](/connect/outlook), [Microsoft 365](/connect/office365), [iCloud](/connect/icloud) e [IMAP generico](/connect/imap).

Collega più di una casella, se il tuo piano lo consente. ChatGPT le trova con \`inbox_list\`, quindi non devi mai incollare l'ID di una casella in un prompt.

## Passaggio 2: aggiungi il connettore in ChatGPT

**La strada più rapida: la directory dei plugin.** Dal 16 novembre 2026 MCPEmails è nella directory dei plugin di ChatGPT con il nome **Any Mailbox**. In ChatGPT apri **Plugins**, cerca Any Mailbox, fai clic su **Install plugin** (Installa plugin), poi su **Connect** (Collega) e accedi a MCPEmails. Any Mailbox si installa su tutti i piani ChatGPT, compresi Free, Go e Plus. In un workspace Business o Enterprise un amministratore potrebbe doverlo consentire prima. Se il tuo workspace non lo consente, aggiungi un server MCP personalizzato con i passaggi qui sotto.

1. Su chatgpt.com apri **Plugins**, poi **Personal** (Personali) e fai clic su **Add** (Aggiungi) in alto a destra.
2. Scegli **Add custom MCP server** (Aggiungi server MCP personalizzato) e chiamalo MCPEmails.
3. In **Connection** (Connessione) incolla questo URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Scegli **OAuth**, spunta **I understand and want to continue** (Ho capito e voglio continuare) e fai clic su **Create as a plugin** (Crea come plugin).
5. Accedi con MCPEmails e approva.
6. In una chat digita **@** e scegli MCPEmails. La scelta vale per quel messaggio, quindi menziona di nuovo MCPEmails con @ quando una richiesta successiva riguarda la tua email.

Scegli OAuth, non "nessuna autenticazione". Questo server rifiuta le chiamate anonime, quindi un connettore creato senza autenticazione sembra a posto durante la configurazione e poi fallisce alla prima chiamata a uno strumento, ed è proprio questo a trarre in inganno. Con OAuth, ChatGPT si registra da solo e completa un flusso authorization code con PKCE: nessun client ID da creare, nessun client secret da nessuna parte. OpenAI sposta questi menu di tanto in tanto, quindi controlla il percorso aggiornato nella [pagina di configurazione di ChatGPT](/docs/chatgpt).

## Passaggio 3: approva solo gli scope che ti servono

La schermata di consenso è nostra, non di OpenAI. Per ChatGPT si apre su **Accesso completo**, perché ChatGPT non torna a chiedere altri permessi in un secondo momento. Se vuoi un livello più ristretto, sceglilo prima di fare clic su **Consenti l'accesso**: **Sola lettura** basta per smistare, riassumere e trovare le cose, ed esclude ogni azione irreversibile. **Personalizza i permessi** elenca tutti e nove i permessi (lettura, ricerca, invio, cartelle, eliminazione, bozze, contatti, programmazione e automazioni). Per impostazione predefinita la schermata rende inoltre raggiungibili tutte le caselle del workspace, comprese quelle che collegherai in seguito; per limitare l'accesso, scegli lì caselle specifiche.

Concedere troppo poco non è un problema: si rimedia. Quando a uno strumento serve un permesso che il collegamento di ChatGPT non ha, il risultato dello strumento dice quale manca e chiede a ChatGPT di ricollegarsi. Il proprietario di una casella può anche richiedere l'[approvazione di una persona](/blog/approve-ai-agent-email-sends) nella dashboard, che mette in attesa ogni invio, risposta, inoltro, invio di una bozza e invio programmato finché qualcuno non lo sblocca.

## Passaggio 4: dai a ChatGPT un primo compito sicuro

Inizia in sola lettura:

> Riassumi le mie tre email non lette più recenti e segnalami quelle che richiedono una risposta entro oggi. Non inviare, spostare o eliminare nulla.

ChatGPT trova prima la casella, poi legge solo i messaggi che gli servono. Quando funziona, prova con:

- "Trova la fattura di Stripe del mese scorso e dimmi l'importo."
- "Prepara una risposta all'ultimo messaggio di Alex, ma lasciala come bozza."
- "Mostrami le newsletter di questa settimana che potrei archiviare e aspetta la mia conferma."

Per le routine da ripetere, parti dal [playbook per lo smistamento della casella](/blog/ai-agent-triage-summarize-inbox) o dalla [raccolta di prompt per i workflow](/blog/ai-agent-email-workflows-and-prompts).

## Che cosa può fare ChatGPT una volta collegato

MCPEmails dà a ChatGPT strumenti mirati, non una password o un socket IMAP diretto:

- **Leggere e cercare:** \`email_read\` copre list, read, read_batch, search e attachment. La ricerca usa campi strutturati come mittente, oggetto, data e stato di lettura, e le etichette di Gmail compaiono come cartelle.
- **Inviare, rispondere e inoltrare:** \`email_compose\` invia tramite il tuo provider e dal tuo indirizzo.
- **Organizzare:** \`email_organize\`, \`email_search_and_move\` ed \`email_delete\`.
- **Bozze, cartelle e invii programmati:** \`draft\`, \`draft_list\`, \`folder\`, \`folder_list\`, \`schedule\` e \`schedule_list\`.
- **Il resto:** \`contact_search\`, \`signature_get\`, \`signature_set\`, più \`automation\` e \`automation_read\` per le regole ricorrenti.

Un limite di cui tenere conto: in una chat, ChatGPT controlla se ci sono nuove email quando glielo chiedi, non nel momento in cui arriva un messaggio. Nel connettore non c'è nulla che attivi ChatGPT in autonomia. (Il tuo codice invece può essere avvisato: i workspace Pro e Business possono aggiungere in Chiavi API un webhook che invia una richiesta POST al tuo URL quando arriva una nuova email.)

## OpenAI Codex nel terminale

Codex è un prodotto diverso dai connettori di ChatGPT, e lì il flusso OAuth nel browser non è la strada giusta. Un client da terminale si autentica invece con un token bearer:

1. Nella dashboard apri **Chiavi API** e crea una chiave, spuntando solo gli scope che servono a questo agente.
2. Copiala subito. La chiave ha la forma \`mcpe_\` seguito da 64 caratteri esadecimali e viene mostrata una sola volta.
3. Registra \`https://mcpemails.com/api/mcp\` come server MCP streamable HTTP nella configurazione MCP di Codex, passando la chiave in un'intestazione \`Authorization: Bearer\`.

I collegamenti con chiave e con OAuth arrivano allo stesso endpoint e vedono lo stesso catalogo di strumenti. L'unica differenza è la provenienza del token. Per verificare prima l'endpoint, la [guida all'HTTP diretto](/docs/curl) ha una chiamata \`tools/list\` di una riga, e [OAuth o chiavi API](/blog/oauth-vs-api-keys-ai-email-access) spiega quando conviene l'una o l'altra strada.

Limita gli scope della chiave al minimo. Per un agente di programmazione la sola lettura è di solito la scelta giusta: uno che sa riassumere una conversazione di assistenza è utile, uno che può inviare email senza supervisione appartiene a un'altra categoria di rischio.

## Risoluzione dei problemi

- **Manca l'opzione per aggiungere un server MCP personalizzato.** I server MCP personalizzati si aggiungono su chatgpt.com da un browser, non dall'app mobile. OpenAI li elenca per Business ed Enterprise/Edu, con i soli strumenti di lettura e recupero su Pro, quindi in un workspace Business o Enterprise può doverlo aggiungere un amministratore o un proprietario.
- **Il connettore fallisce alla prima chiamata a uno strumento.** Probabilmente è stato creato senza autenticazione. Eliminalo e ricrealo con OAuth.
- **Il connettore è stato creato, ma ChatGPT risponde senza toccare la tua posta.** MCPEmails non era stato scelto per quel messaggio. Digita **@**, scegli MCPEmails e chiedi di nuovo.
- **Il provider rifiuta la tua password.** Usa una password per le app generata dal provider, non la password con cui accedi dal web. Alcuni provider la rilasciano solo dopo che hai attivato l'autenticazione a due fattori.
- **Un collegamento IMAP personalizzato va in timeout.** Verifica host, porta e modalità TLS. Di norma la porta 993 usa TLS implicito e la porta 143 usa STARTTLS.
- **ChatGPT si collega ma non vede nessuna email.** Controlla che la casella sia attiva nella dashboard, verifica che il collegamento abbia \`read:email\` e chiedi a ChatGPT di chiamare prima \`inbox_list\`.

## Domande frequenti

**ChatGPT può leggere e inviare le mie email?**
Con un connettore MCP personalizzato, sì: lettura, ricerca, invio, risposta, inoltro, organizzazione e programmazione, il tutto limitato agli scope che approvi durante la configurazione.

**Mi serve una chiave API per ChatGPT?**
No. Scegli OAuth e ChatGPT si registra da solo e completa il flusso. Le chiavi API servono ai client che non possono eseguire un flusso nel browser, come Codex e gli script.

**Codex si configura allo stesso modo?**
No. Codex funziona nel terminale, quindi usa una chiave API con scope limitati in un'intestazione \`Authorization: Bearer\` al posto del flusso OAuth nel browser. Stesso endpoint, stessi strumenti.

**Le mie email vengono salvate sui vostri server?**
No. Ogni messaggio viene letto in tempo reale dal tuo provider per la richiesta che lo ha chiesto, poi viene scartato. Viene conservata solo la credenziale cifrata del provider. [Perché conta non salvare mai le email](/blog/why-email-never-stored-matters) spiega le ragioni.

**Quanto costa?**
Il piano Free include una casella collegata, con i limiti indicati nella [pagina dei prezzi](/pricing). I piani a pagamento aggiungono altre caselle.

## Prossimo passo

[Inizia gratis](/signup), collega una casella, aggiungi \`https://mcpemails.com/api/mcp\` a ChatGPT e chiedigli di riassumere le email non lette. La [pagina di configurazione di ChatGPT](/docs/chatgpt) riporta il percorso aggiornato da seguire; la [documentazione](/docs) contiene il riferimento completo degli strumenti.`,
};

export default translation;
