const translation = {
  title: "Godkjenn e-post fra KI før den sendes",
  description: "Krev godkjenning før ChatGPT eller Claude sender e-post. Test et avslag og se hvem som kan godkjenne meldinger i private og delte innbokser.",
  coverAlt: "Godkjenn e-post fra KI før den sendes",
  content: `Du kan kreve at en person godkjenner e-post som ChatGPT eller Claude vil sende via MCPEmails. Aktiver gjennomgang i kontrollpanelet for hver innboks der du vil holde tilbake meldinger. Når assistenten ber om å sende, venter meldingen på en avgjørelse under Godkjenninger.

## Slik tester du godkjenning av jobbpost

1. Åpne innboksene i MCPEmails og velg en testkonto du har kontroll over. Under gjennomgang før sending velger du kontrollpanelet og lagrer. Bekreftelse i chatten alene krever ingen innlogget godkjenner.
2. Bruk en assistent som har sendetilgang. Be den sende en e-post til deg selv med emnet «Test av godkjenning». Et lagret utkast alene oppretter ingen forespørsel.
3. Åpne Godkjenninger. Sjekk avsender, mottakere og innhold. Avvis testen og kontroller statusen før du gjentar oppsettet på de andre kontoene.
4. For en [delt innboks](/for/teams) bør den som skal godkjenne, sjekke at hele meldingen vises.

Et [regnskapskontor](/for/accountants) kan prøve dette før det sender fakturapåminnelser. Sjekk mottaker og fakturanummer mot egne opplysninger hver gang.

## Hvem avgjør om e-posten sendes?

I en privat postkasse er det bare eieren av postkassen som ser og avgjør forespørselen. I en firmapostkasse kan eieren av arbeidsområdet og administratorene avgjøre den. Hvis bare utvalgte personer får lese posten, kan administratoren se kun metadata. Sørg for at den som skal kontrollere ordlyden, har lesetilgang.

## Fra utkast til svar

> Finn de fem kundene som har ventet lengst på svar. Foreslå et kort svar til hver av dem i riktig tråd.

Når du ber assistenten sende fra en innboks med godkjenning aktivert, går svarene til gjennomgang. Godkjenn de riktige. Avvis resten og be om nye forslag.

Begynn gjerne med lesetilgang og [sortering av innboksen](/blog/ai-agent-email-workflows-and-prompts). Gi sendetilgang først når du har avklart hvem som skal kontrollere svar til kunder og leverandører. Les mer om [trygg tilgang til e-post](/blog/is-it-safe-to-give-ai-agent-email-access).`,
};

export default translation;
