const translation = {
  title: 'Koble e-posten til en AI-agent på under 2 minutter',
  description: 'Koble e-posten til en AI-agent på under 2 minutter. Steg-for-steg-oppsett for Gmail, Outlook, iCloud, Fastmail og IMAP over MCP, uten at e-post lagres.',
  coverAlt: 'Koble e-posten til en AI-agent på under 2 minutter: Gmail, Outlook, iCloud, Fastmail og IMAP over MCP',
  content: `Du kobler e-posten til en AI-agent i to grep: koble til innboksen i MCPEmails-dashbordet, og pek så agenten mot én endepunkt-URL. Med en OAuth-kompatibel klient som claude.ai er det alt. Ingen kode, ingen SDK, og e-posten agenten din leser, lagres ikke: hver lesing går live mot leverandøren din og forkastes i det øyeblikket agenten har den.

Dette er den raske guiden. Velg leverandøren din nedenfor, følg de fire eller fem stegene, så har du Claude (eller Cursor, eller et eget skript) som leser og sender ekte e-post på omtrent den tiden det tar å lese dette avsnittet to ganger. For den dypere "hva er dette, og er det trygt"-versjonen, start med [den komplette guiden til å gi AI-agenten din e-posttilgang](/blog/how-to-give-your-ai-agent-email-access).

## Det ene steget alle leverandører deler: koble til klienten din

Før du tar fatt på en leverandør, bestem deg for hvordan AI-agenten din skal snakke med MCPEmails. Det finnes to veier, og begge bruker samme endepunkt og samme verktøy.

**Vei A: OAuth-klient (claude.ai, Claude Desktop, Cursor).** Ingen API-nøkkel. Du limer inn en URL og godkjenner en innlogging:

1. I claude.ai, gå til **Customize → Connectors**, klikk **+ Add** og så **Add custom connector**.
2. Skriv inn et navn, lim inn endepunktet \`https://mcpemails.com/api/mcp\`, og klikk **Continue** og **Add**.
3. Logg inn på MCPEmails-kontoen din, og velg tilgang: **Skrivebeskyttet**, **Standard** (legger til sending og utkast) eller **Full tilgang** (legger til planlegging, mapper og sletting).

Det er hele klientsiden. Tokens er begrenset til nøyaktig det du godkjente, og du kan tilbakekalle koblingen fra dashbordet med ett klikk. Vil du ha avveiningene forklart, se [OAuth kontra API-nøkler for AI-e-posttilgang](/blog/oauth-vs-api-keys-ai-email-access). Vil du ha en gjennomgang for én bestemt klient, se hvordan du [kobler Claude til e-posten din](/blog/connect-claude-to-email) eller [kobler ChatGPT til e-posten din](/blog/connect-chatgpt-to-email).

**Vei B: API-nøkkelklient (Cline, JetBrains, cURL, egne agenter).** For alt uten innebygd OAuth:

1. Gå til **Dashbord → API-nøkler** og opprett en nøkkel.
2. Velg scopene dens (\`read:email\`, \`send:email\`).
3. Kopier den én gang (den vises bare én gang) og send den som en header: \`Authorization: Bearer <your-api-key>\`, igjen mot \`https://mcpemails.com/api/mcp\`.

Hvis du lever i en editor, dekker [e-postoppsettet for Cursor, Cline og VS Code](/blog/email-for-ai-agents-cursor-cline-vscode) den veien fra ende til ende.

Så til innboksen. Hver leverandør nedenfor starter likt: **Dashbord → Innbokser → Koble til innboks**, og velg så leverandøren din.

## Koble til hver leverandør

### Gmail (apppassord)

Gmail kobles til med et Google-apppassord som standard, over IMAP.

1. Slå på totrinnsbekreftelse i Google-kontoen din, og lag så et apppassord på **myaccount.google.com/apppasswords**. Det er 16 små bokstaver i fire grupper.
2. **Dashbord → Innbokser → Koble til innboks → Gmail.**
3. Skriv inn hele Gmail-adressen din, lim inn apppassordet og klikk **Koble til innboks**.
4. Tilkoblingen testes mot Gmail, og innboksen vises som tilkoblet. Ferdig.

Det vanlige Google-passordet ditt virker ikke her og trengs aldri. Over IMAP vises Gmail-etiketter som mapper, og søk bruker de strukturerte feltene i MCPEmails (avsender, emne, dato, ulest og så videre) i stedet for Gmails egne søkeoperatorer. Du kan tilbakekalle apppassordet når som helst fra den samme Google-siden. Bruker du Google Workspace og siden for apppassord mangler, kan administratoren ha slått av apppassord for domenet. [Gmail-guiden](/blog/connect-gmail-to-claude) har detaljene.

### Outlook / Microsoft 365 (Logg inn med Microsoft)

Outlook kobles til med en Microsoft-innlogging i stedet for et passord. Ikke noe app-passord og ingen IMAP-innstillinger.

1. **Dashbord → Innbokser → Koble til innboks → Outlook.**
2. Klikk **Koble til med Microsoft** og logg inn med Microsoft-kontoen din på Microsofts side.
3. Godkjenn tillatelsene.
4. Innboksen dukker opp som tilkoblet. Sending går ut via Microsoft Graph, så det er en helt vanlig melding fra din egen konto.

Personlige Outlook.com-, Hotmail-, Live- og MSN-kontoer kobles til slik, uten at noen administrator er involvert. Jobb- eller skolekontoer i Microsoft 365 kan trenge at en IT-ansvarlig godkjenner appen først: mange organisasjoner hindrer ansatte i å godkjenne tilgang til postkassen selv. Skjer det, gir dashbordet deg en lenke du sender til IT-ansvarlig, som godkjenner appen én gang for hele organisasjonen, og så kobler du til som over. [Oppsettsguiden for Outlook og Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) går gjennom det.

### iCloud (app-spesifikt passord)

iCloud gir ikke tredjeparter OAuth, så du genererer et app-spesifikt passord. Det tar ett ekstra minutt.

1. Gå til [account.apple.com](https://account.apple.com), logg inn, og åpne **Sign-In and Security**-seksjonen.
2. Under **App-Specific Passwords**, opprett et nytt og merk det med "MCPEmails."
3. Kopier passordet som genereres (det ser ut som \`xxxx-xxxx-xxxx-xxxx\`).
4. I **Dashbord → Innbokser → Koble til innboks → iCloud**, skriv inn iCloud-adressen din og lim inn det app-passordet.

iCloud kjører over IMAP/SMTP under panseret, så du får samme verktøysett som alle andre.

### Fastmail (innlogging eller app-passord)

Fastmail gir deg to veier inn. Den raskeste: klikk **Logg inn med Fastmail** på Fastmail-kortet i MCPEmails og godkjenn tilgangen på Fastmails side. Eller bruk et app-passord:

1. I Fastmail, åpne **Settings → Privacy & Security → Integrations** (eller **App Passwords**).
2. Opprett et nytt app-passord. Gi det tilgang til e-post (IMAP/SMTP) og kall det "MCPEmails."
3. Kopier passordet Fastmail genererer.
4. I **Dashbord → Innbokser → Koble til innboks → Fastmail**, skriv inn Fastmail-adressen din og lim det inn.

Det er alt. Fra agentens side oppfører Fastmail seg nøyaktig som de andre IMAP-leverandørene.

### Generisk IMAP (Yahoo, Zoho, Yandex og resten)

Alt som snakker IMAP/SMTP fungerer gjennom én kobling. Mønsteret er identisk med iCloud og Fastmail: lag et app-passord hos leverandøren din, og lim det så inn. Zoho har også **Logg inn med Zoho**, som ikke krever noe app-passord.

1. I leverandørens sikkerhetsinnstillinger oppretter du et **app-passord** (Yahoo, Zoho og Yandex gjemmer alle dette under kontosikkerhet). Bruk et ekte app-passord, ikke innloggingspassordet ditt; de fleste leverandører blokkerer uansett IMAP med vanlig passord nå.
2. **Dashbord → Innbokser → Koble til innboks**, og så kortet til leverandøren din (Yahoo, Zoho og Yandex har hvert sitt) eller **IMAP** for alle andre verter.
3. Skriv inn e-postadressen din og app-passordet. MCPEmails oppdager vanlige servere automatisk; hvis din er uvanlig, fyll inn IMAP- og SMTP-verten/porten leverandøren din oppgir.
4. Lagre. Innboksen kobles til og er klar.

For leverandørspesifikke særegenheter på tvers av iCloud, Fastmail og den lange halen av IMAP-verter er [dypdykket i iCloud, Fastmail og IMAP](/blog/connect-icloud-fastmail-imap-to-claude) referansen for feilsøking.

## Første kall: oppdag, og handle deretter

Uansett hvilken leverandør du valgte, er agentens første trekk alltid det samme. Få den til å kalle \`inbox_list\` for å oppdage hva som er tilkoblet og hente hver innboks' \`inbox_id\`; agenten kopierer aldri en UUID manuelt. Derfra jobber den gjennom et lite sett konsoliderte verktøy: \`email_read\` (med en \`action\` på \`list\`, \`read\` eller \`search\`), \`email_compose\` (\`send\`, \`reply\` eller \`forward\`) og \`email_organize\` for å flytte, flagge og arkivere, pluss \`folder\`, \`draft\`, \`schedule\` og \`contact_search\`:

\`\`\`json
{
  "tools": [
    "inbox_list",
    "email_read",
    "email_compose",
    "email_organize"
  ]
}
\`\`\`

En god røyktest: be agenten din om å "oppsummere mine tre nyeste uleste e-poster." Den kjører \`inbox_list\`, deretter \`email_read\` med \`action: "list"\` og \`unread: true\`, og så \`email_read\` med \`action: "read"\` på hver av dem. Hvis det fungerer, er koblingen din i drift.

Ett forbehold det er verdt å avklare med en gang: en agent i en chat reagerer på ny e-post ved å sjekke etter en tidsplan, ikke ved å bli varslet. Det er riktig modell for de fleste arbeidsflyter, og det er slik mønstrene for [innbokstriagering og oppsummering](/blog/ai-agent-triage-summarize-inbox) fungerer. Trenger din egen kode push, kan Pro- og Business-arbeidsområder legge til en webhook under API-nøkler som poster til URL-en din når det kommer ny post.

## Hvorfor dette er trygt å gjøre raskt

Farten her kommer ikke av å ta snarveier på sikkerhet. E-posten agenten din leser, hentes live ved hvert kall og lagres ikke: brødtekst, emner og vedlegg overleveres til agenten og forkastes umiddelbart. Det som lagres per innboks, er OAuth-tokenet ditt eller app-passordet, kryptert i hvile med AES-256-GCM og dekryptert på serverne våre bare når en forespørsel trenger det, pluss det en funksjon du bruker, trenger, for eksempel en planlagt melding eller en sending som venter på godkjenning. Legitimasjonen sendes aldri til agenten din. Sending går alltid gjennom din egen leverandør, så domeneomdømmet ditt forblir ditt. Vil du ha arkitekturen i detalj, les [hvorfor "e-post lagres aldri" faktisk betyr noe](/blog/why-email-never-stored-matters).

## Oppsummering

Det er hele greia: én innbokskobling, ett endepunkt, en håndfull verktøy. Gratisnivået kobler til én innboks, koster ingenting og krever ikke kort; de betalte planene legger til flere. Se [priser](/pricing). Klar til å prøve? [Start gratis](/signup), koble til innboksen din, og lim endepunktet inn i agenten din.`,
};

export default translation;
