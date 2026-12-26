const translation = {
  title: 'Koble Claude til e-posten: iCloud, Apple Mail, Yahoo, IMAP',
  description:
    'Slik kobler du Claude til iCloud, Yahoo, Outlook eller en hvilken som helst IMAP-innboks via MCP, også kontoene du leser i Apple Mail. Rundt to minutter, ingen kode, ingenting lagres.',
  coverAlt:
    'Koble Claude til Gmail, Outlook, iCloud, Fastmail, Yahoo, Zoho og IMAP-e-post med MCPEmails',
  content: `For å koble Claude til e-posten din kobler du postkassen til MCPEmails én gang, legger deretter MCPEmails til i Claude med én knapp og logger inn. Det fungerer med iCloud, Yahoo, Outlook, Gmail, Fastmail, Zoho og alle andre IMAP-postkasser, også kontoer du leser i Apple Mail. Claudes egne connectors dekker Gmail og Microsoft 365. MCPEmails legger til de andre leverandørene, samler flere postkasser i én samtale og lar deg kreve godkjenning før noe sendes.

Du trenger ikke skrive kode, installere en SDK eller bruke en API-nøkkel når du kobler til gjennom Claudes OAuth-flyt. E-post hentes live fra leverandøren din ved hver forespørsel og lagres ikke av MCPEmails.

**Gå til leverandøren din:** [Gmail](#gmail-og-google-workspace) · [iCloud](#icloud-mail) · [Apple Mail](#apple-mail) · [Fastmail](#fastmail) · [Outlook](#outlook-og-microsoft-365) · [Yahoo, Zoho, Yandex eller egendefinert IMAP](#yahoo-zoho-yandex-og-egendefinert-imap)

## Koble bedriftens e-post til Claude

Avklar med arbeidsgiveren at Claude kan bruke postkassen. Sjekk [hvem som drifter e-posten](/connect/custom-domain), selv om du leser den i Outlook. Du trenger kanskje IMAP-innstillingene fra leverandøren. [Microsoft 365](/connect/office365) bruker Microsoft-innlogging.

Koble til postkassen i steg 1 og begrens tilgangen til riktig adresse og arbeidsområde i steg 2. Be Claude vise adressene uten å åpne noen meldinger. Sjekk tilgangene hvis det dukker opp ukjente adresser.

Se [flere Microsoft 365-kontoer i Claude](/blog/multiple-microsoft-365-accounts-in-claude) eller [delte innbokser for team](/for/teams).

## Dette trenger du

- **Claude** i nettleseren (claude.ai), i Claude Desktop eller på mobilen. Alle Claude-abonnementer kan legge til egendefinerte connectors: Free tillater én, og Pro, Max og Ultra tillater flere.
- En gratis **MCPEmails**-konto: [opprett en her](/signup).
- En e-postinnboks. Outlook kobles til med Logg inn med Microsoft. Gmail, iCloud, Fastmail (eller ved å logge inn med Fastmail), Yahoo, Zoho (eller ved å logge inn med Zoho) og de fleste andre leverandører bruker et appspesifikt passord.

## Steg 1: Koble innboksen til MCPEmails

Åpne **Innbokser → Koble til innboks** i MCPEmails-dashbordet, og velg leverandøren din.

### Gmail og Google Workspace

Velg **Gmail**, lag et Google-apppassord på myaccount.google.com/apppasswords (Google tilbyr det bare når totrinnsbekreftelse er slått på), og lim inn de 16 bokstavene sammen med hele Gmail-adressen din. Det vanlige Google-passordet ditt fungerer ikke her, og du kan tilbakekalle apppassordet når som helst. Følg den [egne Gmail-guiden](/blog/connect-gmail-to-claude) hvis en Workspace-administrator har slått av apppassord for domenet ditt. Se [Gmail-innstillinger og begrensninger](/connect/gmail) og [oppsettsiden for Google Workspace](/connect/google-workspace).

### iCloud Mail

Opprett et appspesifikt passord i Apple-kontoen din, velg **iCloud**, og bruk dette passordet, ikke det vanlige Apple-passordet. [Guiden for iCloud og IMAP](/blog/connect-icloud-fastmail-imap-to-claude) viser de nøyaktige stegene. Se også [Koble iCloud Mail til Claude](/connect/icloud).

### Apple Mail

Apple Mail er en e-postapp, så Claude kobles til kontoen bak den, ikke til appen. En iCloud-adresse kobles til som beskrevet over. En Gmail-, Outlook-, Yahoo- eller jobbkonto kobles til via sin egen leverandør. Mapper som bare ligger På min Mac, finnes ikke på noen server, så Claude ser dem ikke. Ingenting trenger å kjøre på Macen.

### Fastmail

Velg **Fastmail** og klikk **Logg inn med Fastmail**, eller opprett et app-passord med Mail-tilgang i Fastmail og lim det inn i MCPEmails. Ta vare på passordet til tilkoblingstesten lykkes. Se [Fastmail-innstillinger for Claude](/connect/fastmail).

### Outlook og Microsoft 365

Outlook kobles til med Logg inn med Microsoft, ikke et app-passord: velg **Outlook**, klikk **Koble til med Microsoft** og godkjenn. Personlige Outlook.com-, Hotmail-, Live- og MSN-kontoer kobles til med en gang. Jobb- eller skolekontoer i Microsoft 365 kan trenge at en IT-ansvarlig først godkjenner appen én gang for hele organisasjonen; dashbordet gir deg en lenke du kan sende dem. [Guiden for Outlook og Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) har detaljene. Se [oppsettsiden for Outlook](/connect/outlook) eller [oppsettsiden for Microsoft 365](/connect/office365).

### Yahoo, Zoho, Yandex og egendefinert IMAP

Yahoo, Zoho og Yandex har hvert sitt kort: opprett et app-passord hos leverandøren, velg kortet, og skriv inn adresse og passord. Zoho har også **Logg inn med Zoho**. For alle andre verter velger du **IMAP**. Vanlige innstillinger oppdages automatisk; et egendefinert domene kan kreve IMAP/SMTP-vert, port og sikkerhetsmodus fra leverandøren. Innstillingene for hver av dem står på sidene for [Yahoo Mail](/connect/yahoo), [Zoho Mail](/connect/zoho), [Yandex Mail](/connect/yandex) og [egendefinert IMAP](/connect/imap). Du kan også se [alle støttede leverandører](/connect).

Du kan koble til flere enn én innboks. Claude finner dem med \`inbox_list\`, så du trenger ikke lime inn postkasse-ID-er i en prompt.

Trenger du hjelp med hver enkelt leverandør? Se [oppsettet for flere leverandører på to minutter](/blog/connect-email-to-ai-agent-under-2-minutes), den dedikerte [Gmail-guiden](/blog/connect-gmail-to-claude), eller [guiden for iCloud, Fastmail og IMAP](/blog/connect-icloud-fastmail-imap-to-claude).

## Steg 2: Legg MCPEmails til i Claude

[**Legg til MCPEmails i Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) åpner Claudes skjema **Add custom connector** med server-URL-en fylt inn. Claude viser en melding om at en ekstern lenke har fylt ut skjemaet. Sjekk at URL-en er den som står nedenfor, og fortsett fra trinn 4.

- **På mobil:** den samme lenken fungerer. Åpnes Claude-appen uten skjemaet, åpner du lenken i nettleseren på mobilen.
- **Team eller Enterprise:** en Owner bruker den samme lenken. Den åpner skjemaet for organisasjonen, og connectoren tilbys deretter alle medlemmer.

Slik legger du den til for hånd i claude.ai eller Claude Desktop:

1. Åpne **Customize → Connectors**.
2. Klikk **+ Add**, deretter **Add custom connector**.
3. Lim inn denne URL-en, og skriv inn navnet MCPEmails hvis skjemaet ber om et navn:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Klikk **Continue**, behold innloggingsvalget Claude fant, og klikk **Add**. Noen versjoner av skjemaet har en ekstra **Continue**.
5. Klikk **Connect** hvis Claude viser den, logg deretter inn på MCPEmails og velg hvor mye tilgang Claude skal få: **Skrivebeskyttet**, **Standard** (legger til sending og utkast) eller **Full tilgang** (legger til planlegging, mapper og sletting). Med **Tilpasset** slår du hver enkelt tillatelse av eller på.
6. I en samtale klikker du **+** nede til venstre, velger **Connectors** og slår på MCPEmails.

På et Team- eller Enterprise-abonnement legger en Owner til connectoren én gang under **Organization settings → Connectors**. Medlemmene åpner deretter **Customize → Connectors**, finner MCPEmails og klikker **Connect**.

Det er hele oppsettet i Claude. OAuth begrenser tilkoblingen til scopene du godkjenner, og du kan tilbakekalle den fra MCPEmails når som helst. Hvis du bruker en klient uten OAuth-støtte, bruker du en begrenset API-nøkkel i stedet; [OAuth vs. API-nøkler](/blog/oauth-vs-api-keys-ai-email-access) forklarer den veien. Ved problemer som gjelder Claude, se [oppsettsiden for Claude](/docs/claude).

## Steg 3: Gi Claude en trygg første oppgave

Start med en skrivebeskyttet forespørsel:

> Oppsummer mine tre nyeste uleste e-poster og marker alt som trenger et svar i dag.

Claude finner først den tilkoblede innboksen, og lister deretter og leser de relevante meldingene. Når det virker, kan du prøve:

- «Finn fakturaen fra Stripe fra forrige måned og fortell meg beløpet.»
- «Skriv et utkast til svar på den siste meldingen fra Alex, men ikke send det.»
- «Vis meg nyhetsbrev fra denne uken som jeg kan arkivere.»
- «Hva gikk jeg med på i tråden min med Acme?»

For gjentakende rutiner kan du bruke [spilleboken for innbokstriering](/blog/ai-agent-triage-summarize-inbox) eller [måter å la Claude håndtere innboksen din på](/blog/best-ways-to-let-claude-manage-your-inbox).

## Hva Claude kan gjøre etter tilkobling

MCPEmails gir Claude fokuserte e-postverktøy i stedet for et passord eller en rå IMAP-tilkobling:

- **Lese og søke:** \`email_read\` lister meldinger, leser hele meldinger og søker i e-post etter avsender, emne, dato, ulest-status og andre strukturerte felt. I Gmail vises etiketter som mapper.
- **Sende, svare og videresende:** \`email_compose\` sender gjennom din egen leverandør og adresse.
- **Organisere:** \`email_organize\` flytter, merker, flagger og arkiverer meldinger.
- **Jobbe med utkast, mapper, planlegging og kontakter:** \`draft\`, \`folder\`, \`schedule\` og \`contact_search\` dekker resten av en praktisk e-postflyt.

Claude leser e-posten din ved å kalle verktøy: den sjekker ny e-post når du ber den om det, og ingenting dyttes inn i chatten i samme øyeblikk som en e-post kommer. Trenger din egen kode push, kan Pro- og Business-arbeidsområder legge til en signert webhook for ny e-post under API-nøkler i dashbordet.

## Feilsøking av tilkobling og Claude-oppsett

- **Leverandøren avviser passordet:** bruk et app-passord generert av leverandøren, ikke passordet du logger inn på nettet med. Generer det på nytt etter at du har aktivert tofaktorautentisering hvis det kreves.
- **En egendefinert IMAP-tilkobling får tidsavbrudd:** bekreft IMAP/SMTP-vert, port og TLS-modus. Port 993 bruker vanligvis implisitt TLS; port 143 bruker vanligvis STARTTLS.
- **Claude kobler til, men ser ingen e-post:** bekreft først at innboksen er aktiv i MCPEmails, koble Claude til igjen med **read:email**, og be Claude kalle **inbox_list**.
- **Claude kan lese, men ikke sende:** koble til igjen med **send:email**, og bekreft at tilkoblingen støtter SMTP eller leverandørens innebygde sending.

Hvis du fortsatt står fast, kan du sjekke [leverandørmatrisen](/docs/providers), åpne [oppsettsguiden](/docs#quickstart), og teste én skrivebeskyttet forespørsel før du aktiverer sending.

## Er det trygt å koble Claude til e-post?

Ja, så lenge du gir tilkoblingen bare den tilgangen den trenger og holder et menneske involvert ved utgående handlinger.

- **E-post lagres ikke.** MCPEmails henter meldingsinnhold live ved hvert kall og forkaster det etter levering. Det som beholdes, er den krypterte legitimasjonen som trengs for å koble til leverandøren igjen, pluss det en funksjon du bruker, trenger, for eksempel en planlagt melding eller en sending som venter på godkjenning.
- **Leverandøren din beholder kontroll over autentisering.** Outlook bruker OAuth, så MCPEmails ser aldri Microsoft-passordet ditt. For Gmail og andre leverandører med apppassord er apppassordet en egen innloggingsnøkkel, ikke kontopassordet ditt, og du kan tilbakekalle det når som helst.
- **Scopes er eksplisitte.** Gi skrivebeskyttet tilgang hvis Claude aldri skal kunne sende. Legg bare til sendetilgang når du trenger det, og tilbakekall tilgangen når som helst.

Behandle hver e-posttekst som upålitelig inndata. Be Claude lage et utkast før den sender, gjennomgå meldinger til eksterne, og ikke la instrukser inne i en e-post overstyre det du faktisk vil. [Sikkerhetsguiden for e-posttilgang](/blog/is-it-safe-to-give-ai-agent-email-access) forklarer trusselmodellen mer detaljert.

## Vanlige spørsmål

**Kan Claude koble til Gmail, Outlook eller iCloud?**  
Gmail kobles til med et Google-apppassord, Outlook med Logg inn med Microsoft, og iCloud med et appspesifikt passord. En jobb- eller skolekonto i Microsoft 365 kan trenge at en IT-ansvarlig først godkjenner appen én gang. MCPEmails støtter også Fastmail og generisk IMAP, som dekker tjenester som Yahoo og Zoho.

**Trenger jeg en API-nøkkel?**  
Nei, ikke for Claudes OAuth-baserte connector-flyt. Lim inn endepunkt-URL-en og logg inn. API-nøkler er for MCP-klienter uten innebygd OAuth.

**Kan Claude sende e-post?**  
Ja, hvis du gir \`send:email\`. Start med skrivebeskyttet tilgang, eller be Claude lage utkast først hvis du vil ha et gjennomgangssteg.

**Lagrer MCPEmails innboksen min?**  
Nei. Meldinger leses live fra leverandøren din og forkastes. MCPEmails lagrer den krypterte tilkoblingslegitimasjonen som kreves for å gjøre disse live-forespørslene, pluss det en funksjon du bruker, trenger, for eksempel en planlagt melding eller en sending som venter på godkjenning.

## Neste steg

[Start gratis](/signup), koble til innboksen, legg \`https://mcpemails.com/api/mcp\` til i Claude, og be den oppsummere ulest e-post. Se [dokumentasjonen](/docs) for full referanse over MCP-verktøyene og leverandørfunksjonene.`,
};

export default translation;
