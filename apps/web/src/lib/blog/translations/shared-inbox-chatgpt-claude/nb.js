const translation = {
  title: 'Slik bruker dere en delt innboks i ChatGPT eller Claude',
  description:
    'Koble til en felles postkasse via IMAP. La kolleger lage utkast i ChatGPT eller Claude, velg hvem som kan sende, og sjekk tilgangen før dere starter.',
  coverAlt: 'En KI-assistent sorterer innkommende e-post for gjennomgang',
  content: `To personer svarer fra support@. Morgenvakten sorterer refusjonskrav og skriver utkast. Vaktsjefen sjekker bestillingene og sender svarene på ettermiddagen. Med MCPEmails Business bruker begge ChatGPT eller Claude med hver sin innlogging. Bare vaktsjefen trenger senderettigheter.

Håndterer én person flere adresser? Se [flere kontoer i Claude og ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt). Her trenger to personer ulike rettigheter til samme postkasse.

## Har support@ en egen innboks?

Spør e-postansvarlig hvor meldinger til support@ havner.

- **Egen postkasse med innlogging.** Sjekk [innstillingene for IMAP og SMTP](/connect/imap) hos leverandøren. Koble til postkassen én gang i MCPEmails. Hold passordet utenfor chatten.
- **Alias eller videresending.** Havner meldingene hos daglig leder, kan deling gi tilgang til all annen e-post der også. Be leverandøren opprette en egen postkasse først.
- **Delt postkasse med delegert tilgang i Microsoft 365.** I **Koble til innboks** velger du **Outlook**, krysser av for **Delt eller delegert postboks**, skriver inn adressen til postkassen og logger inn med din egen Microsoft 365-jobbkonto. Du trenger Full Access for å lese den, og Send As eller Send on Behalf for å sende. Sjekk [kravene for Microsoft 365](/connect/office365) med administratoren.

## Gi to ulike tilgangsnivåer

1. [Test én postkasse gratis](/signup). Koble til en testkonto og følg veiledningen for [ChatGPT](/blog/connect-chatgpt-to-email) eller [Claude](/blog/connect-claude-to-email). Sjekk at assistenten finner en ufarlig testmelding.
2. [Se prisene for Business](/pricing) før du inviterer noen. Jobber du med flere kunder, opprett [ett arbeidsområde per kunde](/blog/ai-email-for-agencies-and-client-work) før du kobler til e-posten deres.
3. Åpne support@ i Innbokser. Under **Hvem kan bruke den** velger du **Hele bedriften**. Alle i arbeidsområdet kan da i utgangspunktet sende fra den. Start i et tomt arbeidsområde hvis eksisterende medlemmer aldri skal ha denne tilgangen.
4. Under Medlemmer åpner du **Firmapostkasser**, velger support@ og setter **Delt med** til **Bare utvalgte personer**. Lagre begrensningen før du inviterer kolleger. Gi morgenvakten **Kan lese** for søk og utkast og vaktsjefen **Kan sende**. Lagre og la hver person koble til sin egen konto.
5. Sett **Senderegel** for support@ til **Se gjennom før sending** ([godkjenning før sending](/blog/approve-ai-agent-email-sends)) hvis eieren eller en administrator skal kontrollere svarene.

I [kundeservice](/for/customer-support) bør det være klart hvem som følger opp en refusjon ved vaktskifte. En [nettbutikk](/for/ecommerce) kan søke på ordrenummeret for å sjekke om noen allerede har lovet kunden pengene tilbake.

## Prøv et vaktskifte

Legg en testmelding med emnet «Refusjon 482» i support@ og en annen melding i en privat postkasse. Start en ny samtale med morgenvaktens konto.

> Vis hvilke postkasser jeg har tilgang til. Finn Refusjon 482 i support@. Lag et svarutkast der du spør om bestillingsdato. Vis avsenderen og la utkastet være usendt.

Sjekk at den andres private postkasse mangler i listen. Be vaktsjefen åpne utkastet i postkassen og sjekke avsenderen. Avtal hvem som svarer. Har en kollega allerede svart de siste 24 timene, får assistenten beskjed før den sender, og svaret kan fortsatt sendes. En eier eller administrator kan gi alle firmapostkasser samme veiledning og signatur under **Innstillinger**, **Felles postbokser**: **Instruksjoner for all KI** og **Firmasignatur**.

Skal dere også bruke sales@ og billing@? [Sammenlign oppsett for én person og et team](/for/business) og test hver postkasse.`,
};

export default translation;
