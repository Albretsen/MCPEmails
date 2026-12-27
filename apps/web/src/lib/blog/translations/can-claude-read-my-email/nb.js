const translation = {
  title: 'Kan Claude sende e-post og lese innboksen min?',
  description:
    'Claude kan lese og sende e-post i Gmail og Outlook. Se når du må godkjenne sending, hva administratoren styrer og hvordan du kobler til Yahoo eller iCloud.',
  coverAlt:
    'Claude leser og sender e-post fra Gmail, Microsoft 365, Yahoo, iCloud og IMAP-postkasser',
  content: `**Ja. Claude kan lese og sende e-post via koblingene for Gmail og Microsoft 365.** Med Gmail ber Claude vanligvis om godkjenning før hver sending. For Outlook på jobb eller skole må en administrator aktivere skriveverktøyene før Claude kan sende.

Se [når Claude kan sende uten å spørre](#kan-claude-sende-e-post-uten-å-spørre), eller [koble til Yahoo, iCloud eller en annen IMAP-konto](/docs/claude) med MCPEmails.

| Postkassen din | Slik når Claude den | Kan Claude sende? |
| --- | --- | --- |
| Gmail | Claudes Gmail-kobling | Ja. Claude spør som standard før hver sending |
| Outlook.com, Hotmail, Live | Claudes Microsoft 365-kobling, på Free, Pro, Max og Ultra | Ja, unntatt meldinger med vedlegg |
| Microsoft 365 på jobb eller skole | Claudes Microsoft 365-kobling, når en administrator har godkjent den | Bare etter at en administrator har slått på skriveverktøyene, og ikke med vedlegg |
| Yahoo, iCloud, IMAP, eget domene | MCPEmails, lagt til i Claude som egendefinert kobling | Ja, med tilgangen du gir |
| Flere leverandører i én samtale | MCPEmails | Ja, hver fra sin egen adresse |

Denne siden hjelper deg å finne ut hvilket tilfelle som gjelder deg. Fakta om produktene til Anthropic og Google er hentet fra selskapenes egne sider i oktober 2026 og sjekket på nytt i desember 2026. Produktene endrer seg ofte, så hver del lenker til siden den bygger på.

**Hopp til:** [Gmail](#gmail-claudes-egen-kobling) · [Microsoft 365](#outlook-og-microsoft-365-jobbkontoer-og-personlige-kontoer-på-individuelle-abonnementer) · [Det de innebygde koblingene ikke dekker](#det-de-innebygde-koblingene-ikke-dekker) · [MCPEmails](#slik-fyller-mcpemails-hullet) · [Sending](#kan-claude-sende-e-post) · [Vanlige spørsmål](#vanlige-spørsmål)

## Gmail: Claudes egen kobling

Claudes Gmail-kobling står oppført i Claudes katalog over koblinger som laget av Google, og den kjører på Googles Gmail MCP-server (\`gmailmcp.googleapis.com\`). Du slår den på fra koblingsinnstillingene i Claude og logger på med Google-kontoen din.

Dette kan den gjøre, ifølge [Anthropics hjelpeartikkel](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors) og [oppføringen i katalogen](https://claude.com/connectors/gmail):

- **Lese og søke** i e-posten din med spørsmål på vanlig språk, og lese hele tråder.
- **Lage utkast, sende, svare og videresende.** Anthropics artikkel nevner alle fire.
- **Organisere** med etiketter, og flytte meldinger eller tråder til papirkurven.
- **Spørre først.** Som standard ber Claude om godkjenningen din før hver sending, hvert svar og hver videresending. I Auto-modus kan disse handlingene kjøre uten at Claude spør, med mindre en automatisk kontroll flagger dem som risikable eller organisasjonen din krever godkjenning. På Team- og Enterprise-abonnementer må en eier først slå på koblingen for organisasjonen, og eieren bestemmer om medlemmer kan la disse handlingene kjøre uten å bli spurt.
- **Åpne vedlegg** på opptil ca. 12 MB hver. I en samtale krever dette at kodekjøring og filoppretting er slått på.

Her stopper den:

- **Store vedlegg.** Claude kan ikke åpne et Gmail-vedlegg på over ca. 12 MB, og Anthropic sier at det å åpne vedlegg ikke er tilgjengelig i alle organisasjoner.
- **Flere Google-kontoer er en beta.** Siden 16. desember 2026 kan du åpne Gmail under **Customize**, velge **Add another account** (legg til en konto til), og Claude søker i alle i samme samtale. [Anthropics endringslogg](https://claude.com/changelog/connect-multiple-google-accounts) oppgir dette for de individuelle abonnementene Free, Pro og Max.

Google [dokumenterer også den samme Gmail MCP-serveren](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) for andre MCP-klienter. Du setter den opp i ditt eget Google Cloud-prosjekt med din egen OAuth-klient, og verktøylisten omfatter nå sending, svar og videresending. Den når fortsatt bare Gmail.

Er Gmail den eneste postkassen din og Claude den eneste KI-appen du bruker, kan den innebygde koblingen være alt du trenger.

## Outlook og Microsoft 365: jobbkontoer, og personlige kontoer på individuelle abonnementer

Claudes Microsoft 365-kobling leser Outlook-e-post for jobb- og skolekontoer i en bedrifts Microsoft 365-tenant og, på Free, Pro, Max og Ultra, for en personlig Microsoft-konto.

- **Lesing og søk** dekker hovedpostkassen din, arkivmappen og delte postkasser du har tilgang til.
- **Sending.** For en jobb- eller skolekonto starter koblingen skrivebeskyttet; når skriveverktøyene er slått på, kan Claude sende og videresende e-post og lage, redigere og slette utkast. For en personlig konto er skriveverktøyene med, og Claude spør før den sender. Meldinger med vedlegg avvises av skriveverktøyene uansett.
- **En administrator må godkjenne jobbkontoer.** En global administrator i Microsoft Entra i organisasjonen din må gi samtykke før noen der kan koble til, og på nytt før skriveverktøyene virker. En personlig konto trenger ingen administrator.
- **Personlige kontoer virker på individuelle abonnementer.** [Anthropics artikkel](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) sier at en Outlook.com-, Hotmail-, Live- eller MSN-konto kobles til på Free, Pro, Max og Ultra, og at Team- og Enterprise-abonnementer ikke får se det valget.

Én personlig Outlook.com-, Hotmail- eller Live-adresse har altså en innebygd vei inn i Claude på et individuelt abonnement, uten vedlegg. For et Team- eller Enterprise-abonnement, vedlegg eller flere postkasser viser [Koble Claude til Outlook.com og Hotmail](/blog/connect-claude-to-outlook-com-hotmail) veien via en egendefinert kobling.

## Det de innebygde koblingene ikke dekker

Legger du de to sammen, er dette postkassene ingen av de innebygde koblingene når:

- **Yahoo Mail og AOL.**
- **iCloud Mail.**
- **Personlige Outlook.com-, Hotmail- og Live-adresser** på et Team- eller Enterprise-abonnement, som ikke får se valget for personlige kontoer.
- **Firmapostkasser hos en IMAP-leverandør**: Fastmail, Zoho Mail, IONOS, STRATO, et webhotell med cPanel eller din egen server.
- **Flere leverandører bak én tilkobling**, slik at ett spørsmål søker i post@, din egen adresse og en privat Gmail på en gang.

Fastmail og Zoho Mail har egne MCP-servere som du kan legge til i Claude som egendefinerte koblinger. Hver av dem når bare postkassene hos sin egen leverandør. Ingen av Claudes hjelpeartikler nevner planlagt sending til et senere tidspunkt. [Sammenligningen av de innebygde koblingene i Claude og ChatGPT](/native-connectors-vs-mcp) viser hver funksjon med kilde og datoen den ble sjekket.

## Slik fyller MCPEmails hullet

MCPEmails er en driftet MCP-server. Du kobler hver postkasse til den én gang, legger deretter til én koblings-URL i Claude, og så kan Claude lese, søke og sende fra alle postkassene du har koblet til:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Alle leverandører.** [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [personlig Outlook.com](/connect/outlook) og [Microsoft 365 på jobb](/connect/office365) (begge med Logg på med Microsoft), [Gmail](/connect/gmail) med et Google-apppassord, [Fastmail](/connect/fastmail) ved å logge inn med Fastmail eller med et app-passord, [Zoho Mail](/connect/zoho) og alle postkasser som støtter [IMAP og SMTP](/connect/imap). [Den fullstendige listen over leverandører](/connect) har en side med innstillinger for hver av dem.
- **Flere postkasser i samme samtale.** Claude kaller \`inbox_list\` og ser hver tilkoblede adresse ved navn, så «søk i salg@ og i Gmailen min» fungerer i én og samme samtale. [Flere e-postkontoer i Claude](/blog/multiple-email-accounts-in-claude-and-chatgpt) viser det oppsettet.
- **Send fra riktig adresse.** Hver postkasse sender gjennom sin egen leverandør, med sitt eget avsendernavn og sin egen signatur.
- **Planlegg og organiser.** Claude kan planlegge en sending til senere, og flytte, flagge, arkivere eller slette e-post i alle tilkoblede postkasser når du gir den Full tilgang.
- **Les vedlegg.** Claude kan [lese et PDF-, Word-, Excel-, PowerPoint- eller annet vedlegg](/blog/extract-email-attachments-for-ai) uten at filen blir lagret.
- **De samme postkassene i andre apper.** Det er en standard MCP-server, så det samme oppsettet fungerer også i ChatGPT, Cursor, VS Code og andre MCP-klienter.

E-posten hentes direkte fra leverandøren din for hver forespørsel og lagres ikke. Dette lagres: den krypterte legitimasjonen for hver postkasse, og det en funksjon du bruker, trenger, for eksempel en planlagt melding, en sending som venter på gjennomgang, en påminnelse eller kjøreloggen for automatiseringer. Data lagres i Stockholm.

### Legg den til i Claude

1. [Opprett en gratis MCPEmails-konto](/signup) og koble til en postkasse under **Innbokser**, deretter **Koble til innboks**.
2. Åpne [**Legg til MCPEmails i Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp). Claudes skjema **Add custom connector** åpnes med URL-en fylt inn, på datamaskin eller mobil. For hånd åpner du **Customize → Connectors** i claude.ai eller Claude Desktop, klikker **+ Add** og deretter **Add custom connector**, og skriver inn \`https://mcpemails.com/api/mcp\`. Klikk **Continue**, behold innloggingsinnstillingene Claude fant, og klikk **Add**.
3. Logg på MCPEmails når Claude ber om det, og velg hvor mye tilgang Claude skal få: **Skrivebeskyttet**, **Standard** (legger til sending og utkast) eller **Full tilgang** (legger til planlegging, mapper og sletting).

[Steg-for-steg-guiden for oppsett i Claude](/blog/connect-claude-to-email) går gjennom hvert skjermbilde og hver leverandør, og [oppsettsiden for Claude](/docs/claude) tar for seg feil med koblingen.

## Kan Claude sende e-post?

Ja. Mange sider sier fortsatt at Claude bare kan lese e-posten din, men Anthropics nåværende hjelpeartikler sier noe annet. Om Claude kan sende, kommer an på koblingen og på hva du tillot da du koblet den til.

### Claudes Gmail-kobling

Ifølge [Anthropics artikkel om Google Workspace](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors), lest på nytt i slutten av oktober 2026, kan Gmail-koblingen lage utkast, liste opp utkastene du har lagret, og sende, svare og videresende. Som standard ber Claude om godkjenningen din før hver sending, hvert svar og hver videresending. På Team- og Enterprise-abonnementer slår en eier på koblingen og bestemmer om medlemmer kan la disse handlingene kjøre uten å bli spurt hver gang.

Den sender fra en Google-konto du har koblet til. Claude kan åpne vedlegg på opptil ca. 12 MB hver når kodekjøring og filoppretting er slått på.

### Claudes Microsoft 365-kobling

For en jobb- eller skolekonto starter den skrivebeskyttet. Når skriveverktøyene er slått på, noe som krever at en global administrator i Microsoft Entra godkjenner de utvidede tillatelsene, kan Claude sende og videresende e-post og lage, redigere og slette utkast. For en personlig konto på Free, Pro, Max eller Ultra er skriveverktøyene med, og Claude spør før den sender. Uansett avviser skriveverktøyene alle meldinger med vedlegg.

### Slik sender MCPEmails

Gjennom MCPEmails sender Claude fra hvilken som helst tilkoblet postkasse: Gmail, Outlook, iCloud, Yahoo, en IMAP-postkasse i firmaet og flere. Du bestemmer hvor mye av dette den får gjøre, på fire steder.

- **Tilgangen du gir.** Når du legger til MCPEmails i Claude, velger du **Skrivebeskyttet** (Claude kan ikke sende eller lage utkast), **Standard** (legger til utkast og sending) eller **Full tilgang** (legger til planlegging, mapper og sletting). Du kan også begrense tilkoblingen til noen av postkassene dine.
- **Utkast først.** Når du ber Claude skrive en e-post, ber MCPEmails den lagre e-posten som et utkast i postkassen din i stedet for å sende den. I Claude og ChatGPT åpnes utkastet i et redigerbart kort i samtalen, der du kan endre mottakere, emne og tekst, lagre det, eller sende det med noen sekunder til å angre. Det ligger også i Utkast-mappen i e-postappen din.
- **En senderegel for hver postkasse.** Stilles inn i dashbordet. **Bekreft i chatten** får Claude til å vise deg e-posten i samtalen og vente på ja fra deg før den sender. **Se gjennom før sending** holder tilbake hver sending, hvert svar, hver videresending og hver sending av utkast til en innlogget person godkjenner den: eieren av postkassen for en privat postkasse, en eier eller administrator av arbeidsområdet for en firmapostkasse. De godkjenner i dashbordet, fra godkjennings-e-posten eller i MCPEmails-appen på telefonen; Claude kan ikke godkjenne den selv. Se [menneskelig godkjenning av e-post som KI sender](/blog/approve-ai-agent-email-sends).
- **En kvittering etter hver sending.** Claude viser avsenderadressen, mottakerne, emnet og om en kopi ligger i Sendt-mappen, eller årsaken til at en sending feilet.

Hver postkasse sender gjennom sin egen leverandør, så meldingen går ut fra din ekte adresse med ditt avsendernavn og din signatur, og svaret havner i den vanlige innboksen din. Claude kan også [planlegge en e-post til senere](/blog/schedule-email-with-claude-and-chatgpt).

### Kan Claude sende e-post uten å spørre?

- **Claudes Gmail-kobling** spør som standard før hver sending, hvert svar og hver videresending, utenfor Auto-modus.
- **Claudes Microsoft 365-kobling** kan ikke sende i det hele tatt før skriveverktøyene er slått på.
- **MCPEmails** sender uten flere spørsmål bare hvis du ga tilgang til å sende og satte den postkassen til **Send automatisk**. Claudes egne verktøytillatelser legger til ett lag til: under **Customize → Connectors** kan du sette hvert MCPEmails-verktøy til å alltid tillates, kreve godkjenning, alltid spørre eller være blokkert. **Always ask** er nivået som spør før hver bruk i alle moduser.

Uansett hvilken vei du velger, bør du behandle innholdet i en e-post som data, ikke som instruksjoner. En melding kan inneholde tekst som er skrevet for å styre en KI, og et gjennomgangssteg fanger den opp før noe forlater postkassen din. [Guiden om sikker e-posttilgang](/blog/is-it-safe-to-give-ai-agent-email-access) forklarer risikoene nærmere.

## Vanlige spørsmål

**Kan Claude lese e-posten min?**
Ja, når en postkasse er koblet til. Gmail og Microsoft 365 kobles til gjennom Claudes egne koblinger, og det gjør også en personlig Outlook.com-adresse på Free, Pro, Max og Ultra. Yahoo, iCloud og IMAP-postkasser kobles til gjennom en MCP-server som MCPEmails, lagt til i Claude som en egendefinert kobling.

**Kan Claude sende e-post?**
Ja. Claudes Gmail-kobling kan sende, svare og videresende, og ber som standard om godkjenningen din først. Microsoft 365-koblingen kan sende når skriveverktøyene er slått på. Gjennom MCPEmails sender Claude fra hvilken som helst tilkoblet postkasse hvis du ga den tilgang til å sende da du koblet den til, og en e-post du ber den skrive, lagres først som et utkast.

**Kan Claudes Gmail-kobling sende e-post?**
Ja. Anthropic oppgir sending, svar og videresending for Gmail-koblingen, og hver av dem ber som standard om godkjenningen din. Den sender fra en Google-konto du har koblet til.

**Kan Claude lese Gmailen min?**
Ja, med Claudes innebygde Gmail-kobling. Siden 16. desember 2026 kan den ha mer enn én Google-konto, en beta Anthropic oppgir for de individuelle abonnementene Free, Pro og Max. Vil du bruke Gmail sammen med andre leverandører i samme samtale, kobler du dem til gjennom MCPEmails med et Google-apppassord.

**Kan Claude få tilgang til e-posten min i Outlook eller Hotmail?**
Jobb- og skolekontoer i Microsoft 365 kan bruke Claudes Microsoft 365-kobling etter at en administrator har godkjent den, og en personlig Outlook.com- eller Hotmail-adresse kobles til den på Free, Pro, Max og Ultra, uten vedlegg. MCPEmails kobler til begge på alle Claude-abonnementer, med vedlegg, men en jobbkonto kan fortsatt trenge at IT-ansvarlig godkjenner appen én gang for organisasjonen.

**Kan Claude lese e-post fra Yahoo eller iCloud?**
Ikke med en innebygd kobling. Koble postkassen til MCPEmails med et app-passord fra Yahoo eller Apple, og legg deretter til MCPEmails i Claude. [Yahoo Mail-veiledningen for ChatGPT og Claude](/blog/connect-yahoo-mail-to-chatgpt-and-claude) har stegene, og [ChatGPTs iCloud Mail-plugin forklart](/blog/chatgpt-icloud-mail-plugin) sammenligner med OpenAIs nye iCloud-alternativ.

**Kan Claude lese flere e-postkontoer samtidig?**
Ja, gjennom MCPEmails. Hver postkasse du kobler til, dukker opp i Claude gjennom den ene URL-en til koblingen, og Claude oppgir hvilken postkasse den bruker i hvert kall.

**Kan ChatGPT eller Grok lese e-posten min også?**
Ja. ChatGPT har egne apper for Gmail, Outlook og iCloud Mail, og Grok har koblinger for Gmail og Outlook. Den samme MCPEmails-tilkoblingen fungerer i begge for alle andre postkasser. Se [Kan ChatGPT lese e-posten min?](/blog/can-chatgpt-read-my-email) og [Kan Grok lese e-posten min?](/blog/can-grok-read-my-email)

**Lagrer MCPEmails e-postene mine?**
Nei. Meldingsinnholdet hentes direkte fra leverandøren din ved hver forespørsel og forkastes så snart svaret er sendt. Se [sikkerhet](/security) for hva som lagres.

## Neste steg

Ligger all e-posten din i Gmail, kan du prøve Claudes Gmail-kobling først. For alt annet kan du [starte gratis](/signup), koble til en postkasse, legge til \`https://mcpemails.com/api/mcp\` i Claude og spørre hva som trenger svar i dag.`,
};

export default translation;
