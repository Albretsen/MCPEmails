const translation = {
  title: 'Koble flere Gmail-kontoer til Claude og ChatGPT',
  description:
    'Koble flere Gmail-kontoer til Claude med Add another account. Når Claudes egen kobling holder, og når én MCP-kobling for alle postkassene passer bedre.',
  coverAlt:
    'Flere e-postkontoer for jobb og privat koblet til Claude og ChatGPT gjennom én MCP-kobling',
  content: `**Ja, du kan koble flere Gmail-kontoer til Claude.** Siden 16. desember 2026 tar Claudes egen Gmail-kobling mer enn én Google-konto: Åpne **Gmail** under **Customize** og velg **Add another account** (legg til en konto til). ChatGPTs Gmail-programtillegg har gjort det samme siden august 2026. Hvis alle postkassene dine er Gmail-kontoer, trenger du ikke mer.

Denne guiden tar de stegene først. Deretter handler den om det de innebygde koblingene ikke dekker: din egen adresse, post@, salg@ og fakturainnboksen hos ulike leverandører, besvart i én samtale og i begge assistentene.

**Hopp til:** [Flere Gmail-kontoer i Claude](#koble-flere-gmail-kontoer-til-claude) · [Innebygde koblinger](#hva-de-innebygde-koblingene-gjør) · [Én kobling for alle postkassene](#én-kobling-for-alle-postkassene) · [Oppsett i Claude](#legg-den-til-i-claude) · [Oppsett i ChatGPT](#legg-den-til-i-chatgpt) · [Planer](#hvor-mange-postkasser-hver-plan-kobler-til)

## Koble flere Gmail-kontoer til Claude

1. I Claude åpner du **Customize** og deretter **Gmail**.
2. Velg **Add another account** (legg til en konto til) og logg inn med den neste Google-kontoen.
3. Spør på tvers av dem i en samtale, for eksempel «søk i jobb-Gmail og privat Gmail etter fakturaen fra Hetzner».

[Anthropics endringslogg](https://claude.com/changelog/connect-multiple-google-accounts) oppgir dette som en beta for de individuelle abonnementene Free, Pro og Max, på claude.ai, i skrivebordsappen, på iOS og Android. Samme steg legger til flere kontoer for Google Calendar og Google Drive.

**Hvem det holder for.** Alle som har all e-posten i Gmail og bare trenger den i Claude. Det er ingenting å installere.

**Når MCPEmails passer bedre:**

- **Gmail ved siden av andre leverandører.** Outlook.com, iCloud, Yahoo eller en firmapostkasse på eget domene eller hos en hvilken som helst IMAP-vert, i samme samtale som Gmail.
- **De samme postkassene i alle assistentene.** Én tilkobling virker i Claude, ChatGPT, Cursor og andre MCP-klienter.
- **Mer kontroll over sending.** En sending kan vente på godkjenningen din på mcpemails.com, utenfor samtalen. En tilkobling kan være skrivebeskyttet. Sendinger kan planlegges til senere.

## Hva de innebygde koblingene gjør

Begge assistentene har egne e-postkoblinger, og de har endret seg raskt, så her er status i desember 2026.

- **ChatGPT.** Siden slutten av august 2026 kan ChatGPTs egne programtillegg for Gmail, Google Calendar og Google Contacts ha mer enn én konto på Plus, Pro, Business og Enterprise, så en privat Gmail og en jobb-Gmail kan være med i samme samtale. I september utvidet OpenAI støtten for flere kontoer til andre programtillegg. Hvis alle postkassene dine er Google-kontoer, kan ChatGPTs eget programtillegg være alt du trenger.
- **Claude.** Siden 16. desember 2026 kan Gmail-koblingen ha mer enn én Google-konto, som beta på de individuelle abonnementene Free, Pro og Max. [Stegene står over](#koble-flere-gmail-kontoer-til-claude).

Det ingen av dem er laget for, er postkassen et firma faktisk bruker på sitt eget domene når domenet ikke ligger hos Google eller Microsoft: IONOS, Zoho Mail, Namecheap Private Email, STRATO, Migadu, et cPanel-webhotell eller din egen server. De snakker IMAP og SMTP, og for å nå dem trenger du noe som snakker IMAP. [Slik kobler du enhver e-postkonto til Claude eller ChatGPT](/blog/connect-any-email-to-claude-and-chatgpt) går gjennom alle veiene, også de andre driftede tjenestene og de du drifter selv.

## Én kobling for alle postkassene

MCPEmails er en driftet MCP-server. Du kobler hver postkasse til den én gang, og AI-klienten din når alle sammen gjennom én URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Hvilken som helst blanding av leverandører.** Gmail og Google Workspace (app-passord fra Google), Outlook og Microsoft 365 (Logg inn med Microsoft), iCloud, Fastmail, Yahoo, Zoho, Yandex og enhver postkasse som snakker IMAP og SMTP. Det finnes en side per leverandør under [connect](/connect), blant annet [IONOS](/connect/ionos), [Zoho Mail](/connect/zoho), [Namecheap](/connect/namecheap), [STRATO](/connect/strato), [Migadu](/connect/migadu), [Google Workspace](/connect/google-workspace) og [Microsoft 365](/connect/office365).
- **De samme postkassene i begge assistentene.** Det er en vanlig MCP-server, så den ene tilkoblingen fungerer i Claude og i ChatGPT, og også i Cursor, VS Code og andre MCP-klienter. Legg til en postkasse én gang, så ser alle klientene den.
- **Agenten vet hvilken postkasse som er hvilken.** Den kaller \`inbox_list\` og får hver tilkoblede adresse med visningsnavnet. Alle andre verktøy oppgir hvilken postkasse de jobber i, så du sier bare «i salg@» med vanlige ord.
- **Svarene går ut fra riktig adresse.** Hver postkasse sender gjennom sin egen leverandør eller SMTP-server, med sitt eget avsendernavn og sin egen signatur. Et svar i en tråd i support@ sendes fra support@.

E-posten en assistent leser, hentes direkte ved hver forespørsel og lagres ikke. Det som beholdes, er det som må vente, eller det en funksjon du slår på, trenger, for eksempel en melding du planlegger å sende senere eller en sending som holdes tilbake til du godkjenner den.

## Koble til postkassene

I MCPEmails-dashbordet åpner du **Innbokser** og deretter **Koble til innboks**, én gang per postkasse:

- **Firmapostkasse på eget domene.** Velg **IMAP** og skriv inn adressen. Vanlige leverandører gjenkjennes ut fra adressen, og et Google Workspace-domene gjenkjennes ut fra e-postoppføringene i DNS, så innstillingene fyller seg inn selv. Bruk passordet eller app-passordet leverandøren din krever.
- **Gmail eller Google Workspace.** Et app-passord fra Google, over IMAP. Google tilbyr det først når totrinnsbekreftelse er slått på, og i Workspace kan administratoren din slå av app-passord og IMAP.
- **Outlook eller Microsoft 365.** Logg inn med Microsoft. En jobb- eller skolekonto kan trenge at en IT-ansvarlig først godkjenner appen én gang for hele organisasjonen.

Gi hver postkasse et tydelig visningsnavn, for eksempel «Acme Salg» i stedet for «work2». Det er det agenten leser for å skille dem fra hverandre, og det er navnet mottakerne ser.

## Legg den til i Claude

I claude.ai eller Claude Desktop:

1. Åpne **Customize → Connectors**.
2. Klikk **+ Add**, deretter **Add custom connector**. Kall den MCPEmails, lim inn \`https://mcpemails.com/api/mcp\` og klikk **Continue**.
3. Behold innloggingsinnstillingene Claude fant, klikk **Add**, logg inn på MCPEmails og godkjenn.
4. I en samtale klikker du **+** nede til venstre, velger **Connectors** og slår på MCPEmails.

Claudes Free-abonnement tillater én egendefinert kobling, mens Pro og Max ikke har noen grense. På Team og Enterprise legger en Owner den til under **Organization settings → Connectors**, og medlemmene klikker **Connect** under **Customize → Connectors**.

Alle postkassene du har koblet til, er nå tilgjengelige. [Claude-guiden](/blog/connect-claude-to-email) har detaljene.

Har du to jobbkontoer? [Koble flere Microsoft 365-kontoer til Claude](/blog/multiple-microsoft-365-accounts-in-claude) og test hver adresse for seg.

## Legg den til i ChatGPT

**Raskeste vei: pluginkatalogen.** Siden 16. november 2026 finnes MCPEmails i pluginkatalogen i ChatGPT som **Any Mailbox**. I ChatGPT åpner du **Plugins**, søker etter Any Mailbox, klikker **Install plugin** og deretter **Connect**, og logger inn hos MCPEmails. Any Mailbox kan installeres på alle ChatGPT-abonnementer, også Free, Go og Plus. I et Business- eller Enterprise-arbeidsområde kan det hende en administrator må tillate den først. Tillater ikke arbeidsområdet den, legger du til en egendefinert MCP-server med stegene under.

Et betalt ChatGPT-abonnement kan legge til en egen MCP-server på chatgpt.com i en nettleser; mobilappen kan ikke legge til en. OpenAIs hjelpeside lister Business og Enterprise/Edu, der en administrator eller eier legger den til for arbeidsområdet, og lese- og henteverktøy bare på Pro; Go og Plus nevnes ikke.

1. Åpne **Plugins**, deretter **Personal**, klikk **Add** øverst til høyre og velg **Add custom MCP server**.
2. Kall den MCPEmails, lim inn \`https://mcpemails.com/api/mcp\` under **Connection**, velg **OAuth**, kryss av for **I understand and want to continue**, og klikk **Create as a plugin**.
3. Logg inn med MCPEmails og godkjenn.
4. I en samtale skriver du **@** og velger MCPEmails. Valget gjelder den ene meldingen, så @-nevn MCPEmails igjen når et oppfølgingsspørsmål trenger e-posten din.

[ChatGPT-guiden](/blog/connect-chatgpt-to-email) går gjennom menyene og de vanlige feilene.

## Prompter som bruker flere postkasser

> Gå gjennom salg@ og post@ og list opp alle henvendelser fra denne uken som ingen har svart på. Én samlet liste, merket med postkassen de kom inn i. Ikke send eller flytt noe.

> Finn fakturaen fra Hetzner fra august. Søk i alle tilkoblede postkasser og fortell meg hvilken den ligger i.

> Skriv et utkast til svar fra support@ på den siste klagen om levering. Vis det til meg før du sender.

Med Pro og Business kan ett kall søke i alle postkassene samtidig. Med Gratis og Personal når ett kall én postkasse, så «søk i alle postkassene» betyr at agenten kjører søket én gang per postkasse og slår sammen svarene. Be om én samlet liste, ellers kan du få én rapport per konto. [Slik håndterer du flere e-postkontoer med AI](/blog/manage-multiple-email-accounts-with-ai) går dypere inn i avgrensning, avsenderidentitet og gjennomgang per postkasse.

## Hold et menneske ved sendeknappen

Sett **Senderegel** for en postkasse til **Se gjennom før sending**, så venter hver sending, hvert svar, hver videresending, hver sending av utkast og hver planlagte sending fra den på en innlogget godkjenning: på siden **Godkjenninger** i dashbordet, fra godkjennings-e-posten eller i MCPEmails-appen på telefonen. Innstillingen gjelder per postkasse, så fakturainnboksen kan holdes tilbake mens din egen sender fritt. Den er med på alle planer, også Gratis. Se [menneskelig godkjenning av e-post sendt av AI](/blog/approve-ai-agent-email-sends).

## Hvor mange postkasser hver plan kobler til

- **Gratis:** én postkasse.
- **Personal:** noen få postkasser, for én person.
- **Pro:** flere postkasser, fortsatt på én innlogging.
- **Business:** et antall postkasser inkludert, med en pris per postkasse utover det, og for når en person til trenger sin egen innlogging.

Et firma med post@, salg@ og faktura@ pluss din egen adresse er fire postkasser, og da havner du på Pro. Gjeldende antall postkasser og priser finner du på [prissiden](/pricing), og [MCPEmails for bedrifter](/for/business) viser hvordan én person håndterer alle firmapostkassene fra én agent.

Hvis to personer svarer fra support@, kan du [gi dem ulike rettigheter til postkassen](/blog/shared-inbox-chatgpt-claude).

## Vanlige spørsmål

**Hvordan kobler jeg flere Gmail-kontoer til Claude?**
I Claude åpner du **Customize**, deretter **Gmail**, velger **Add another account** (legg til en konto til) og logger inn med den neste Google-kontoen. Anthropic oppgir dette som en beta for de individuelle abonnementene Free, Pro og Max.

**Kan Claude bruke mer enn én e-postkonto samtidig?**
Ja. Claudes egen Gmail-kobling kan ha flere Google-kontoer. For andre leverandører, eller en blanding: Koble hver postkasse til MCPEmails, legg til én egendefinert kobling i Claude, så ser Claude alle sammen og oppgir postkassen i hvert kall.

**Kan ChatGPT bruke mer enn én e-postkonto?**
ChatGPTs eget Gmail-programtillegg kan nå ha flere Google-kontoer. For postkasser som ikke ligger hos Google, for eksempel en firmaadresse hos IONOS, Zoho eller et cPanel-webhotell, installerer du MCPEmails som Any Mailbox fra pluginkatalogen, så er alle tilkoblede postkasser tilgjengelige.

**Trenger jeg en egen kobling per postkasse?**
Nei. Én koblings-URL dekker alle postkassene i MCPEmails-arbeidsområdet ditt, og den samme URL-en fungerer i Claude, ChatGPT og andre MCP-klienter.

**Går svaret ut fra riktig adresse?**
Ja. Hver postkasse sender gjennom sin egen leverandør eller e-postserver, med sitt eget visningsnavn og sin egen signatur. For å sende fra en annen adresse på en IMAP-postkasse legger du den til i postkassens innstillinger i dashbordet og verifiserer den med koden som sendes til den adressen. Outlook sender fra den tilkoblede adressen, og en From-adresse som ikke er verifisert, blir avvist.

**Lagres e-posten fra alle disse kontoene?**
Ikke e-posten en assistent leser: den hentes direkte fra leverandøren din ved hver forespørsel og forkastes. Den krypterte påloggingen for hver postkasse beholdes, pluss det en funksjon du slår på, trenger, for eksempel en planlagt melding. Se [sikkerhet](/security).

## Neste steg

[Start gratis](/signup) med den travleste postkassen din, legg MCPEmails-koblingen til i Claude eller ChatGPT, og spør hva som trenger svar i dag. Legg til de andre postkassene når du vil ha ett svar i stedet for flere.`,
};

export default translation;
