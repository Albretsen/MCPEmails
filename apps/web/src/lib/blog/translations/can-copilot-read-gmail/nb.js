const translation = {
  title: 'Kan Copilot lese Gmail? Et svar for hver Copilot',
  description:
    'Ja i den personlige Copilot-appen, som har en Gmail-kobling. Outlook, Microsoft 365 Copilot, Copilot Studio og GitHub Copilot fungerer hver på sin måte.',
  coverAlt:
    'Copilot-appen, Outlook, Microsoft 365 Copilot og GitHub Copilot ved siden av en Gmail-postkasse',
  content: `**Ja, den personlige Copilot-appen kan lese Gmail.** Den har en Gmail-kobling, med Google Kalender og Kontakter, under profilen din og deretter Connectors. De andre Copilot-ene er forskjellige: Copilot i nye Outlook for Windows fungerer på en Gmail-konto med et Microsoft 365-abonnement som passer til den, Microsoft 365 Copilot på jobb avhenger av hva administratoren godkjenner, og GitHub Copilot leser Gmail gjennom en MCP-server som MCPEmails.

**Hopp til:** [Copilot-appen](#copilot-appen) · [Copilot i Outlook](#copilot-i-outlook) · [Microsoft 365 Copilot](#microsoft-365-copilot-på-jobb) · [Copilot Studio](#copilot-studio) · [GitHub Copilot](#github-copilot) · [Andre postkasser](#yahoo-icloud-og-andre-postkasser) · [Vanlige spørsmål](#vanlige-spørsmål)

## Copilot-appen

**Kort svar: ja, med Microsofts egen Gmail-kobling.**

Dette er Copilot på copilot.com, i Windows og i appene for iPhone og Android, brukt med en personlig Microsoft-konto. Microsofts [side om å koble Copilot til andre tjenester](https://support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services) viser fire koblinger: OneDrive, Outlook.com, Google Drive, og Gmail med Google Kalender og Kontakter.

1. Klikk profilen din og deretter **Connectors**.
2. Klikk **Connect** ved siden av Gmail, deretter **Continue to Gmail**, og logg inn hos Google.
3. I en samtale klikker du plussknappen, deretter **Use connectors**, og spør om e-posten din.

Microsoft beskriver å finne og hente e-poster og kontaktopplysninger. Siden nevner ikke å skrive utkast eller sende Gmail fra Copilot.

Listen er fast. Siden beskriver ingen måte å legge til en annen e-posttjeneste, en serveradresse eller en egendefinert kobling, så MCPEmails [kan ikke legges til i den personlige Copilot-appen](/docs/copilot).

## Copilot i Outlook

**Kort svar: ja, for en Gmail-konto i nye Outlook for Windows, med et Microsoft 365-abonnement på en konto med samme adresse.**

Microsofts [side om kontoer fra andre enn Microsoft i Outlook](https://support.microsoft.com/en-us/outlook/link-non-microsoft-email-accounts-to-your-existing-microsoft-subscription-for-premium-benefits) sier at Gmail-, Yahoo- og iCloud-kontoer kan bruke Copilot-funksjoner i nye Outlook for Windows. Vilkåret: abonnementet ditt på Microsoft 365 Personal, Family eller Premium ligger på en Microsoft-konto med samme e-postadresse som den postkassen.

For å sette det opp åpner du **View** og deretter **View settings** (eller **File** og deretter **Account info**), går til **Accounts**, **Your accounts**, velger kontoen, klikker **Manage** og deretter **Add Account**.

## Microsoft 365 Copilot på jobb

**Kort svar: bare hvis organisasjonen din har godkjent en vei inn.**

Microsoft 365 Copilot er produktet for jobb og skole. Det leser Outlook-postkassen til jobbkontoen din. For Gmail inneholder Microsofts pluginkatalog for Microsoft 365 Copilot en Gmail-plugin utgitt av Microsoft, og en administrator bestemmer hvilke plugins folk i organisasjonen kan bruke. Spør din IT-ansvarlig om den er slått på.

## Copilot Studio

**Kort svar: ja, når den som bygger agenten, legger til en MCP-server.**

Copilot Studio er stedet der et firma bygger sine egne agenter. En agent kan få en MCP-server under **Tools**, **Add a tool**, **New tool**, **Model Context Protocol**, med **OAuth 2.0** og **Dynamic discovery** som innlogging. Med MCPEmails som den serveren når agenten Gmail og alle andre tilkoblede postkasser, og den kan publiseres til Teams og Microsoft 365 Copilot. [Oppsettsiden for Copilot Studio](/docs/copilot-studio) har hvert steg.

## GitHub Copilot

**Kort svar: ikke alene, og ja med en MCP-server.**

GitHub Copilot er kodeassistenten i VS Code, Visual Studio, GitHub Copilot-appen og terminalen. GitHubs liste over verifiserte koblinger har ingen for Gmail, Yahoo, iCloud eller IMAP-e-post. Den tar MCP-servere, og MCPEmails er en:

1. [Opprett en gratis MCPEmails-konto](/signup) og koble til Gmail under **Inboxes** og deretter **Connect Inbox**. Gmail kobles til med et [Google-app-passord](/connect/gmail).
2. I VS Code åpner du Command Palette og kjører **Chat: Open Customizations**. Velg **MCP Servers** og deretter **Add Server (+)**, velg **HTTP**, lim inn \`https://mcpemails.com/api/mcp\` og gi den navnet \`mcpemails\`. Velg **Global** og deretter **Copilot Global**.
3. Godkjenn innloggingsforespørselen og velg i nettleseren hva Copilot får gjøre: **Skrivebeskyttet**, **Standard** (legger til utkast og sending) eller **Full tilgang**.

I [Copilot CLI](/docs/copilot-cli) er det samme to linjer:

\`\`\`
copilot mcp add --transport http mcpemails https://mcpemails.com/api/mcp
/mcp auth mcpemails
\`\`\`

Den første linjen kjører i skallet ditt. Den andre kjører inne i \`copilot\`, hvis \`/mcp\` viser at serveren trenger en innlogging.

To ting å vite. I Visual Studio starter verktøyene til en ny server avslått, så slå dem på. På Copilot Business og Enterprise er policyen **MCP servers in Copilot** av til en administrator slår den på. Oppsettsidene for [GitHub Copilot](/docs/github-copilot) og [VS Code](/docs/vscode) har hvert steg.

## Yahoo, iCloud og andre postkasser

Den samme inndelingen gjelder e-post utenfor Gmail:

- **Copilot-appen** kobler bare til Outlook.com og Gmail.
- **Copilot i nye Outlook for Windows** dekker også Yahoo- og iCloud-kontoer, etter abonnementsregelen over. Microsofts side nevner de tre kontotypene og ingen andre IMAP-postkasser.
- **GitHub Copilot og Copilot Studio** når alle postkasser du kobler til MCPEmails: [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com](/connect/outlook), [Microsoft 365 på jobb](/connect/office365), [Fastmail](/connect/fastmail) og alle postkasser som snakker [IMAP og SMTP](/connect/imap), flere på én gang.

Gjennom MCPEmails hentes e-posten direkte fra leverandøren din for hver forespørsel og lagres ikke. Dette lagres: den krypterte legitimasjonen for hver postkasse, og det en funksjon du bruker, trenger, for eksempel en planlagt melding, en sending som venter på gjennomgang, en påminnelse eller kjøreloggen for automatiseringer. Data lagres i Stockholm.

## Kan Copilot sende fra Gmail?

For Copilot-appen beskriver Microsofts side å finne og hente e-poster, og den nevner ikke sending.

Gjennom MCPEmails, i GitHub Copilot eller en Copilot Studio-agent, kan Copilot sende fra hvilken som helst tilkoblet postkasse, og du bestemmer hvor langt det går:

- **Tilgangen du gir.** Skrivebeskyttet kan ikke sende eller lage utkast. Standard legger til utkast og sending.
- **Utkast først.** Når du ber Copilot skrive en e-post, ber MCPEmails den lagre et utkast i postkassen din i stedet for å sende.
- **En senderegel for hver postkasse.** Stilles inn i dashbordet. **Bekreft i chatten** får Copilot til å vise deg e-posten og vente på ja fra deg. **Se gjennom før sending** holder tilbake hver sending til en innlogget person godkjenner den: eieren av postkassen for en privat postkasse, en eier eller administrator av arbeidsområdet for en firmapostkasse. Copilot kan ikke godkjenne den selv. Se [menneskelig godkjenning av e-post som KI sender](/blog/approve-ai-agent-email-sends).

## Vanlige spørsmål

**Kan Copilot lese Gmail?**
Den personlige Copilot-appen kan det, gjennom Gmail-koblingen under profilen din og deretter Connectors. Copilot i nye Outlook for Windows kan det, med et Microsoft 365-abonnement på en Microsoft-konto med samme adresse. GitHub Copilot kan det gjennom en MCP-server som MCPEmails.

**Hvordan kobler jeg Gmail til Copilot?**
I Copilot-appen klikker du profilen din, deretter Connectors, deretter Connect ved siden av Gmail, deretter Continue to Gmail, og logger inn hos Google.

**Kan Copilot sende e-post fra Gmail?**
Microsofts side for Copilot-appen beskriver å finne og hente e-poster, og den nevner ikke sending. Gjennom MCPEmails kan GitHub Copilot og Copilot Studio-agenter skrive utkast og sende fra en tilkoblet Gmail hvis du har gitt tilgang til å sende.

**Kan jeg legge til en egendefinert kobling eller MCP-server i Copilot-appen?**
Nei. Den personlige Copilot-appen har en fast liste med koblinger. MCP-servere kan legges til i GitHub Copilot og i Copilot Studio.

**Kan Copilot lese e-post fra Yahoo eller iCloud?**
Copilot i nye Outlook for Windows kan det, etter samme abonnementsregel som for Gmail. Copilot-appen kan det ikke. GitHub Copilot kan det gjennom MCPEmails.

**Lagrer MCPEmails e-postene mine?**
Nei. Innholdet i meldingene hentes direkte fra leverandøren din ved hver forespørsel og slippes når svaret er sendt. Se [sikkerhet](/security) for hva som lagres.

## Neste steg

For Gmail i Copilot-appen bruker du Microsofts egen kobling. For Gmail sammen med andre postkasser i GitHub Copilot eller en Copilot Studio-agent kan du [starte gratis](/signup), koble til en postkasse og legge til \`https://mcpemails.com/api/mcp\` som MCP-server.`,
};

export default translation;
