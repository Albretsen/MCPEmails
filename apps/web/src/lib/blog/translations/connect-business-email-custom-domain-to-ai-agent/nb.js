const translation = {
  title: 'Koble bedrifts-e-post på eget domene til en AI-agent',
  description:
    'Oppsettsguide for deg@dittfirma.no: finn ut hvem som drifter e-posten din, koble til Google Workspace, Zoho, IONOS eller cPanel, og fiks avsendernavnet.',
  coverAlt:
    'Koble en bedrifts-e-post på eget domene til en AI-agent med MCPEmails',
  content: `> **På Microsoft 365?** Hvis bedriftspostkassen din viser seg å være en Microsoft-tenant, hjelper denne guiden deg med å bekrefte det. Koble den til med **Outlook** og Logg inn med Microsoft i stedet for IMAP; IT-ansvarlig må kanskje først godkjenne appen én gang for hele organisasjonen. [Guiden for Outlook og Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) viser stegene.

Nesten alle guider for å koble e-post til en AI-agent tar for gitt at adressen din slutter på gmail.com. Bedrifts-e-post er noe annet: domenet sier ingenting om hvem som drifter postkassen, noen andre kan styre om e-postklienter i det hele tatt får logge inn, og det agenten sender går til kundene dine i ditt navn. Dette er guiden for deg@dittfirma.no.

**Gå til leverandøren din:** [Google Workspace](#google-workspace) · [Zoho Mail](#zoho-mail) · [Fastmail og Migadu](#fastmail-og-migadu) · [Titan Email](#titan-email) · [Rackspace Email](#rackspace-email) · [IONOS](#ionos) · [cPanel og delte webhoteller](#cpanel-og-delte-webhoteller)

## Hvorfor en bedriftspostkasse er vanskeligere enn en privat

- **Noen andre kan styre apptilgangen.** En Google Workspace-administrator kan slå av apppassord for hele domenet. Zoho leverer postkasser med IMAP avslått, Titan med tredjepartstilgang avslått. Alle tre avviser innloggingen på nøyaktig samme måte som et feil passord.
- **Adressen din navngir ikke e-postserveren din.** Vår egen hello@mcpemails.com driftes av Migadu, og ingenting i domenet sier det. Å gjette \`mail.dittfirma.no\` treffer som regel ingenting.
- **SMTP er ikke alltid et speilbilde av IMAP.** Rackspace serverer begge fra én umerket vert, og OVH Hosted Exchange lytter ikke på 465 i det hele tatt, men krever 587 med STARTTLS.
- **Avsendernavnet ser kundene dine.** Et svar som går ut uten navn blir en supporthenvendelse.

## Steg 1: Finn ut hvem som faktisk drifter e-posten din

MCPEmails prøver å svare på dette for deg. Skriv adressen din i IMAP-skjemaet, vent et halvt sekund, så sjekkes fire kilder i rekkefølge: en tabell over leverandørene som har forårsaket reelle tilkoblingsfeil, domenets RFC 6186-tjenesteoppføringer, MX-oppføringen din matchet mot den samme tabellen, og Mozillas autokonfigurasjonsdatabase. Ingenting fylles ut med mindre begge halvdelene løser seg. Finner de ingenting for ditt eget domene, slår oppsettet opp e-postserverne selv og viser dem, så du kan sjekke eller endre dem.

Vil du sjekke selv først:

\`\`\`
dig +short MX dittfirma.no
dig +short SRV _imaps._tcp.dittfirma.no
\`\`\`

Tjenesteoppføringer oppgir vert og port direkte, men de fleste domener publiserer ingen, så det er som regel MX-svaret du sitter igjen med:

- Slutter på \`.l.google.com\`, eller \`smtp.google.com\`: Google Workspace.
- \`mx.zoho.com\` eller en regional variant: Zoho Mail.
- \`aspmx1.migadu.com\`: Migadu. \`mx1.titan.email\`: Titan, uansett hvilket merke du kjøpte det under.
- Et MX-navn hos Microsoft: en Microsoft 365-tenant. Koble den til med **Outlook**, ikke IMAP.
- Navnet på webhotellets egen server: en cPanel- eller Plesk-postkasse.

## Steg 2: Følg veien for din leverandør

Åpne **Innbokser → Koble til innboks** i dashbordet og velg ruten som passer.

### Google Workspace

Workspace kobles til med et **Google-apppassord** over IMAP (\`imap.gmail.com\` på 993, \`smtp.gmail.com\` på 465). Apppassord finnes bare når totrinnsbekreftelse er på, og en administrator kan slå dem av for hele domenet. Da er Google-siden rett og slett utilgjengelig for deg. I så fall, snakk med administratoren din. [Innstillingssiden for Google Workspace](/connect/google-workspace) viser de samme verdiene.

### Zoho Mail

Den raskeste veien er **Logg inn med Zoho**. Vil du heller koble til med passord, må du **slå på IMAP-tilgang** først, under Innstillinger → E-postkontoer → adressen → IMAP-tilgang. Den er av som standard og settes per postkasse, så å slå den på for deg selv gjør ingenting for en kollega. Lag også et **applikasjonsspesifikt passord** hvis tofaktorautentisering er på. Zoho-abonnementet må inkludere IMAP, og Zoho Mail Free gjør ikke det.

Verten din avhenger av to ting Zoho aldri viser samtidig: hvilket av de seks regionale datasentrene kontoen ligger i (\`.com\`, \`.eu\`, \`.in\`, \`.com.au\`, \`.jp\`, \`zohocloud.ca\`), og om det er en betalt organisasjonskonto på eget domene, som bruker \`imappro\` og \`smtppro\` for den regionen. MCPEmails spør om begge og bygger vertsnavnet.

### Fastmail og Migadu

Fastmail kobles til med **Logg inn med Fastmail**, eller med et **apppassord** med Mail-tilgang (IMAP/SMTP), fra Settings → Privacy & Security: \`imap.fastmail.com\` på 993 og \`smtp.fastmail.com\` på 465.

Migadu bruker **postkassepassordet**, ikke passordet til Migadu-kontoen din, som styrer domener og fakturering og ikke autentiserer e-post i det hele tatt. Et alias har ikke noe passord, så hvis adressen du vil bruke er et alias, legg til en **identitet** på postkassen og gi den sitt eget. Vertene er \`imap.migadu.com\` og \`smtp.migadu.com\`. [Guiden for iCloud og IMAP](/blog/connect-icloud-fastmail-imap-to-claude) har stegene for apppassord.

### Titan Email

Titan avviser alle e-postklienter til du slår på én bryter: **Settings → Enable Titan on Other Apps**. Før det feiler innloggingen som et feil passord. Titan selges også under andres merkenavn, så hvor du kjøpte det avgjør vertsnavnene dine: GoDaddy selger det som Professional Email på \`imap.secureserver.net\` og \`smtpout.secureserver.net\`, Hostinger som Titan på \`imap.titan.email\`. Titans egen feilsøking ber deg slå av tofaktor, men det trenger du ikke, for Titan støtter applikasjonspassord.

### Rackspace Email

Begge vertene er \`secure.emailsrvr.com\`, både inn og ut, uansett hvilket domene du har. Navnet bærer ingen Rackspace-merking, så folk "retter" det til noe som ser mer troverdig ut, og da virker ingenting. Bruk postkassepassordet fra Cloud Office-kontrollpanelet. Med flerfaktorautentisering på slutter det passordet å virke over IMAP og SMTP mens det fortsatt virker i nettpostkassen, og da trenger du et apppassord. Rackspace selger også Hosted Exchange, som ikke kan kobles til her, og videreselger Microsoft 365, som kobles til med **Outlook** i stedet for IMAP.

### IONOS

IONOS gir **hver adresse sitt eget e-postpassord**, satt i kontrollpanelet under Email. IONOS-innloggingen din, som veldig ofte også er en e-postadresse, autentiserer kontrollpanelet og ingenting annet, og akkurat den forvekslingen står bak de fleste IONOS-feilene i loggene våre. IONOS svarer både på 993 med TLS og 143 med STARTTLS, så å veksle mellom dem er bortkastet tid: ett arbeidsområde gjorde tolv forsøk på rad med veksling, og passordet var problemet hele veien.

### cPanel og delte webhoteller

Det finnes ingen cPanel-e-posttjeneste, bare webhotellets egen server, så panelet er eneste autoritet på navnet. Åpne **Email Accounts**, klikk **Connect Devices** og kopier verdiene fra **Mail Client Manual Settings**, fra den sikre SSL/TLS-kolonnen. Brukernavnet er hele e-postadressen, aldri cPanel-innloggingen din, og legitimasjonen er postkassepassordet. Ikke noe app-passord, ingen OAuth. Plesk fungerer på samme måte. [Veiledningen for e-post på eget domene](/connect/custom-domain) har servernavn, porter og panelstier for cPanel, Hostinger, SiteGround, Namecheap Private Email, GoDaddy Professional Email og Plesk, og løsningen når sertifikatet er utstedt for webhotellets server i stedet for domenet ditt.

## Når ingenting oppdages og du må fylle inn selv

Gi MCPEmails fire ting per protokoll: vert, port, sikkerhetsmodus og hele adressen din som brukernavn. Konvensjonene er faste, og skjemaet holder port og sikkerhet i takt så de ikke kommer i utakt:

- IMAP **993** er implisitt TLS; IMAP **143** er STARTTLS.
- SMTP **465** er implisitt TLS; SMTP **587** er STARTTLS, og **25** er STARTTLS hos små verter som ikke tilbyr annet.

Å blande disse var den klart største årsaken til mislykkede generiske tilkoblinger: STARTTLS på 993 blir stående og vente på en hilsen en ren TLS-lytter aldri sender, og implisitt TLS på 143 feiler i håndtrykket. Du trenger ikke lenger treffe på første forsøk. En tilkobling som aldri fikk en brukbar økt, prøves på nytt over de andre standardtransportene, opptil tre forsøk per protokoll, med det du ba om først. Et passord serveren avviste, prøves aldri på nytt: å sende det igjen ville bare tredoble antallet feilede innlogginger leverandøren din bruker til å låse kontoen. Se også [siden for generisk IMAP-tilkobling](/connect/imap).

Sending forhandler om én ting til som du aldri ser. Exchange-liknende verter annonserer **LOGIN** uten PLAIN, så MCPEmails leser hva serveren tilbyr, prøver PLAIN først når begge finnes, og faller tilbake på LOGIN. En avvist mekanisme rapporteres aldri som feil passord.

## Håndter sales@, support@ og info@ med KI

Send en testmelding med ulikt emne til hver adresse. Havner alle tre i samme innboks, sjekk om Til-feltet fortsatt viser riktig adresse. Koble til innboksen én gang. Har postkassene hver sin innlogging, kobler du dem til hver for seg før du setter opp [ChatGPT](/blog/connect-chatgpt-to-email) eller [Claude](/blog/connect-claude-to-email).

> Grupper gårsdagens post etter sales@, support@ og info@. Skill nye forespørsler fra uløste problemer og generelle spørsmål. Vis postkasse, opprinnelig mottaker og emne. Merk usikre treff. Ikke send eller flytt noe.

Sjekk testmeldingene og se etter duplikater før du svarer. Videresending gir ingen rett til å sende fra den opprinnelige adressen. Les om [flere firmakontoer](/for/business) og [delte postkasser](/blog/shared-inbox-chatgpt-claude).

## Sett avsendernavnet før agenten svarer

Alt agenten din sender bygger From-headeren fra ett felt: visningsnavnet på postkassen, foran adressen din. La det stå tomt, og e-posten går ut med bare adressen.

Sett det per postkasse: på siden **Innbokser** klikker du på postkassen og fyller ut **Avsendernavn** på fanen **Sending** i sidepanelet, der en forhåndsvisning viser headeren slik mottakerne ser den. En agent kan også sette det, med \`signature_set\` og argumentet \`sender_name\`. Navn har en grense på 100 tegn, og kontrolltegn og vinkelparenteser fjernes slik at et navn ikke kan smugle inn en andre adresse i headeren. Sett en signatur mens du er der: [e-postsignaturer for Claude](/blog/email-signatures-for-claude).

## Feilsøking av bedrifts-e-post

- **Innloggingen avvises og passordet er helt sikkert riktig.** Sjekk bryteren først: IMAP-tilgang hos Zoho, tredjepartstilgang hos Titan, apppassord hos Workspace, flerfaktor hos Rackspace.
- **Du bruker rett og slett feil passord.** Migadu, IONOS, Rackspace og cPanel skiller alle kontrollpanel-innloggingen fra postkassepassordet, og begge er som regel e-postadresser.
- **Den får tidsavbrudd i stedet for å feile.** Da er det verten eller porten, ikke legitimasjonen. Les vertsnavnet på nytt i leverandørens eget panel.
- **E-posten leses, men sendes ikke.** Den utgående halvdelen har sin egen vert, port og sikkerhetsmodus, og noen verter lytter ikke på 465. Bekreft at du ga \`send:email\`.
- **Det er en Microsoft 365-postkasse.** Kjøpt direkte eller videresolgt av GoDaddy, IONOS eller Rackspace er den fortsatt en Microsoft-tenant. Koble den til med **Outlook** og Logg inn med Microsoft, ikke IMAP. Hvis Microsoft sier at administratorgodkjenning kreves, sender du lenken dashbordet viser til IT-ansvarlig. [Tilkoblingssiden for Microsoft 365](/connect/office365) har detaljene.

[Leverandørmatrisen](/docs/providers) og [leverandørsidene](/connect) har detaljene for hver enkelt.

## FAQ

**Hvordan finner jeg ut hvem som drifter bedriftens e-post?**
Slå opp MX-oppføringen til domenet, eller skriv adressen i tilkoblingsskjemaet og la autodeteksjonen sjekke MX og tjenesteoppføringene for deg.

**Kan jeg koble til en Google Workspace-adresse?**
Ja, med et Google-apppassord over IMAP. Totrinnsbekreftelse må være på for å lage et, og administratoren din kan slå av apppassord for hele domenet, så spør dem hvis valget mangler.

**Hva om webhotellet mitt ikke publiserer IMAP-innstillinger?**
Fyll dem inn selv: vert, port, sikkerhetsmodus og hele adressen din som brukernavn. Svarer ikke den første transporten, prøves standardalternativene automatisk.

**Lagrer MCPEmails bedriftens e-post?**
Nei. E-posten agenten din leser, hentes live fra leverandøren din ved hver forespørsel og forkastes. Det som beholdes, er den krypterte legitimasjonen til leverandøren, pluss det en funksjon du bruker, trenger, for eksempel en planlagt melding eller en sending som venter på godkjenning.

**Er én postkasse nok på gratisplanen?**
Free kobler til én postkasse. Personal legger til noen få for én person, og Pro flere igjen for den som driver en virksomhet. Gjeldende antall postkasser og priser står på [prissiden](/pricing).

Håndterer du e-post for flere kunder? [Opprett ett arbeidsområde per kunde](/blog/ai-email-for-agencies-and-client-work).

## Neste steg

[Opprett en gratis konto](/signup), koble til bedriftspostkassen, sett avsendernavnet og legg \`https://mcpemails.com/api/mcp\` inn i klienten din. Be den så kalle \`inbox_list\` og oppsummere gårsdagens uleste e-post før du gir den noe som kan sende. Har du mer enn én firmapostkasse? [Koble flere Gmail-kontoer til Claude og ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) viser hvordan de deler én kobling.`,
};

export default translation;
