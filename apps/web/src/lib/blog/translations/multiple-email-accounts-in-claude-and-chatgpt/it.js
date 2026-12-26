const translation = {
  title: 'Collegare più account Gmail a Claude e ChatGPT',
  description:
    'Collega più account Gmail a Claude con Add another account. Quando basta il connettore di Claude e quando conviene un connettore MCP per tutte le caselle.',
  coverAlt:
    'Più account email personali e di lavoro collegati a Claude e ChatGPT tramite un solo connettore MCP',
  content: `**Sì, puoi collegare più account Gmail a Claude.** Dal 16 dicembre 2026 il connettore Gmail di Claude accetta più di un account Google: in **Personalizza** apri **Gmail** e scegli **Add another account** (aggiungi un altro account). Il plugin Gmail di ChatGPT lo fa da agosto 2026. Se tutte le tue caselle sono account Gmail, non ti serve altro.

Questa guida parte da quei passaggi. Poi tratta ciò che i connettori integrati lasciano fuori: il tuo indirizzo, info@, vendite@ e la casella delle fatture presso provider diversi, con la risposta in una sola chat e in entrambi gli assistenti.

**Vai a:** [Più account Gmail in Claude](#collegare-più-account-gmail-a-claude) · [Connettori integrati](#cosa-fanno-i-connettori-integrati) · [Un solo connettore per tutte le caselle](#un-solo-connettore-per-tutte-le-caselle) · [Configurazione in Claude](#aggiungilo-a-claude) · [Configurazione in ChatGPT](#aggiungilo-a-chatgpt) · [Piani](#quante-caselle-collega-ogni-piano)

## Collegare più account Gmail a Claude

1. In Claude apri **Personalizza** e poi **Gmail**.
2. Scegli **Add another account** (aggiungi un altro account) e accedi con l'account Google successivo.
3. In una chat chiedi su tutti insieme, per esempio "cerca la fattura di Hetzner nel mio Gmail di lavoro e in quello personale".

[Il changelog di Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) la indica come beta per i piani individuali Free, Pro e Max, su claude.ai, nell'app desktop, su iOS e Android. Lo stesso passaggio aggiunge altri account Google Calendar e Google Drive.

**Per chi è sufficiente.** Per chi ha tutta la posta in Gmail e la vuole solo in Claude. Non c'è niente da installare.

**Quando MCPEmails è più adatto:**

- **Gmail accanto ad altri provider.** Outlook.com, iCloud, Yahoo o una casella aziendale su un dominio proprio o su qualsiasi host IMAP, nella stessa chat di Gmail.
- **Le stesse caselle in ogni assistente.** Un solo collegamento funziona in Claude, ChatGPT, Cursor e altri client MCP.
- **Più controllo sugli invii.** Un invio può attendere la tua approvazione su mcpemails.com, fuori dalla chat. Un collegamento può essere in sola lettura. Gli invii si possono programmare per più tardi.

## Cosa fanno i connettori integrati

Entrambi gli assistenti hanno i propri connettori per la posta, e sono cambiati in fretta: ecco com'era la situazione a dicembre 2026.

- **ChatGPT.** Da fine agosto 2026 i suoi plugin per Gmail, Google Calendar e Contatti Google accettano più di un account sui piani Plus, Pro, Business ed Enterprise, quindi un Gmail personale e uno di lavoro possono stare nella stessa conversazione. A settembre OpenAI ha esteso gli account multipli ad altri plugin. Se tutte le tue caselle sono account Google, il plugin di ChatGPT potrebbe bastarti.
- **Claude.** Dal 16 dicembre 2026 il connettore Gmail accetta più di un account Google, in beta sui piani individuali Free, Pro e Max. I [passaggi sono qui sopra](#collegare-più-account-gmail-a-claude).

Nessuno dei due, però, è pensato per la casella che un'azienda usa davvero sul proprio dominio quando quel dominio non è su Google o Microsoft: IONOS, Zoho Mail, Namecheap Private Email, STRATO, Migadu, un hosting cPanel o un server tuo. Queste caselle parlano IMAP e SMTP, e per raggiungerle serve qualcosa che parli IMAP. [Come collegare qualsiasi account email a Claude o ChatGPT](/blog/connect-any-email-to-claude-and-chatgpt) elenca tutte le strade possibili, compresi gli altri servizi gestiti e quelli in self-hosting.

## Un solo connettore per tutte le caselle

MCPEmails è un server MCP gestito. Colleghi ogni casella una volta sola, e il tuo client AI le raggiunge tutte da un unico URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Qualsiasi combinazione di provider.** Gmail e Google Workspace (password per le app di Google), Outlook e Microsoft 365 (Accedi con Microsoft), iCloud, Fastmail, Yahoo, Zoho, Yandex e qualsiasi casella che parli IMAP e SMTP. C'è una pagina per ogni provider in [connect](/connect), tra cui [IONOS](/connect/ionos), [Zoho Mail](/connect/zoho), [Namecheap](/connect/namecheap), [STRATO](/connect/strato), [Migadu](/connect/migadu), [Google Workspace](/connect/google-workspace) e [Microsoft 365](/connect/office365).
- **Le stesse caselle in entrambi gli assistenti.** È un server MCP standard, quindi lo stesso collegamento funziona in Claude e in ChatGPT, e anche in Cursor, VS Code e altri client MCP. Aggiungi una casella una volta e la vedono tutti i client.
- **L'agente sa distinguere le caselle.** Chiama \`inbox_list\` e riceve tutti gli indirizzi collegati, ciascuno con il suo nome visualizzato. Ogni altro strumento indica la casella su cui agisce, quindi ti basta dire "in vendite@" con parole tue.
- **Le risposte partono dall'indirizzo giusto.** Ogni casella invia tramite il proprio provider o server SMTP, con il proprio nome del mittente e la propria firma. Una risposta a una conversazione in assistenza@ parte da assistenza@.

Le email lette da un assistente vengono recuperate in tempo reale a ogni richiesta e non vengono salvate. Si conserva solo ciò che deve aspettare o che serve a una funzionalità che attivi, come un messaggio che programmi per dopo o un invio in attesa della tua approvazione.

## Collega le caselle

Nella dashboard di MCPEmails apri **Caselle**, poi **Collega casella**, una volta per ogni casella:

- **Casella aziendale su dominio proprio.** Scegli **IMAP** e digita l'indirizzo. I provider più diffusi vengono riconosciuti dall'indirizzo, e un dominio Google Workspace dai suoi record di posta, quindi le impostazioni si compilano da sole. Usa la password o la password per le app richiesta dal tuo provider.
- **Gmail o Google Workspace.** Una password per le app di Google via IMAP. Google la offre solo dopo che hai attivato la verifica in due passaggi, e su Workspace l'amministratore può disattivare le password per le app e IMAP.
- **Outlook o Microsoft 365.** Accedi con Microsoft. Per un account aziendale o scolastico può servire che l'amministratore IT approvi l'app una volta per tutta l'organizzazione.

Dai a ogni casella un nome visualizzato chiaro, per esempio "Acme Vendite" invece di "lavoro2". È ciò che l'agente legge per distinguerle, ed è il nome che vedono i destinatari.

## Aggiungilo a Claude

In claude.ai o in Claude Desktop:

1. Apri **Personalizza → Connettori**.
2. Fai clic su **+ Aggiungi**, poi su **Aggiungi connettore personalizzato**. Chiamalo MCPEmails, incolla \`https://mcpemails.com/api/mcp\` e fai clic su **Continua**.
3. Lascia le impostazioni di accesso rilevate, fai clic su **Aggiungi**, accedi a MCPEmails e approva.
4. In una chat fai clic su **+** in basso a sinistra, scegli **Connettori** e attiva MCPEmails.

Il piano Free di Claude consente un solo connettore personalizzato, mentre Pro e Max non hanno limiti. Su Team ed Enterprise lo aggiunge un Owner (proprietario) in **Impostazioni organizzazione → Connettori**, e i membri fanno clic su **Connetti** in **Personalizza → Connettori**.

A questo punto tutte le caselle che hai collegato sono disponibili. I dettagli sono nella [guida per Claude](/blog/connect-claude-to-email).

Per due account Outlook di lavoro, vedi [come collegare più account Microsoft 365 a Claude](/blog/multiple-microsoft-365-accounts-in-claude). La guida include una prova per ogni indirizzo e un percorso a parte per le caselle delegate.

## Aggiungilo a ChatGPT

**La strada più rapida: la directory dei plugin.** Dal 16 novembre 2026 MCPEmails è nella directory dei plugin di ChatGPT con il nome **Any Mailbox**. In ChatGPT apri **Plugins**, cerca Any Mailbox, fai clic su **Install plugin** (Installa plugin), poi su **Connect** (Collega), e accedi a MCPEmails. Any Mailbox si installa su tutti i piani ChatGPT, compresi Free, Go e Plus. In un workspace Business o Enterprise un amministratore potrebbe doverlo consentire prima. Se il tuo workspace non lo consente, aggiungi un server MCP personalizzato con i passaggi qui sotto.

Con un piano ChatGPT a pagamento puoi aggiungere un server MCP personalizzato su chatgpt.com dal browser; dall'app per dispositivi mobili non si può. La pagina di assistenza di OpenAI indica Business ed Enterprise/Edu, dove lo aggiunge un amministratore o un proprietario per tutto il workspace, e i soli strumenti di lettura e recupero su Pro; Go e Plus non sono menzionati.

1. Apri **Plugins**, poi **Personal** (Personali), fai clic su **Add** (Aggiungi) in alto a destra e scegli **Add custom MCP server** (Aggiungi server MCP personalizzato).
2. Chiamalo MCPEmails, incolla \`https://mcpemails.com/api/mcp\` sotto **Connection** (Connessione), scegli **OAuth**, spunta **I understand and want to continue** (Ho capito e voglio continuare) e fai clic su **Create as a plugin** (Crea come plugin).
3. Accedi con MCPEmails e approva.
4. In una chat digita **@** e scegli MCPEmails. La scelta vale per quel messaggio, quindi menzionalo di nuovo con @ quando un messaggio successivo ha bisogno della tua posta.

La [guida per ChatGPT](/blog/connect-chatgpt-to-email) spiega i menu e gli errori più comuni.

## Prompt che usano più caselle

> Controlla vendite@ e info@ ed elenca tutte le richieste di questa settimana a cui nessuno ha risposto. Un unico elenco, con l'indicazione della casella da cui arriva ogni richiesta. Non inviare e non spostare nulla.

> Trova la fattura di Hetzner di agosto. Cerca in tutte le caselle collegate e dimmi in quale si trova.

> Prepara una bozza di risposta da assistenza@ all'ultimo reclamo per una consegna. Fammela vedere prima di inviarla.

Con Pro e Business una sola chiamata può cercare in tutte le caselle insieme. Con Free e Personal una chiamata raggiunge una sola casella, quindi "cerca in tutte le caselle" significa che l'agente esegue la ricerca una volta per casella e poi unisce i risultati. Chiedi un unico elenco, altrimenti potresti ricevere un resoconto per ogni account. [Gestire più account email con l'AI](/blog/manage-multiple-email-accounts-with-ai) approfondisce come delimitare le richieste, l'identità del mittente e la revisione per singola casella.

## L'ultima parola sull'invio resta a una persona

Imposta la **Regola di invio** di una casella su **Controlla prima di inviare** e ogni invio, risposta, inoltro, invio di bozza e invio programmato da quella casella aspetta un'approvazione con accesso effettuato: nella pagina **Approvazioni** della dashboard, dall'email di approvazione o nell'app MCPEmails per telefono. Si imposta casella per casella, quindi gli invii dalla casella delle fatture possono restare in attesa di approvazione mentre dalla tua partono liberamente. È inclusa in tutti i piani, anche in Free. Vedi [approvazione umana per le email inviate dall'AI](/blog/approve-ai-agent-email-sends).

## Quante caselle collega ogni piano

- **Free:** una casella.
- **Personal:** alcune caselle, per una sola persona.
- **Pro:** più caselle, sempre con un solo accesso.
- **Business:** un pacchetto di caselle incluse, con un prezzo per ogni casella in più, ed è il piano per quando una seconda persona ha bisogno di un accesso tutto suo.

Un'azienda con info@, vendite@ e fatture@ più il tuo indirizzo fa quattro caselle, e quindi il piano Pro. Il numero di caselle e i prezzi aggiornati sono nella [pagina dei prezzi](/pricing), e [MCPEmails per le aziende](/for/business) mostra come una sola persona gestisce tutte le caselle aziendali da un unico agente.

Se due persone rispondono a support@, [assegna a ciascuna i propri permessi sulla casella](/blog/shared-inbox-chatgpt-claude).

## Domande frequenti

**Come collego più account Gmail a Claude?**
In Claude apri **Personalizza**, poi **Gmail**, scegli **Add another account** (aggiungi un altro account) e accedi con l'account Google successivo. Anthropic la indica come beta per i piani individuali Free, Pro e Max.

**Claude può usare più di un account email alla volta?**
Sì. Il connettore Gmail di Claude accetta più account Google. Per altri provider, o un insieme misto, collega ogni casella a MCPEmails, aggiungi un solo connettore personalizzato a Claude, e Claude le vede tutte e indica la casella a ogni chiamata.

**ChatGPT può usare più di un account email?**
Il suo plugin per Gmail ora accetta più account Google. Per le caselle che non sono su Google, come un indirizzo aziendale su IONOS, Zoho o un hosting cPanel, installa MCPEmails come plugin Any Mailbox e avrai a disposizione tutte le caselle collegate.

**Mi serve un connettore diverso per ogni casella?**
No. Un solo URL del connettore copre tutte le caselle del tuo workspace MCPEmails, e lo stesso URL funziona in Claude, ChatGPT e negli altri client MCP.

**Una risposta partirà dall'indirizzo giusto?**
Sì. Ogni casella invia tramite il proprio provider o server di posta, con il proprio nome visualizzato e la propria firma. Per inviare da un altro indirizzo su una casella IMAP, aggiungilo nelle impostazioni di quella casella nella dashboard e verificalo con il codice che ricevi via email a quell'indirizzo. Outlook invia dall'indirizzo collegato, e un indirizzo mittente non verificato viene rifiutato.

**Le email di tutti questi account vengono salvate?**
Quelle lette da un assistente no: vengono recuperate in tempo reale dal tuo provider a ogni richiesta e poi scartate. Di ogni casella viene conservata la credenziale cifrata, più ciò che serve a una funzionalità che attivi, come un messaggio programmato. Vedi [sicurezza](/security).

## Prossimo passo

[Inizia gratis](/signup) con la casella che usi di più, aggiungi il connettore MCPEmails a Claude o ChatGPT e chiedi cosa aspetta una risposta oggi. Aggiungi le altre caselle quando vuoi una sola risposta invece di tante.`,
};

export default translation;
