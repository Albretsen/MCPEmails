const translation = {
  title: "Godkjenn e-post fra KI før den sendes",
  description: "Krev godkjenning før ChatGPT eller Claude sender e-post. Test et avslag og se hvem som kan godkjenne meldinger i private og delte innbokser.",
  coverAlt: "Godkjenn e-post fra KI før den sendes",
  content: `Du kan kreve at en person godkjenner e-post som ChatGPT eller Claude vil sende via MCPEmails. Sett innboksens senderegel til **Se gjennom før sending**. Når assistenten ber om å sende, venter meldingen under **Godkjenninger** til en innlogget person godkjenner eller avviser den.

## De tre sendereglene

Hver innboks har én senderegel. Åpne **Innbokser**, klikk på innboksen og åpne fanen **Senderegel** i sidepanelet. Bare eiere og administratorer av arbeidsområdet kan endre den.

- **Se gjennom før sending.** Sendinger, svar, videresendinger, utkast som sendes og planlagte sendinger fra en assistent eller en API-nøkkel venter til en innlogget person godkjenner dem. Kryss av for **Vis godkjenningskort i chatten** for også å få hver tilbakeholdte sending som et kort i chatter som støtter det.
- **Bekreft i chatten.** Assistenten viser deg meldingen og ber om et ja i chatten, og sender så akkurat den meldingen. Dette er en bekreftelse i chatten. Det er ikke en innlogget godkjenning. Den hindrer en velmenende assistent i å sende for tidlig, og ikke noe mer.
- **Send automatisk.** Ingen rutinemessig bekreftelse. Arbeidsområdets regler og sikkerhetssperrer gjelder fortsatt.

Klikk **Lagre gjennomgangsvalg** for å lagre valget.

## Hva endrer seg når sending krever godkjenning?

Med **Se gjennom før sending** blir en utgående forespørsel et forslag i stedet for en umiddelbar sending. MCPEmails lagrer forespørselen kryptert og viser den på siden **Godkjenninger**. Den som godkjenner, ser hele meldingen, signaturen og hvert vedlegg med filnavn, og godkjenner eller avviser den. En assistent eller en API-nøkkel kan aldri godkjenne. Kortet i chatten kan avvise en forespørsel, og godkjenning åpner mcpemails.com, der du må være innlogget.

E-posten sendes rett etter godkjenningen. En planlagt melding sendes på sitt tidspunkt, eller med en gang hvis tidspunktet har passert. En forespørsel som endres etter at du åpnet den, må gjennomgås på nytt.

Godkjenning er med vilje en innstilling på innboksen, ikke enda en regel i ledeteksten som agenten må huske. Det er nyttig å si «ikke send ennå» til en agent, men det er fortsatt bare en instruks. Et krav om godkjenning er en kontroll i produktet som gjelder også når arbeidsflyten er travel eller ledeteksten ikke er perfekt.

## Slik tester du godkjenning av jobbpost

1. Åpne **Innbokser** i MCPEmails og klikk på en testkonto du har kontroll over. På fanen **Senderegel** velger du **Se gjennom før sending** og klikker **Lagre gjennomgangsvalg**.
2. Bruk en assistent som har sendetilgang. Be den sende en e-post til deg selv med emnet «Test av godkjenning». Et lagret utkast alene oppretter ingen forespørsel.
3. Åpne **Godkjenninger** og klikk **Se over og godkjenn** for å sjekke avsender, mottakere og innhold. Avvis testen og kontroller statusen før du gjentar oppsettet på de andre kontoene.
4. For en [delt innboks](/for/teams) bør den som skal godkjenne, også åpne testforespørselen. På en firmapostkasse må den som godkjenner, være eier eller administrator av arbeidsområdet. En som ikke har tilgang til postkassen, kan avgjøre, men ser ikke meldingsteksten.

Et [regnskapskontor](/for/accountants) kan prøve dette før det sender fakturapåminnelser. Sjekk mottaker og fakturanummer mot egne opplysninger hver gang.

## Her godkjenner du

Hver vei ender med at en innlogget person tar avgjørelsen.

- **Siden Godkjenninger** i dashbordet. Klikk **Se over og godkjenn** og så **Godkjenn og send**, eller klikk **Avvis**.
- **Godkjennings-e-posten.** Omtrent ett minutt etter at en sending er holdt tilbake, får de som kan avgjøre den, en e-post med knapper for å godkjenne og avvise. Hver knapp åpner en side der du bekrefter mens du er innlogget. Lenkene slutter å virke når sendingen er avgjort eller utløper. Videresendinger fra en automatisering kommer i én e-post per automatisering, med en lenke til **Godkjenninger** i stedet for knapper.
- **Slack**, for firmapostkasser som er delt med alle i arbeidsområdet. En eier eller administrator åpner **Godkjenninger**, deretter **Innstillinger**, **Slack-kanal** og **Koble til**, og limer inn en URL for innkommende Slack-webhook. Kanalen får én melding per tilbakeholdt sending, med knapper som åpner MCPEmails. Sendinger fra private postkasser og fra postkasser som er delt med utvalgte personer, legges aldri ut i Slack.
- **MCPEmails-appen** for iPhone og Android. Se gjennom, rediger, godkjenn eller avvis en tilbakeholdt sending, én om gangen eller flere samtidig, med valgfrie pushvarsler. Appen er gratis, og lenkene står nederst på hver side på mcpemails.com.

## Hvem avgjør om e-posten sendes?

I en privat postkasse er det bare eieren av postkassen som ser og avgjør forespørselen. Ingen andre ser forespørselen, heller ikke eieren av arbeidsområdet og administratorene. I en firmapostkasse avgjør en eier eller administrator av arbeidsområdet. Medlemmer kan se forespørselen, men ikke avgjøre den.

Det gjør også gjennomgangen lettere å forholde seg til. En melding har én av noen få tydelige tilstander: venter, godkjent og i kø for levering, avvist, avbrutt eller utløpt. Målet er ikke å gjøre hver e-post til et komitémøte, men å sette et bevisst kontrollpunkt foran de sendingene der skjønn betyr noe.

## Så lenge venter en tilbakeholdt sending

En tilbakeholdt sending venter i 1 dag hvis du ikke endrer det. En eier eller administrator av arbeidsområdet kan åpne **Godkjenninger**, deretter **Innstillinger**, og sette **Ventende sendinger utløper etter** til 1, 3, 7 eller 14 dager. Den nye tiden gjelder for sendinger som holdes tilbake etter endringen. Når tiden er ute, utløper forespørselen, og ingenting sendes. Be assistenten forberede e-posten på nytt hvis du fortsatt vil sende den.

## Sendinger som venter uansett senderegel

Tre ting kan holde tilbake en sending selv i en innboks som er satt til **Send automatisk**.

- **Videresendinger fra automatiseringer.** En videresending fra en [automatisering](/blog/automated-email-triage-rules) venter på godkjenning i minst 7 dager. Hvis den utløper eller mislykkes, bruker du **Videresend på nytt** under **Nylig avgjort**. Unntaket er en regel uten godkjenning: en eier eller administrator av arbeidsområdet klikker **Legg til regel** på siden **Automatiseringer** og fører opp inntil 20 eksakte adresser. En videresending går da ut uten godkjenning når en regel dekker alle adressene den går til. Ingen assistent eller API-nøkkel kan legge til en regel. E-post som ikke besto DKIM- eller DMARC-kontrollen, e-post som kom før regelen ble slått på, og alt over regelens daglige grense venter fortsatt. Med **Bare verifiserte avsendere** på, som er standard, gjelder det også e-post der avsenderen ikke kan verifiseres. I en privat postkasse teller bare en regel eieren selv har laget.
- **Mottakere utenfor, med Business.** Under **Innstillinger**, **Arbeidsområde**, **Avansert** kan en eier eller administrator fylle ut **Tillatte mottakerdomener**. E-post til alle utenfor de domenene venter da på godkjenning. På en firmapostkasse godkjenner en eier eller administrator av arbeidsområdet, på en privat postkasse eieren.
- **Sikkerhetssperrer.** Når én identisk melding går til mange mottakere innen en time, venter ytterligere kopier på godkjenning. En planlagt melding som er en dag eller mer forsinket, går også til **Godkjenninger**.

## En nyttig måte å dele arbeidet på

Den ryddigste arbeidsflyten er enkel:

1. La agenten lese, søke i og oppsummere innboksen.
2. Be den forberede et svar eller en oppfølging når det passer.
3. Gå bare gjennom meldingene som er klare til å sendes ut av firmaet.
4. Godkjenn de riktige. Avvis dem som må endres, og be om en ny versjon.

En supportleder kan for eksempel be: «Skriv utkast til svar til de fem kundene som har ventet lengst, i den vanlige, konsise tonen vår.» Når lederen ber agenten sende svarene fra en postkasse satt til **Se gjennom før sending**, går forespørslene i køen. Lederen åpner **Godkjenninger**, sjekker det lille settet med ferdige meldinger og slipper dem gjennom. Ingen må kopiere tekst mellom verktøy eller gi fra seg sendetilgang uten tilsyn.

## Når du bør slå det på

Velg **Se gjennom før sending** for en postkasse når noe av dette gjelder:

- Agenten skriver til kunder, potensielle kunder, leverandører eller jobbsøkere.
- Flere deler ansvaret for adressen.
- Innboksen dekker en regulert eller sensitiv funksjon.
- Du er fortsatt i ferd med å lære hvordan en agent oppfører seg med den ekte e-posten din.

For personlige påminnelser med lav risiko kan du bestemme at **Send automatisk** passer. MCPEmails lar deg velge det per innboks i stedet for å tvinge samme sikkerhetsnivå på alle kontoer.

## Godkjenning er ikke det samme som færre muligheter

De beste sikkerhetsmekanismene gjør ikke agenten ubrukelig. Agenten kan fortsatt finne hastemeldinger, bruke en [fast arbeidsflyt for sortering av innboksen](/blog/ai-agent-email-workflows-and-prompts), forberede svar i riktig tråd og planlegge en sending til senere. Godkjenningen skiller bare forberedelse fra forpliktelse.

Det skillet er særlig nyttig hvis du er ny til å gi KI tilgang til e-post. Start med en API-nøkkel som bare kan lese, og tillat deretter utkast eller sending med godkjenning slått på. Når du stoler på arbeidsflyten, kan du beholde godkjenningen for innbokser der mye står på spill, og velge et lettere oppsett andre steder. Hele sikkerhetsmodellen står i [er det trygt å gi en AI-agent tilgang til e-post?](/blog/is-it-safe-to-give-ai-agent-email-access). Hvordan Claudes egne koblinger for Gmail og Microsoft 365 håndterer sending, sammenlignes i [kan Claude sende e-post?](/blog/can-claude-read-my-email#can-claude-send-emails)

## Hold agenten fokusert, ikke overlesset

Godkjenning er en del av den bredere utformingen av MCPEmails: en kompakt e-postflate med tydelige handlinger, ikke en haug med overlappende verktøy og sikkerhetsritualer. Agenten får et lite sett med e-posthandlinger, og produktet håndhever godkjenningsreglene der det teller. Du får tryggere automatisering uten at hver arbeidsflyt blir tyngre å bruke.

Klar til å prøve? Koble til en innboks, sett senderegelen til **Se gjennom før sending**, og la agenten forberede neste runde med svar til gjennomgang.`,
};

export default translation;
