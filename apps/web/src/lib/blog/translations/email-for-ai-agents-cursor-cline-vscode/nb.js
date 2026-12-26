const translation = {
  title: 'Sette opp e-post for AI-agenter i Cursor, Cline og VS Code',
  description: 'Gi kodeagenten din e-posttilgang i Cursor, Cline og VS Code. Cursor og VS Code bruker OAuth, mens Cline og skript bruker en avgrenset API-nøkkel.',
  coverAlt: 'Sette opp e-posttilgang for AI-kodeagenter i Cursor, Cline og VS Code over MCP',
  content: `Her er kortversjonen. For å gi en kodeagent i editoren din tilgang til en ekte innboks, peker du den mot ett MCP-endepunkt: \`https://mcpemails.com/api/mcp\`. Cursor og VS Code snakker OAuth, så du limer inn den URL-en og logger inn. Cline, JetBrains og ethvert egendefinert skript gjør ikke OAuth-dansen, så de autentiserer med en avgrenset API-nøkkel sendt som en \`Authorization: Bearer\`-header. Samme endepunkt, samme verktøy, to veier inn.

Denne guiden dekker begge løypene, viser hvordan du lager en API-nøkkel avgrenset til nøyaktig \`read:email\` og \`send:email\`, og avslutter med en utviklingsflyt jeg faktisk bruker: agenten sorterer innboksen min og sender svar uten at jeg forlater editoren. Vil du ha det store bildet først, er pilarguiden om [hvordan du gir AI-agenten din tilgang til e-post](/blog/how-to-give-your-ai-agent-email-access) stedet å begynne.

## Før du kobler opp noen klient: koble til en innboks

MCP-serveren eier ikke e-posten din. Den megler en levende tilkobling til hvilken leverandør du allerede bruker, henter meldinger ved kalltidspunktet og forkaster dem. E-posten agenten din leser, lagres ikke. Så steg én skjer i dashbordet, ikke i editoren din.

Gå til **Dashbord → Innbokser → Koble til innboks** og velg en leverandør:

- **Gmail** → et Google-apppassord over IMAP. Slå på totrinnsbekreftelse, lag et på myaccount.google.com/apppasswords, og lim inn de 16 bokstavene sammen med hele Gmail-adressen din. En Google Workspace-administrator kan slå av apppassord for domenet.
- **Outlook / Microsoft 365** → OAuth med Logg inn med Microsoft, uten app-passord. Personlige Outlook.com-, Hotmail-, Live- og MSN-kontoer kobles til med en gang. En jobb- eller skolekonto i Microsoft 365 kan trenge at en IT-ansvarlig først godkjenner appen én gang for hele organisasjonen; dashbordet gir deg en lenke du kan sende dem.
- **iCloud, Fastmail, Yahoo, Zoho eller en hvilken som helst generisk IMAP-vert** → et app-spesifikt passord. Generer det i leverandørens innstillinger (for iCloud er det account.apple.com) og lim det inn.

Fastmail og Zoho har også egen innlogging (**Logg inn med Fastmail**, **Logg inn med Zoho**), så der kan du hoppe over app-passordet. Er du på iCloud eller Fastmail, har [gjennomgangen av oppsett for iCloud, Fastmail og IMAP](/blog/connect-icloud-fastmail-imap-to-claude) detaljene per leverandør. På Outlook, se [hvordan du kobler til Outlook og Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp).

Når en innboks er koblet til, når agenten den gjennom verktøy. Du limer aldri inn en UUID eller et passord i editorkonfigurasjonen din.

## Cursor: lim inn URL-en, logg inn, ferdig

Cursor støtter OAuth 2.0 for MCP-servere, som er den smertefrie løypen. Det finnes ingen API-nøkkel og ingen hemmelighet å håndtere i en konfigurasjonsfil.

1. Åpne Cursor-innstillingene og finn seksjonen for MCP-servere.
2. Legg til en ny server med URL-en \`https://mcpemails.com/api/mcp\`.
3. Cursor åpner et nettleservindu. Logg inn på MCPEmails-kontoen din og velg hvor mye tilgang agenten skal få: **Skrivebeskyttet**, **Standard** (legger til sending og utkast) eller **Full tilgang** (legger til planlegging, mapper og sletting).
4. Tilkoblingen blir grønn og e-postverktøyene dukker opp i Cursors verktøyliste.

Under panseret er det OAuth 2.0 authorization code med PKCE, og tokenet Cursor holder er avgrenset til nøyaktig det du godkjente. Ga du bare \`read:email\`, kan agenten bokstavelig talt ikke sende. Når du er ferdig, kan du tilbakekalle tilkoblingen fra **Dashbord → API-nøkler** (OAuth-tildelinger bor der også) med ett klikk, og Cursors tilgang dør umiddelbart.

VS Code følger den samme flyten: kjør **MCP: Add Server** fra Command Palette, velg **HTTP**, lim inn URL-en og godkjenn innloggingen. Det gjør også Claude Desktop og claude.ai hvis du også kjører dem.

## Cline, JetBrains og egendefinerte skript: bruk en API-nøkkel

Cline, JetBrains og alt du selv skripter, implementerer ikke OAuth-håndtrykket. For dem oppretter du en API-nøkkel og sender den som et bearer-token. Dette er også det rette valget for CI-jobber og cron-drevet automatisering der det ikke finnes noe menneske til å klikke på et godkjenningsbilde.

### Steg 1: opprett en avgrenset API-nøkkel

I **Dashbord → API-nøkler**, klikk **Opprett nøkkel**. Gi den et navn du kjenner igjen senere (\`cline-laptop\`, \`triage-cron\`), og velg så omfangene dens:

- \`read:email\` for liste, søk og lesing.
- \`send:email\` for sending og svar.

Gi bare det klienten trenger. En skrivebeskyttet sorteringsassistent har ingenting å gjøre med å holde \`send:email\`. Nøkkelen vises nøyaktig én gang: kopier den i det øyeblikket den dukker opp, for du kan ikke se den igjen. Mister du den, roterer du den, du gjenoppretter den ikke.

### Steg 2: legg nøkkelen i klientkonfigurasjonen din

For Cline legger du enten til serveren i fanen **Remote Servers** (lim inn URL-en, sett Transport Type til **Streamable HTTP**, og legg så til en \`Authorization\`-header med verdien \`Bearer\`, et mellomrom og nøkkelen din), eller du åpner **Configure MCP Servers** og legger dette til i \`cline_mcp_settings.json\`. Det kjører npm-pakken \`mcpemails\`, som sender hvert kall videre til endepunktet med nøkkelen din:

\`\`\`json
{
  "mcpServers": {
    "mcpemails": {
      "command": "npx",
      "args": ["-y", "mcpemails"],
      "env": {
        "MCPEMAILS_API_KEY": "YOUR_API_KEY"
      }
    }
  }
}
\`\`\`

Et rått cURL-kall for å bekrefte at nøkkelen virker før du rører noen editor:

\`\`\`bash
curl -s https://mcpemails.com/api/mcp \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
\`\`\`

Får du en verktøyliste tilbake, er du tilkoblet. En \`-32001\`-feil betyr at nøkkelen er ugyldig, og en \`-32004\` (HTTP 403) at den mangler et omfang verktøyet trenger; ingen av dem er gjentakbare, så fiks nøkkelen i stedet for å gå i loop. Ikke commit nøkkelen. Les den fra en miljøvariabel og hold den utenfor git. Veier du hvilken autentiseringsmodell du skal bruke hvor, legger [OAuth vs API-nøkler for AI-e-posttilgang](/blog/oauth-vs-api-keys-ai-email-access) frem avveiningene.

## Verktøyene agenten din får

Begge løypene eksponerer den samme flaten. En håndfull konsoliderte, handlingsbaserte verktøy dekker arbeidet:

- \`inbox_list\`: kall alltid dette først for å oppdage tilkoblede innbokser og ID-ene deres.
- \`email_read\` (handling \`list\`): paginert, nyeste først.
- \`email_read\` (handling \`read\`): parset ren tekst, valgfri renset HTML, vedlegg.
- \`email_read\` (handling \`search\`): søk etter avsender, emne, dato, ulest-status og andre strukturerte felt, oversatt til hver leverandørs eget søk.
- \`email_compose\` (handling \`send\`): sett sammen med CC/BCC, HTML, vedlegg opptil 15 MB.
- \`email_compose\` (handling \`reply\`): setter In-Reply-To- og References-headere for deg slik at tråden holdes intakt.

Det finnes noen flere for flagg og flytting (\`email_organize\`), mapper, planlagt sending og kontakter, men disse få gjør brorparten av det reelle arbeidet.

## En utviklingsflyt som gjør seg fortjent til plassen

Her er det det lønner seg. Jeg holder en les+send-nøkkel koblet inn i editoren min og lener meg på agenten i de delene av dagen jeg ellers ville mistet til innboksen.

Morgensortering, skrevet rett inn i chatpanelet:

> Kall inbox_list, og list så ulest fra arbeidsinnboksen min de siste 12 timene. Grupper dem: trenger svar, FYI og støy. For FYI-bunken, gi meg én linje hver.

Agenten kjører \`inbox_list\`, deretter \`email_read\` med handling \`list\` og \`unread\` satt, leser de som betyr noe, og leverer tilbake et sortert sammendrag. Når jeg ser en jeg vil ha besvart, følger jeg opp:

> Svar på meldingen fra designkonsulenten og bekreft at torsdag klokken 14 fungerer, hold det kort.

Den kaller \`email_compose\` med handling \`reply\`, trådingen er håndtert, og svaret går ut gjennom min egen Gmail, så det lander fra adressen min med domenets omdømme. For en grundigere behandling av sorteringsledetekster, se [hvordan du får en AI-agent til å sortere og oppsummere innboksen din](/blog/ai-agent-triage-summarize-inbox).

Én begrensning: MCP-verktøyene ringer aldri deg. Vil du at agenten skal reagere på innkommende meldinger, poller du med \`email_read\` (handling \`list\` og \`unread: true\`) etter en plan, eller du lar en webhook for ny post vekke koden din (Pro- og Business-arbeidsområder legger til en under API-nøkler i dashbordet, og den poster meldings-ID-ene til URL-en din). Uansett former det hvordan du bygger noe som helst reaktivt, som en [autosvarer over MCP](/blog/build-email-auto-responder-mcp-agent).

## Ratebegrensninger for skriptet tilgang

Driver du serveren fra en cron-jobb eller en tett agentløkke, ta hensyn til grensene. Hver plan har et tak per minutt for hele arbeidsområdet, og hver API-nøkkel får minutt-, time- og døgnvinduer dimensjonert etter planen, så én nøkkel kan bruke hele planens tak per minutt, og flere nøkler deler det. Vellykkede \`tools/call\`-svar har \`RateLimit-Limit\`, \`RateLimit-Remaining\` og \`RateLimit-Reset\`, og en 429 har \`Retry-After\`. Se [prissiden](/pricing) for taket på hver plan.

Når du treffer en hastighetsgrense, returnerer serveren en gjentakbar feil (kode \`-32003\`) med \`data.retry_after\` i sekunder. Respekter den: bakk av så lenge og prøv igjen. Men ikke alt kan prøves på nytt: hvis et arbeidsområde treffer en bruksgrense på planen, returnerer kallet et vanlig verktøyresultat med \`isError: true\` og en \`_meta["com.mcpemails/usage_limit"]\`-blokk, uten \`retry_after\`, og ingen nye forsøk løser det før \`reset_at\`. Og prøv aldri blindt på nytt en \`email_compose\`-sending ved en generisk feil; du fyrer av duplikater. Sjekk først om den gikk ut, med \`email_read\` og handlingen \`send_status\`.

## Oppsummering

Cursor og VS Code kobler deg opp med en URL og en innlogging. Cline, JetBrains og skript krever en avgrenset nøkkel. Begge treffer det samme endepunktet og de samme verktøyene, og begge holder legitimasjonen din utenfor repoet ditt og utenfor modellens kontekst. Bruker du ChatGPT eller Codex utenfor editoren? [Guiden for e-postoppsett i ChatGPT](/blog/connect-chatgpt-to-email) dekker begge.

[Kom i gang gratis](/signup) og koble til din første innboks, eller les [dokumentasjonen](/docs) for den fullstendige verktøyreferansen.`,
};

export default translation;
