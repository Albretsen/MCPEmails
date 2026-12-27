const translation = {
  title: 'Kan Grok lese e-posten min? Gmail, Outlook m.m.',
  description:
    'Ja. Groks Gmail- og Outlook-koblinger leser og kan sende e-post. Yahoo, iCloud, IMAP og flere innbokser samtidig kobles til som egendefinert MCP-kobling.',
  coverAlt:
    'Grok leser og sender e-post fra Gmail, Outlook, iCloud, Yahoo og IMAP-postkasser',
  content: `**Ja, Grok kan lese e-posten din.** Grok har innebygde koblinger for Gmail og Outlook, som settes opp på grok.com/connectors, og begge leser hele meldinger, vedlegg inkludert. Begge kan skrive utkast, og begge kan sende, svare og videresende; Groks dokumentasjon sier at Gmail-tilkoblingen starter skrivebeskyttet til skrivetillatelser er slått på. For Yahoo, iCloud, en firmapostkasse hos en IMAP-leverandør eller flere leverandører i én samtale legger du til en MCP-server som MCPEmails som en egendefinert kobling. Groks dokumentasjon sier at koblinger, også egendefinerte, er tilgjengelige for alle Grok-brukere.

Denne siden hjelper deg å finne ut hvilket tilfelle som gjelder deg. Hver del lenker til siden i Groks dokumentasjon den bygger på.

**Hopp til:** [Gmail](#gmail-groks-egen-kobling) · [Outlook](#outlook-groks-egen-kobling) · [Det de ikke dekker](#det-de-innebygde-koblingene-ikke-dekker) · [MCPEmails](#slik-fyller-mcpemails-hullet) · [Grok Bot](#grok-bot) · [Sending](#kan-grok-sende-e-post) · [Vanlige spørsmål](#vanlige-spørsmål)

## Gmail: Groks egen kobling

Groks [kobling for Gmail og Google Calendar](https://docs.grok.com/grok/connectors/gmail-google-calendar) logger inn med Google-kontoen din. Ifølge Groks dokumentasjon:

- **Lese og søke.** Grok leser hele meldinger, med innhold, headere og vedlegg, og søker med Gmails egne operatorer som \`from:\` og \`has:attachment\`.
- **Utkast** som du går gjennom før sending.
- **Sende, svare og videresende**, når skrivetillatelser er slått på.

Her stopper den: Groks dokumentasjon sier at grunntilkoblingen er skrivebeskyttet, og at skriving og sending slås på trinn for trinn av administratorene i organisasjonen din. Siden sier ikke hvordan det fungerer for en personlig Google-konto, og den nevner ikke at du kan koble til en konto til. For Grok Bot sier dokumentasjonen nå at Gmail-appen har én postkasse om gangen.

## Outlook: Groks egen kobling

[Koblingen for Outlook Mail og Calendar](https://docs.grok.com/grok/connectors/outlook) søker i postkassen din, leser hele meldinger med vedlegg, skriver utkast med Til, Kopi og Blindkopi, og kan sende, svare til alle og videresende. Den kan også legge ved en fil Grok har laget i et utkast.

Groks side dokumenterer innlogging med en Microsoft-jobb- eller skolekonto, og sier at noen organisasjoner trenger at en Azure AD-administrator godkjenner appen først. Den sier ikke om en personlig Outlook.com- eller Hotmail-adresse fungerer.

## Det de innebygde koblingene ikke dekker

- **Yahoo Mail og AOL.**
- **iCloud Mail.** Grok har ingen iCloud-kobling. Grok Bot på en Mac kan lese Mail-appen på den Mac-en, også iCloud, mens Mac-en er på.
- **Firmapostkasser hos en IMAP-leverandør**: Fastmail, Zoho Mail, IONOS, STRATO, et webhotell med cPanel eller din egen server.
- **Personlig Outlook.com og Hotmail**: Outlook-koblingen er dokumentert for jobb- eller skolekontoer.
- **Flere leverandører i ett svar**, slik at ett spørsmål søker i en Gmail, en Yahoo-konto og post@ på en gang.

## Slik fyller MCPEmails hullet

MCPEmails er en driftet MCP-server for e-post. Du kobler hver postkasse til den én gang, og Grok når alle gjennom én egendefinert kobling: Gmail med et Google-apppassord, [Outlook.com og Microsoft 365](/connect/outlook) med Logg på med Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (eller ved å logge inn med Fastmail), Zoho (eller ved å logge inn med Zoho) og Yandex med et app-passord, og alle postkasser som støtter [IMAP og SMTP](/connect/imap).

### Legg den til i Grok

1. [Opprett en gratis MCPEmails-konto](/signup) og koble til en postkasse under **Innbokser**, deretter **Koble til innboks**.
2. Åpne \`grok.com/connectors\` i en nettleser mens du er logget inn på Grok. Klikk **New Connector** og deretter **Custom**. I skjemaet **Custom Connector** skriver du MCPEmails som **Name** og limer inn \`https://mcpemails.com/api/mcp\` som **Server URL**. La **Headers** stå tomt og klikk **Add MCP**.
3. Et sprettoppvindu åpner innloggingen til MCPEmails. Logg inn og velg hvor mye tilgang Grok får: **Skrivebeskyttet**, **Standard** (legger til utkast og sending) eller **Full tilgang** (legger til planlegging, mapper og sletting). Grok registrerer seg selv over OAuth, så det er ingen API-nøkkel å lime inn.

På Grok Business og Enterprise legger en teamadministrator først til serveren på console.x.ai, under **Grok Business**, **Connectors**, **+ Add Connector**, **Other**; hvert medlem logger deretter inn med sin egen MCPEmails-konto. [Oppsettsiden for Grok](/docs/grok) har administratorstegene.

Det finnes én guide per postkasse, [Yahoo Mail i Grok](/connect/yahoo/grok), [iCloud Mail i Grok](/connect/icloud/grok) og [en hvilken som helst IMAP-postkasse i Grok](/connect/imap/grok), og én for [flere e-postkontoer samtidig](/blog/connect-multiple-email-accounts-to-grok).

Dette får du utover de innebygde koblingene:

- **Flere postkasser i samme samtale.** Grok kaller \`inbox_list\`, ser hver tilkoblede adresse og oppgir postkassen i hvert kall.
- **Planlegg og organiser.** Grok kan planlegge en sending til senere, og flytte, flagge, arkivere eller slette e-post når du gir den Full tilgang.
- **Les vedlegg**, for eksempel en PDF-, Word- eller Excel-fil, uten at MCPEmails lagrer dem.
- **De samme postkassene andre steder.** Den samme tilkoblingen fungerer i [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), Cursor og andre MCP-klienter.

E-posten hentes direkte fra leverandøren din for hver forespørsel og lagres ikke. Dette lagres: den krypterte legitimasjonen for hver postkasse, og det en funksjon du bruker, trenger, for eksempel en planlagt melding, en sending som venter på gjennomgang, en påminnelse eller kjøreloggen for automatiseringer.

## Grok Bot

Grok Bot er et annet produkt enn Grok-chatten. Det er med i abonnementene Premium, Super og Ultra, og noen andre kontoer får tilbud om en prøvekreditt. Også Grok Bot tar MCPEmails som en egendefinert kobling:

- **Appen på datamaskin:** velg **Connect apps** og deretter **Add a custom connector**. Skriv inn MCPEmails som **Name**, sett **Type** til **Remote HTTPS**, lim inn \`https://mcpemails.com/api/mcp\` som **Server URL** og klikk **Add plugin**. Klikk så **Authenticate** og logg inn på MCPEmails.
- **Mobil:** be boten legge til MCP-serveren med URL-en, trykk **Authorize** og logg inn.
- **Med en lenke:** [denne lenken](https://cursor.com/grok-bot/link/v1/prompt?text=Add%20this%20MCP%20server%20as%20a%20custom%20connector%20named%20MCPEmails%3A%20https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) åpner en side med en knapp som åpner Grok Bot med forespørselen ferdig utfylt som en melding. Ingenting sendes før du sender den, og den krever Grok Bot-appen og en primær bot.

[Oppsettsiden for Grok Bot](/docs/grok-bot) har hvert steg. I et team kan administratorens MCP-policy blokkere en server. I terminalen legger Grok Build til den samme serveren med \`grok mcp add --transport http mcpemails https://mcpemails.com/api/mcp\`; skriv deretter \`/mcps\` inne i \`grok\`, velg serveren og trykk \`i\` for å logge inn.

## Kan Grok sende e-post?

Ja. Groks Gmail-kobling sender, svarer og videresender når skrivetillatelser er slått på, og Outlook-koblingen sender, svarer til alle og videresender.

Gjennom MCPEmails sender Grok fra hvilken som helst tilkoblet postkasse, gjennom den postkassens egen leverandør, og du bestemmer hvor langt det går:

- **Tilgangen du gir.** Skrivebeskyttet kan ikke sende eller lage utkast. Standard legger til utkast og sending. Du kan også begrense tilkoblingen til noen av postkassene dine.
- **Utkast først.** Når du ber Grok skrive en e-post, ber MCPEmails den lagre et utkast i postkassen din i stedet for å sende.
- **En senderegel for hver postkasse.** Stilles inn i dashbordet. **Bekreft i chatten** får Grok til å vise deg e-posten og vente på ja fra deg. **Se gjennom før sending** holder tilbake hver sending til en innlogget person godkjenner den: eieren av postkassen for en privat postkasse, en eier eller administrator av arbeidsområdet for en firmapostkasse. Grok kan ikke godkjenne den selv. Se [menneskelig godkjenning av e-post som KI sender](/blog/approve-ai-agent-email-sends).

Behandle teksten i en e-post som data, ikke som instruksjoner: en melding kan være skrevet for å styre en KI, og et gjennomgangssteg fanger den opp før noe forlater postkassen din.

## Vanlige spørsmål

**Kan Grok lese e-posten min?**
Ja. Gmail og Outlook kobles til gjennom Groks egne koblinger på grok.com/connectors. Yahoo, iCloud, IMAP-postkasser og flere leverandører samtidig kobles til gjennom en MCP-server som MCPEmails, lagt til som en egendefinert kobling.

**Kan Grok sende e-post?**
Ja. Groks Gmail-kobling kan sende, svare og videresende når skrivetillatelser er slått på, og Outlook-koblingen kan sende, svare til alle og videresende. Gjennom MCPEmails sender Grok fra hvilken som helst tilkoblet postkasse hvis du ga tilgang til å sende.

**Hvilke Grok-abonnementer støtter koblinger?**
Groks dokumentasjon sier at koblinger, også egendefinerte, er tilgjengelige for alle Grok-brukere. På Grok Business og Enterprise klargjør en teamadministrator en kobling før medlemmene kan bruke den. Grok Bot er med i abonnementene Premium, Super og Ultra.

**Kan jeg legge til en egendefinert MCP-kobling i Grok-appen på telefonen?**
Groks dokumentasjon gir stegene for grok.com i en nettleser og ingen for mobilappene, så legg til koblingen i en nettleser, logget inn på Grok-kontoen du bruker i appen. I Grok Bot på mobil ber du boten legge til MCP-serveren med URL-en.

**Kan Grok lese flere e-postkontoer samtidig?**
Ja, gjennom MCPEmails: hver postkasse du kobler til, vises i Grok gjennom den ene egendefinerte koblingen. Se [hvordan du kobler flere e-postkontoer til Grok](/blog/connect-multiple-email-accounts-to-grok).

**Trenger Grok en API-nøkkel for MCPEmails?**
Nei. Grok kjører OAuth-innloggingen når du legger til koblingen, så ingenting hemmelig limes inn i Grok.

**Kan ChatGPT eller Claude lese e-posten min også?**
Ja. Se [Kan ChatGPT lese e-posten min?](/blog/can-chatgpt-read-my-email) og [Kan Claude lese e-posten min?](/blog/can-claude-read-my-email)

## Neste steg

Ligger all e-posten din i Gmail eller en Outlook-jobbkonto, kan du prøve Groks egen kobling først. For alt annet kan du [starte gratis](/signup), koble til en postkasse, legge til \`https://mcpemails.com/api/mcp\` som egendefinert kobling i Grok og spørre hva som trenger svar i dag.`,
};

export default translation;
