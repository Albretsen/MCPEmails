const translation = {
  title: 'Slik gir du AI-agenten din tilgang til e-post (2026-guide)',
  description:
    'Gi AI-agenten din lese- og sendetilgang til en ekte innboks over MCP: Gmail, Outlook, iCloud, Fastmail eller IMAP. Verktøyene, sikkerheten og oppsettet.',
  coverAlt: 'Slik gir du AI-agenten din tilgang til e-post over MCP (MCPEmails)',
  content: `For å gi en AI-agent tilgang til e-post kobler du innboksen din til en MCP-server og peker agenten mot én endepunkt-URL. Agenten får da et lite sett med verktøy for å lese, søke og sende e-post. Det vanskelige er ikke agenten, men å gjøre dette uten å lekke passordet ditt inn i en prompt, en logg eller et vektorlager. Den siste biten er det denne guiden handler om.

Hvis du bare vil ha den raske veien: koble til en innboks i dashbordet, lim MCP-endepunktet inn i [claude.ai](https://claude.ai), Claude Desktop, Cursor eller din egen agent, og kall \`inbox_list\` først. Resten av dette innlegget forklarer hva som faktisk skjer, hvorfor sikkerhetsmodellen er viktig, og hvordan du kobler opp hver støttede leverandør.

## Hva "e-post over MCP" egentlig betyr

[Model Context Protocol](https://modelcontextprotocol.io) er en standard måte å eksponere verktøy for en språkmodell over HTTP. En MCP-e-postserver presenterer innboksen din ikke som rå IMAP, men som en håndfull typede verb agenten kan kalle: list opp meldinger, les én, søk, send, svar. Agenten resonnerer over disse verbene. Den berører aldri den underliggende e-postprotokollen, og den ser aldri legitimasjonen din.

Det er hele ideen bak [MCPEmails](/). Ett endepunkt, ett sett med verktøy, hvilken som helst MCP-kompatibel klient. Vil du ha forklaringen på arkitekturen helt fra bunnen, dekker følgeinnlegget [hva er en MCP-e-postserver](/blog/what-is-an-mcp-email-server) det på klart språk.

## Hvorfor den siste biten er vanskelig

Å koble en modell til e-post ser trivielt ut helt til du prøver det på ordentlig. Tre ting biter:

1. **Autentisering er ulik for hver leverandør.** Outlook og Microsoft 365 vil ha OAuth via Microsoft-identitet. Gmail vil ha et app-passord fra Google, som Google bare lar deg lage når totrinnsbekreftelse er slått på. iCloud vil ha et app-spesifikt passord, og Fastmail tar sin egen innlogging eller et app-passord. Hver har sin egen syklus for token-fornyelse og sine egne feilmoduser.
2. **Legitimasjon er radioaktiv.** Et innbokspassord som ligger i en chat-transkripsjon eller en loggsetning er et brudd som bare venter på å skje. Du kan ikke la modellen holde hemmeligheten.
3. **E-post har et dårlig format for agenter.** MIME, tråd-headere, HTML kontra ren tekst, vedlegg, mapper som egentlig er etiketter. Modellen trenger et rent svar, ikke RFC 5322.

Den naive gjør-det-selv-løsningen, å gi modellen et IMAP-bibliotek og passordet ditt, feiler på alle tre samtidig. De fleste "Gmail MCP server"-repoene på GitHub stopper akkurat der.

## Hvordan MCPEmails løser det

Fire designvalg gjør det tunge løftet. De er grunnen til at jeg stoler på dette med min egen innboks.

### E-post hentes live og lagres aldri

Hvert verktøykall treffer leverandøren din i sanntid: IMAP/SMTP for Gmail, iCloud, Fastmail og resten, eller Microsoft Graph for Outlook. Meldingstekster, emnefelt og vedlegg overleveres til agenten og forkastes umiddelbart. E-posten agenten din leser, blir ikke bufret, indeksert eller lagret. Det som beholdes, er den krypterte legitimasjonen for hver innboks, pluss det en funksjon du slår på, trenger, for eksempel en planlagt e-post eller en sending som venter på godkjenningen din. Vil du ha den lange versjonen av hvorfor dette betyr noe, les [hvorfor "e-post lagres aldri" er viktig](/blog/why-email-never-stored-matters).

### Legitimasjon er AES-256-GCM-kryptert i hvile

App-passordet eller OAuth-tokenet for hver innboks krypteres før det skrives til databasen. Det dekrypteres på serverne våre bare når en forespørsel trenger det, og det sendes aldri til agenten din. Krypteringsnøkkelen oppbevares som en serverhemmelighet, adskilt fra databasen. Så selv en databaselekkasje gir en angriper kryptert tekst, ikke innboksen din.

### Sending går gjennom din egen leverandør

Når agenten sender eller svarer, går e-posten ut gjennom din Gmail, ditt Microsoft 365 eller din SMTP-server. MCPEmails videreformidler aldri fra sitt eget domene. Leveringsdyktigheten og domenets omdømme forblir helt dine egne, uten spam-mappe-rulett med delt IP.

### Det er standard MCP over HTTP

Serveren snakker Streamable HTTP i henhold til MCP 2025-06-18-spesifikasjonen. Ingen SDK å installere, ingen egendefinert klient. Den faller rett inn i alt som snakker MCP.

## Verktøyene agenten din får

En håndfull konsoliderte, handlingsbaserte verktøy dekker hele flaten: lese, skrive, organisere, pluss flere for mapper, planlegging og kontakter. Agenten starter alltid med \`inbox_list\` for å oppdage hva som er koblet til og hente hver innboks' ID; den hardkoder aldri en UUID.

- \`inbox_list\`: oppdag tilkoblede kontoer og hva de kan
- \`email_read\` (handling \`list\`): paginert, nyeste først, per innboks
- \`email_read\` (handling \`read\`): parset ren tekst, valgfri renset HTML, valgfrie vedlegg
- \`email_read\` (handling \`search\`): strukturerte felt (avsender, emne, datoer, ulest), oversatt til hver leverandørs eget søk
- \`email_compose\` (handling \`send\`): skriv med CC/BCC, HTML og vedlegg på opptil 15 MB totalt
- \`email_compose\` (handling \`reply\`): det samme, og den setter tråd-headerne (In-Reply-To, References) for deg
- \`email_organize\`: flytt, kopier, flagg eller arkiver (én handling per kall)

Én ting å vite med en gang: verktøyene i seg selv er basert på **forespørsel og svar**. Serveren svarer når agenten din spør, og den enkleste måten å reagere på ny e-post på er å polle på en tidsplan, for eksempel \`email_read\` (handling \`list\`) med \`unread: true\`. Vil du heller ha push, kan Pro- og Business-arbeidsområder legge til en webhook under **API-nøkler** i dashbordet: MCPEmails sender da en signert POST til URL-en din når det kommer ny post, med meldings-ID-er som agenten åpner med \`email_read\`. [Bygg-guiden for autosvarer](/blog/build-email-auto-responder-mcp-agent) viser begge mønstrene.

En morgentriage-kjøring ser slik ut:

\`\`\`json
{
  "step1": "inbox_list                  → finds your work Gmail",
  "step2": "email_read (action list)    → last 24h, unread: true",
  "step3": "email_read (action read)    → full body for anything urgent",
  "step4": "email_compose (action reply) → draft, or just summarize and wait"
}
\`\`\`

Ingen passord krysset linjen. Agenten holdt kapabiliteter, ikke legitimasjon. For flere ideer, se [7 ting en AI-agent kan gjøre med innbokstilgang](/blog/7-things-ai-agent-can-do-with-inbox-access) og den grundigere [gjennomgangen av triage og oppsummering](/blog/ai-agent-triage-summarize-inbox).

## Støttede leverandører og hvordan hver kobles til

Du kobler til en innboks én gang i **Dashbord → Innbokser → Koble til innboks**. Hvordan du autentiserer avhenger av leverandøren.

### OAuth-leverandører (logg inn, uten passord)

- **Outlook / Microsoft 365**: OAuth 2.0 via Logg inn med Microsoft, over Microsoft Graph og ikke IMAP. Personlige Outlook.com-, Hotmail-, Live- og MSN-kontoer kobles til med en gang. Jobb- eller skolekontoer i Microsoft 365 kan trenge at en IT-ansvarlig først godkjenner appen én gang for hele organisasjonen; dashbordet gir deg en lenke du kan sende dem. Oppsettsdetaljer i [koble Outlook og Microsoft 365 til en AI-agent](/blog/connect-outlook-microsoft-365-ai-agent-mcp).

### App-passord-leverandører

Gmail, iCloud, Fastmail, Yahoo, Zoho, Yandex og enhver generisk IMAP-innboks kobles til med et app-spesifikt passord. Du genererer passordet i leverandørens sikkerhetsinnstillinger og limer det inn i MCPEmails. App-passord for Gmail lager du i Google-kontoen din, og Google krever totrinnsbekreftelse før du kan lage et. iCloud-passord kommer fra account.apple.com; Fastmail tar også et app-passord (lag ett i Fastmail-innstillingene), eller **Logg inn med Fastmail** helt uten passord, og Zoho har **Logg inn med Zoho**. De kjører alle på samme IMAP/SMTP-transport og deler et identisk funksjonssett. Den fullstendige gjennomgangen ligger i [koble iCloud, Fastmail eller en hvilken som helst IMAP-innboks til Claude](/blog/connect-icloud-fastmail-imap-to-claude).

## Koble til AI-klienten din

Samme endepunkt, samme verktøy, to veier inn avhengig av om klienten din snakker OAuth.

### OAuth-kompatible klienter (ingen API-nøkkel)

claude.ai, Claude Desktop, Cursor og lignende klienter kobler til med OAuth 2.0 Authorization Code + PKCE og RFC 7591 Dynamic Client Registration. I claude.ai er det **Customize → Connectors → + Add → Add custom connector**, lim inn MCP-endepunkt-URL-en, klikk **Continue** og så **Add**, logg inn på MCPEmails-kontoen din og godkjenn. Tokenet gir nøyaktig den tilgangen du velger på samtykkeskjermen: **Skrivebeskyttet**, **Standard** (legger til sending og utkast), **Full tilgang** (legger til planlegging, mapper og sletting), eller et **Tilpasset** utvalg der hver tillatelse slås av eller på. Steg-for-steg-guider finner du i [sett opp Claude med innboksen din](/blog/connect-claude-to-email) og [legg til e-posten din i ChatGPT](/blog/connect-chatgpt-to-email).

### Klienter uten OAuth (API-nøkkel)

Cline, JetBrains, egendefinerte skript og rå cURL bruker en scope-begrenset API-nøkkel. Lag én i **Dashbord → API-nøkler**, velg dens scopes, og kopier den (den vises bare én gang). Send den som \`Authorization: Bearer YOUR_API_KEY\`. Fullt oppsett for disse finner du i [e-post for AI-agenter i Cursor, Cline og VS Code](/blog/email-for-ai-agents-cursor-cline-vscode), og avveiningen mellom de to tilnærmingene dekkes i [OAuth kontra API-nøkler for AI-e-posttilgang](/blog/oauth-vs-api-keys-ai-email-access).

Uansett kan du trekke tilbake enhver tilkobling fra dashbordet med ett klikk. Hent den nøyaktige endepunkt-URL-en fra [dokumentasjonen](/docs), og kopier den derfra i stedet for å skrive den for hånd.

## Er dette trygt? Og rate-grensene

Ja, og innlegget [er det trygt å gi en AI-agent e-posttilgang](/blog/is-it-safe-to-give-ai-agent-email-access) legger frem hele saken. Modellen holder scope-begrensede kapabiliteter, ikke passordet ditt; legitimasjon er kryptert; e-posten den leser, lagres ikke; sending forblir på leverandøren din; tilgang trekkes tilbake med ett klikk.

Når det gjelder rate-grenser, har hvert arbeidsområde et tak per minutt som skalerer med planen din (se [priser](/pricing)), og hver API-nøkkel får minutt-, time- og døgnvinduer dimensjonert etter planen, så én nøkkel kan bruke hele taket, og flere nøkler deler det. Når du treffer en grense returnerer serveren en feil som kan prøves på nytt, med en \`retry_after\`-verdi i sekunder. Respekter den. Og prøv aldri blindt å sende på nytt automatisk med \`email_compose\`, for da sender du duplikater: \`email_read\` med handlingen \`send_status\` sier om den gikk ut.

## Priser

Planene prises etter antall tilkoblede innbokser. API-nøkler er ubegrenset på alle nivåer, og nivåene skiller seg ellers på burst-grense, analysehistorikk, teamfunksjoner og støtte.

- **Gratis.** Koster ingenting, for alltid, og uten kort. Én tilkoblet innboks, bruksanalyse, hjelpesenter og e-poststøtte.
- **Personal.** Flere innbokser for én person, høyere burst-grense, lengre analysehistorikk, prioritert e-poststøtte.
- **Pro.** For én person som driver en virksomhet: flere innbokser igjen, enda høyere burst-grense, flere års analysehistorikk og webhooks for ny post.
- **Business.** Alt i Pro, for et team, der medlemmer ikke koster noe ekstra: hver persons egne postkasser forblir private, felles postkasser deles i hele firmaet, et antall postkasser er inkludert med en pris per postkasse utover det, roller, administratorer som godkjenner tilbakeholdte sendinger, en revisjonslogg med CSV-eksport, og et eget arbeidsområde per kunde eller virksomhet.

Gjeldende priser og antall innbokser finner du på [prissiden](/pricing).

## Kom i gang

Koble til en innboks, lim endepunktet inn i agenten din, og kall \`inbox_list\`. Det er hele onboardingen. [Start gratis](/signup) eller skum gjennom [hurtigstarten](/docs#quickstart); du vil ha en agent som leser ekte e-post på et par minutter.`,
};

export default translation;
