const translation = {
  title: "Cos'è una password per le app e dove crearla",
  description:
    "Cos'è una password per le app, perché serve a client di posta e connettori AI, dove crearla su Gmail, iCloud, Yahoo, AOL, Fastmail e Zoho e come revocarla.",
  coverAlt: "Una password per le app che collega una casella di posta a un agente AI tramite MCPEmails",
  content: `Una **password per le app** è una password separata che il tuo provider di posta genera per una singola app, in modo che quell'app possa accedere alla tua casella senza la vera password del tuo account. La crei nelle impostazioni di sicurezza dell'account, la incolli una volta nel client di posta o nel connettore e la elimini quando vuoi togliere l'accesso a quella sola app. La tua password normale, e tutte le altre app, continuano a funzionare.

Se stai collegando una casella a Thunderbird, ad Apple Mail o a un agente AI tramite un server MCP come MCPEmails, una password per le app mancante o sbagliata è il motivo più frequente per cui l'accesso non riesce. Questa guida spiega cos'è una password per le app, perché serve ai client IMAP, dove si trova il generatore presso ciascuno dei principali provider e come revocarla.

**Vai a:** [Dove crearla](#dove-creare-una-password-per-le-app-con-ogni-provider) · [Come revocarla](#come-revocare-una-password-per-le-app) · [Note sulla sicurezza](#note-sulla-sicurezza) · [Domande frequenti](#domande-frequenti)

## Cos'è una password per le app?

Una password per le app è una credenziale lunga, generata in modo casuale, legata al tuo account email ma emessa per una sola applicazione. Tre cose la distinguono dalla password che digiti nella webmail:

- **La genera il provider.** Non la scegli tu. Google produce un codice di 16 caratteri, Apple ne mostra uno nel formato \`abcd-efgh-ijkl-mnop\`, e quasi tutti i provider lo mostrano una volta sola.
- **Sostituisce la tua password dove non si può chiedere un secondo fattore.** I client di posta si collegano via IMAP (lettura) e SMTP (invio), e questi protocolli non possono mostrare una richiesta di autenticazione a due fattori. Con una password per le app il provider lascia entrare un client di questo tipo senza indebolire l'accesso dal web.
- **Si può revocare da sola.** Eliminala e a perdere l'accesso è solo l'app che la usava. Nel resto dell'account non cambia nulla.

Google la descrive come un passcode di 16 cifre che autorizza un'app o un dispositivo ad accedere al tuo Account Google (in pratica il codice è di 16 lettere). Apple chiama la stessa cosa **password specifica per l'app**, Zoho **application-specific password**, GMX e WEB.DE **App-Passwort**. Sono tutti nomi dello stesso concetto.

## Perché serve ai client IMAP e ai connettori AI

Molti provider di posta non accettano più la tua password normale da un'app di posta di terze parti, soprattutto una volta attivata l'autenticazione a due fattori. Un client di posta desktop, l'app di posta integrata nel telefono o un server che legge la posta per conto tuo parlano tutti IMAP e SMTP, e presso Google, Apple, Yahoo, AOL, Fastmail e Yandex la credenziale accettata da questi protocolli è una password per le app.

Un connettore AI si trova esattamente nella stessa situazione. Quando Claude o ChatGPT lavora con la tua casella tramite [un server MCP per le email](/blog/what-is-an-mcp-email-server), non è l'AI ad accedere alla tua casella. Lo fa il server MCP, via IMAP e SMTP, proprio come farebbe Thunderbird. Quindi per iCloud, Yahoo, AOL, Fastmail, Gmail e provider simili al server serve una password per le app, mentre il client AI riceve solo un token con permessi limitati valido per il server. La [guida a OAuth e chiavi API per l'accesso alle email](/blog/oauth-vs-api-keys-ai-email-access) spiega questo secondo livello.

L'errore tipico è incollare la password che usi sul sito del provider. È il motivo più frequente per cui un'app di posta o un connettore AI non riesce ad accedere. Le password per le app generate hanno una forma riconoscibile, quindi il modulo di collegamento di MCPEmails controlla ciò che incolli per Gmail, iCloud, Yahoo, Yandex e Fastmail e ti avvisa prima che il tentativo arrivi al provider, che altrimenti lo conterebbe come un accesso non riuscito. Se sei sicuro che il valore sia giusto, premi di nuovo Collega e viene inviato comunque.

## Dove creare una password per le app con ogni provider

Ogni voce qui sotto dice dove si trova il generatore e cosa va attivato prima. La pagina di configurazione collegata per ciascun provider contiene le impostazioni IMAP e SMTP e tutti i passaggi.

- **Gmail e Google Workspace:** attiva la verifica in due passaggi, poi creane una su \`myaccount.google.com/apppasswords\`. Il codice è di 16 lettere mostrate in quattro gruppi; gli spazi non contano. Google elenca tre casi in cui l'opzione manca: alcuni account di lavoro, della scuola o di altre organizzazioni (su Workspace dipende da un'impostazione del tuo amministratore), la Protezione avanzata e la verifica in due passaggi configurata solo con token di sicurezza. Configurazione: [Gmail](/connect/gmail), [Google Workspace](/connect/google-workspace).
- **iCloud Mail:** l'autenticazione a due fattori è obbligatoria. Su \`account.apple.com\` apri **Accesso e sicurezza**, poi **Password specifiche per le app**, e generane una. Puoi averne fino a 25 attive contemporaneamente. Configurazione: [iCloud Mail](/connect/icloud).
- **Yahoo Mail:** nella pagina **Account Security** (Sicurezza dell'account) di Yahoo, sotto **External connections** (Connessioni esterne), scegli **Create app password** (Crea password per le app), dalle un nome e generala. Configurazione: [Yahoo Mail](/connect/yahoo), e [usare Yahoo Mail in ChatGPT e Claude](/blog/connect-yahoo-mail-to-chatgpt-and-claude).
- **AOL Mail:** nella pagina **Account Security** di AOL scegli **Generate app password** (Genera password per le app; alcuni account mostrano **Generate and manage app passwords**), poi **Get Started** (Inizia), dalle un nome e generala. AOL chiede di farlo in un browser che usi da diversi giorni per accedere ad AOL Mail, non in una finestra di navigazione privata. Una password per le app di Yahoo non apre una casella AOL, anche se i due servizi girano sulla stessa piattaforma. Configurazione: [AOL Mail](/connect/aol).
- **verizon.net:** Verizon ha dismesso il suo servizio di posta e le caselle verizon.net rimaste oggi sono account AOL, quindi crei una password per le app di **AOL** e accedi con il tuo indirizzo verizon.net completo. Configurazione: [verizon.net](/connect/verizon).
- **Fastmail:** vai in **Settings**, **Privacy & Security**, **Connected apps & API tokens**, **Manage app passwords and access**, **New app password**. Lascia il livello di accesso predefinito, **Mail, Contacts & Calendars**; una password limitata a Files non può accedere alla posta. Il piano Basic di Fastmail non permette di creare password per le app. MCPEmails offre anche l'accesso con Fastmail, che non ne richiede. Configurazione: [Fastmail](/connect/fastmail).
- **Zoho Mail:** MCPEmails offre **Accedi con Zoho**, che non richiede una password per le app. In entrambi i casi il tuo piano Zoho deve includere IMAP, che Zoho Mail Free non prevede. Se usi la password, per prima cosa abilita **IMAP Access** in Zoho Mail sotto **Settings**, **Mail Accounts**. Senza autenticazione a due fattori funziona la tua password di Zoho; con l'autenticazione a due fattori, l'accesso federato (per esempio l'accesso con Google) o SAML, crea una application-specific password nel tuo account Zoho e usa quella. Configurazione: [Zoho Mail](/connect/zoho).
- **Yandex Mail:** abilita IMAP sotto **Mail clients** nelle impostazioni di Yandex Mail, poi nella pagina di sicurezza su \`id.yandex.com\` apri **App passwords** e creane una per un client di posta. Yandex la mostra una volta sola. Configurazione: [Yandex Mail](/connect/yandex).
- **GMX:** prima attiva l'accesso **POP3/IMAP** nelle impostazioni email. Con l'autenticazione a due fattori attiva, crea una App-Passwort in **Account verwalten**, **Login & Sicherheit**, **App-Passwörter (für externe Apps)**, **Neues App-Passwort erstellen**. GMX la mostra una volta sola. Senza, prova prima la tua normale password di GMX; se viene ancora rifiutata, crea comunque una App-Passwort. Configurazione: [GMX](/connect/gmx).
- **WEB.DE:** come per GMX: abilita l'accesso **POP3/IMAP** e, se l'autenticazione a due fattori è attiva o la tua normale password viene rifiutata, crea una App-Passwort nello stesso punto. Configurazione: [WEB.DE](/connect/web-de).
- **Outlook.com, Hotmail e Live:** nessuna password per le app. Microsoft dice che l'autenticazione di base, cioè l'accesso con password su cui si reggono le password per le app, non è più disponibile per nessun account Outlook dal 16 settembre 2024, quindi una password per le app non può aprire la casella. MCPEmails collega questi account con **Accedi con Microsoft** tramite Microsoft Graph. Configurazione: [Outlook.com](/connect/outlook); gli account aziendali sono trattati nella [guida a Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp).

Tutto il resto, come una casella presso il tuo web host o sul tuo dominio, segue lo stesso schema: genera una password per le app se il provider la offre, altrimenti usa la password della casella, e inserisci a mano le impostazioni dell'host. La [pagina IMAP generica](/connect/imap) e l'[elenco completo dei provider](/connect) coprono questi casi.

## Come crearne una e collegare la casella

I passaggi sono gli stessi ovunque, cambiano solo i nomi dei menu:

1. Attiva l'autenticazione a due fattori sull'account email, se il provider la richiede.
2. Apri la pagina delle password per le app indicata sopra, dai alla password il nome dell'app (per esempio \`MCPEmails\`) e generala.
3. Copiala subito. Quasi nessun provider te la mostrerà di nuovo.
4. In MCPEmails apri **Caselle**, poi **Collega casella**, scegli il tuo provider e incolla il tuo indirizzo email completo e la password per le app.
5. Aggiungi \`https://mcpemails.com/api/mcp\` al tuo client AI. La [guida per Claude](/blog/connect-claude-to-email) e la [guida per ChatGPT](/blog/connect-chatgpt-to-email) ti accompagnano in questa parte.

Se l'accesso viene ancora rifiutato, la [guida al connettore IMAP](/blog/claude-imap-connector) elenca le altre cause più comuni: IMAP disattivato, l'host regionale sbagliato o un nome utente che non è l'indirizzo completo.

## Come revocare una password per le app

Con la revoca togli l'accesso a una sola app senza toccare nient'altro. Elimina la password nello stesso punto in cui l'hai creata:

- **Google:** \`myaccount.google.com/apppasswords\`, poi **Remove** (Rimuovi) accanto alla voce. Anche cambiare la password del tuo Account Google revoca tutte le password per le app.
- **Apple:** **Accesso e sicurezza**, **Password specifiche per le app**, poi rimuovine una oppure usa **Revoke All** (Revoca tutte). Cambiare o reimpostare la password del tuo Account Apple le revoca tutte automaticamente.
- **Yahoo e AOL:** la pagina **Account Security** (**External connections** su Yahoo, **Generate and manage app passwords** su AOL), poi **Delete** (Elimina) accanto a quella password per le app. Qui cambiare la password principale **non** revoca le password per le app, quindi eliminare la voce è l'unico modo per escludere un client.
- **Fastmail, Zoho, Yandex, GMX, WEB.DE:** rimuovila dallo stesso elenco di password per le app in cui l'hai creata. Su Yandex, anche uscire da tutti i dispositivi reimposta tutte le password per le app.

Dal lato MCPEmails, **Scollega casella** nella dashboard cancella la password per le app salvata insieme al collegamento. Fare entrambe le cose è il modo pulito per dismettere un'integrazione: il provider smette di accettare la password e MCPEmails non la conserva più.

## Note sulla sicurezza

- **Creane una per ogni app.** Con una password per le app separata per ogni client, ciascuna con il suo nome, puoi revocarne una senza bloccare le altre, e l'elenco nel tuo account mostra chi ha ancora accesso.
- **Trattala come una password.** Una password per le app permette di accedere senza chiedere il secondo fattore, ed è proprio questo il suo scopo. Non incollarla in una chat con un'AI, in un documento condiviso o in un ticket di assistenza. In MCPEmails va inserita solo nel modulo di collegamento.
- **Di solito dà accesso completo alla posta.** Con la maggior parte dei provider una password per le app può leggere, inviare ed eliminare email, non solo una parte di queste azioni. Limita invece ciò che la tua AI può fare a livello di connettore: MCPEmails ti permette di approvare \`read:email\` senza \`send:email\`, e la [guida alla sicurezza dell'accesso alle email](/blog/is-it-safe-to-give-ai-agent-email-access) spiega come rivedere gli invii.
- **Sappi dove viene conservata.** MCPEmails conserva la password per le app cifrata con AES-256-GCM, la decifra solo sul server per raggiungere il tuo provider e non la passa mai al client AI. I tuoi messaggi vengono letti in tempo reale e non vengono salvati. [Perché è importante](/blog/why-email-never-stored-matters).
- **Google consiglia Accedi con Google quando un'app lo offre.** Google dice che le password per le app non sono consigliate e nella maggior parte dei casi non servono. Esistono per le app che non possono usare quel tipo di accesso, tra cui i client IMAP che accettano solo una password.

## Domande frequenti

**Cos'è una password per le app?**
Una password per le app è una password generata in modo casuale che il tuo provider di posta emette per una sola app o un solo dispositivo, come un client di posta o un connettore email per l'AI. Permette a quell'app di accedere via IMAP e SMTP senza la tua password principale, e puoi eliminarla in qualsiasi momento per revocare l'accesso solo a quell'app.

**Una password per le app è uguale alla password della mia email?**
No. La password della tua email è quella che hai scelto tu e che digiti nella webmail. Una password per le app è generata dal provider, usata da una sola app, e con la maggior parte dei provider la tua password normale non funziona al suo posto.

**Perché mi serve una password per le app per collegare la posta a un agente AI?**
Perché il server MCP che dà accesso all'AI entra nella tua casella via IMAP e SMTP, come qualsiasi client di posta, e lì la maggior parte dei provider accetta solo una password per le app. Outlook.com è l'eccezione principale: si collega con Accedi con Microsoft.

**Una password per le app scade?**
Smette di funzionare quando la elimini. Google e Apple revocano inoltre tutte le password per le app quando cambi la password principale dell'account, mentre Yahoo e AOL le mantengono valide dopo un cambio di password finché non le elimini.

**Ho perso la mia password per le app. Posso rivederla?**
No. Quasi tutti i provider la mostrano una volta sola. Elimina quella vecchia, generane una nuova e incolla quella nuova nell'app. In MCPEmails apri la casella e scegli **Ricollega**.

## Prossimo passo

[Crea un account MCPEmails gratuito](/signup), genera una password per le app presso il tuo provider e collega la casella. La [tabella dei provider](/docs/providers) mostra cosa supporta ciascun provider una volta collegato.`,
};

export default translation;
