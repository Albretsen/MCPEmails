const translation = {
  title: 'Koble ChatGPT til e-posten din: Yahoo, iCloud, Outlook og IMAP',
  description:
    'Steg for steg: koble Gmail, Outlook, iCloud, Fastmail eller en hvilken som helst IMAP-innboks til ChatGPT med en egendefinert MCP-kobling, og til OpenAI Codex med en avgrenset nøkkel. Ingen e-post lagres.',
  coverAlt:
    'Koble ChatGPT og OpenAI Codex til Gmail, Outlook, iCloud, Fastmail og IMAP-e-post med MCPEmails',
  content: `ChatGPT kommer ikke til en postkasse på egen hånd. Den trenger en MCP-server foran e-posten din, og MCPEmails er den serveren: koble til en innboks én gang, pek ChatGPT mot én enkelt URL, og den får de samme e-postverktøyene enten posten ligger i Gmail, Outlook eller Microsoft 365, iCloud, Fastmail, Yahoo, Zoho eller på en egen IMAP-server.

To OpenAI-flater er involvert, og de autentiserer på hver sin måte. ChatGPT kjører en OAuth-flyt i nettleseren, så det finnes ingen API-nøkkel å lime inn. OpenAI Codex kjører i terminalen, så den bruker en avgrenset bearer-nøkkel i stedet. Samme endepunkt, samme verktøy.

**Hopp til:** [Oppsett i ChatGPT](#steg-2-legg-til-koblingen-i-chatgpt) · [OpenAI Codex](#openai-codex-i-terminalen) · [Feilsøking](#feilsøking)

## Koble jobbmailen til ChatGPT

Sjekk først hvilke apper arbeidsgiveren tillater. Er en godkjent e-postapp allerede tilgjengelig i ChatGPT, kan du prøve den med en testmelding. For en adresse hos en annen leverandør enn Google eller Microsoft kan du [finne e-postverten](/connect/custom-domain), koble til innboksen i steg 1 og følge oppsettet i steg 2.

Begrens tilgangen til én jobbkonto. Send en testmelding fra webmail og bytt ut eksempeladressen med din egen.

> Søk bare i ordre@example.com etter «Ordretest 218». Vis avsender, dato og emne. Ikke endre noe.

Hvis ordre@ videresender til en privat innboks, kan tilkoblingen gi tilgang til annen post. Be IT om en egen postkasse før dere [deler kundeposten](/for/customer-support).

## Dette trenger du

- **Et betalt ChatGPT-abonnement, i nettleseren.** OpenAIs [hjelpeside om egne MCP-servere](https://help.openai.com/en/articles/12584461) lister dem for Business- og Enterprise/Edu-arbeidsområder på chatgpt.com, med lese- og henteverktøy bare på Pro; den nevner ikke Go eller Plus. Du kan ikke legge til en i mobilappen. På Business og Enterprise legger en administrator eller eier den til og publiserer den for arbeidsområdet.
- **En gratis MCPEmails-konto.** [Opprett en her](/signup). Gratisplanen rommer én tilkoblet innboks og krever ikke kort.
- **Én postkasse.** Gmail, Outlook eller Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex, eller hva som helst som snakker IMAP og SMTP.

Hvis ChatGPT-abonnementet ditt ikke kan legge til en egen MCP-server, fungerer den samme innboksen og URL-en allerede i [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) og de andre [støttede klientene](/docs/clients).

## Steg 1: Koble innboksen til MCPEmails

I MCPEmails-dashbordet åpner du **Inboxes** og deretter **Connect Inbox**, og velger leverandøren din.

### Gmail og Google Workspace

Gmail kobles til med et Google-apppassord over IMAP. Slå på totrinnsbekreftelse, lag apppassordet på myaccount.google.com/apppasswords, og lim inn de 16 bokstavene sammen med hele Gmail-adressen din; det vanlige Google-passordet ditt fungerer ikke. En Google Workspace-administrator kan slå av apppassord for domenet, så spør administratoren hvis valget mangler. [Gmail-veiledningen](/blog/connect-gmail-to-claude) har stegene.

### iCloud, Fastmail, Yahoo og Zoho

Disse vil ha et apspesifikt passord, ikke passordet du skriver inn på nettet. Opprett ett hos leverandøren, velg leverandøren i MCPEmails, og lim det inn. [Veiledningen for iCloud, Fastmail og IMAP](/blog/connect-icloud-fastmail-imap-to-claude) har de nøyaktige stegene.

### Outlook og Microsoft 365

Outlook kobles til med Logg inn med Microsoft, ikke et app-passord: velg **Outlook**, klikk **Koble til med Microsoft** og godkjenn. Personlige Outlook.com-, Hotmail-, Live- og MSN-kontoer kobles til med en gang. Jobb- eller skolekontoer i Microsoft 365 kan trenge at en IT-ansvarlig først godkjenner appen én gang for hele organisasjonen; dashbordet gir deg en lenke du kan sende dem. [Guiden for Outlook og Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) har detaljene.

### Alle andre IMAP-postkasser

Velg **IMAP** og skriv inn adressen og apppassordet. Vanlige innstillinger oppdages automatisk. Et eget domene kan trenge vert, port og sikkerhetsmodus fra leverandøren din. [Leverandørmatrisen](/docs/providers) viser hva hver enkelt støtter, og det finnes en side per leverandør under [connect](/connect), blant annet [Gmail](/connect/gmail), [Outlook](/connect/outlook), [Microsoft 365](/connect/office365), [iCloud](/connect/icloud) og [generisk IMAP](/connect/imap).

Koble til mer enn én postkasse hvis planen din tillater det. ChatGPT finner dem med \`inbox_list\`, så du limer aldri inn en postkasse-id i en forespørsel.

## Steg 2: Legg til koblingen i ChatGPT

**Raskeste vei: pluginkatalogen.** Siden 16. november 2026 finnes MCPEmails i pluginkatalogen i ChatGPT som **Any Mailbox**. I ChatGPT åpner du **Plugins**, søker etter Any Mailbox, klikker **Install plugin** og deretter **Connect**, og logger inn hos MCPEmails. Om en plugin kan installeres, avhenger av ChatGPT-abonnement, arbeidsområde, rolle og region. Kan du ikke installere den, legger du til en egendefinert MCP-server med stegene under.

1. På chatgpt.com åpner du **Plugins**, deretter **Personal**, og klikker **Add** øverst til høyre.
2. Velg **Add custom MCP server** og kall den MCPEmails.
3. Lim inn denne URL-en under **Connection**:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Velg **OAuth**, kryss av for **I understand and want to continue**, og klikk **Create as a plugin**.
5. Logg inn med MCPEmails og godkjenn.
6. I en samtale skriver du **@** og velger MCPEmails. Valget gjelder den ene meldingen, så @-nevn MCPEmails igjen når et oppfølgingsspørsmål trenger e-posten din.

Velg OAuth, ikke "ingen autentisering". Denne serveren avviser anonyme kall, så en kobling opprettet uten autentisering ser riktig ut under oppsettet og feiler så ved første verktøykall, som er den forvirrende rekkefølgen. Med OAuth registrerer ChatGPT seg selv og fullfører en authorization code-flyt med PKCE: ingen klient-id å opprette, ingen klienthemmelighet noe sted. OpenAI flytter disse menyene innimellom, så sjekk [oppsettssiden for ChatGPT](/docs/chatgpt) for gjeldende sti.

## Steg 3: Godkjenn bare de tilgangene du trenger

Samtykkeskjermen er vår, ikke OpenAIs. For ChatGPT åpner den på **Full tilgang**, fordi ChatGPT ikke kommer tilbake senere for å be om mer tilgang. Velg et smalere nivå før du klikker **Gi tilgang** hvis du vil det: **Skrivebeskyttet** er nok til triagering, oppsummering og til å finne ting, og tar hver eneste irreversible handling av bordet. **Tilpass tillatelser** viser alle ni tillatelsene (lese, søke, sende, mapper, slette, utkast, kontakter, planlegging og automatiseringer). Skjermen gir også som standard tilgang til alle innbokser i arbeidsområdet, også dem du kobler til senere; velg bestemte innbokser der for å begrense det.

Å gi for lite er til å rette opp i. Når et verktøy trenger en tillatelse ChatGPT-tilkoblingen mangler, sier verktøyresultatet hvilken som mangler og ber ChatGPT koble til på nytt. En innbokseier kan også kreve [menneskelig godkjenning](/blog/approve-ai-agent-email-sends) i dashbordet, som holder tilbake hver sending, hvert svar, hver videresending, hver utkastsending og hver planlagt sending til en person slipper den gjennom.

## Steg 4: Gi ChatGPT en trygg første oppgave

Start med lesetilgang:

> Oppsummer de tre nyeste uleste e-postene mine og marker alt som trenger svar i dag. Ikke send, flytt eller slett noe.

ChatGPT finner innboksen først, og leser så bare meldingene den trenger. Når det fungerer, kan du prøve:

- "Finn fakturaen fra Stripe fra forrige måned og fortell meg beløpet."
- "Skriv et svar til den nyeste meldingen fra Alex, men la det ligge som utkast."
- "Vis meg nyhetsbrev fra denne uken jeg kunne arkivert, og vent på bekreftelsen min."

For rutiner du gjentar, start fra [triageringsoppskriften for innboksen](/blog/ai-agent-triage-summarize-inbox) eller [samlingen med arbeidsflyt-forespørsler](/blog/ai-agent-email-workflows-and-prompts).

## Dette kan ChatGPT gjøre når det er koblet til

MCPEmails gir ChatGPT målrettede e-postverktøy i stedet for et passord eller en rå IMAP-forbindelse:

- **Lese og søke:** \`email_read\` dekker list, read, read_batch, search og attachment. Søk bruker strukturerte felt som avsender, emne, dato og ulest-status, og Gmail-etiketter vises som mapper.
- **Sende, svare og videresende:** \`email_compose\` sender gjennom din egen leverandør og adresse.
- **Organisere:** \`email_organize\`, \`email_search_and_move\` og \`email_delete\`.
- **Utkast, mapper og planlegging:** \`draft\`, \`draft_list\`, \`folder\`, \`folder_list\`, \`schedule\` og \`schedule_list\`.
- **Resten:** \`contact_search\`, \`signature_get\`, \`signature_set\`, pluss \`automation\` og \`automation_read\` for gjentakende regler.

Én begrensning å planlegge rundt: inne i en chat ser ChatGPT etter ny post når du ber den om det, ikke i det øyeblikket en melding lander. Ingenting i koblingen vekker ChatGPT av seg selv. (Din egen kode kan vekkes: Pro- og Business-arbeidsområder kan legge til en webhook under API-nøkler som poster til URL-en din når det kommer ny post.)

## OpenAI Codex i terminalen

Codex er en annen flate enn ChatGPT-koblinger, og OAuth-flyten i nettleseren er ikke veien der. En terminalklient autentiserer med et bearer-token i stedet:

1. I dashbordet åpner du **API Keys** og oppretter en nøkkel. Kryss av bare for tilgangene denne agenten trenger.
2. Kopier nøkkelen med en gang. Den ser ut som \`mcpe_\` etterfulgt av 64 heksadesimale tegn, og vises bare én gang.
3. Registrer \`https://mcpemails.com/api/mcp\` som en streambar HTTP MCP-server i Codex sin egen MCP-serverkonfigurasjon, og send nøkkelen som en \`Authorization: Bearer\`-header.

Nøkkel- og OAuth-tilkoblinger treffer det samme endepunktet og ser den samme verktøykatalogen. Den eneste forskjellen er hvor tokenet kom fra. For å teste endepunktet først har [veiledningen for rå HTTP](/docs/curl) et \`tools/list\`-kall på én linje, og [OAuth mot API-nøkler](/blog/oauth-vs-api-keys-ai-email-access) forklarer når hver vei er den riktige.

Avgrens nøkkelen stramt. Bare lesetilgang er som regel riktig for en kodeagent: en som kan oppsummere en supporttråd er nyttig, en som kan sende e-post uten tilsyn er en helt annen risikokategori.

## Feilsøking

- **Ingen mulighet til å legge til en egen MCP-server.** Egne MCP-servere legges til på chatgpt.com i en nettleser, ikke i mobilappen. OpenAI lister dem for Business og Enterprise/Edu, med lese- og henteverktøy bare på Pro, så i et Business- eller Enterprise-arbeidsområde må en administrator eller eier kanskje legge den til.
- **Koblingen feiler ved første verktøykall.** Den ble sannsynligvis opprettet uten autentisering. Slett den og opprett den på nytt med OAuth.
- **Koblingen er opprettet, men ChatGPT svarer uten å røre e-posten din.** MCPEmails ble ikke valgt for den meldingen. Skriv **@**, velg MCPEmails, og spør igjen.
- **Leverandøren avviser passordet ditt.** Bruk et apppassord generert av leverandøren, ikke passordet du logger inn med på nettet. Noen leverandører utsteder det bare når tofaktorautentisering er slått på.
- **En egendefinert IMAP-tilkobling får tidsavbrudd.** Bekreft vert, port og TLS-modus. Port 993 bruker normalt implisitt TLS. Port 143 bruker normalt STARTTLS.
- **ChatGPT kobler til, men ser ingen post.** Sjekk at innboksen er aktiv i dashbordet, bekreft at tilkoblingen har \`read:email\`, og be ChatGPT kalle \`inbox_list\` først.

## Vanlige spørsmål

**Kan ChatGPT lese og sende e-posten min?**
Gjennom en egendefinert MCP-kobling, ja: lese, søke, sende, svare, videresende, organisere og planlegge, alt begrenset til tilgangene du godkjenner under oppsettet.

**Trenger jeg en API-nøkkel for ChatGPT?**
Nei. Velg OAuth, så registrerer ChatGPT seg selv og fullfører flyten. API-nøkler er for klienter som ikke kan kjøre en nettleserflyt, som Codex og skript.

**Settes Codex opp på samme måte?**
Nei. Codex er en terminalflate, så den bruker en avgrenset API-nøkkel i en \`Authorization: Bearer\`-header i stedet for OAuth-flyten i nettleseren. Samme endepunkt, samme verktøy.

**Lagres e-posten min på serverne deres?**
Nei. Hver melding hentes direkte fra leverandøren din for den forespørselen som ba om den, og forkastes deretter. Bare den krypterte leverandørlegitimasjonen beholdes. [Hvorfor det betyr noe at e-post aldri lagres](/blog/why-email-never-stored-matters) forklarer resonnementet.

**Hva koster det?**
Gratis dekker én tilkoblet innboks, med grensene som står på [prissiden](/pricing). Betalte planer legger til innbokser.

## Neste steg

[Start gratis](/signup), koble til en innboks, legg \`https://mcpemails.com/api/mcp\` til i ChatGPT, og be den oppsummere den uleste posten din. [Oppsettssiden for ChatGPT](/docs/chatgpt) har gjeldende klikkesti, og [dokumentasjonen](/docs) har den fullstendige verktøyreferansen.`,
};

export default translation;
