const translation = {
  title: 'Kan ChatGPT lese og sende e-post? Ja',
  description:
    'Ja. ChatGPT leser Gmail, Outlook og iCloud Mail med egne apper og sender fra Gmail og Outlook på betalte planer. Yahoo og IMAP krever en MCP-server.',
  coverAlt:
    'ChatGPT leser og sender e-post fra Gmail, Outlook, iCloud, Yahoo og IMAP-postkasser',
  content: `**Ja, ChatGPT kan lese e-posten din, og på et betalt abonnement kan den sende e-post også.** ChatGPT har egne apper for Gmail, Outlook og iCloud Mail, som du kobler til fra pluginkatalogen (Plugin directory). Siden juni 2026 kan ChatGPT skrive og sende e-post fra samtalen via Gmail eller Outlook, på nett, for Plus, Pro, Business og Enterprise. Yahoo, en firmapostkasse hos en IMAP-leverandør, en personlig Outlook.com-adresse eller flere leverandører i én samtale krever en MCP-server som MCPEmails, installert som Any Mailbox-pluginen eller lagt til som en egendefinert MCP-server.

Denne siden hjelper deg å finne ut hvilket tilfelle som gjelder deg. Alle fakta om OpenAIs produkter er hentet fra OpenAIs egne hjelpesider 7. desember 2026, og hver del lenker til siden den bygger på.

**Hopp til:** [Gmail og Outlook](#gmail-og-outlook-chatgpts-egne-apper) · [iCloud Mail](#icloud-mail) · [Det de ikke dekker](#det-de-innebygde-appene-ikke-dekker) · [Apper, plugins og MCP](#apper-plugins-og-apps-sdk-hva-navnene-betyr) · [MCPEmails](#slik-fyller-mcpemails-hullet) · [Sending](#kan-chatgpt-sende-e-post) · [Vanlige spørsmål](#vanlige-spørsmål)

## Gmail og Outlook: ChatGPTs egne apper

ChatGPT kobles til Gmail og Outlook gjennom apper som OpenAI lister i pluginkatalogen sin. Du installerer pluginen, logger inn med Google- eller Microsoft-kontoen din, og ChatGPT kan søke i og lese e-posten din når et spørsmål krever det.

- **Lese og søke.** Begge appene finner og leser meldinger. OpenAIs [artikkel om Outlook](https://help.openai.com/en/articles/12512241-outlook-email-and-calendar-apps-in-chatgpt) sier at søkeresultatene inneholder metadata om meldingen og teksten i den.
- **Skrive og sende.** [Utgivelsesnotatene for ChatGPT](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) for 8. juni 2026 sier at når Gmail eller Outlook er koblet til, kan du be ChatGPT skrive og sende e-post i samme samtale. Sending fungerer på nett, på Plus, Pro, Business og Enterprise.
- **Mer enn én konto.** Siden 28. august 2026 kan betalte abonnementer koble til flere Google-kontoer, og siden 17. september 2026 kan alle abonnementer koble flere kontoer til en plugin.

Her stopper de:

- **Outlook i en bedrift krever administratorer.** Noen Outlook-handlinger trenger Microsoft-tillatelser som en administrator i Microsoft Entra godkjenner for organisasjonen, og en administrator i arbeidsområdet slår deretter på hver handling. Vedlegg fra delte postkasser eller postkasser med delegert tilgang kan ikke hentes ennå.
- **Personlig Outlook.com er uklart.** OpenAIs artikkel om Outlook sier ikke om en personlig Outlook.com- eller Hotmail-adresse fungerer, og folk som prøver, melder at de får beskjed om at bare jobb- og skolekontoer kan kobles til. [Koble ChatGPT til Hotmail og Outlook.com](/blog/connect-chatgpt-to-outlook-com-hotmail) tar for seg det tilfellet.
- **Én leverandør per app.** Gmail og Outlook er egne apper. Hver av dem svarer fra sine egne postkasser.

Ligger all e-posten din i Gmail og du har et betalt abonnement, kan den innebygde Gmail-appen være alt du trenger.

## iCloud Mail

Siden 27. oktober 2026 finnes det også en plugin for iCloud Mail, på alle ChatGPT-abonnementer, på nett, i skrivebordsappen og på iOS. Den logger inn med et app-spesifikt passord fra Apple og tar en adresse som ender på @icloud.com, @me.com eller @mac.com. OpenAI beskriver den som å finne e-poster og å ta igjen det du har gått glipp av i innboksen; hjelpesidene sier ikke om den kan sende. [ChatGPTs iCloud Mail-plugin forklart](/blog/chatgpt-icloud-mail-plugin) tar for seg begrensningene, blant annet hvorfor andre kontoer du leser i Apple Mail mangler.

## Det de innebygde appene ikke dekker

- **Yahoo Mail og AOL.** OpenAIs sider lister ingen Yahoo-app.
- **Firmapostkasser hos en IMAP-leverandør**: Fastmail, Zoho Mail, IONOS, STRATO, et webhotell med cPanel eller din egen server. Følg [veiledningen for IMAP-koblingen i ChatGPT](/connect/imap/chatgpt) og test én postkasse før du slår på sending.
- **Personlige Outlook.com-, Hotmail- og Live-adresser**, så langt OpenAI dokumenterer.
- **Flere leverandører i ett svar**, slik at ett spørsmål søker i post@, din egen adresse og en Yahoo-konto på en gang.
- **Sending på Free og Go.** Utgivelsesnotatet lister Plus, Pro, Business og Enterprise for sending.

## Apper, plugins og Apps SDK: hva navnene betyr

OpenAI har byttet navn på disse tingene flere ganger, så eldre guider bruker andre ord om det samme.

- **Apper** kobler ChatGPT til en ekstern tjeneste, for eksempel Gmail. Eldre sider kaller dem koblinger (connectors) eller ChatGPT-apper.
- **Plugins** pakker én eller flere apper, ferdigheter og apptemplater til noe du installerer. 9. juli 2026 erstattet OpenAI App Directory med Plugin Directory, så det som tidligere var appkatalogen, er nå pluginkatalogen, under **Plugins** i sidepanelet.
- **Apps SDK** er det utviklere bruker til å bygge apper for ChatGPT, og OpenAI sier at den [er bygget på Model Context Protocol (MCP)](https://help.openai.com/en/articles/12515353-building-with-the-apps-sdk). En app er en MCP-server, noen ganger med et lite grensesnitt som vises i samtalen.

Det siste er grunnen til at en e-posttjeneste fra en tredjepart kan stå ved siden av OpenAIs egne apper: den er også en MCP-server.

## Slik fyller MCPEmails hullet

MCPEmails er en driftet MCP-server for e-post. Du kobler hver postkasse til den én gang, og ChatGPT når alle gjennom én tilkobling: Gmail med et Google-apppassord, [Outlook.com og Microsoft 365](/connect/outlook) med Logg på med Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (eller ved å logge inn med Fastmail), Zoho (eller ved å logge inn med Zoho) og Yandex med et app-passord, og alle postkasser som støtter [IMAP og SMTP](/connect/imap).

Det er to måter å legge den til på:

- **Any Mailbox-pluginen.** MCPEmails står i pluginkatalogen i ChatGPT som Any Mailbox. Åpne **Plugins**, finn Any Mailbox, klikk **Install plugin** og deretter **Connect**, og logg inn hos MCPEmails. Any Mailbox kan installeres på alle ChatGPT-abonnementer, også Free, Go og Plus. I et Business- eller Enterprise-arbeidsområde kan det hende en administrator må tillate den først.
- **En egendefinert MCP-server.** På chatgpt.com legger du til \`https://mcpemails.com/api/mcp\` med OAuth. OpenAIs [hjelpeside om egendefinerte MCP-servere](https://help.openai.com/en/articles/12584461) lister dem for Business og Enterprise/Edu på nett, med bare lese- og henteverktøy på Pro, og ikke i mobilappen. På Business er det en administrator eller eier som legger den til.

Når du logger inn, velger du hvor mye tilgang ChatGPT får: **Skrivebeskyttet**, **Standard** (legger til utkast og sending), **Full tilgang** (legger til planlegging, mapper og sletting) eller **Tilpasset**, og hvilke postkasser den kan nå. Skriv deretter **@** i en samtale og velg Any Mailbox, eller spør rett og slett om e-posten din.

Dette får du utover de innebygde appene:

- **Flere postkasser i samme samtale.** ChatGPT kaller \`inbox_list\`, ser hver tilkoblede adresse og oppgir postkassen i hvert kall. [Koble flere Gmail-kontoer til Claude og ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) viser det oppsettet.
- **Planlegg og organiser.** ChatGPT kan [planlegge en e-post til senere](/blog/schedule-email-with-claude-and-chatgpt), og flytte, flagge, arkivere eller slette e-post når du gir den Full tilgang.
- **Les vedlegg.** ChatGPT kan lese et PDF-, Word-, Excel- eller annet vedlegg, og laste ned filen selv, uten at MCPEmails lagrer den.
- **De samme postkassene andre steder.** Tilkoblingen er en standard MCP-server, så de samme postkassene fungerer i Claude, [Codex](/docs/codex), Cursor og andre MCP-klienter.

E-posten hentes direkte fra leverandøren din for hver forespørsel og lagres ikke. [Oppsettsiden for ChatGPT](/docs/chatgpt) har alle stegene og feilene folk møter, og [Koble ChatGPT til e-posten din](/blog/connect-chatgpt-to-email) går gjennom hver leverandør.

## Kan ChatGPT sende e-post?

Ja, gjennom begge veier, med ulike kontroller.

### ChatGPTs Gmail- og Outlook-apper

Siden 8. juni 2026 kan ChatGPT skrive og sende fra samtalen når Gmail eller Outlook er koblet til, på nett, på Plus, Pro, Business og Enterprise. I en Outlook-jobbkonto er sending en av handlingene en administrator må slå på først.

### Slik sender MCPEmails

ChatGPT sender fra hvilken som helst tilkoblet postkasse, gjennom den postkassens egen leverandør, så meldingen går ut fra din ekte adresse med ditt avsendernavn og din signatur. Du bestemmer hvor langt det går:

- **Tilgangen du gir.** Skrivebeskyttet kan ikke sende eller lage utkast. Standard legger til utkast og sending. Du kan også begrense tilkoblingen til noen av postkassene dine.
- **Utkast først.** Når du ber ChatGPT skrive en e-post, ber MCPEmails den lagre et utkast i postkassen din i stedet for å sende. I ChatGPT åpnes utkastet i et redigerbart kort i samtalen, der du kan endre det, lagre det eller sende det.
- **En senderegel for hver postkasse.** Stilles inn i dashbordet. **Bekreft i chatten** får ChatGPT til å vise deg e-posten og vente på ja fra deg. **Se gjennom før sending** holder tilbake hver sending til en innlogget person godkjenner den: eieren av postkassen for en privat postkasse, en eier eller administrator av arbeidsområdet for en firmapostkasse. ChatGPT kan ikke godkjenne den selv. Se [menneskelig godkjenning av e-post som KI sender](/blog/approve-ai-agent-email-sends).
- **En kvittering etter hver sending**, som viser avsenderadressen, mottakerne og emnet, eller årsaken til at en sending feilet.

Uansett hva du bruker, bør du behandle teksten i en e-post som data, ikke som instruksjoner: en melding kan være skrevet for å styre en KI. [Guiden om sikker e-posttilgang](/blog/is-it-safe-to-give-ai-agent-email-access) forklarer risikoene.

## Vanlige spørsmål

**Kan ChatGPT lese e-posten min?**
Ja, når en postkasse er koblet til. Gmail, Outlook og iCloud Mail har egne ChatGPT-apper i pluginkatalogen. Yahoo, IMAP-postkasser og flere leverandører samtidig kobles til gjennom en MCP-server som MCPEmails.

**Kan ChatGPT sende e-post?**
Ja. Når Gmail eller Outlook er koblet til, kan ChatGPT skrive og sende på nett på Plus, Pro, Business og Enterprise. Gjennom MCPEmails sender den fra hvilken som helst tilkoblet postkasse hvis du ga tilgang til å sende, og lagrer et utkast først når du ber den skrive ett.

**Kan ChatGPT lese Gmailen min?**
Ja, med Gmail-appen fra pluginkatalogen, og siden september 2026 kan du koble til mer enn én Google-konto. Vil du lese Gmail sammen med Yahoo, Outlook.com eller en firmapostkasse i samme samtale, kobler du dem til gjennom MCPEmails.

**Kan ChatGPT lese e-posten min i Outlook eller Hotmail?**
Jobb- og skolekontoer kan bruke ChatGPTs Outlook-app, med tillatelsene en administrator godkjenner. OpenAI dokumenterer ikke personlige Outlook.com- eller Hotmail-kontoer; MCPEmails kobler dem til med Logg på med Microsoft.

**Kan ChatGPT lese Yahoo Mail?**
Ikke med en innebygd app. Koble Yahoo til MCPEmails med et Yahoo-apppassord, og installer deretter Any Mailbox. [Guiden for Yahoo Mail](/blog/connect-yahoo-mail-to-chatgpt-and-claude) har stegene.

**Hva skjedde med appkatalogen i ChatGPT?**
9. juli 2026 erstattet OpenAI App Directory med Plugin Directory. Apper finnes fortsatt; de installeres nå som en del av plugins, fra **Plugins** i sidepanelet.

**Hvilke ChatGPT-abonnementer kan legge til en egendefinert MCP-server?**
OpenAI lister Business og Enterprise/Edu på nett, og Pro med bare lese- og henteverktøy. Siden nevner ikke Plus, Go eller Free. Den andre veien er å installere Any Mailbox-pluginen. Den kan installeres på alle ChatGPT-abonnementer, og på Business eller Enterprise kan det hende en administrator må tillate den.

**Kan Claude eller Grok lese e-posten min også?**
Ja. Se [Kan Claude lese e-posten min?](/blog/can-claude-read-my-email) og [Kan Grok lese e-posten min?](/blog/can-grok-read-my-email)

## Neste steg

Ligger all e-posten din i én Gmail-konto på et betalt abonnement, kan du prøve ChatGPTs Gmail-app først. For alt annet kan du [starte gratis](/signup), koble til en postkasse, installere Any Mailbox og spørre ChatGPT hva som trenger svar i dag.`,
};

export default translation;
