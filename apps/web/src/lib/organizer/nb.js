const nb = {
  "calendar": {
    "title": "MCP-server for kalender i Claude og ChatGPT",
    "description": "Sjekk flere kalendere i Claude eller ChatGPT. Finn et ledig tidspunkt og lag et svarutkast uten å dele titlene på private avtaler.",
    "h1": "Finn en ledig tid før du svarer",
    "intro": "En kunde spør om dere kan møtes på torsdag. Be assistenten sjekke kalenderne du velger og skrive et svar med to tidspunkter som passer.",
    "prompt": "Sjekk Jobb og Familie torsdag ettermiddag. Finn to ledige halvtimer i London-tid og skriv et svarutkast til Sam.",
    "answer": "Utkastet er lagret. «Hei Sam! Jeg kan torsdag kl. 14 eller 16 London-tid. Passer et av tidspunktene?»",
    "steps": [
      "Åpne Kalendere og velg tilkoblingen assistenten bruker. Velg en tilgjengelig leverandør og logg inn.",
      "Velg hvilke kalendere som skal være med. Del bare tilgjengelighet hvis du vil skjule titler og beskrivelser. La de andre kalenderne være private.",
      "Oppdater verktøyene i assistenten. Oppgi varighet, dato og tidssone. Gi også tilgang til utkast i riktig innboks hvis du vil lagre et svar."
    ],
    "caveat": "Tidspunktet er ledig til noen bestiller det. Det sendes ingen invitasjon når du sjekker kalenderen.",
    "faq": [
      [
        "Kan jeg sjekke privatkalenderen og jobbkalenderen samtidig?",
        "Ja. Koble begge til samme nøkkel og velg hvilke kalendere assistenten skal sjekke. Da kan den finne ledige tider som passer i begge."
      ],
      [
        "Hva ser assistenten når jeg bare deler tilgjengelighet?",
        "Den ser hvilken kalender den sjekker og når du er opptatt. Gi egen tilgang til avtaledetaljer hvis du vil spørre hva møtet handler om."
      ],
      [
        "Følger kalenderen med når jeg kobler til e-post?",
        "Nei. Med e-posttilgang kan assistenten lese et foreslått tidspunkt i en melding. Du velger kalendertilgang separat for å sjekke om det passer."
      ],
      ["Kan jeg endre avtaler i Google Kalender?", "Ja, for avtaler uten gjester. Tillat endringsforespørsler for kalenderen, godkjenn hvert forslag via lenken og be assistenten utføre endringen."],
    ]
  },
  "contacts": {
    "title": "MCP-server for kontakter i Claude og ChatGPT",
    "description": "Søk i lagrede kontakter og nyere e-post i chatten. Finn riktig adresse, skill mellom personer med like navn og lag et utkast fra riktig innboks.",
    "h1": "Send e-post til noen for første gang",
    "intro": "Priya ga deg adressen sin i forrige uke. Du lagret den på telefonen. Nå kan du be assistenten finne den i adresseboken mens du skriver en introduksjon.",
    "prompt": "Finn Priya i de lagrede kontaktene mine. Jeg trenger e-postadressen til arkitekten for å presentere et prosjekt.",
    "answer": "Jeg fant to treff. Skal jeg bruke priya@studio.example eller priya@hill.example?",
    "steps": [
      "Åpne Adressebøker og velg tilkoblingen du bruker i chatten. Velg leverandøren som lagrer kontaktene, selv om du bruker en annen til e-post.",
      "Koble til adresseboken med lesetilgang. Oppdater verktøyene i assistenten og søk på navn eller e-postadresse.",
      "Sjekk adressen før du ber om et utkast. Ved flere treff velger du riktig person og oppgir hvilken innboks du vil sende fra."
    ],
    "caveat": "E-postsøk finner personer i nyere meldinger. Adresseboken kan også finne noen du aldri har sendt e-post til. Et søk endrer ingen kontaktopplysninger.",
    "faq": [
      [
        "Hva skjer når flere har samme navn?",
        "Be om å få se treffene. MCPEmails velger bare en lagret adresse automatisk når søket er fullført og det finnes nøyaktig ett eksakt treff."
      ],
      [
        "Hvorfor finner jeg ikke en kontakt fra telefonen?",
        "Sjekk hvilken konto kontakten er lagret på. Telefonen kan vise flere kontoer samtidig. Kontakter som bare finnes på enheten, er utilgjengelige via en adressebok i skyen."
      ],
      [
        "Kan jeg søke uten å gi skrivetilgang?",
        "Google-kontakter er skrivebeskyttet. Du kan søke etter lagrede navn og e-postadresser. Åpne Google-kontakter for å redigere en kontakt."
      ]
    ]
  },
  "labels": [
    "Kalender",
    "Kontakter",
    "Eksempel på samtale",
    "Du",
    "Assistent",
    "Oppsett",
    "Velg leverandør",
    "Vanlige spørsmål",
    "Veiledning fra leverandøren",
    "Åpne kalendere",
    "Åpne adressebøker",
    "Du velger hva du deler og kan koble fra når som helst.",
    "Relaterte veiledninger"
  ],
  "providers": {
    "icloud/calendar": {
      "title": "Koble iCloud-kalenderen til KI med MCP",
      "description": "Sjekk ledig tid i iCloud fra chatten. Opprett et appspesifikt passord hos Apple og del når du er opptatt uten å vise titlene på avtalene.",
      "h1": "Bruk iCloud-kalenderen med KI-assistenten",
      "intro": "På iPhone kan kalenderne tilhøre flere kontoer. Sjekk hvilke som ligger under iCloud i Kalender-appen. Hvis Apple iCloud er tilgjengelig i arbeidsområdet, kan du dele bare tilgjengeligheten i familiekalenderen.",
      "prompt": "Har jeg 45 minutter ledig i Familie mellom kl. 15 og 17 i morgen? Bruk London-tid.",
      "answer": "Ja. Du er opptatt til kl. 15.30. En samtale fra 15.30 til 16.15 London-tid passer.",
      "steps": [
        "Logg inn på account.apple.com. Opprett et appspesifikt passord for MCPEmails under Pålogging og sikkerhet.",
        "Åpne Kalendere i MCPEmails, velg MCP-nøkkelen og Apple iCloud. Oppgi e-postadressen til Apple-kontoen og det appspesifikke passordet.",
        "Del bare tilgjengelighet for Familie, lagre tillatelsene og oppdater verktøyene i KI-klienten."
      ],
      "caveat": "Assistenten ser også kontoen og kalendernavnet. Velg et nøytralt navn hvis navnet røper noe privat.",
      "faq": [
        [
          "Hvor er jobbkalenderen min?",
          "Sjekk hvilken konto den ligger under i Apple Kalender. Ligger den i Outlook, kobler du til den kontoen separat med samme nøkkel."
        ],
        [
          "Hvorfor sluttet tilkoblingen å virke etter at jeg byttet passord?",
          "Apple tilbakekaller appspesifikke passord når du endrer eller tilbakestiller hovedpassordet. Opprett et nytt og koble til igjen."
        ]
      ]
    },
    "icloud/contacts": {
      "title": "Søk i iCloud-kontakter med KI via CardDAV",
      "description": "Finn e-postadresser i iCloud fra chatten. Koble til Apples CardDAV-tjeneste, test en kjent kontakt og sjekk hvor manglende kontaktkort ligger.",
      "h1": "Finn e-postadresser i iCloud-kontakter",
      "intro": "iPhone kan vise kontakter fra flere kontoer samlet. Åpne Lister i Kontakter og se etter personen under Alle iCloud. Apple iCloud i Adressebøker søker i kort som er lagret hos Apple.",
      "prompt": "Søk etter Riley i iCloud-adresseboken. Vis alle treffene før jeg velger mottaker.",
      "answer": "Jeg fant Riley Hart med riley@example.org og Riley Shah med shah@example.org. Hvem mener du?",
      "steps": [
        "Hvis CardDAV er tilgjengelig, åpner du Adressebøker, velger MCP-nøkkel og gir tilkoblingen et unikt navn.",
        "Opprett et eget appspesifikt passord på account.apple.com. Apple krever tofaktorautentisering.",
        "Velg CardDAV og Apple iCloud. Oppgi e-postadressen til Apple-kontoen og app-passordet, koble til og oppdater verktøyene."
      ],
      "caveat": "CardDAV søker i alle adressebøker kontoen har tilgang til, uansett hvilken liste du så på iPhone.",
      "faq": [
        [
          "Må jeg skrive inn en tjeneradresse for iCloud?",
          "Velg Apple iCloud og fyll inn påloggingsopplysningene i kontrollpanelet. Søket etter adressebøker starter på contacts.icloud.com."
        ],
        [
          "Hvorfor får jeg ikke treff på et lagret kort?",
          "Sjekk at kortet ligger i iCloud og har en e-postadresse. Et telefonnummer alene gir ingen mottakeradresse."
        ]
      ]
    },
    "outlook/calendar": {
      "title": "Koble Outlook-kalenderen til KI med MCP",
      "description": "Sjekk avtaler i Outlook fra chatten via Microsoft Graph. Velg hvilke kalendere MCP-nøkkelen får tilgang til og når assistenten kan se møtedetaljer.",
      "h1": "Sjekk Outlook-kalenderen fra chatten",
      "intro": "Hvis arbeidsområdet tilbyr Microsoft Outlook, logger du inn med Microsoft-kontoen kalenderen tilhører. MCPEmails henter avtaler via Microsoft Graph. Del detaljer for å forberede møter eller bare tidene du er opptatt.",
      "prompt": "Vis torsdagens møter i Outlook før kl. 12 New York-tid. Si fra hvis noen overlapper.",
      "answer": "Designmøtet er fra kl. 9 til 10 og planleggingen fra 9.45 til 10.30. De overlapper med 15 minutter.",
      "steps": [
        "Åpne Kalendere og velg MCP-nøkkelen assistenten bruker og Microsoft Outlook.",
        "Velg lesetilgang, logg inn med riktig Microsoft-konto og se gjennom kalendertillatelsene.",
        "Gi lesetilgang til avtalene i ønsket kalender. Lagre og oppdater verktøyene i klienten."
      ],
      "caveat": "Kalenderne forblir private etter innlogging til du gir tilgang til hver enkelt.",
      "faq": [
        [
          "Hvorfor ser assistenten en kollisjon uten å se møtenavnene?",
          "Når du bare deler tilgjengelighet, ser assistenten tidsrommene du er opptatt. Gi lesetilgang for å vise hvilke møter som overlapper."
        ],
        [
          "Gir Outlook-e-post også tilgang til kalenderen?",
          "Kalendertilgang gis separat. Åpne Kalendere og godkjenn tilgang via Microsoft Graph selv om du allerede leser Outlook-e-post i chatten."
        ]
      ]
    },
    "outlook/contacts": {
      "title": "Søk i Outlook-kontakter med KI via MCP",
      "description": "Finn lagrede Outlook-kontakter i chatten. Se når du bør ta med undermapper, hvordan katalogsøk fungerer og hva administratoren må godkjenne.",
      "h1": "Søk i Outlook-kontakter og mapper med KI",
      "intro": "Har du leverandører i en egen Outlook-mappe, kan de mangle i søk i standardmappen. Hvis Microsoft Outlook er tilgjengelig i Adressebøker, kan du ta med undermapper og velge katalogsøk separat.",
      "prompt": "Søk etter Marin i Outlook-kontaktene, også i tilkoblede undermapper. Vis adressene.",
      "answer": "Jeg fant Marin Cole med cole@example.org og Marin Bell med bell@example.org.",
      "steps": [
        "Velg MCP-nøkkel i Adressebøker, velg Microsoft Outlook og gi tilkoblingen et unikt navn.",
        "Ta med undermapper hvis du har kontakter utenfor standardmappen. La katalogsøk være av for en privat adressebok.",
        "Logg inn hos Microsoft, gjennomgå tillatelsene og oppdater verktøyene. Prøv et navn fra en undermappe."
      ],
      "caveat": "Mappesøk har begrensninger. Sjekk store mappestrukturer i Outlook før du oppretter en ny kontakt ved manglende treff.",
      "faq": [
        [
          "Hvordan finner jeg en kollega jeg aldri har lagret?",
          "Slå på katalogsøk med jobb- eller skolekontoen hvis det er tillatt. Microsoft mottar søket."
        ],
        [
          "Hvem kan godkjenne organisasjonskontakter?",
          "En administrator i Microsoft-miljøet må godkjenne tilgang til kontakter organisasjonen forvalter. Dette valget er uavhengig av søk i brukerprofiler og private mapper."
        ]
      ]
    },
    "caldav": {
      "title": "Koble en CalDAV-tjener til KI med MCP",
      "description": "Sjekk ledig tid i chatten med CalDAV. Finn riktig tjeneradresse, koble til med et app-passord og velg hvilke kalendere assistenten får lese.",
      "h1": "Koble en CalDAV-kalender til KI-assistenten",
      "intro": "Med CalDAV kan klienter finne kalendere på en tjener. Hvis arbeidsområdet tilbyr Annen CalDAV-tjener, kan du oppgi adressen til leverandørens tjeneste selv om den mangler i listen.",
      "prompt": "Finn to ledige timer i Studio på fredag mellom kl. 9 og 16 Berlin-tid.",
      "answer": "Studio er ledig fra kl. 11 til 13 Berlin-tid på fredag.",
      "steps": [
        "Hent den offentlige HTTPS-adressen til CalDAV og et app-passord fra leverandøren. Kontroller vertsnavnet før du oppgir passordet.",
        "Velg nøkkel og Annen CalDAV-tjener i Kalendere. Oppgi adressen, brukernavn og app-passord. Legg til kalenderens e-postadresse hvis brukernavnet er noe annet.",
        "Koble til og del tilgjengelighet for én kalender. Lagre, oppdater verktøyene og sjekk en dag med en kjent avtale."
      ],
      "caveat": "Tjeneren må være offentlig tilgjengelig via HTTPS på standardporten. Tilgang bare via hjemmenett eller VPN fungerer ikke.",
      "faq": [
        [
          "Hva skjer hvis jeg bare skriver https:// og vertsnavnet?",
          "MCPEmails prøver /.well-known/caldav. Oppgi hele HTTPS-adressen hvis leverandøren bruker en annen sti."
        ],
        [
          "Kan jeg bruke en ICS-abonnementskobling?",
          "En ICS-kobling gir avtaledata. Oppsettet trenger en CalDAV-adresse for å finne kalenderne kontoen har tilgang til."
        ]
      ]
    },
    "carddav": {
      "title": "Søk i CardDAV-kontakter med KI via MCP",
      "description": "Koble en CardDAV-adressebok til KI-assistenten. Sjekk tjeneradressen, prøv en lagret adresse og se hvilke adressebøker som inngår i søket.",
      "h1": "Søk i en CardDAV-adressebok fra chatten",
      "intro": "Med CardDAV kan assistenten finne e-postadresser hos leverandøren din. Hvis arbeidsområdet tilbyr CardDAV, velger du en leverandør eller oppgir tjeneradressen selv. Test med en kjent kontakt.",
      "prompt": "Søk bare etter lee@example.org i CardDAV-tilkoblingen Klubb. Hvilket navn står der?",
      "answer": "I Klubb står lee@example.org oppført på Sam Lee.",
      "steps": [
        "Velg MCP-nøkkel i Adressebøker, oppgi et unikt navn og velg CardDAV.",
        "Velg Annen CardDAV for egen tjener. Oppgi en offentlig HTTPS-adresse du stoler på, brukernavn og et eget app-passord.",
        "Koble til, oppdater verktøyene og søk på en fullstendig e-postadresse. Sammenlign treffet med kortet på tjeneren."
      ],
      "caveat": "Oppsettet sjekker om tjeneren kan vise adressebøker. For å finne kontakter må tjeneren også støtte kontaktsøk.",
      "faq": [
        [
          "Hvilken tjeneradresse skal jeg bruke?",
          "Med en rotadresse som https://dav.example.org brukes /.well-known/carddav. Oppgi hele stien hvis administratoren angir en annen adresse."
        ],
        [
          "Kan jeg dele bare én adressebok?",
          "Søket omfatter alle adressebøker kontoen har tilgang til. Bruk en konto som bare har tilgang til den aktuelle adresseboken hvis du vil begrense søket."
        ]
      ]
    },
    "yahoo/contacts": {
      "title": "Finn Yahoo-kontakter med KI via CardDAV",
      "description": "Sjekk om Yahoo-kontoen støtter CardDAV, opprett et app-passord og test en lagret adresse. Se når du kan bruke en importert vCard-fil til oppslag.",
      "h1": "Finn Yahoo-kontakter i chatten",
      "intro": "Yahoo i MCPEmails bruker CardDAV. Hvis valget er tilgjengelig, sjekker du at Yahoo-kontoen kan opprette app-passord og tillater CardDAV. Begge deler må sjekkes uavhengig av e-posten.",
      "prompt": "Søk etter Kim i Yahoo-adresseboken. Vis navn og adresser uten å skrive et utkast.",
      "answer": "Jeg fant Kim Rey med kim@example.org og Pat Kim med pat@example.org.",
      "steps": [
        "Åpne sikkerhetsinnstillingene for Yahoo-kontoen og lag et app-passord for tilkoblingen.",
        "Velg MCP-nøkkel og et unikt navn i Adressebøker. Velg CardDAV og Yahoo, og fyll inn hele Yahoo-adressen og app-passordet.",
        "Koble til, oppdater verktøyene og prøv en adresse du ser i Yahoo-kontaktene."
      ],
      "caveat": "Hvis Yahoo blokkerer CardDAV og import er aktivert, kan du importere en skrivebeskyttet kopi fra en kompatibel vCard-fil. CSV-filer må konverteres først.",
      "faq": [
        [
          "Hvorfor ser jeg Yahoo Mail, men ingen kontakter?",
          "E-post og kontakter har hver sin tilkobling. Sjekk at Yahoo-adresseboken er koblet til nøkkelen assistenten bruker."
        ],
        [
          "Oppdateres importerte adresser når jeg redigerer i Yahoo?",
          "Importen beholder navnene og adressene fra filen. Erstatt kopien med en ny import for å få med senere endringer."
        ]
      ]
    },
    "google/calendar": {
      "title": "Koble Google Kalender til Claude og ChatGPT via MCP",
      "description": "Finn ledig tid i Google Kalender og foreslå endringer i avtaler uten gjester. Du godkjenner hver endring før assistenten utfører den.",
      "h1": "Planlegg dagen med Google Kalender",
      "intro": "Finn en ledig halvtime og sett av tid til konsentrert arbeid. Du kan dele bare når du er opptatt, eller la assistenten foreslå endringer i avtaler uten gjester.",
      "prompt": "Finn en ledig halvtime i hovedkalenderen min hos Google i morgen mellom kl. 13 og 16 Paris-tid.",
      "answer": "Første ledige tid i hovedkalenderen er kl. 13.30 til 14 Paris-tid.",
      "steps": [
        "Åpne Kalendere, velg Google Kalender og én MCP-nøkkel eller Alle mine nøkler. «Se detaljer og be om endringer» er standard for nye tilkoblinger. Du kan også velge lesetilgang.",
        "Velg om du vil dele hovedkalenderen før du logger inn hos Google. De andre kalenderne er private i utgangspunktet. Velg tilgang for hver kalender og oppdater verktøyene i assistenten.",
        "Be om en endring. Åpne lenken, sjekk kalender, tidssone og detaljer og godkjenn én gang. Gå tilbake til chatten og be assistenten utføre endringen innen 10 minutter etter forslaget."
      ],
      "caveat": "Godkjenning alene endrer ingenting. Du kan opprette, redigere, flytte og avlyse avtaler uten gjester. Du kan ikke sende eller svare på invitasjoner.",
      "faq": [
        [
          "Kobler jeg også til Gmail?",
          "Nei. Google gir tilgang til hendelser på kontonivå. Hver MCP-nøkkel får bare tilgangen du velger for hver kalender."
        ],
        [
          "Hvorfor kan assistenten bare lese avtaler?",
          "Eksisterende tilkoblinger beholder tilgangen sin. Aktiver endringer med godkjenning i kontoinnstillingene, gi samtykke hos Google om nødvendig og tillat endringsforespørsler for kalenderen på nøkkelen."
        ]
      ]
    },
    "google/contacts": {
      "title": "Søk i Google-kontakter med Claude og ChatGPT via MCP",
      "description": "Finn navn og e-postadresser i lagrede Google-kontakter. Koble til adresseboken med lesetilgang uavhengig av Gmail.",
      "h1": "Finn riktig adresse i Google-kontakter",
      "intro": "Slå opp en person du har lagret på telefonen, selv om du aldri har sendt vedkommende e-post. Assistenten har bare lesetilgang til lagrede navn og e-postadresser.",
      "prompt": "Søk etter Alex i Google-kontakter. Vis treffene og la meg velge adresse.",
      "answer": "Jeg fant Alex Day med day@example.org og Alex Park med park@example.org. Hvilken adresse skal jeg bruke?",
      "steps": [
        "Åpne Kontakter og gå til Adressebøker. Velg Legg til adressebok og deretter Google Contacts.",
        "Velg én MCP-nøkkel eller Alle mine nøkler. Kontonavnet er valgfritt. Velg Koble til og logg inn på Google-kontoen der kontaktene er lagret.",
        "Oppdater verktøyene i assistenten. Be den søke i lagrede Google-kontakter etter navn eller e-postadresse og vise treffene."
      ],
      "caveat": "Assistenten kan ikke opprette, endre eller slette Google-kontakter. Gmail og Google Kalender kobles til hver for seg.",
      "faq": [
        [
          "Hvorfor finner jeg ikke en kjent adresse?",
          "Søket omfatter bare lagrede kontakter. Andre kontakter og Google Workspace-katalogen er utelatt. Lagre personen i Google-kontakter først."
        ],
        [
          "Får nye nøkler automatisk tilgang?",
          "Nei. Alle mine nøkler omfatter personlige nøkler som kan brukes nå. Del adresseboken separat med nøkler du oppretter senere."
        ]
      ]
    },
    "fastmail/calendar": {
      "title": "Koble Fastmail-kalenderen til KI via CalDAV",
      "description": "Sjekk Fastmail-kalendere i chatten med CalDAV. Velg riktig app-passord, sjekk abonnementet og del tilgjengelighet bare fra utvalgte kalendere.",
      "h1": "Sjekk Fastmail-kalenderen fra chatten",
      "intro": "Hvis arbeidsområdet tilbyr Fastmail-kalendere, velger du Fastmail for å koble til via CalDAV. Du kan gi ulike tillatelser til jobbkalenderen og privatkalenderen og finne et tidspunkt som passer i begge.",
      "prompt": "Sjekk Jobb og Hjemme i Fastmail. Kan jeg ta en samtale mandag fra kl. 14 til 15 Sydney-tid?",
      "answer": "Jobb er ledig, men Hjemme er opptatt til 14.15. Begge er ledige fra 14.15 til 15.",
      "steps": [
        "Lag et app-passord med kalendertilgang i Fastmail. Gi det et navn du kjenner igjen senere.",
        "Velg MCP-nøkkel og Fastmail i Kalendere. Oppgi hele brukernavnet i Fastmail og det nye app-passordet.",
        "Del tilgjengelighet for begge kalenderne og lagre. Oppdater verktøyene i KI-klienten før du sjekker om avtaler kolliderer."
      ],
      "caveat": "Fastmail Basic mangler CalDAV og app-passord. Sjekk abonnementet hvis du ikke får opprettet et passord.",
      "faq": [
        [
          "Kan jeg bruke et app-passord som bare gir e-posttilgang?",
          "For å finne kalendere må du opprette et app-passord med kalendertilgang i Fastmail."
        ],
        [
          "Hvorfor manglet en avtale i Hjemme?",
          "Sjekk at begge kalenderne deler minst tilgjengelighet med samme nøkkel. Oppgi begge kalendernavnene i spørsmålet."
        ]
      ]
    },
    "fastmail/contacts": {
      "title": "Finn Fastmail-kontakter med KI via CardDAV",
      "description": "Søk på navn eller e-postadresse i Fastmail-kontakter fra chatten. Lag et app-passord for CardDAV, sjekk abonnementet og test et oppslag i riktig konto.",
      "h1": "Søk i Fastmail-kontakter med KI-assistenten",
      "intro": "Samme navn kan ha ulike adresser i flere adressebøker. Hvis arbeidsområdet tilbyr CardDAV, gir du Fastmail-tilkoblingen et navn slik at assistenten vet hvor den skal lete.",
      "prompt": "Søk etter Robin bare i Fastmail-kontoen Frilans. Hvilken adresse er lagret der?",
      "answer": "I Frilans står Robin May med adressen robin@example.org.",
      "steps": [
        "Opprett et app-passord i Fastmail med tilgang til kontakter. Oppgi passordet bare i kontrollpanelet. Hold det utenfor chatten.",
        "Åpne Adressebøker, velg nøkkel og gi tilkoblingen et unikt navn. Velg CardDAV og Fastmail.",
        "Oppgi hele brukernavnet i Fastmail og app-passordet. Koble til, oppdater verktøyene og be om et oppslag med navnet på tilkoblingen."
      ],
      "caveat": "Fastmail Basic mangler CardDAV. Hvis innloggingen feiler med et annet abonnement, sjekk at app-passordet gir tilgang til kontakter.",
      "faq": [
        [
          "Hvilken Fastmail-adresse skal jeg oppgi?",
          "Bruk hele brukernavnet du logger inn med, inkludert domenet. Et alias kan motta e-post selv om det ikke kan brukes til innlogging."
        ],
        [
          "Velger navnet én bestemt adressebok i Fastmail?",
          "Navnet identifiserer kontotilkoblingen. Søk kan omfatte alle adressebøker kontoen har tilgang til."
        ]
      ]
    },
    "nextcloud/calendar": {
      "title": "Koble Nextcloud-kalenderen til KI via CalDAV",
      "description": "Sjekk en Nextcloud-kalender fra chatten. Finn riktig installasjonsadresse, opprett et enhetspassord og velg hvilke kalendere som skal dele ledig tid.",
      "h1": "Koble Nextcloud-kalenderen til KI-assistenten",
      "intro": "Hvis arbeidsområdet tilbyr Nextcloud, kan MCPEmails finne CalDAV-stien fra installasjonsadressen. Ta med undermappen hvis installasjonen ligger under for eksempel /cloud.",
      "prompt": "Finn en ledig time i Nextcloud-kalenderen Verksted på tirsdag mellom kl. 8 og 12 norsk tid.",
      "answer": "Verksted har en ledig time fra kl. 10 til 11 norsk tid på tirsdag.",
      "steps": [
        "Opprett et enhetspassord i sikkerhetsinnstillingene i Nextcloud. Kopier det mens det er synlig.",
        "Åpne Kalendere og velg nøkkel og Nextcloud. Oppgi installasjonsadresse, brukernavn og enhetspassord. Legg til kalenderens e-postadresse hvis du har et kort brukernavn.",
        "Koble til, del tilgjengelighet for Verksted og lagre. Oppdater verktøyene i KI-klienten."
      ],
      "caveat": "En privat nettverksadresse fungerer ikke selv om kalenderen åpnes i nettleseren din. MCPEmails trenger en offentlig HTTPS-adresse med et klarert sertifikat.",
      "faq": [
        [
          "Hvilken adresse bruker jeg for en installasjon i en undermappe?",
          "For https://cloud.example.org/cloud/ bruker MCPEmails /cloud/remote.php/dav/. Utelat stien til selve kalenderappen."
        ],
        [
          "Må jeg slå av tofaktorautentisering?",
          "La den stå på. Nextcloud støtter enhetspassord for klienter som kobler til med tofaktorautentisering aktivert."
        ]
      ]
    },
    "nextcloud/contacts": {
      "title": "Søk i Nextcloud-kontakter med KI via CardDAV",
      "description": "Finn e-postadresser i Nextcloud-kontakter fra chatten. Angi riktig CardDAV-adresse, sjekk delte adressebøker og test søket med et kjent kontaktkort.",
      "h1": "Finn Nextcloud-kontakter fra chatten",
      "intro": "En Nextcloud-konto kan ha både personlige og delte adressebøker. Når CardDAV er tilgjengelig, sjekk hvilke bøker kontoen ser før du kobler til. Bruk en egen konto for teamkatalogen hvis du vil holde private kort adskilt.",
      "prompt": "Søk etter Kai i teamets Nextcloud-kontakter. Vis navn og adresser som passer.",
      "answer": "Jeg fant Kai Lin med lin@example.org og Kai Fox med fox@example.org.",
      "steps": [
        "Sjekk adressebøkene i Nextcloud og opprett et enhetspassord under Sikkerhet.",
        "Velg MCP-nøkkel i Adressebøker, legg inn et unikt navn og velg CardDAV og deretter Nextcloud.",
        "Oppgi den offentlige HTTPS-adressen til installasjonen, brukernavnet i Nextcloud og enhetspassordet. Koble til, oppdater verktøyene og prøv et kjent kort."
      ],
      "caveat": "MCPEmails legger til remote.php/dav/ etter installasjonsadressen. Nettadressen til Kontakter i nettleseren har en annen sti.",
      "faq": [
        [
          "Hvorfor mangler en delt adressebok?",
          "Logg inn i Nextcloud med samme brukernavn og sjekk delingen og e-postfeltet på kortet. Søket omfatter bare bøker denne brukeren har tilgang til."
        ],
        [
          "Hvordan trekker jeg tilbake bare denne tilgangen?",
          "Bruk et eget enhetspassord. Tilbakekall det i sikkerhetsinnstillingene i Nextcloud og koble fra den aktuelle kontoen i MCPEmails."
        ]
      ]
    }
  }
};
export default nb;
