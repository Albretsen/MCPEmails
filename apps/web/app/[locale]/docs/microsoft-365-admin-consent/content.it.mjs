// Italian copy for /docs/microsoft-365-admin-consent. Same shape as `en` in
// content.mjs; the source notes for every claim are there.
// Microsoft's "Need admin approval" and "Assignment required" stay in English
// with the Italian meaning in brackets once, and the Entra role names stay in
// English (the names an admin searches for). The portal labels (Applicazioni
// aziendali, Tutte le applicazioni, Autorizzazioni, Concedi consenso
// amministratore) are the Italian Entra admin center names as the translator
// knew them; they were not re-read against the live portal.

import { MS_GRANT, MS_ASSIGN, CLAUDE_M365 } from './links.mjs';

const it = {
  meta: {
    title: 'Microsoft 365: approvazione dell\'amministratore IT',
    description:
      'Perché Microsoft mostra "Need admin approval" quando colleghi una casella Microsoft 365 a Claude o ChatGPT, e il link da inviare al tuo amministratore IT.',
  },
  breadcrumb: 'Approvazione dell\'amministratore per Microsoft 365',
  eyebrow: 'Documentazione',
  title: 'Microsoft 365: "Need admin approval"',
  lead:
    'Microsoft mostra "Need admin approval" (serve l\'approvazione dell\'amministratore) quando la tua organizzazione non permette ai dipendenti di approvare da soli l\'accesso di un\'app alla posta. Un amministratore IT approva MCPEmails una volta sola, e da quel momento tutti nell\'organizzazione possono collegare la propria casella di posta. Questa pagina è per entrambi: che cosa fa chi collega la casella e che cosa approva l\'amministratore.',
  sections: [
    {
      id: 'why',
      h: 'Perché Microsoft chiede un amministratore',
      items: [
        'Dalla fine del 2025, il criterio di consenso predefinito di Microsoft per i tenant aziendali e scolastici impedisce ai dipendenti di approvare per un\'app permessi sulla posta come `Mail.Read` e `Mail.ReadWrite`. Al posto della consueta schermata di consenso, Microsoft mostra **Need admin approval**.',
        'A deciderlo è la tua organizzazione, non il tuo account e nemmeno MCPEmails. Essere un autore verificato non basta a un\'app per superare questo blocco, e alcune organizzazioni hanno disattivato il consenso degli utenti per tutte le app.',
        'Gli account Microsoft personali (Outlook.com, Hotmail, Live) non hanno né un\'organizzazione né un amministratore, quindi non vedono mai questa schermata.',
        `Anche il connettore Microsoft 365 di Claude ha lo stesso requisito: l'[articolo di assistenza di Anthropic](${CLAUDE_M365}) dice che un Global Administrator (Amministratore globale) di Microsoft Entra deve dare il consenso prima che qualcuno nell'organizzazione possa usarlo. I passaggi qui sotto riguardano MCPEmails, che collega la casella a Claude, ChatGPT e altri client MCP.`,
      ],
    },
    {
      id: 'connecting',
      h: 'Se stai collegando la tua casella',
      ordered: true,
      items: [
        'Nella dashboard di MCPEmails apri **Caselle**, poi **Collega casella**, scegli Outlook e fai clic su **Collega con Microsoft**.',
        'Se Microsoft risponde con **Need admin approval**, torna alla dashboard. Ti avvisa che la tua organizzazione deve approvare l\'accesso alle caselle e ti propone **Ottieni un link per il tuo amministratore IT**. L\'opzione Outlook nella finestra di collegamento ha lo stesso link sotto **Ottieni il link di approvazione per il tuo amministratore**.',
        'Copia il link e invialo al tuo amministratore IT via email o in chat. Vale 7 giorni e si può aprire più di una volta. Il tuo amministratore non ha bisogno di un account MCPEmails.',
        'Quando il tuo amministratore ha approvato, fai di nuovo clic su **Collega con Microsoft**. Accedi con il tuo account e la casella viene collegata.',
      ],
    },
    {
      id: 'self-admin',
      h: 'Se l\'amministratore sei tu',
      items: [
        'Nella stessa finestra, fai clic su **Sono l\'amministratore, approva ora**. La pagina di approvazione di Microsoft si apre nella tua scheda e, dopo aver approvato, torni alla dashboard per collegare la casella.',
        'In quella pagina accedi con un account che abbia uno dei ruoli elencati nella prossima sezione. Un account utente senza ruolo non può approvare, nemmeno in un tenant piccolo.',
      ],
    },
    {
      id: 'admin',
      h: 'Se sei l\'amministratore IT',
      items: [
        'Il link apre la pagina di consenso dell\'amministratore di Microsoft (`login.microsoftonline.com/organizations/v2.0/adminconsent`) per MCPEmails. Accedi con il tuo account aziendale Microsoft sulla pagina di Microsoft. MCPEmails non vede mai la tua password.',
        `Per approvare serve un ruolo che possa concedere il consenso a livello di tenant per i permessi delegati. [Microsoft elenca](${MS_GRANT}) Privileged Role Administrator, Cloud Application Administrator, Application Administrator e AI Administrator, e può farlo anche un Global Administrator.`,
        "Controlla i permessi e accetta. L'approvazione si dà una volta sola e vale per tutta l'organizzazione. Ogni persona accede comunque con il proprio account quando collega la casella, e raggiunge solo ciò che quell'account può già aprire.",
        'Poi arrivi su una pagina di MCPEmails che dice se Microsoft ha confermato l\'approvazione. Non devi fare altro.',
        'Il link da solo non concede nulla. Avvia soltanto il flusso di Microsoft, e nel tuo tenant non cambia niente finché non accetti lì.',
        `Preferisci l'interfaccia di amministrazione? Se MCPEmails compare già in **Entra ID**, **Applicazioni aziendali**, **Tutte le applicazioni**, aprilo, scegli **Autorizzazioni** e fai clic su **Concedi consenso amministratore**. La [guida di Microsoft](${MS_GRANT}) descrive questo percorso.`,
      ],
    },
    {
      id: 'permissions',
      h: 'Che cosa approva l\'amministratore',
      items: [
        "`Mail.ReadWrite` (delegato): leggere e modificare la posta nella casella della persona che ha effettuato l'accesso, così l'AI può cercare, leggere, scrivere bozze, spostare, contrassegnare, gestire le cartelle ed eliminare.",
        "`Mail.Send` (delegato): inviare posta a nome della persona che ha effettuato l'accesso. `Mail.ReadWrite` non copre l'invio, quindi è un permesso separato.",
        "`offline_access`: mantenere attivo il collegamento senza dover accedere di nuovo, finché la persona non scollega la casella o l'accesso non viene rimosso.",
        "Quando ciascuna persona accede, MCPEmails chiede anche `openid`, `profile` ed `email` per leggerne il nome e l'indirizzo. I criteri di consenso non limitano questi dati di base dell'accesso, quindi l'approvazione dell'amministratore non li include.",
        "Tutti i permessi sono delegati. MCPEmails non chiede permessi di applicazione, quindi agisce solo per la persona che ha effettuato l'accesso e raggiunge solo ciò che può già aprire: la propria casella e una casella condivisa su cui Exchange le ha dato i diritti.",
        "Una casella condivisa o delegata richiede altri due permessi delegati, `Mail.ReadWrite.Shared` e `Mail.Send.Shared`. Un'approvazione concessa per le caselle ordinarie non li copre: la persona spunta **Casella condivisa o delegata** nella finestra di collegamento e ottiene un nuovo link di approvazione. Per leggere serve l'Accesso completo (Full Access) in Exchange, per inviare serve Invia come (Send As) o Invia per conto di (Send on Behalf).",
        'I messaggi vengono letti in tempo reale da Microsoft a ogni richiesta e non vengono salvati. Il token di ogni accesso è cifrato a riposo e i dati sono conservati a Stoccolma. Vedi [sicurezza](/security).',
      ],
    },
    {
      id: 'control',
      h: 'Limitare o rimuovere l\'accesso in seguito',
      items: [
        `Per consentire il collegamento solo ad alcune persone, attiva **Assignment required** (assegnazione obbligatoria) per MCPEmails in **Applicazioni aziendali** e assegna gli utenti o i gruppi che possono accedere. La [guida di Microsoft](${MS_ASSIGN}) spiega i passaggi.`,
        'Per rimuovere l\'accesso per tutta l\'organizzazione, elimina o disabilita MCPEmails in **Applicazioni aziendali**.',
        'Ogni persona può scollegare la propria casella in qualsiasi momento eliminandola dalla dashboard di MCPEmails.',
      ],
    },
    {
      id: 'problems',
      h: 'Se ancora non funziona',
      items: [
        '**"L\'approvazione non è andata a buon fine".** Microsoft non ha confermato l\'approvazione, quindi Outlook resta bloccato. L\'amministratore riapre il link dopo aver effettuato l\'accesso con un account che abbia uno dei ruoli indicati sopra.',
        '**"Non approvato".** L\'approvazione è stata annullata nella schermata di Microsoft e non è cambiato nulla. Riapri il link quando vuoi procedere.',
        '**"Questo link è scaduto" o "Questo link non è valido".** I link valgono 7 giorni e vanno copiati per intero. Ottienine uno nuovo dalla dashboard.',
        '**"Ricomincia da capo".** L\'approvazione ha richiesto più di 10 minuti oppure si è conclusa in un altro browser. Riapri il link e completa l\'approvazione in quello stesso browser.',
        '**Nessuna casella Outlook.** Un account senza una casella Exchange Online, per esempio un account amministratore senza licenza Exchange, non ha nulla da collegare, quindi MCPEmails lo rifiuta. Se la tua posta è ospitata altrove, collegala con IMAP.',
        '**Un modulo di richiesta al posto della pagina di approvazione.** Se la tua organizzazione ha attivato il flusso di lavoro di consenso dell\'amministratore di Microsoft, chi prova a collegare una casella può vedere un modulo per richiedere l\'approvazione. L\'amministratore può approvare quella richiesta oppure aprire semplicemente il link di MCPEmails.',
      ],
    },
  ],
  evidence: {
    h: 'Verificalo di persona',
    intro: 'MCPEmails è open source. Questi file creano il link, avviano l\'approvazione ed elencano i permessi descritti in questa pagina:',
    labels: {
      link: 'Il link di approvazione firmato, valido sette giorni, e gli stati del risultato',
      route: 'La route pubblica aperta dal link e i permessi che chiede all\'amministratore',
      oauth: 'I permessi che ogni persona concede all\'accesso e come viene riconosciuta una risposta "Need admin approval"',
    },
  },
  cta: {
    title: 'Collega la tua casella Microsoft 365',
    sub: 'Una casella è gratis, per sempre.',
    button: 'Inizia',
    providers: 'Configurazione di Microsoft 365',
  },
};

export default it;
