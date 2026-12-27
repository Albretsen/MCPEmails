const translation = {
  title: 'Kan Grok lese e-posten min? Gmail, Outlook m.m.',
  description:
    'Ja. Groks Gmail- og Outlook-koblinger leser og kan sende e-post. Yahoo, iCloud, IMAP og flere innbokser samtidig kobles til som egendefinert MCP-kobling.',
  coverAlt:
    'Grok leser og sender e-post fra Gmail, Outlook, iCloud, Yahoo og IMAP-postkasser',
  content: `**Ja, Grok kan lese e-posten din.** Grok har innebygde koblinger for Gmail og Outlook, som settes opp på grok.com/connectors, og begge leser hele meldinger, vedlegg inkludert. Begge kan skrive utkast, og begge kan sende, svare og videresende; xAI sier at Gmail-tilkoblingen starter skrivebeskyttet til skrivetillatelser er slått på. For Yahoo, iCloud, en firmapostkasse hos en IMAP-leverandør eller flere leverandører i én samtale legger du til en MCP-server som MCPEmails som en egendefinert kobling. xAI sier at koblinger er tilgjengelige for alle Grok-brukere.

Denne siden hjelper deg å finne ut hvilket tilfelle som gjelder deg. Fakta om Grok er hentet fra xAIs egen dokumentasjon 7. desember 2026, og hver del lenker til siden den bygger på.

**Hopp til:** [Gmail](#gmail-groks-egen-kobling) · [Outlook](#outlook-groks-egen-kobling) · [Det de ikke dekker](#det-de-innebygde-koblingene-ikke-dekker) · [MCPEmails](#slik-fyller-mcpemails-hullet) · [Sending](#kan-grok-sende-e-post) · [Vanlige spørsmål](#vanlige-spørsmål)

## Gmail: Groks egen kobling

xAIs [kobling for Gmail og Google Calendar](https://docs.grok.com/grok/connectors/gmail-google-calendar) logger inn med Google-kontoen din. Ifølge xAI:

- **Lese og søke.** Grok leser hele meldinger, med innhold, headere og vedlegg, og søker med Gmails egne operatorer som \`from:\` og \`has:attachment\`.
- **Utkast** som du går gjennom før sending.
- **Sende, svare og videresende**, når skrivetillatelser er slått på.

Her stopper den: xAI sier at grunntilkoblingen er skrivebeskyttet, og at skriving og sending slås på trinn for trinn av administratorene i organisasjonen din. Siden sier ikke hvordan det fungerer for en personlig Google-konto, og den nevner ikke at du kan koble til en konto til.

## Outlook: Groks egen kobling

[Koblingen for Outlook Mail og Calendar](https://docs.grok.com/grok/connectors/outlook) søker i postkassen din, leser hele meldinger med vedlegg, skriver utkast med Til, Kopi og Blindkopi, og kan sende, svare til alle og videresende. Den kan også legge ved en fil Grok har laget i et utkast.

xAIs side beskriver innlogging med en Microsoft-jobb- eller skolekonto, og sier at noen organisasjoner trenger at en Azure AD-administrator godkjenner appen først. Den sier ikke om en personlig Outlook.com- eller Hotmail-adresse fungerer.

## Det de innebygde koblingene ikke dekker

- **Yahoo Mail og AOL.**
- **iCloud Mail.**
- **Firmapostkasser hos en IMAP-leverandør**: Fastmail, Zoho Mail, IONOS, STRATO, et webhotell med cPanel eller din egen server.
- **Personlig Outlook.com og Hotmail**, så langt xAI dokumenterer.
- **Flere leverandører i ett svar**, slik at ett spørsmål søker i en Gmail, en Yahoo-konto og post@ på en gang.

## Slik fyller MCPEmails hullet

MCPEmails er en driftet MCP-server for e-post. Du kobler hver postkasse til den én gang, og Grok når alle gjennom én egendefinert kobling: Gmail med et Google-apppassord, [Outlook.com og Microsoft 365](/connect/outlook) med Logg på med Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (eller ved å logge inn med Fastmail), Zoho (eller ved å logge inn med Zoho) og Yandex med et app-passord, og alle postkasser som støtter [IMAP og SMTP](/connect/imap).

### Legg den til i Grok

1. [Opprett en gratis MCPEmails-konto](/signup) og koble til en postkasse under **Innbokser**, deretter **Koble til innboks**.
2. Gå til \`grok.com/connectors\` i en nettleser, klikk **New Connector**, deretter **Custom**, og skriv inn \`https://mcpemails.com/api/mcp\` som MCP-server-URL.
3. Logg inn hos MCPEmails når Grok ber om det, og velg hvor mye tilgang Grok får: **Skrivebeskyttet**, **Standard** (legger til utkast og sending) eller **Full tilgang** (legger til planlegging, mapper og sletting). Grok registrerer seg selv over OAuth, så det er ingen API-nøkkel å lime inn.

På Grok Business og Enterprise legger en teamadministrator først til serveren i xAI-konsollen; hvert medlem logger deretter inn med sin egen MCPEmails-konto. [Oppsettsiden for Grok](/docs/grok) har administratorstegene.

Dette får du utover de innebygde koblingene:

- **Flere postkasser i samme samtale.** Grok kaller \`inbox_list\`, ser hver tilkoblede adresse og oppgir postkassen i hvert kall.
- **Planlegg og organiser.** Grok kan planlegge en sending til senere, og flytte, flagge, arkivere eller slette e-post når du gir den Full tilgang.
- **Les vedlegg**, for eksempel en PDF-, Word- eller Excel-fil, uten at MCPEmails lagrer dem.
- **De samme postkassene andre steder.** Den samme tilkoblingen fungerer i [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), Cursor og andre MCP-klienter.

E-posten hentes direkte fra leverandøren din for hver forespørsel og lagres ikke. Dette lagres: den krypterte legitimasjonen for hver postkasse, og det en funksjon du bruker, trenger, for eksempel en planlagt melding, en sending som venter på gjennomgang, en påminnelse eller kjøreloggen for automatiseringer.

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
xAI sier at koblinger er tilgjengelige for alle Grok-brukere. På Grok Business og Enterprise klargjør en teamadministrator en kobling før medlemmene kan bruke den.

**Kan jeg legge til en egendefinert MCP-kobling i Grok-appen på telefonen?**
xAI dokumenterer stegene bare på grok.com/connectors, så legg til koblingen fra en nettleser.

**Trenger Grok en API-nøkkel for MCPEmails?**
Nei. Grok kjører OAuth-innloggingen når du legger til koblingen, så ingenting hemmelig limes inn i Grok.

**Kan ChatGPT eller Claude lese e-posten min også?**
Ja. Se [Kan ChatGPT lese e-posten min?](/blog/can-chatgpt-read-my-email) og [Kan Claude lese e-posten min?](/blog/can-claude-read-my-email)

## Neste steg

Ligger all e-posten din i Gmail eller en Outlook-jobbkonto, kan du prøve Groks egen kobling først. For alt annet kan du [starte gratis](/signup), koble til en postkasse, legge til \`https://mcpemails.com/api/mcp\` som egendefinert kobling i Grok og spørre hva som trenger svar i dag.`,
};

export default translation;
