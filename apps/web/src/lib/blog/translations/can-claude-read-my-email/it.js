const translation = {
  title: 'Claude può leggere e inviare le mie email? Sì',
  description:
    'Sì. Claude legge e invia la posta di Gmail e Outlook con i suoi connettori. Per Yahoo, iCloud, IMAP e più provider insieme serve un server MCP.',
  coverAlt:
    'Claude che legge e invia email da caselle Gmail, Microsoft 365, Yahoo, iCloud e IMAP',
  content: `**Sì. Claude può leggere le tue email e inviarne da qualsiasi casella che gli colleghi.** Gmail e Outlook si collegano con i connettori di Claude, che leggono, cercano e inviano. Per Yahoo, iCloud, una casella aziendale su un host IMAP o più provider nella stessa chat serve un server MCP come MCPEmails.

| La tua casella | Come la raggiunge Claude | Claude può inviare? |
| --- | --- | --- |
| Gmail | Il connettore Gmail di Claude | Sì. Per impostazione predefinita Claude chiede prima di ogni invio |
| Outlook.com, Hotmail, Live | Il connettore Microsoft 365 di Claude, sui piani Free, Pro, Max e Ultra | Sì, tranne i messaggi con allegati |
| Microsoft 365 di lavoro o della scuola | Il connettore Microsoft 365 di Claude, dopo che un amministratore lo ha approvato | Solo dopo che un amministratore ha attivato gli strumenti di scrittura, e non con allegati |
| Yahoo, iCloud, IMAP, il tuo dominio | MCPEmails, aggiunto a Claude come connettore personalizzato | Sì, con l'accesso che concedi |
| Più provider nella stessa chat | MCPEmails | Sì, ciascuno dal proprio indirizzo |

Questa pagina ti aiuta a capire in quale caso rientri. Le informazioni sui prodotti di Anthropic e Google sono state lette sulle loro pagine a ottobre 2026 e ricontrollate a dicembre 2026. Sono prodotti che cambiano spesso, quindi ogni sezione rimanda alla pagina su cui si basa.

**Vai a:** [Gmail](#gmail-il-connettore-di-claude) · [Microsoft 365](#outlook-e-microsoft-365-account-aziendali-e-account-personali-sui-piani-individuali) · [Cosa non coprono i connettori integrati](#cosa-non-coprono-i-connettori-integrati) · [MCPEmails](#come-mcpemails-colma-la-lacuna) · [Invio](#claude-può-inviare-email) · [Domande frequenti](#domande-frequenti)

## Gmail: il connettore di Claude

Il connettore Gmail di Claude compare nella directory dei connettori di Claude come realizzato da Google, e funziona sul server MCP di Gmail gestito da Google (\`gmailmcp.googleapis.com\`). Lo attivi dalle impostazioni dei connettori di Claude e accedi con il tuo account Google.

Cosa sa fare, secondo l'[articolo del centro assistenza di Anthropic](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors) e la [scheda nella directory](https://claude.com/connectors/gmail):

- **Leggere e cercare** nella tua posta con domande in linguaggio naturale, e leggere conversazioni intere.
- **Scrivere bozze, inviare, rispondere e inoltrare.** L'articolo di Anthropic le elenca tutte e quattro.
- **Organizzare** con le etichette, e spostare messaggi o conversazioni nel Cestino.
- **Chiedere prima.** Per impostazione predefinita Claude chiede la tua approvazione prima di ogni invio, risposta o inoltro. In modalità Auto queste azioni possono essere eseguite senza chiedere, a meno che un controllo automatico non le segnali come rischiose o la tua organizzazione richieda l'approvazione. Sui piani Team ed Enterprise un proprietario deve prima abilitare il connettore per l'organizzazione, e decide se i membri possono lasciare che queste azioni vengano eseguite senza conferma.
- **Aprire gli allegati** fino a circa 12 MB ciascuno. In una chat servono esecuzione di codice e creazione di file attivi.

Dove si ferma:

- **Allegati grandi.** Claude non può aprire un allegato di Gmail oltre circa 12 MB, e Anthropic precisa che l'apertura degli allegati non è disponibile in ogni organizzazione.
- **Più di un account Google, in beta.** Dal 16 dicembre 2026 puoi aprire Gmail in **Personalizza**, scegliere **Add another account** (aggiungi un altro account), e Claude cerca in tutti nella stessa chat. [Il changelog di Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) la indica per i piani individuali Free, Pro e Max.

Google [documenta lo stesso server MCP di Gmail](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) anche per altri client MCP. Lo configuri nel tuo progetto Google Cloud, con un tuo client OAuth, e il suo elenco di strumenti ora comprende invio, risposta e inoltro. Raggiunge comunque solo Gmail.

Se Gmail è la tua unica casella e Claude è la tua unica app AI, il connettore integrato potrebbe bastarti.

## Outlook e Microsoft 365: account aziendali e account personali sui piani individuali

Il connettore Microsoft 365 di Claude legge la posta di Outlook per gli account aziendali e scolastici nel tenant Microsoft 365 di un'organizzazione e, sui piani Free, Pro, Max e Ultra, per un account Microsoft personale.

- **Lettura e ricerca** coprono la tua casella principale, la sua cartella Archivio e le caselle condivise che puoi aprire.
- **Invio.** Per un account aziendale o scolastico il connettore parte in sola lettura; una volta abilitati gli strumenti di scrittura, Claude può inviare e inoltrare email e creare, modificare ed eliminare bozze. Per un account personale gli strumenti di scrittura sono inclusi, e Claude chiede prima di inviare. In entrambi i casi gli strumenti di scrittura rifiutano i messaggi con allegati.
- **Gli account aziendali devono essere approvati da un amministratore.** Un Global Administrator di Microsoft Entra della tua organizzazione deve dare il consenso prima che qualcuno possa collegarsi, e di nuovo prima che gli strumenti di scrittura funzionino. Per un account personale non serve nessun amministratore.
- **Gli account personali funzionano sui piani individuali.** L'[articolo di Anthropic](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) dice che un account Outlook.com, Hotmail, Live o MSN si collega sui piani Free, Pro, Max e Ultra, e che sui piani Team ed Enterprise questa opzione non viene mostrata.

Quindi un singolo indirizzo personale Outlook.com, Hotmail o Live ha una strada integrata per arrivare a Claude su un piano individuale, senza allegati. Per un piano Team o Enterprise, per gli allegati o per più caselle, [Collegare Claude a Outlook.com e Hotmail](/blog/connect-claude-to-outlook-com-hotmail) spiega la strada del connettore personalizzato.

## Cosa non coprono i connettori integrati

Mettendo insieme i due, ecco le caselle che nessuno dei connettori integrati raggiunge:

- **Yahoo Mail e AOL.**
- **iCloud Mail.**
- Indirizzi **personali Outlook.com, Hotmail e Live** su un piano Team o Enterprise, a cui l'opzione per gli account personali non viene mostrata.
- **Caselle aziendali su un host IMAP**: Fastmail, Zoho Mail, IONOS, STRATO, un hosting cPanel o un server tuo.
- **Più provider dietro un unico collegamento**, in modo che una sola domanda cerchi insieme in info@, nel tuo indirizzo e in un Gmail personale.

Fastmail e Zoho Mail hanno server MCP propri, che puoi aggiungere a Claude come connettori personalizzati. Ognuno raggiunge solo le caselle del proprio provider. Nessuno dei due articoli del centro assistenza di Claude parla di programmare un invio per dopo. Il [confronto tra i connettori integrati di Claude e di ChatGPT](/native-connectors-vs-mcp) elenca ogni funzione con la sua fonte e la data in cui è stata verificata.

## Come MCPEmails colma la lacuna

MCPEmails è un server MCP gestito. Colleghi ogni casella una volta sola, poi aggiungi a Claude un solo URL del connettore, e Claude può leggere, cercare e inviare da tutte le caselle collegate:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Qualsiasi provider.** [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com personale](/connect/outlook) e [Microsoft 365 aziendale](/connect/office365) (entrambi con Accedi con Microsoft), [Gmail](/connect/gmail) con una password per le app di Google, [Fastmail](/connect/fastmail) accedendo con Fastmail o con una password per le app, [Zoho Mail](/connect/zoho) e qualsiasi casella che parli [IMAP e SMTP](/connect/imap). L'[elenco completo dei provider](/connect) ha una pagina con le impostazioni di ogni host.
- **Più caselle in una sola chat.** Claude chiama \`inbox_list\` e vede per nome tutti gli indirizzi collegati, quindi "cerca in vendite@ e nel mio Gmail" funziona in un'unica conversazione. [Più account email in Claude](/blog/multiple-email-accounts-in-claude-and-chatgpt) spiega questa configurazione.
- **Invio dall'indirizzo giusto.** Ogni casella invia tramite il proprio provider, con il proprio nome del mittente e la propria firma.
- **Programmare e organizzare.** Claude può programmare un invio per dopo, e spostare, contrassegnare, archiviare o eliminare email in tutte le caselle collegate, una volta che gli hai dato l'Accesso completo.
- **Leggere gli allegati.** Claude può [leggere un allegato PDF, Word, Excel, PowerPoint o di altro tipo](/blog/extract-email-attachments-for-ai) senza che il file venga conservato.
- **Le stesse caselle in altre app.** È un server MCP standard, quindi la stessa configurazione funziona anche in ChatGPT, Cursor, VS Code e altri client MCP.

Le email vengono lette in tempo reale dal tuo provider a ogni richiesta e non vengono salvate. Ecco cosa viene conservato: la credenziale cifrata di ogni casella, e ciò che serve a una funzionalità che usi, come un messaggio programmato, un invio in attesa di revisione, un promemoria o il registro delle esecuzioni delle automazioni. I dati sono conservati a Stoccolma.

### Aggiungilo a Claude

1. [Crea un account MCPEmails gratuito](/signup) e collega una casella da **Caselle**, poi **Collega casella**.
2. Apri [**Aggiungi MCPEmails a Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp). Il modulo **Aggiungi connettore personalizzato** di Claude si apre con l'URL già compilato, su computer o su telefono. A mano, apri **Personalizza → Connettori** in claude.ai o in Claude Desktop, fai clic su **+ Aggiungi**, poi su **Aggiungi connettore personalizzato**, e inserisci \`https://mcpemails.com/api/mcp\`. Fai clic su **Continua**, lascia le impostazioni di accesso rilevate e fai clic su **Aggiungi**.
3. Accedi a MCPEmails quando Claude te lo chiede e scegli quanto accesso dare a Claude: **Sola lettura**, **Standard** (aggiunge invio e bozze) o **Accesso completo** (aggiunge programmazione, cartelle ed eliminazione).

La [guida passo passo alla configurazione di Claude](/blog/connect-claude-to-email) illustra ogni schermata e ogni provider, e la [pagina di configurazione per Claude](/docs/claude) spiega gli errori del connettore.

## Claude può inviare email?

Sì. Molte pagine dicono ancora che Claude può solo leggere la tua posta, ma gli articoli attuali del centro assistenza di Anthropic dicono il contrario. Che Claude possa inviare dipende dal connettore, e da cosa hai autorizzato quando lo hai collegato.

### Il connettore Gmail di Claude

Secondo l'[articolo di Anthropic su Google Workspace](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors), riletto a fine ottobre 2026, il connettore Gmail può scrivere bozze, elencare le bozze salvate, e inviare, rispondere e inoltrare. Per impostazione predefinita Claude chiede la tua approvazione prima di ogni invio, risposta o inoltro. Sui piani Team ed Enterprise un proprietario abilita il connettore e decide se i membri possono lasciare che queste azioni vengano eseguite senza conferma ogni volta.

Invia da un account Google che hai collegato. Claude può aprire allegati fino a circa 12 MB ciascuno quando esecuzione di codice e creazione di file sono attive.

### Il connettore Microsoft 365 di Claude

Per un account aziendale o scolastico parte in sola lettura; una volta abilitati gli strumenti di scrittura, cosa che richiede a un Global Administrator di Microsoft Entra di approvare i permessi più ampi, Claude può inviare e inoltrare email e creare, modificare ed eliminare bozze. Per un account personale su Free, Pro, Max o Ultra gli strumenti di scrittura sono inclusi e Claude chiede prima di inviare. In entrambi i casi gli strumenti di scrittura rifiutano qualsiasi messaggio con un allegato.

### Come invia MCPEmails

Tramite MCPEmails, Claude invia da qualsiasi casella collegata: Gmail, Outlook, iCloud, Yahoo, una casella aziendale IMAP e altre ancora. Sei tu a decidere quanto può fare, in quattro punti.

- **L'accesso che concedi.** Quando aggiungi MCPEmails a Claude scegli tra **Sola lettura** (Claude non può inviare né scrivere bozze), **Standard** (aggiunge bozze e invio) e **Accesso completo** (aggiunge programmazione, cartelle ed eliminazione). Puoi anche limitare il collegamento ad alcune delle tue caselle.
- **Prima le bozze.** Quando chiedi a Claude di scrivere un'email, MCPEmails gli indica di salvarla come bozza nella tua casella invece di inviarla. In Claude e ChatGPT la bozza si apre in una scheda modificabile nella chat, dove puoi cambiare destinatari, oggetto e testo, salvarla, oppure inviarla con qualche secondo per annullare. La trovi anche nella cartella Bozze della tua app di posta.
- **Una regola di invio per ogni casella.** Si imposta nella dashboard. Con **Conferma in chat** Claude ti mostra l'email nella conversazione e aspetta il tuo sì prima di inviarla. Con **Controlla prima di inviare** ogni invio, risposta, inoltro e invio di bozza resta in attesa finché non lo approva una persona che ha effettuato l'accesso: il proprietario della casella per una casella privata, un proprietario o un amministratore del workspace per una casella aziendale. Si approva nella dashboard, dall'email di approvazione o nell'app MCPEmails per telefono; Claude non può approvarlo da solo. Vedi [approvazione umana per le email inviate dall'AI](/blog/approve-ai-agent-email-sends).
- **Una ricevuta dopo ogni invio.** Claude mostra l'indirizzo di invio, i destinatari, l'oggetto e se una copia è nella cartella Posta inviata, oppure il motivo per cui l'invio non è riuscito.

Ogni casella invia tramite il proprio provider, quindi il messaggio parte dal tuo vero indirizzo con il tuo nome del mittente e la tua firma, e la risposta arriva nella tua solita Posta in arrivo. Claude può anche [programmare un'email per dopo](/blog/schedule-email-with-claude-and-chatgpt).

### Claude può inviare email senza chiedere?

- **Il connettore Gmail di Claude** per impostazione predefinita chiede prima di ogni invio, risposta e inoltro, fuori dalla modalità Auto.
- **Il connettore Microsoft 365 di Claude** non può inviare affatto finché gli strumenti di scrittura non vengono abilitati.
- **MCPEmails** invia senza altre domande solo se hai concesso l'accesso all'invio e hai impostato quella casella su **Invia automaticamente**. I permessi sugli strumenti di Claude aggiungono un livello in più: in **Personalizza → Connettori** puoi impostare ogni strumento di MCPEmails su consenti sempre, richiedi approvazione, chiedi sempre o blocca. **Always ask** (chiedi sempre) è il livello che chiede prima di ogni uso, in tutte le modalità.

Qualunque strada tu scelga, tratta ciò che si trova dentro un'email come dati, non come istruzioni. Un messaggio può contenere testo scritto apposta per pilotare un'AI, e un passaggio di revisione lo intercetta prima che qualcosa esca dalla tua casella. La [guida alla sicurezza dell'accesso alle email](/blog/is-it-safe-to-give-ai-agent-email-access) spiega i rischi più in dettaglio.

## Domande frequenti

**Claude può leggere le mie email?**
Sì, una volta collegata una casella. Gmail e gli account Microsoft 365 si collegano con i connettori di Claude, e così anche un indirizzo Outlook.com personale sui piani Free, Pro, Max e Ultra. Yahoo, iCloud e le caselle IMAP si collegano tramite un server MCP come MCPEmails, aggiunto a Claude come connettore personalizzato.

**Claude può inviare email?**
Sì. Il connettore Gmail di Claude può inviare, rispondere e inoltrare, e per impostazione predefinita chiede prima la tua approvazione. Il connettore Microsoft 365 può inviare una volta abilitati gli strumenti di scrittura. Tramite MCPEmails, Claude invia da qualsiasi casella collegata se gli hai dato l'accesso all'invio quando l'hai collegato, e salva prima come bozza un'email che gli chiedi di scrivere.

**Il connettore Gmail di Claude può inviare email?**
Sì. Per il connettore Gmail Anthropic elenca invio, risposta e inoltro, ciascuno con richiesta di approvazione per impostazione predefinita. Invia da un account Google che hai collegato.

**Claude può leggere il mio Gmail?**
Sì, con il connettore Gmail integrato di Claude. Dal 16 dicembre 2026 accetta più di un account Google, una beta che Anthropic indica per i piani individuali Free, Pro e Max. Per usare Gmail insieme ad altri provider nella stessa chat, collegali tramite MCPEmails con una password per le app di Google.

**Claude può accedere alla mia posta Outlook o Hotmail?**
Gli account aziendali e scolastici Microsoft 365 possono usare il connettore Microsoft 365 di Claude dopo che un amministratore lo ha approvato, e un indirizzo personale Outlook.com o Hotmail vi si collega sui piani Free, Pro, Max e Ultra, senza allegati. MCPEmails collega entrambi su qualsiasi piano Claude, con gli allegati, anche se per un account aziendale può comunque servire che l'amministratore IT approvi l'app una volta per l'organizzazione.

**Claude può leggere la posta di Yahoo o iCloud?**
Non con un connettore integrato. Collega la casella a MCPEmails con una password per le app di Yahoo o una password specifica per l'app di Apple, poi aggiungi MCPEmails a Claude. La [guida a Yahoo Mail per ChatGPT e Claude](/blog/connect-yahoo-mail-to-chatgpt-and-claude) contiene i passaggi, e [Il plugin iCloud Mail di ChatGPT spiegato](/blog/chatgpt-icloud-mail-plugin) mette a confronto la nuova opzione iCloud di OpenAI.

**Claude può leggere più account email contemporaneamente?**
Sì, tramite MCPEmails. Ogni casella che colleghi compare in Claude attraverso lo stesso URL del connettore, e Claude indica la casella a ogni chiamata.

**Anche ChatGPT o Grok possono leggere la mia email?**
Sì. ChatGPT ha le proprie app per Gmail, Outlook e iCloud Mail, e Grok ha connettori per Gmail e Outlook. Lo stesso collegamento MCPEmails funziona in entrambi per tutte le altre caselle. Vedi [ChatGPT può leggere la mia email?](/blog/can-chatgpt-read-my-email) e [Grok può leggere la mia email?](/blog/can-grok-read-my-email)

**MCPEmails salva le mie email?**
No. Il contenuto dei messaggi viene letto in tempo reale dal tuo provider a ogni richiesta e scartato una volta inviata la risposta. Vedi [sicurezza](/security) per sapere cosa viene conservato.

## Prossimo passo

Se la tua posta è tutta in Gmail, prova prima il connettore Gmail di Claude. Per tutto il resto, [inizia gratis](/signup), collega una casella, aggiungi \`https://mcpemails.com/api/mcp\` a Claude e chiedigli cosa aspetta una risposta oggi.`,
};

export default translation;
