const translation = {
  title: "Slik kobler du flere Microsoft 365-kontoer til Claude",
  description: "Bruk to jobbkontoer i Claude. Logg inn på hver Microsoft 365-konto, sjekk godkjenning fra IT og test hvilken innboks Claude søker i.",
  coverAlt: "Microsoft 365-kontoer koblet til via MCPEmails",
  content: `Har du én e-postkonto for salg og en annen for fornyelser? Logg inn på hver Microsoft 365-konto i MCPEmails. Legg så til MCPEmails én gang i Claude og oppgi adressen du vil søke i.

## Sjekk hva du har i Outlook

Åpne Outlook og se hvordan du bytter mellom adresser. Forskjellen betyr noe før du velger abonnement.

- **To kontoer med hver sin innlogging.** Følg stegene nedenfor. Sjekk at [abonnementet](/pricing) har plass til begge, og at jobben tillater Claude.
- **To aliaser for samme konto.** Koble til innboksen én gang. Be Claude se på Til-linjen i en testmelding. Hvis en videresendingsregel skriver om den linjen, kan filtrering på den opprinnelige adressen gå glipp av e-post.
- **En delt postkasse du åpner via din egen konto.** Den har ingen egen innlogging. I **Koble til innboks** velger du Outlook, krysser av for **Delt eller delegert postboks**, skriver inn adressen og logger inn med din egen jobbkonto. Lesing krever Full Access til postkassen, og sending krever Send As eller Send on Behalf. Har IT godkjent MCPEmails før, godkjenner de én gang til for delte postkasser.
- **Ulike kunder.** Bruk [ett arbeidsområde per kunde](/blog/ai-email-for-agencies-and-client-work) og en egen samtale for hvert oppdrag.

## Koble til begge jobbkontoene

1. Åpne innboksene i MCPEmails, velg å koble til en ny og bruk Outlook for [Microsoft 365](/connect/office365).
2. Logg inn med den første jobbkontoen hos Microsoft. Sjekk adressen i kontrollpanelet.
3. Start en ny tilkobling og velg den andre kontoen hos Microsoft. Kontroller at to ulike adresser vises.
4. Krever Microsoft 365 administratorgodkjenning, sender du [veiledningen](/docs/microsoft-365-admin-consent) til IT-ansvarlig. Hver organisasjon må gi sitt eget samtykke. Fortsett når du har fått klarsignal.
5. Følg [veiledningen for Claude](/docs/claude). Sjekk at riktig arbeidsområde er valgt og gi bare lesetilgang til testen. Spør den som administrerer Claude om nødvendig.

## Test én adresse om gangen

Send deg selv to meldinger i Outlook. Bruk «Salg 421» til salg@example.com og «Fornyelse 872» til fornyelse@example.com. Bytt ut adressene med dine egne.

> Vis adressene MCPEmails har tilgang til. Søk deretter bare i salg@example.com etter «Salg 421». Vis postkasse, emne og dato. La meldingen være uendret.

Gjenta med den andre adressen og det andre emnet. Mangler en adresse, sjekk arbeidsområdet og tilgangene. Mangler meldingen, sjekk mapper og regler i Outlook.

## Få oversikt om morgenen

> Sjekk salg@example.com og fornyelse@example.com hver for seg fra mandag. Vis kundespørsmål med frist denne uken. Ta med postkasse, avsender, emne og fristen slik den står i teksten. Merk uklare datoer. Ikke endre noe.

Be om et svarforslag i samtalen. Sjekk tråden og avsenderadressen i Outlook før du bruker teksten. Aktiver [godkjenning før sending](/blog/approve-ai-agent-email-sends) på hver konto hvis du gir sendetilgang.

Les også om [flere kontoer i Claude og ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) og [delte innbokser for team](/for/teams).`,
};

export default translation;
