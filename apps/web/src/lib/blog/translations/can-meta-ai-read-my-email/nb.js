const translation = {
  title: 'Kan Meta AI lese e-posten min? Meta AI, Muse og WhatsApp',
  description:
    'Meta AI kobler til apper fra en fast liste. Muse, agentappen til Meta, har koblinger for Gmail og Outlook og tar en egendefinert for Yahoo, iCloud og IMAP.',
  coverAlt:
    'Meta AI, Muse og WhatsApp ved siden av postkasser hos Gmail, Outlook, Yahoo, iCloud og IMAP',
  content: `**Meta AI, assistenten i sin egen app og inne i WhatsApp, Instagram og Messenger, kan bare lese e-post fra appene på den faste listen sin, og den kan ikke legge til en annen e-posttjeneste.** Muse, den separate agentappen til Meta, har egne koblinger for Gmail og Outlook Mail og tar også en egendefinert kobling. Slik når den Yahoo, iCloud eller en hvilken som helst IMAP-postkasse gjennom MCPEmails. I WhatsApp kan du chatte med Muse, men en egendefinert kobling kan bare kobles til i Muse-appen.

**Hopp til:** [Meta AI](#meta-ai-en-fast-liste-med-apper) · [Muse](#muse-gmail-outlook-mail-og-egendefinerte-koblinger) · [WhatsApp](#whatsapp-instagram-og-messenger) · [Andre postkasser](#koble-en-hvilken-som-helst-postkasse-til-muse) · [Sending](#kan-muse-sende-e-post) · [Vanlige spørsmål](#vanlige-spørsmål)

## Meta AI: en fast liste med apper

Meta AI er assistenten på meta.ai, i Meta AI-appen og inne i WhatsApp, Instagram, Messenger og Facebook. Metas [hjelpeside om å koble apper til Meta AI](https://www.meta.com/help/artificial-intelligence/1066348732357744/) dekker kalendere, e-post og andre tredjepartsapper. Alle kommer fra listen Meta viser deg:

- **I appen:** åpne menyen, deretter **Settings**, **Apps**, velg en app, trykk **Connect** og så **Yes, connect**.
- **På nettet:** klikk profilbildet ditt, deretter **Settings**, **Apps**, og koble til på samme måte.

Siden beskriver ingen måte å legge til en tjeneste som ikke står på den listen: ingen serveradresse å skrive inn og ingen egendefinert kobling. Står ikke e-postleverandøren din på listen i kontoen din, kan ikke Meta AI lese den postkassen, og MCPEmails kan ikke legges til i Meta AI.

## Muse: Gmail, Outlook Mail og egendefinerte koblinger

Muse er et annet produkt enn Meta AI. Det er agentappen til Meta, på muse.ai og på mobil. De to har hver sine tilkoblinger: en tjeneste du har koblet til i Meta AI, er ikke koblet til i Muse, og omvendt.

Muse viser de innebygde koblingene sine under **Settings** og deretter **Connectors**. For e-post er det **Gmail** og **Outlook Mail**. Ligger all e-posten din i en av dem, kobler du den til der først.

Muse godtar også **egendefinerte koblinger**. Metas [hjelpeside for koblinger i Muse](https://www.meta.com/help/superintelligence/1687253048996149/) sier at du lager en ved å be Muse om det i en chat, og at Meta ikke gjennomgår egendefinerte koblinger. Det er veien for e-posten Muse ikke har noen kobling for:

- **Yahoo Mail og AOL.**
- **iCloud Mail.**
- **Firmapostkasser hos en IMAP-leverandør**: Fastmail, IONOS, STRATO, GMX, en cPanel-leverandør eller din egen server.
- **Flere postkasser fra ulike leverandører i én samtale.**

Meta tilbyr Muse til voksne i USA, Canada, Storbritannia, EU, Norge, Sveits, Japan, Korea, Brasil, Mexico, Australia og andre markeder. Meta sier at koblingene du ser, varierer med marked og konto.

## WhatsApp, Instagram og Messenger

To forskjellige assistenter kan dukke opp i WhatsApp, og de er lette å blande sammen.

- **Meta AI i WhatsApp** er assistenten med den faste listen med apper som er beskrevet over.
- **Muse i WhatsApp** er en chat med Muse-agenten din. [WhatsApps hjelpeside](https://faq.whatsapp.com/1135041965850388/) sier at egendefinerte koblinger foreløpig bare kan kobles til i Muse-appen, og at Muse i WhatsApp fortsatt testes i et begrenset antall land.

Oppsettet nedenfor starter derfor i Muse-appen eller på muse.ai, aldri inne i WhatsApp. Meta sier at Muse også kan brukes fra meldinger i Messenger og Instagram. Gjør oppsettet i Muse-appen uansett.

## Koble en hvilken som helst postkasse til Muse

MCPEmails er en hostet MCP-server for e-post. Du kobler hver postkasse til den én gang, og Muse når alle gjennom én egendefinert kobling. Dette er meldingen Muse trenger:

\`\`\`
Lag en egendefinert kobling med navnet MCPEmails til den eksterne MCP-serveren på https://mcpemails.com/api/mcp med Streamable HTTP og OAuth. Vis meg innloggingslenken.
\`\`\`

1. [Opprett en gratis MCPEmails-konto](/signup) og koble til en postkasse under **Inboxes** og deretter **Connect Inbox**.
2. Åpne en ny chat i Muse-appen eller på muse.ai og lim inn meldingen over.
3. Muse legger ut et kort for koblingen. Klikk **Connect**. Meta viser en melding om at de ikke gjennomgår egendefinerte koblinger.
4. Sjekk at innloggingssiden ligger på mcpemails.com, logg inn og velg hvor mye tilgang Muse får: **Skrivebeskyttet**, **Standard** (legger til utkast og sending) eller **Full tilgang** (legger til planlegging, mapper og sletting). Velg bestemte innbokser for å dele bare noen av postkassene dine.
5. Tilbake i Muse spør du hvilke innbokser den kan se. For hver verktøyforespørsel ber Muse deg velge **Allow once**, **Always allow** eller **Deny**.

Hold passordene til postkassene utenfor chatten. Ber Muse om et passord eller en nøkkel, ber du den om OAuth-innloggingslenken. For å fjerne tilkoblingen åpner du **Settings** og deretter **Connectors** i Muse.

Det finnes én guide per postkasse: [Yahoo Mail i Muse](/connect/yahoo/muse), [iCloud Mail i Muse](/connect/icloud/muse) og [en hvilken som helst IMAP-postkasse i Muse](/connect/imap/muse). [Oppsettsiden for Muse](/docs/muse) dekker også Muse Code i terminalen.

### Dette legger MCPEmails til

- **Alle leverandører.** [Yahoo Mail](/connect/yahoo) og [iCloud Mail](/connect/icloud) med et app-passord, [Outlook.com](/connect/outlook) og [Microsoft 365 på jobb](/connect/office365) med Logg inn med Microsoft, [Gmail](/connect/gmail) med et Google-app-passord, og alle postkasser som snakker [IMAP og SMTP](/connect/imap).
- **Flere postkasser i samme samtale.** Hver tilkoblede adresse er tilgjengelig gjennom den ene koblingen, og Muse oppgir postkassen i hver forespørsel.
- **Tilgang du velger.** Skrivebeskyttet, Standard eller Full tilgang, begrenset til postkassene du velger, med et gjennomgangssteg per postkasse før noe sendes.
- **De samme postkassene i andre apper.** Ett oppsett fungerer også i [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) og [Grok](/docs/grok).

E-posten hentes direkte fra leverandøren din for hver forespørsel og lagres ikke. Dette lagres: den krypterte legitimasjonen for hver postkasse, og det en funksjon du bruker, trenger, for eksempel en planlagt melding, en sending som venter på gjennomgang, en påminnelse eller kjøreloggen for automatiseringer. Data lagres i Stockholm.

## Kan Muse sende e-post?

Gjennom MCPEmails, ja, fra hvilken som helst tilkoblet postkasse, gjennom den postkassens egen leverandør. Du bestemmer hvor langt det går:

- **Tilgangen du gir.** Skrivebeskyttet kan ikke sende eller lage utkast. Standard legger til utkast og sending.
- **Utkast først.** Når du ber Muse skrive en e-post, ber MCPEmails den lagre et utkast i postkassen din i stedet for å sende.
- **En senderegel for hver postkasse.** Stilles inn i dashbordet. **Bekreft i chatten** får Muse til å vise deg e-posten og vente på ja fra deg. **Se gjennom før sending** holder tilbake hver sending til en innlogget person godkjenner den: eieren av postkassen for en privat postkasse, en eier eller administrator av arbeidsområdet for en firmapostkasse. Muse kan ikke godkjenne den selv. Se [menneskelig godkjenning av e-post som KI sender](/blog/approve-ai-agent-email-sends).
- **Muses eget spørsmål.** Muse ber deg tillate hver verktøyforespørsel, med mindre du har valgt Always allow.

Vil du vite hva Muses egne koblinger for Gmail og Outlook Mail får gjøre, åpner du koblingen i Muse under **Settings**, **Connectors**.

Behandle teksten i en e-post som data, ikke som instruksjoner: en melding kan være skrevet for å styre en KI, og et gjennomgangssteg fanger den opp før noe forlater postkassen din. [Sikkerhetsguiden for e-posttilgang](/blog/is-it-safe-to-give-ai-agent-email-access) forklarer risikoene.

## Vanlige spørsmål

**Kan Meta AI lese e-posten min?**
Bare fra en app på Meta AIs egen liste, koblet til under Settings, Apps. Meta AI har ingen måte å legge til en annen e-posttjeneste på. Muse, den separate agentappen til Meta, har koblinger for Gmail og Outlook Mail og godtar egendefinerte koblinger for andre postkasser.

**Er Muse det samme som Meta AI?**
Nei. De er separate produkter med separate tilkoblinger. Å koble til en tjeneste i det ene kobler den ikke til i det andre.

**Kan jeg koble e-posten min til Meta AI i WhatsApp?**
Meta AI i WhatsApp bruker den samme faste listen med apper som Meta AI-appen. Muse i WhatsApp er en egen chat, og WhatsApps hjelpeside sier at en egendefinert kobling foreløpig bare kan kobles til i Muse-appen.

**Kan Muse lese Gmail og Outlook?**
Ja. Gmail og Outlook Mail er innebygde koblinger i Muse, under Settings, Connectors.

**Kan Muse lese e-post fra Yahoo eller iCloud?**
Ikke alene. Koble postkassen til MCPEmails med et app-passord fra Yahoo eller Apple, og be deretter Muse lage en egendefinert kobling for MCPEmails.

**Hvor er Muse tilgjengelig?**
Meta tilbyr Muse til voksne i USA, Canada, Storbritannia, EU, Norge, Sveits, Japan, Korea, Brasil, Mexico, Australia og andre markeder. Koblingene varierer med marked og konto.

**Lagrer MCPEmails e-postene mine?**
Nei. Innholdet i meldingene hentes direkte fra leverandøren din ved hver forespørsel og slippes når svaret er sendt. Se [sikkerhet](/security) for hva som lagres.

## Neste steg

Ligger all e-posten din i Gmail eller Outlook, kan du prøve Muses egen kobling først. For alt annet kan du [starte gratis](/signup), koble til en postkasse, lime inn meldingen i Muse og spørre hva som trenger svar i dag.`,
};

export default translation;
