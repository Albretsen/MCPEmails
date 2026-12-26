const translation = {
  title: 'Connettore IMAP per Claude: collega qualsiasi casella IMAP',
  description:
    'Configura un connettore IMAP per Claude su qualsiasi casella: impostazioni IMAP/SMTP, password per le app, porte TLS, sicurezza, limiti e problemi comuni.',
  coverAlt: 'Claude collegato a una casella IMAP e SMTP tramite MCPEmails',
  content: `Un **connettore IMAP per Claude** permette a Claude di lavorare con le caselle di posta che non hanno un'integrazione nativa con Claude: Fastmail, iCloud Mail, Yahoo, Zoho, Yandex, una casella sul tuo dominio o quasi qualsiasi provider che offra IMAP e SMTP.

Claude non accede al server di posta e non maneggia direttamente la password della tua casella. In mezzo c'è MCPEmails. Si collega al provider via IMAP per la posta in arrivo e via SMTP per quella in uscita, poi presenta a Claude un insieme coerente di strumenti [Model Context Protocol](https://modelcontextprotocol.io). La distinzione conta: IMAP e SMTP gestiscono la casella, mentre MCP dà a Claude azioni sicure e strutturate come leggere, cercare, rispondere e spostare.

Per una configurazione rapida, segui la [guida al connettore IMAP per Claude](/connect/imap/claude). Se usi entrambi gli assistenti, il [connettore IMAP per ChatGPT](/connect/imap/chatgpt) può usare la stessa casella con permessi separati. Se usi iCloud o Fastmail e vuoi le schermate esatte per le password per le app e i nomi dei server, tieni aperta accanto la [guida specifica per iCloud, Fastmail e IMAP](/blog/connect-icloud-fastmail-imap-to-claude).

## Che cosa fa davvero il connettore IMAP per Claude

Il collegamento è fatto di tre parti:

1. **Il tuo provider di posta** offre IMAP per leggere e organizzare i messaggi e SMTP per inviarli.
2. **MCPEmails** conserva la credenziale della casella in forma cifrata, dialoga con quei server e trasforma le loro risposte in strumenti email prevedibili.
3. **Claude** si collega all'endpoint MCP e chiama solo gli strumenti consentiti dagli scope che approvi.

A Claude quindi non servono mai una libreria IMAP, una configurazione SMTP o una password nel prompt. Una volta collegato, può usare \`inbox_list\` per trovare la casella, \`email_read\` per elencare, leggere, cercare o scaricare allegati, \`email_compose\` per inviare, rispondere e inoltrare, e \`email_organize\` per spostare, copiare, contrassegnare o archiviare i messaggi. Strumenti separati coprono cartelle, bozze, invii programmati, contatti ed eliminazione; l'elenco completo è nel [riferimento degli strumenti](/docs#tools).

## Che cosa ti serve prima di iniziare

Recupera questi dati dalla pagina di aiuto del tuo provider di posta o dal tuo amministratore. Puoi anche consultare le [impostazioni IMAP e SMTP verificate per ogni provider](/connect):

- **Indirizzo email:** per esempio \`you@example.com\`. È l'indirizzo mostrato sulla casella collegata.
- **Nome utente di accesso:** di solito l'indirizzo email completo. Alcuni host di domini personalizzati assegnano un nome utente IMAP/SMTP diverso.
- **Host e porta IMAP:** per esempio \`imap.example.com\` sulla porta \`993\` per IMAP con TLS implicito. Questa connessione gestisce lettura, ricerca, cartelle e azioni sui messaggi.
- **Host e porta SMTP:** per esempio \`smtp.example.com\` sulla porta \`465\` o \`587\`. La porta \`465\` usa TLS implicito; la \`587\` passa alla cifratura con STARTTLS. Questa connessione gestisce invio, risposta e inoltro.
- **Password:** meglio se una password per le app revocabile, creata per l'accesso dei client di posta.

Se il tuo provider pubblica le impostazioni, non provare a indovinare i nomi dei server a partire dal dominio. L'hosting della posta è spesso separato da quello del sito web, e un indirizzo su dominio personalizzato può avere un nome utente specifico del provider, diverso dall'indirizzo visibile.

Usa una **password per le app** ogni volta che il provider la supporta. È separata dalla password principale dell'account e si può revocare senza cambiare la password con cui accedi. Di solito i provider richiedono l'autenticazione a due fattori prima di lasciartene creare una. Alcuni richiedono anche di attivare prima l'accesso IMAP nelle impostazioni della posta.

MCPEmails include preimpostazioni per [iCloud](/connect/icloud), [Yahoo](/connect/yahoo), [Zoho](/connect/zoho) e [Yandex](/connect/yandex), oltre a un flusso dedicato per [Fastmail](/connect/fastmail), con accesso o password per le app. Anche per Zoho c'è Accedi con Zoho. Queste opzioni compilano per te host e porte già noti. Scegli **IMAP / SMTP** per un altro provider o per il tuo server di posta e inserisci i valori a mano. Vedi la [pagina di configurazione dell'IMAP generico](/connect/imap).

## Passaggio 1: collega la casella IMAP/SMTP

1. [Crea il tuo account MCPEmails o accedi](/signup), poi apri **Dashboard → Caselle → Collega casella**.
2. Seleziona il provider con il suo nome, se è presente. Altrimenti seleziona **IMAP / SMTP**.
3. Scegli **Inserisci le credenziali**. Controlla host e porte, poi inserisci la password della casella o la password per le app. Apri **Impostazioni avanzate** per un nome utente separato o per **Solo ricezione (IMAP)** se non hai un account SMTP.
4. Salva il collegamento. MCPEmails verifica la credenziale sul server IMAP prima di salvare la casella, quindi un accesso rifiutato o un endpoint TLS irraggiungibile danno errore qui, invece di saltare fuori più tardi in Claude.

Le normali impostazioni sicure sono IMAP \`993\`, poi SMTP \`465\` o \`587\`. Non sono intercambiabili: usa la porta e la modalità di sicurezza documentate dal provider. MCPEmails tratta la porta SMTP \`587\` come STARTTLS e le altre porte SMTP configurate come TLS implicito. Le connessioni che non supportano TLS vengono rifiutate.

## Passaggio 2: aggiungi MCPEmails come connettore di Claude

Dopo aver collegato la casella, indica MCPEmails a Claude:

1. In claude.ai apri **Personalizza → Connettori**.
2. Scegli **Aggiungi connettore** e inserisci \`https://mcpemails.com/api/mcp\`.
3. Seleziona **Connetti**, accedi a MCPEmails e approva solo i permessi che servono al tuo flusso di lavoro.

Per esempio, a un flusso che riassume le email servono lettura e ricerca, ma non invio o eliminazione. A un flusso di risposte serve l'accesso all'invio. La gestione delle cartelle e l'eliminazione, compreso lo spostamento nel Cestino, hanno scope propri, così puoi tenere fuori portata le azioni distruttive finché non servono davvero. Vedi la [guida passo passo per collegare Claude all'email](/blog/connect-claude-to-email) per i dettagli del flusso lato client.

Poi fai una piccola prova:

\`\`\`
Use inbox_list to find my IMAP inbox. List my five newest unread messages and summarize them. Do not send, move, or delete anything.
\`\`\`

Partire da \`inbox_list\` permette a Claude di ottenere l'\`inbox_id\` giusto invece di affidarsi a un UUID copiato.

## Che cosa può fare Claude via IMAP

Quando il collegamento funziona, Claude può:

- Elencare e leggere i messaggi, letti in tempo reale dal tuo provider.
- Cercare per mittente, destinatario, oggetto, testo del corpo, stato di lettura, contrassegno e date.
- Scaricare gli allegati supportati o estrarne il contenuto, entro i limiti di dimensione e formato documentati.
- Inviare nuovi messaggi via SMTP, oppure rispondere e inoltrare mantenendo il contesto del messaggio.
- Spostare, copiare, contrassegnare, archiviare e organizzare la posta nelle cartelle IMAP.
- Creare e gestire bozze, programmare messaggi e cercare contatti, dove lo strumento supporta l'operazione.
- Spostare la posta nel Cestino oppure, con \`permanent: true\`, cancellarla definitivamente su IMAP. Entrambe le azioni richiedono il permesso Elimina email (\`delete:email\`).

Quest'ultima capacità va usata con cautela. L'eliminazione definitiva su IMAP salta il Cestino e può essere irreversibile. MCPEmails espone l'eliminazione come uno strumento distruttivo a sé, e la richiesta di conferma dipende dal client MCP, ma conviene comunque concedere \`delete:email\` solo ai flussi di lavoro che ne hanno bisogno.

## Limiti importanti di IMAP

Un connettore IMAP copre molti casi, ma non rende identici tutti i provider.

- **Nessuna notifica push della posta in arrivo verso Claude:** gli strumenti MCP funzionano a richiesta e risposta, quindi nulla avvisa Claude quando arriva un messaggio. Un flusso di lavoro in chat controlla a intervalli, per esempio elencando la posta non letta. Il tuo codice può invece essere avvisato da un webhook per le nuove email, che i workspace Pro e Business aggiungono in Chiavi API.
- **La ricerca cambia in base al trasporto:** i filtri strutturati per mittente, oggetto, testo e data funzionano con tutti i provider, ma l'IMAP generico non supporta il filtro di ricerca \`has_attachment\`. La sintassi di ricerca nativa di un provider non è portabile.
- **Le cartelle non sono le etichette di Gmail:** IMAP sposta un messaggio da una cartella all'altra, mentre Gmail può applicare più etichette allo stesso messaggio. La differenza pratica è spiegata in [Etichette di Gmail e cartelle IMAP](/blog/gmail-labels-vs-imap-folders-ai-agents).
- **Per inviare serve SMTP:** un accesso IMAP che funziona dimostra che Claude raggiunge la posta in arrivo, non che host SMTP, porta o permesso di invio siano corretti. Prova con un messaggio in uscita innocuo prima di affidarti a un flusso di risposte.
- **Le regole del provider restano valide:** quote della casella, limiti di invio, limiti di connessioni simultanee, controlli antispam e restrizioni dell'amministratore continuano ad applicarsi.

## Risoluzione dei problemi di un collegamento IMAP con Claude

### "Autenticazione non riuscita" quando colleghi la casella

Controlla se il tuo provider richiede una password per le app e se il nome utente di accesso corrisponde al tuo indirizzo email. Verifica che l'autenticazione a due fattori e l'accesso IMAP siano attivi, se il provider li richiede. Copia di nuovo la password generata, senza spazi all'inizio o alla fine. Se l'indirizzo è su un dominio personalizzato, verifica se il nome utente di accesso è l'indirizzo email completo o un nome account separato.

### Il server va in timeout o TLS non funziona

Controlla che l'host sia scritto bene e usa le porte sicure documentate dal provider. Parti da IMAP \`993\`; per SMTP usa la \`465\` o la \`587\`, come indicato dal provider. Il nome host di un sito web, quello di un pannello di controllo o il dominio da solo non sono necessariamente un server di posta. Su un server privato, verifica anche che il firewall accetti connessioni dall'esterno della tua rete e che il certificato TLS corrisponda al nome host della posta.

### Claude legge ma non riesce a inviare

Le impostazioni IMAP funzionano, ma SMTP è una cosa a parte. Ricontrolla nome host e porta SMTP, verifica che la credenziale abbia accesso SMTP o "mail" e che il provider consenta l'invio autenticato per l'indirizzo del mittente. Le password per le app di Fastmail, per esempio, vanno create con accesso **Mail (IMAP/SMTP)** e non in sola lettura.

### Claude non trova la casella

Chiedi a Claude di chiamare di nuovo \`inbox_list\`. Se la casella non compare, controllane lo stato nella dashboard di MCPEmails e ricollegala se la password per le app è stata revocata o sostituita. Se la casella compare ma un'azione viene negata, ricollega il connettore di Claude o aggiorna la chiave API con lo scope necessario.

### I risultati della ricerca sono meno del previsto

Parti dai campi strutturati come \`from\`, \`subject\`, \`text\`, \`since\` e \`before\` e, quando serve, indica in quali cartelle cercare. Non copiare la sintassi degli operatori di Gmail in una ricerca IMAP generica aspettandoti lo stesso comportamento. Ricorda che con l'IMAP generico il filtro sulla presenza di allegati viene ignorato.

## Sicurezza: le credenziali restano fuori da Claude

MCPEmails salva il token OAuth o la password per le app IMAP che servono per le chiamate successive, cifrati a riposo con AES-256-GCM. Il normale contenuto della casella viene letto in tempo reale quando uno strumento è in esecuzione e non viene conservato tra una chiamata e l'altra. Il traffico usa TLS, e puoi revocare una password per le app presso il provider o scollegare la casella dalla dashboard.

Questo confine netto è il motivo principale per usare un ponte MCP invece di incollare le credenziali di posta in una chat o in una configurazione locale: Claude riceve capacità email delimitate dagli scope, non le chiavi della casella. Per i dettagli su conservazione dei dati e modello di minaccia, leggi [perché conta che "le email non vengono mai salvate"](/blog/why-email-never-stored-matters) e la [panoramica sulla sicurezza](/security).

## In breve

Un connettore IMAP per Claude è un collegamento a una casella IMAP/SMTP presentato a Claude sotto forma di strumenti MCP. Recupera le impostazioni sicure dei server, crea una password per le app revocabile, collega la casella in MCPEmails e aggiungi \`https://mcpemails.com/api/mcp\` in Claude. Prova prima l'accesso in sola lettura, aggiungi gli scope di invio o distruttivi solo a ragion veduta e, se il provider rifiuta il collegamento, segui i controlli della sezione qui sopra.

Vuoi provare? [Collega una casella IMAP](/signup?provider=imap), oppure usa la [guida alla configurazione specifica per provider](/blog/connect-icloud-fastmail-imap-to-claude) per i dettagli su iCloud e Fastmail.`,
};

export default translation;
