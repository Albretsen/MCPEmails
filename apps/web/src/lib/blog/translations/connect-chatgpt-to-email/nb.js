const translation = {
  title: 'Koble ChatGPT til e-posten din: Yahoo, iCloud, Outlook og IMAP',
  description:
    'Koble e-post til ChatGPT med Any Mailbox. Velg innbokser, test IMAP-tilgangen og styr hva ChatGPT får gjøre. Med veiledning for egne MCP-servere og Codex.',
  coverAlt:
    'Koble ChatGPT og OpenAI Codex til Gmail, Outlook, iCloud, Fastmail og IMAP-e-post med MCPEmails',
  content: `Har du e-post på eget domene? Koble [IMAP-postkassen](/connect/imap) til MCPEmails og velg **Any Mailbox** i ChatGPT. For Gmail og Outlook kan du først sjekke om arbeidsområdet allerede har en app som dekker behovet ditt.

To OpenAI-flater er involvert, og de settes opp på hver sin måte. ChatGPT kjører en OAuth-flyt i nettleseren, så det finnes ingen API-nøkkel å lime inn. OpenAI Codex kjører i terminalen og logger også inn i nettleseren, etter én kommando. Samme endepunkt, samme verktøy.

**Hopp til:** [Oppsett i ChatGPT](#steg-2-legg-til-koblingen-i-chatgpt) · [OpenAI Codex](#openai-codex-i-terminalen) · [Feilsøking](#feilsøking)

## Koble jobbmailen til ChatGPT

Sjekk først hvilke apper arbeidsgiveren tillater. Er en godkjent e-postapp allerede tilgjengelig i ChatGPT, kan du prøve den med en testmelding. For en adresse hos en annen leverandør enn Google eller Microsoft kan du [finne e-postverten](/connect/custom-domain), koble til innboksen i steg 1 og følge oppsettet i steg 2.

Begrens tilgangen til én jobbkonto. Send en testmelding fra webmail og bytt ut eksempeladressen med din egen.

> Søk bare i ordre@example.com etter «Ordretest 218». Vis avsender, dato og emne. Ikke endre noe.

Hvis ordre@ videresender til en privat innboks, kan tilkoblingen gi tilgang til annen post. Be IT om en egen postkasse før dere [deler kundeposten](/for/customer-support).

## Dette trenger du

- **ChatGPT, uansett abonnement.** Any Mailbox kan installeres på alle ChatGPT-abonnementer, også Free, Go og Plus. I et Business- eller Enterprise-arbeidsområde kan det hende en administrator må tillate den først. Det gjelder egne krav for [egendefinerte MCP-servere](https://help.openai.com/en/articles/12584461).
- **En gratis MCPEmails-konto.** [Opprett en her](/signup). Gratisplanen rommer én tilkoblet innboks og krever ikke kort.
- **Én postkasse.** Gmail, Outlook eller Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex, eller hva som helst som snakker IMAP og SMTP.

Hvis ChatGPT-arbeidsområdet ditt verken tillater Any Mailbox eller en egen MCP-server, fungerer den samme innboksen og URL-en allerede i [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) og de andre [støttede klientene](/docs/clients).

## Steg 1: Koble innboksen til MCPEmails

I MCPEmails-dashbordet åpner du **Innbokser** og deretter **Koble til innboks**, og velger leverandøren din.

### Gmail og Google Workspace

Gmail kobles til med et Google-apppassord over IMAP. Slå på totrinnsbekreftelse, lag apppassordet på myaccount.google.com/apppasswords, og lim inn de 16 bokstavene sammen med hele Gmail-adressen din; det vanlige Google-passordet ditt fungerer ikke. En Google Workspace-administrator kan slå av apppassord for domenet, så spør administratoren hvis valget mangler. [Gmail-veiledningen](/blog/connect-gmail-to-claude) har stegene.

### iCloud, Fastmail, Yahoo og Zoho

Disse vil ha et apspesifikt passord, ikke passordet du skriver inn på nettet. Opprett ett hos leverandøren, velg leverandøren i MCPEmails, og lim det inn. Fastmail og Zoho har også en innloggingsknapp på kortet sitt: **Logg inn med Fastmail** og **Logg inn med Zoho**. [Veiledningen for iCloud, Fastmail og IMAP](/blog/connect-icloud-fastmail-imap-to-claude) har de nøyaktige stegene.

### Outlook og Microsoft 365

Outlook kobles til med Logg inn med Microsoft, ikke et app-passord: velg **Outlook**, klikk **Koble til med Microsoft** og godkjenn. Personlige Outlook.com-, Hotmail-, Live- og MSN-kontoer kobles til med en gang. Jobb- eller skolekontoer i Microsoft 365 kan trenge at en IT-ansvarlig først godkjenner appen én gang for hele organisasjonen; dashbordet gir deg en lenke du kan sende dem. [Guiden for Outlook og Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) har detaljene.

### Alle andre IMAP-postkasser

Velg **IMAP / SMTP**. Kontroller servernavn og porter hos leverandøren. Bruk passordet til postkassen eller et app-passord hvis leverandøren krever det. Under avanserte innstillinger kan du angi et eget brukernavn eller velge kun mottak. Se [leverandøroversikten](/docs/providers) og [oppsettsveiledningene](/connect).

Koble til mer enn én postkasse hvis planen din tillater det. ChatGPT finner dem med \`inbox_list\`, så du limer aldri inn en postkasse-id i en forespørsel.

## Steg 2: Legg til koblingen i ChatGPT

**Raskeste vei: pluginkatalogen.** Siden 16. november 2026 finnes MCPEmails i pluginkatalogen i ChatGPT som **Any Mailbox**. Åpne [Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) i ChatGPT. Lenken fungerer også på mobil. I skrivebordsappen åpner du **Plugins** i sidepanelet og søker etter Any Mailbox. Velg **Install plugin** hvis knappen vises, deretter **Connect**, og logg inn hos MCPEmails. Any Mailbox kan installeres på alle ChatGPT-abonnementer, også Free, Go og Plus. I et Business- eller Enterprise-arbeidsområde kan det hende en administrator må tillate den først. Tillater ikke arbeidsområdet den, legger du til en egendefinert MCP-server med stegene under.

1. På chatgpt.com åpner du **Plugins**, velger plussknappen og velger **Add custom MCP server**. I et Business-arbeidsområde gjør en administrator eller eier dette.
2. Kall den MCPEmails.
3. Lim inn denne URL-en under **Connection**:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Velg **OAuth**, kryss av for **I understand and want to continue**, og klikk **Create as a plugin**.
5. Logg inn med MCPEmails og godkjenn.
6. Installer pluginen du nettopp opprettet, start en ny samtale, skriv **@** og velg MCPEmails. Valget gjelder den ene meldingen, så @-nevn MCPEmails igjen når et oppfølgingsspørsmål trenger e-posten din.

Velg OAuth, ikke "ingen autentisering". Denne serveren avviser anonyme kall, så en kobling opprettet uten autentisering ser riktig ut under oppsettet og feiler så ved første verktøykall, som er den forvirrende rekkefølgen. Med OAuth registrerer ChatGPT seg selv og fullfører en authorization code-flyt med PKCE: ingen klient-id å opprette, ingen klienthemmelighet noe sted. OpenAI flytter disse menyene innimellom, så sjekk [oppsettssiden for ChatGPT](/docs/chatgpt) for gjeldende sti.

## Steg 3: Godkjenn bare de tilgangene du trenger

Samtykkeskjermen er vår, ikke OpenAIs. For ChatGPT åpner den på **Full tilgang**, fordi ChatGPT ikke kommer tilbake senere for å be om mer tilgang. Velg et smalere nivå før du klikker **Gi tilgang** hvis du vil det: **Skrivebeskyttet** er nok til triagering, oppsummering og til å finne ting, og tar hver eneste irreversible handling av bordet. **Tilpass tillatelser** viser alle ni tillatelsene (lese, søke, sende, mapper, slette, utkast, kontakter, planlegging og automatiseringer). Skjermen gir også som standard tilgang til alle innbokser i arbeidsområdet, også dem du kobler til senere; velg bestemte innbokser der for å begrense det.

Å gi for lite er til å rette opp i. Når et verktøy trenger en tillatelse ChatGPT-tilkoblingen mangler, sier verktøyresultatet hvilken som mangler og ber ChatGPT koble til på nytt. En eier eller administrator av arbeidsområdet kan også kreve [menneskelig godkjenning](/blog/approve-ai-agent-email-sends) ved å sette en innboks til **Se gjennom før sending** i dashbordet, som holder tilbake hver sending, hvert svar, hver videresending, hver utkastsending og hver planlagt sending til en innlogget person godkjenner den.

## Steg 4: Gi ChatGPT en trygg første oppgave

Start med lesetilgang:

> Oppsummer de tre nyeste uleste e-postene mine og marker alt som trenger svar i dag. Ikke send, flytt eller slett noe.

ChatGPT finner innboksen først, og leser så bare meldingene den trenger. Når det fungerer, kan du prøve:

- "Finn fakturaen fra Stripe fra forrige måned og fortell meg beløpet."
- "Skriv et svar til den nyeste meldingen fra Alex, men la det ligge som utkast."
- "Vis meg nyhetsbrev fra denne uken jeg kunne arkivert, og vent på bekreftelsen min."

For rutiner du gjentar, start fra [triageringsoppskriften for innboksen](/blog/ai-agent-triage-summarize-inbox) eller [samlingen med arbeidsflyt-forespørsler](/blog/ai-agent-email-workflows-and-prompts).

## Dette kan ChatGPT gjøre når det er koblet til

Hva ChatGPT kan gjøre, avhenger av tilgangen du gir.

- **Lesetilgang**. Spør hvilke innbokser som er koblet til, og søk deretter i én adresse etter en avsender og et emne. Be om teksten fra et støttet vedlegg.
- **Standard**. Lagre et svar som utkast og sjekk det i e-postappen. Du trenger også SMTP for å sende.
- **Full eller tilpasset tilgang**. Flytt en melding til en mappe eller planlegg en sending. Sjekk senderegelen til innboksen før du regner med automatisk levering.

Én begrensning å planlegge rundt: inne i en chat ser ChatGPT etter ny post når du ber den om det, ikke i det øyeblikket en melding lander. Ingenting i koblingen vekker ChatGPT av seg selv. (Din egen kode kan vekkes: Pro- og Business-arbeidsområder kan legge til en webhook under API-nøkler som poster til URL-en din når det kommer ny post.)

## OpenAI Codex i terminalen

Codex er en annen flate enn ChatGPT på nett, og settes opp med en kommando. Terminalen logger nå inn med nettleseren, så det er ingen nøkkel å opprette:

1. Kjør \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`. Codex oppdager at serveren støtter OAuth, og åpner nettleseren.
2. Logg inn på MCPEmails, velg på samtykkeskjermen hvor mye tilgang Codex får, og klikk **Gi tilgang**.
3. Åpnet ikke nettleseren seg, kjører du \`codex mcp login mcpemails\`.

På en maskin uten nettleser er en nøkkel i en Bearer-header fortsatt veien. I dashbordet åpner du **API-nøkler** og oppretter en nøkkel med bare tilgangene denne agenten trenger. Legg den i en miljøvariabel og gi navnet på variabelen til \`codex mcp add\` med \`--bearer-token-env-var\`. Codex sender da nøkkelen i \`Authorization: Bearer\`-headeren. Nøkkel- og OAuth-tilkoblinger treffer det samme endepunktet og ser den samme verktøykatalogen. Den eneste forskjellen er hvor tokenet kom fra. For å teste endepunktet først har [veiledningen for rå HTTP](/docs/curl) et \`tools/list\`-kall på én linje, og [OAuth mot API-nøkler](/blog/oauth-vs-api-keys-ai-email-access) forklarer når hver vei er den riktige.

Avgrens tilgangen stramt. Bare lesetilgang er som regel riktig for en kodeagent: en som kan oppsummere en supporttråd er nyttig, en som kan sende e-post uten tilsyn er en helt annen risikokategori.

## Feilsøking

- **Ingen mulighet til å legge til en egen MCP-server.** Egne MCP-servere legges til på chatgpt.com i en nettleser, ikke i mobilappen. OpenAI tilbyr dem bare til arbeidsområder på Business, Enterprise og Edu, og i et Business-arbeidsområde er det en administrator eller eier som oppretter den. På andre abonnementer bruker du Any Mailbox.
- **Koblingen feiler ved første verktøykall.** Den ble sannsynligvis opprettet uten autentisering. Slett den og opprett den på nytt med OAuth.
- **Koblingen er opprettet, men ChatGPT svarer uten å røre e-posten din.** Skriv **@** og velg **Any Mailbox** eller navnet på din egen kobling.
- **Leverandøren avviser passordet ditt.** Kontroller brukernavnet og sjekk om leverandøren krever et app-passord. Noen leverandører utsteder det bare når tofaktorautentisering er slått på.
- **En egendefinert IMAP-tilkobling får tidsavbrudd.** Bekreft vert, port og TLS-modus. Port 993 bruker normalt implisitt TLS. Port 143 bruker normalt STARTTLS.
- **ChatGPT kobler til, men ser ingen post.** Sjekk at innboksen er aktiv i dashbordet, bekreft at tilkoblingen har \`read:email\`, og be ChatGPT kalle \`inbox_list\` først.

## Vanlige spørsmål

**Kan ChatGPT lese og sende e-posten min?**
Gjennom Any Mailbox-pluginen eller en egendefinert MCP-server, ja: lese, søke, sende, svare, videresende, organisere og planlegge, alt begrenset til tilgangene du godkjenner under oppsettet.

**Trenger jeg en API-nøkkel for ChatGPT?**
Nei. Velg OAuth, så registrerer ChatGPT seg selv og fullfører flyten. API-nøkler er for skript og for maskiner uten nettleser.

**Settes Codex opp på samme måte?**
Nei. Codex settes opp fra terminalen: kjør \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`, så åpner Codex nettleseren for den samme innloggingen. En avgrenset API-nøkkel i en \`Authorization: Bearer\`-header er for maskiner uten nettleser. Samme endepunkt, samme verktøy.

**Lagres e-posten min på serverne deres?**
MCPEmails henter meldinger ved behov og lagrer påloggingsopplysningene kryptert. Innhold kan lagres i påvente av godkjenning eller planlagt sending. ChatGPT mottar resultatene fra verktøyene.

**Hva koster det?**
Gratis dekker én tilkoblet innboks, med grensene som står på [prissiden](/pricing). Betalte planer legger til innbokser.

## Neste steg

[Start gratis](/signup), koble til innboksen og åpne Any Mailbox i ChatGPT. Spør hvilke innbokser den har tilgang til. Se [oppsettsveiledningen](/docs/chatgpt) og [dokumentasjonen](/docs).`,
};

export default translation;
