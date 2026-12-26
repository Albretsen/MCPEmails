const translation = {
  title: 'Koble jobb-e-post på eget domene til ChatGPT',
  description:
    'Koble en jobbpostkasse på eget domene til ChatGPT med Any Mailbox: finn e-postverten, legg inn IMAP-innstillingene, begrens tilgangen til én innboks og test.',
  coverAlt:
    'Koble ChatGPT og OpenAI Codex til Gmail, Outlook, iCloud, Fastmail og IMAP-e-post med MCPEmails',
  content: `For å koble jobb-e-post på eget domene til ChatGPT legger du postkassen til i MCPEmails med IMAP- og SMTP-innstillingene fra e-postverten din. Deretter åpner du [Any Mailbox i ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e), velger **Connect** og logger inn. Any Mailbox er MCPEmails-pluginen i pluginkatalogen til ChatGPT, og den kan installeres på alle ChatGPT-abonnementer. ChatGPTs egne plugins for Gmail og Outlook når postkasser som ligger hos Google og Microsoft, så en adresse hos et webhotell eller på din egen server trenger denne veien.

Denne guiden gjelder en adresse som orders@example.com. For en personlig Outlook.com-, Hotmail-, Yahoo-, iCloud- eller Gmail-adresse bruker du [oppsettsiden for ChatGPT](/docs/chatgpt), som lenker til en guide for hver av dem.

**Hopp til:** [Finn e-postverten](#steg-1-finn-ut-hvem-som-drifter-postkassen) · [Koble til postkassen](#steg-2-koble-postkassen-til-mcpemails) · [Legg den til i ChatGPT](#steg-3-åpne-any-mailbox-i-chatgpt) · [Feilsøking](#feilsøking)

## Slik kobler du jobb-e-posten til ChatGPT

Start med å sjekke hvilke apper arbeidsgiveren tillater. Har du allerede tilgang til en godkjent e-postapp i ChatGPT, prøver du den med en testmelding først. For en adresse som orders@example.com som ligger utenfor Gmail og Outlook, [finner du e-postleverandøren](/connect/custom-domain) og kobler til postkassen som mottar e-posten, i steg 2. Velg den [ChatGPT-tilkoblingen](#steg-3-åpne-any-mailbox-i-chatgpt) arbeidsområdet ditt tillater.

Hold den første tilkoblingen til én jobbinnboks. Hvis orders@ videresender til den private adressen din, kan det å koble til den innboksen også vise frem meldinger som ikke har noe med saken å gjøre. Be IT om en egen postkasse før du [setter opp en felles kø](/for/customer-support).

## Dette trenger du

- **ChatGPT, uansett abonnement.** Any Mailbox kan installeres på alle ChatGPT-abonnementer, også Free, Go og Plus. I et Business- eller Enterprise-arbeidsområde må en administrator kanskje tillate den først.
- **En gratis MCPEmails-konto.** [Opprett en her](/signup). Gratisabonnementet har én tilkoblet innboks og krever ikke kort.
- **Innloggingsdetaljene til postkassen.** Hele e-postadressen, passordet eller et app-passord, og navnene på IMAP- og SMTP-serverne fra e-postverten din.

## Steg 1: Finn ut hvem som drifter postkassen

Domenet i adressen sier ikke hvor postkassen ligger. Tre tilfeller dekker de fleste firmaadresser:

- **Google Workspace.** Postkassen er en Gmail-postkasse, og ChatGPTs egen Gmail-plugin kan være alt du trenger hvis arbeidsområdet tillater den. For å bruke den gjennom Any Mailbox kobler du den til med et Google-app-passord. Se [oppsett for Google Workspace](/connect/google-workspace).
- **Microsoft 365.** OpenAI beskriver sin egen Outlook-plugin for jobb- og skolekontoer, med godkjenning fra en administrator. Gjennom Any Mailbox velger du **Outlook** og klikker **Koble til med Microsoft**. En jobb- eller skolekonto i Microsoft 365 kan trenge at en IT-ansvarlig godkjenner appen én gang for hele organisasjonen. Dashbordet gir deg en lenke du kan sende dem. Se [oppsett for Microsoft 365](/connect/office365).
- **Et webhotell eller din egen server.** En postkasse hos IONOS, STRATO, en cPanel-leverandør eller en e-postserver firmaet drifter selv, er en IMAP-postkasse. ChatGPT har ingen egen plugin for den. Resten av denne guiden handler om dette tilfellet.

Vet du ikke hvilket du har, skriver du adressen inn i [oppslaget for IMAP- og SMTP-innstillinger](/tools/email-settings-lookup). Det leser MX-postene til domenet og viser hvilken leverandør som drifter postkassen, med servernavn og porter.

## Steg 2: Koble postkassen til MCPEmails

I MCPEmails-dashbordet åpner du **Inboxes** og deretter **Connect Inbox**. Velg **IMAP / SMTP**, og velg så å skrive inn innloggingsdetaljene selv. Kontroller servernavn og porter mot innstillingene hos e-postverten. Bruk passordet til postkassen eller et app-passord, alt etter hva som kreves. Under avanserte innstillinger kan du angi et eget brukernavn eller velge kun mottak.

[Siden for IMAP i ChatGPT](/connect/imap/chatgpt) forklarer hvert felt, og [IONOS](/connect/ionos/chatgpt) og [STRATO](/connect/strato/chatgpt) har egne sider med sine servernavn. Alle andre leverandører finner du i [oppsettsveiledningene](/connect) og [leverandøroversikten](/docs/providers).

Koble til mer enn én postkasse hvis abonnementet ditt tillater det. ChatGPT finner dem med \`inbox_list\`, så du limer aldri inn en postkasse-ID i en forespørsel.

## Steg 3: Åpne Any Mailbox i ChatGPT

[**Åpne Any Mailbox i ChatGPT**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) og velg **Connect** (eller **Install plugin** først, hvis du ser den). Er du logget ut, ber ChatGPT deg logge inn og tar deg tilbake til samme side. Lenken fungerer også på mobil. I skrivebordsappen åpner du **Plugins** i sidepanelet og søker etter Any Mailbox.

I et Business- eller Enterprise-arbeidsområde må en administrator kanskje tillate Any Mailbox først. Tillater ikke arbeidsområdet den, kan en administrator legge til MCPEmails som en egen MCP-server i stedet. OpenAI tilbyr [egne MCP-servere](https://help.openai.com/en/articles/12584461) til Business-, Enterprise- og Edu-arbeidsområder, bare på chatgpt.com:

1. På chatgpt.com åpner du **Plugins**, velger plussknappen og deretter **Add custom MCP server**.
2. Gi den navnet MCPEmails og lim inn denne URL-en under **Connection**:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. Velg **OAuth**, kryss av for **I understand and want to continue**, og klikk **Create as a plugin**.
4. Logg inn med MCPEmails og godkjenn.
5. I en samtale skriver du **@** og velger MCPEmails. Valget gjelder for den meldingen, så nevn MCPEmails med @ igjen når en oppfølging trenger e-posten din.

OpenAI flytter på disse menyene fra tid til annen, så sjekk [oppsettsiden for ChatGPT](/docs/chatgpt) for gjeldende vei.

## Steg 4: Begrens ChatGPT til jobbinnboksen

Samtykkeskjermen er vår, ikke OpenAIs. For ChatGPT åpner den på **Full tilgang**, fordi ChatGPT ikke kommer tilbake senere for å be om mer tilgang. For en første tilkobling velger du **Skrivebeskyttet** og bestemte innbokser, fjerner avkrysningen for alle postkasser unntatt jobbadressen, og klikker **Gi tilgang**. **Skrivebeskyttet** er nok til triagering, oppsummering og til å finne ting, og tar hver eneste irreversible handling av bordet. **Tilpass tillatelser** viser alle ni tillatelsene (lese, søke, sende, mapper, slette, utkast, kontakter, planlegging og automatiseringer).

Å gi for lite er til å rette opp i. Når et verktøy trenger en tillatelse ChatGPT-tilkoblingen mangler, sier verktøyresultatet hvilken som mangler og ber ChatGPT koble til på nytt. En innbokseier kan også kreve [menneskelig godkjenning](/blog/approve-ai-agent-email-sends) i dashbordet, som holder tilbake hver sending, hvert svar, hver videresending, hver utkastsending og hver planlagt sending til en person slipper den gjennom.

## Steg 5: Test med én melding

Send en testmelding til jobbadressen fra Outlook eller webmail med et unikt emne, og prøv så dette i en ny samtale.

> Søk bare i orders@example.com etter «Ordretest 218». Vis avsender, dato og emne. La meldingen ligge der den er, og gjør ingen endringer.

Svarer ChatGPT uten å se i e-posten din, skriver du **@** og velger Any Mailbox. Når søket fungerer, kan du prøve:

- "Finn fakturaen fra Stripe fra forrige måned og fortell meg beløpet."
- "Skriv et svar til den nyeste meldingen fra Alex, men la det ligge som utkast."
- "Vis meg nyhetsbrev fra denne uken jeg kunne arkivert, og vent på bekreftelsen min."

For rutiner du gjentar, start fra [triageringsoppskriften for innboksen](/blog/ai-agent-triage-summarize-inbox) eller [samlingen med arbeidsflyt-forespørsler](/blog/ai-agent-email-workflows-and-prompts).

## Dette kan ChatGPT gjøre når det er koblet til

Prøv disse oppgavene i rekkefølge. Hver av dem krever de tilhørende tillatelsene.

- **Skrivebeskyttet**. Spør hvilke innbokser som er koblet til, og søk deretter i én adresse etter en avsender og et emne. Be om tekst fra et vedlegg som støttes.
- **Standard**. Lagre et svar som utkast og se over det i e-postappen din. Sending krever også SMTP.
- **Full eller tilpasset tilgang**. Flytt en melding til en eksisterende mappe eller planlegg et svar. Sjekk godkjenningsinnstillingene for innboksen før du stoler på automatisk levering.

Én begrensning å planlegge rundt: inne i en samtale sjekker ChatGPT etter ny e-post når du ber om det, ikke i det øyeblikket en melding kommer inn. Ingenting i koblingen vekker ChatGPT av seg selv. (Din egen kode kan vekkes: Pro- og Business-arbeidsområder kan legge til en webhook under API Keys som sender til URL-en din når ny e-post kommer.)

## Feilsøking

- **ChatGPT svarer uten å røre e-posten din.** Skriv **@** og velg **Any Mailbox**, eller navnet du ga din egen server.
- **Any Mailbox kan ikke installeres i arbeidsområdet ditt.** I et Business- eller Enterprise-arbeidsområde bestemmer en administrator hvilke plugins medlemmene kan bruke. Be dem tillate den.
- **Ingen mulighet til å legge til en egen MCP-server.** Egne MCP-servere legges til på chatgpt.com i en nettleser, ikke i mobilappene, og OpenAI tilbyr dem til Business-, Enterprise- og Edu-arbeidsområder. I et Business-arbeidsområde kan bare en administrator eller eier opprette en.
- **Leverandøren avviser passordet ditt.** Sjekk innloggingsnavnet og om leverandøren krever et app-passord. Noen leverandører utsteder det først når tofaktorautentisering er slått på.
- **En egendefinert IMAP-tilkobling får tidsavbrudd.** Kontroller vert, port og TLS-modus. Port 993 bruker vanligvis implisitt TLS, og port 143 bruker vanligvis STARTTLS.
- **ChatGPT kobler til, men ser ingen post.** Sjekk at innboksen er aktiv i dashbordet, bekreft at tilkoblingen har \`read:email\`, og be ChatGPT kalle \`inbox_list\` først.
- **ChatGPT leser e-post, men kan ikke sende.** Sjekk at SMTP er koblet til for postkassen, og at tilkoblingen har tillatelse til å sende. Krever innboksen godkjenning, ser du etter en tilbakeholdt sending under Approvals i dashbordet.

## Vanlige spørsmål

**Kan jeg koble bedriftens e-post til ChatGPT?**
Ja. Koble postkassen til MCPEmails, åpne Any Mailbox i ChatGPT og logg inn. Det fungerer for en adresse på eget domene enten postkassen ligger hos et webhotell, hos Google Workspace eller hos Microsoft 365.

**Fungerer ChatGPT med IMAP-e-post?**
Ikke alene. ChatGPTs egne e-postplugins er for Gmail, Outlook og iCloud Mail. Any Mailbox kobler til alle postkasser som snakker IMAP og SMTP.

**Trenger jeg en API-nøkkel for ChatGPT?**
Nei. Any Mailbox logger inn med OAuth, og det gjør også en egen MCP-server når du velger OAuth. API-nøkler er for skript og for klienter som ikke kan kjøre en innlogging i nettleseren. OpenAI Codex har sin egen [oppsettside](/docs/codex).

**Lagres e-posten min på serverne deres?**
MCPEmails henter meldinger fra leverandøren din når det blir bedt om dem. Legitimasjonen til postkassen krypteres, og innhold som trengs for funksjoner som ventende godkjenninger og planlagte sendinger, kan bli oppbevart. ChatGPT mottar verktøyresultatene i tråd med datainnstillingene til arbeidsområdet ditt.

**Hva koster det?**
Gratis dekker én tilkoblet innboks. Betalte abonnementer gir flere innbokser. Se [prissiden](/pricing).

## Neste steg

[Start gratis](/signup), legg til postkassen og åpne Any Mailbox i ChatGPT. Spør hvilke innbokser den har tilgang til. For andre postkasser, se [oppsettsveiledningen for ChatGPT](/docs/chatgpt) eller [verktøyreferansen](/docs).`,
};

export default translation;
