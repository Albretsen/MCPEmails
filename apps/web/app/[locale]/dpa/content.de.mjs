// German reading translation of the MCPEmails Data Processing Agreement.
//
// THIS IS A TRANSLATION FOR READING ONLY. The English text (DPA_DOCUMENT in
// content.mjs) is the binding agreement and prevails wherever the two differ.
// The PDF is generated from the English text only.
//
// UPDATE THIS FILE TOGETHER WITH content.mjs. It must keep the same shape as
// DPA_DOCUMENT: the same section ids, the same block types in the same order,
// the same number of list items and table rows, the same {entity} {orgNumber}
// {address} tokens, and the same email addresses, versions, dates and periods.
// A change to the English text that is not carried over here leaves German
// readers with a wrong description of the contract.
//
// Terms follow the official German text of the GDPR (DSGVO): Verantwortlicher,
// Auftragsverarbeiter, Unterauftragsverarbeiter, Verletzung des Schutzes
// personenbezogener Daten, technische und organisatorische Maßnahmen,
// Standardvertragsklauseln.

import { DPA_VERSION } from './content.mjs';

export const DPA_EFFECTIVE_DE = 'Berichtigung vom 27. Dezember 2026. Bestehende Rechte bleiben unberührt';

export const DPA_DOCUMENT_DE = {
  title: 'Auftragsverarbeitungsvertrag von MCPEmails',
  versionLine: `Version ${DPA_VERSION}. ${DPA_EFFECTIVE_DE}.`,
  sections: [
    {
      id: 'parties',
      h: '1. Parteien, Geltungsbereich und Annahme',
      blocks: [
        {
          p: 'Dieser Auftragsverarbeitungsvertrag („AVV“) legt die Bedingungen fest, zu denen MCPEmails personenbezogene Daten für einen Kunden verarbeitet. Er erfüllt Artikel 28 der Datenschutz-Grundverordnung der EU („DSGVO“), wie sie in Norwegen über das EWR-Abkommen gilt, und Anhang A erstreckt ihn auf Kunden, die anderen Gesetzen unterliegen, darunter dem südafrikanischen Protection of Personal Information Act („POPIA“).',
        },
        {
          table: {
            head: ['Rolle', 'Partei'],
            rows: [
              [
                'Auftragsverarbeiter',
                '{entity}, eine norwegische Gesellschaft mit beschränkter Haftung (aksjeselskap), Org.-Nr. {orgNumber}, {address}, handelnd unter der Bezeichnung „MCPEmails“ („MCPEmails“)',
              ],
              ['Verantwortlicher', 'Der Kunde, der das Konto oder den Workspace bei MCPEmails hält („Kunde“)'],
            ],
          },
        },
        {
          ol: [
            {
              label: 'Teil der Bedingungen.',
              text: 'Dieser AVV ist Bestandteil der Nutzungsbedingungen von MCPEmails (die „Bedingungen“). Er gilt automatisch für jeden Kunden, der die Bedingungen annimmt; eine Unterschrift ist nicht erforderlich. Widersprechen sich die Bedingungen und dieser AVV in Bezug auf personenbezogene Daten, hat dieser AVV Vorrang.',
            },
            {
              label: 'Gegengezeichnetes Exemplar.',
              text: 'Ein Kunde, der ein unterzeichnetes Exemplar benötigt, kann es unter privacy@mcpemails.com anfordern. MCPEmails sendet denselben Text, unterzeichnet von {entity}. Ein unterzeichnetes Exemplar ändert die Bedingungen nicht.',
            },
            {
              label: 'Geltungsbereich.',
              text: 'Dieser AVV erfasst personenbezogene Daten in E-Mail-Inhalten und Postfach-Metadaten, die MCPEmails im Auftrag des Kunden über den Dienst unter mcpemails.com, seinen MCP-Server, seine API und seinen Web-Client verarbeitet.',
            },
            {
              label: 'Außerhalb des Geltungsbereichs.',
              text: 'Für Konto-, Abrechnungs- und Supportdaten sowie Daten zur Nutzung der Website ist MCPEmails eigenständiger Verantwortlicher nach seiner Datenschutzerklärung. Dieser AVV erfasst keine Kopien des Servercodes von MCPEmails, die ein Kunde oder jemand anderes auf eigener Infrastruktur betreibt.',
            },
            {
              label: 'Laufzeit.',
              text: 'Dieser AVV gilt, solange MCPEmails personenbezogene Daten für den Kunden verarbeitet. Abschnitt 8 gilt darüber hinaus fort.',
            },
          ],
        },
      ],
    },
    {
      id: 'details',
      h: '2. Einzelheiten der Verarbeitung',
      blocks: [
        {
          p: 'MCPEmails liest die verbundenen Postfächer des Kunden und führt darin Aktionen aus, wenn der KI-Client, der API-Schlüssel oder die Automatisierung des Kunden ein Tool aufruft. Von den E-Mail-Inhalten, die es liest, behält es keine Kopie.',
        },
        {
          table: {
            head: ['Punkt', 'Beschreibung'],
            rows: [
              [
                'Gegenstand',
                'Verbindung der Postfächer des Kunden mit KI-Clients, die der Kunde auswählt (zum Beispiel Claude oder ChatGPT), über das Model Context Protocol sowie Ausführung der Automatisierungen, Erinnerungen und geplanten Sendevorgänge, die der Kunde einrichtet',
              ],
              ['Dauer', 'Für die Laufzeit des Kontos des Kunden, danach Löschung nach Abschnitt 8'],
              [
                'Art',
                'Abrufen, Durchsuchen, Senden, Entwerfen, Organisieren und Löschen von E-Mails über IMAP, SMTP, die Gmail API oder Microsoft Graph, jeweils auf Anfrage des Clients, des Schlüssels oder der Automatisierung des Kunden',
              ],
              ['Zweck', 'Erbringung des Dienstes, den der Kunde angefordert hat. Kein Profiling, keine Werbung, kein Verkauf von Daten und kein KI-Training'],
              ['Betroffene Personen', 'Die Nutzer des Kunden und die Personen, mit denen sie korrespondieren'],
              [
                'Personenbezogene Daten',
                'E-Mail-Header, Adressen, Namen, Betreffzeilen, Nachrichtentexte und Anhänge; Kontaktdaten, die in E-Mails stehen; Zugangsdaten zu Postfächern (App-Passwörter oder OAuth-Token); Verbindungsdaten (IP-Adresse und Client-Name des aufrufenden KI-Clients)',
              ],
              [
                'Besondere Kategorien',
                'E-Mails können jede Kategorie personenbezogener Daten enthalten, auch besondere Kategorien wie Gesundheitsdaten. MCPEmails speichert keine E-Mail-Inhalte, die es liest, also wird nichts davon gespeichert. Die einzigen Inhalte, die MCPEmails speichert, sind die, die es auf Wunsch des Kunden vorhält; sie sind in Abschnitt 8 aufgeführt',
              ],
            ],
          },
        },
      ],
    },
    {
      id: 'processor-duties',
      h: '3. Pflichten des Auftragsverarbeiters (Art. 28 Abs. 3 DSGVO)',
      blocks: [
        {
          ol: [
            {
              label: 'Weisungen (Buchst. a).',
              text: 'MCPEmails verarbeitet personenbezogene Daten nur auf dokumentierte Weisung des Kunden, auch in Bezug auf Übermittlungen in Länder außerhalb des EWR. Die Weisungen sind die Bedingungen, dieser AVV, die Einstellungen des Kunden und die Tool-Aufrufe der KI-Clients, API-Schlüssel und Automatisierungen des Kunden. Verlangt das Recht eine andere Verarbeitung, teilt MCPEmails dies dem Kunden vorher mit, sofern das Recht es nicht verbietet.',
            },
            {
              label: 'Rechtswidrige Weisungen (Buchst. h, letzter Unterabsatz).',
              text: 'Ist MCPEmails der Auffassung, dass eine Weisung gegen Datenschutzrecht verstößt, teilt es dies dem Kunden mit und darf die Weisung ablehnen.',
            },
            {
              label: 'Vertraulichkeit (Buchst. b).',
              text: 'MCPEmails wird von einer Person betrieben, Asgeir Albretsen, die zur Vertraulichkeit verpflichtet ist. Niemand sonst hat Zugriff auf die Produktivsysteme. Wer später Zugriff erhält, wird zuvor zur Vertraulichkeit verpflichtet.',
            },
            {
              label: 'Sicherheit (Buchst. c).',
              text: 'MCPEmails wendet die Maßnahmen aus Abschnitt 4 an und hält sie während der Laufzeit dieses AVV mindestens auf diesem Niveau.',
            },
            {
              label: 'Unterauftragsverarbeiter (Buchst. d).',
              text: 'MCPEmails setzt nur die Unterauftragsverarbeiter aus Abschnitt 5 ein, zu den dort genannten Bedingungen.',
            },
            {
              label: 'Anträge betroffener Personen (Buchst. e).',
              text: 'Die E-Mails bleiben im Postfach des Kunden, die meisten Anträge werden daher dort beantwortet. MCPEmails leitet jeden Antrag zu den Daten des Kunden, den es erhält, weiter, ohne ihn selbst zu beantworten, und unterstützt den Kunden unverzüglich bei der Beantwortung der übrigen.',
            },
            {
              label: 'Unterstützung (Buchst. f).',
              text: 'MCPEmails unterstützt den Kunden in angemessenem Umfang bei seinen Pflichten nach den Artikeln 32 bis 36 DSGVO (Sicherheit, Meldung von Verletzungen, Datenschutz-Folgenabschätzungen und vorherige Konsultation), anhand der Informationen, die ihm zur Verfügung stehen.',
            },
            {
              label: 'Löschung am Ende (Buchst. g).',
              text: 'Endet der Dienst, löscht MCPEmails personenbezogene Daten wie in Abschnitt 8 festgelegt. Es gibt keine gespeicherten E-Mail-Inhalte, die zurückzugeben wären; die E-Mails bleiben beim E-Mail-Anbieter des Kunden.',
            },
            {
              label: 'Informationen und Überprüfungen (Buchst. h).',
              text: 'MCPEmails stellt die Informationen zur Verfügung, die nötig sind, um die Einhaltung dieses AVV nachzuweisen, und ermöglicht Überprüfungen nach Abschnitt 9.',
            },
          ],
        },
      ],
    },
    {
      id: 'security',
      h: '4. Sicherheitsmaßnahmen (Art. 32 DSGVO)',
      blocks: [
        { p: 'Die wichtigste Schutzmaßnahme ist, dass E-Mail-Inhalte live abgerufen und nicht gespeichert werden.' },
        {
          table: {
            head: ['Bereich', 'Maßnahme'],
            rows: [
              [
                'E-Mail-Inhalte',
                'Werden nicht in die Datenbank, den Cache oder die Protokolle geschrieben. Gespeichert werden nur Nachrichten, die der Kunde für später plant oder zur Freigabe zurückhält, und zwar verschlüsselt (Abschnitt 8)',
              ],
              [
                'Gespeicherte Zugangsdaten',
                'App-Passwörter und OAuth-Token werden mit AES-256-GCM verschlüsselt. Der Schlüssel ist ein Server-Geheimnis, das getrennt von der Datenbank aufbewahrt wird',
              ],
              ['Daten bei der Übertragung', 'TLS 1.2 oder höher. Mailserver, die kein TLS unterstützen, werden abgelehnt'],
              ['Standort der Datenbank', 'Eine Datenbank für alle Kunden, in der EU (Stockholm, Schweden)'],
              ['Backups', 'Tägliche verschlüsselte Datenbank-Backups, von Supabase 7 Tage aufbewahrt'],
              ['API-Schlüssel', 'Gespeichert wird nur ein SHA-256-Hash. Der Schlüssel im Klartext wird einmal angezeigt'],
              ['Mandantentrennung', 'Row-Level Security verhindert, dass ein Workspace die Daten eines anderen liest'],
              [
                'Minimale Rechte',
                'Jeder Schlüssel und jede Verbindung eines KI-Clients hat Berechtigungen (Scopes). Senden, Löschen und andere Änderungen brauchen jeweils eigene Berechtigungen und lassen sich auf ausgewählte Postfächer beschränken',
              ],
              [
                'Nur-Lese-Modus',
                'Eine Nur-Lese-Verbindung öffnet IMAP-Ordner mit EXAMINE, sodass auch der E-Mail-Anbieter Änderungen ablehnt',
              ],
              [
                'Kontrolle durch Menschen',
                'Der Kunde kann vor jedem Senden eine Freigabe verlangen. Das Löschen von E-Mails erfordert ein ausdrückliches Bestätigungskennzeichen',
              ],
              [
                'Schutz vor Missbrauch',
                'Jeder Schlüssel unterliegt einem Ratenlimit, und für das Senden gibt es automatische Bremsen gegen Massenversand und außer Kontrolle geratene Sendevorgänge',
              ],
              [
                'Administratorzugriff',
                'Die Dashboards der Produktivsysteme (Supabase, Vercel, GitHub) sind durch Multi-Faktor-Authentifizierung geschützt',
              ],
              ['Transparenz', 'Der Servercode ist auf GitHub öffentlich und lässt sich selbst hosten'],
            ],
          },
        },
      ],
    },
    {
      id: 'subprocessors',
      h: '5. Unterauftragsverarbeiter (Art. 28 Abs. 2 und 4 DSGVO)',
      blocks: [
        { p: 'Der Kunde erteilt eine allgemeine Genehmigung für die unten genannten Unterauftragsverarbeiter.' },
        {
          table: {
            head: ['Unterauftragsverarbeiter', 'Zweck', 'Standort'],
            rows: [
              [
                'Supabase Pte. Ltd. (Singapur)',
                'Datenbank, Authentifizierung und die Edge Functions, die die Verbindung zu den Postfächern herstellen',
                'Daten werden in der EU gespeichert (Stockholm, Schweden). Die Edge Functions laufen in der EU (Frankfurt, Deutschland) und verarbeiten E-Mails live, ohne sie zu speichern',
              ],
              [
                'Vercel Inc. (USA)',
                'Website, Dashboard und die Serverfunktionen, die Anfragen von KI-Clients an die Edge Functions weitergeben',
                'Serverfunktionen in der EU (Stockholm, Schweden); weltweites Netzwerk für Anfragen bei der Übertragung, die dabei einen Standort außerhalb der EU durchlaufen können',
              ],
              [
                'Hetzner Online GmbH (Deutschland)',
                'Mail-Relay: ein TLS-Tunnel für Anbieter, die Verbindungen von Cloud-Adressen ablehnen, und als einmaliger Ausweichweg, wenn ein Anbieter eine direkte Verbindung ablehnt. TLS läuft durchgehend von Ende zu Ende, das Relay kann also weder E-Mails noch Passwörter lesen',
                'Deutschland',
              ],
            ],
          },
        },
        {
          ol: [
            {
              label: 'Keine Unterauftragsverarbeiter.',
              text: 'Der Kunde wählt seinen E-Mail-Anbieter, seinen KI-Client und etwaige Slack-Integrationen selbst. Stripe wickelt Zahlungen ab. Resend versendet Kontomitteilungen und allgemeine Freigabehinweise mit einem Link zum Dashboard. Die Hinweise enthalten keine Angaben zur zurückgehaltenen Nachricht. Für diese Kontodaten gilt die Datenschutzerklärung.',
            },
            {
              label: 'Bedingungen.',
              text: 'Jeder Unterauftragsverarbeiter ist durch einen schriftlichen Auftragsverarbeitungsvertrag gebunden, dessen Pflichten nicht schwächer sind als die dieses AVV. MCPEmails haftet dem Kunden gegenüber weiterhin in vollem Umfang für seine Unterauftragsverarbeiter.',
            },
            {
              label: 'Garantien für Übermittlungen.',
              text: 'Supabase und Vercel erhalten Daten außerhalb des EWR. Ihre Auftragsverarbeitungsverträge beziehen die Standardvertragsklauseln der EU ein und, für Daten, die der UK GDPR unterliegen, das International Data Transfer Addendum (Version B1.0) des britischen Information Commissioner zu diesen Klauseln: bei Supabase in Schedule 2, Absatz 2 seines Vertrags, bei Vercel in den Schedules 3 und 5 seines Vertrags. Abschnitt 6 beschreibt die Übermittlungen vollständig.',
            },
            {
              label: 'Änderungen.',
              text: 'MCPEmails benachrichtigt den Inhaber des Kontos per E-Mail mindestens 30 Tage, bevor ein Unterauftragsverarbeiter hinzukommt oder ersetzt wird, und aktualisiert diese Liste. Der Kunde kann innerhalb dieser Frist aus berechtigten datenschutzrechtlichen Gründen widersprechen. Lässt sich der Widerspruch nicht ausräumen, kann der Kunde den Dienst vor der Änderung beenden und erhält eine anteilige Erstattung der vorausbezahlten Entgelte für den nicht genutzten Zeitraum.',
            },
          ],
        },
      ],
    },
    {
      id: 'transfers',
      h: '6. Internationale Übermittlungen (Kapitel V DSGVO)',
      blocks: [
        {
          p: 'Die Datenbank von MCPEmails befindet sich in der EU, und E-Mails werden live in der EU verarbeitet (Frankfurt, Deutschland, und Stockholm, Schweden). Übermittlungen in Länder außerhalb des EWR können weiterhin stattfinden. Die Vertragsgesellschaft von Supabase hat ihren Sitz in Singapur und Vercel Inc. in den Vereinigten Staaten, und beide können von außerhalb des EWR Zugriff haben, zum Beispiel für den Support. Beide nehmen Anfragen über weltweite Netzwerke entgegen, sodass eine Anfrage bei der Übertragung an einem Standort außerhalb der EU eintreffen, ihre TLS-Verbindung dort enden und sie diesen Standort durchlaufen kann.',
        },
        { p: 'Berichtigung zu früheren Freigabehinweisen. Resend (Plus Five Five, Inc.) versendet Benachrichtigungen aus Irland und speichert sie und die Zustellprotokolle in den USA. Frühere Freigabe-E-Mails konnten das sendende Postfach, Empfänger, Betreff, Anzahl der Anhänge und bis zu 4.000 Zeichen des Nachrichtentextes enthalten. Hinweise zu Weiterleitungen konnten Regelnamen und Zieladressen enthalten. Resend verarbeitete diese Daten als Unterauftragsverarbeiter unter den EU-Standardvertragsklauseln. Bereits versandte Hinweise unterliegen weiterhin den Aufbewahrungsfristen von Resend. Diese Berichtigung genehmigt frühere Übermittlungen nicht rückwirkend.' },
        {
          ol: [
            {
              label: 'Mechanismus.',
              text: 'Übermittlungen an Supabase Pte. Ltd. und Vercel Inc. sind durch die Standardvertragsklauseln gedeckt, die mit dem Durchführungsbeschluss (EU) 2021/914 der Kommission erlassen wurden (Modul drei, Auftragsverarbeiter an Auftragsverarbeiter) und in den Auftragsverarbeitungsvertrag jedes Unterauftragsverarbeiters einbezogen sind. Ist ein Empfänger nach dem EU-US-Datenschutzrahmen (EU-US Data Privacy Framework) zertifiziert, gilt auch dieser. Für Daten, die der UK GDPR unterliegen, gelten dieselben Klauseln zusammen mit dem International Data Transfer Addendum (Version B1.0) des britischen Information Commissioner, das die Verträge beider Unterauftragsverarbeiter einbeziehen. Das Vereinigte Königreich erkennt Norwegen als Teil des EWR als angemessen an, sodass diese Addenda die Weiterübermittlungen in Länder außerhalb des EWR abdecken.',
            },
            {
              label: 'Zusätzliche Maßnahmen.',
              text: 'Beim Abruf von E-Mails speichern wir an den Durchgangsstandorten keine Kopie. Gespeicherte Zugangsdaten werden in der EU (Frankfurt, Deutschland, und Stockholm, Schweden), nur im Arbeitsspeicher und nur für die Dauer einer Anfrage entschlüsselt, und der Schlüssel wird getrennt von der Datenbank aufbewahrt.',
            },
            {
              label: 'Kunde außerhalb des EWR.',
              text: 'Bei einem Kunden außerhalb des EWR erhält MCPEmails (in Norwegen) Daten vom Kunden. Anhang A legt die Bedingungen dafür fest.',
            },
          ],
        },
      ],
    },
    {
      id: 'breaches',
      h: '7. Verletzungen des Schutzes personenbezogener Daten (Art. 33 Abs. 2 DSGVO)',
      blocks: [
        {
          ol: [
            {
              text: 'MCPEmails meldet dem Kunden eine Verletzung des Schutzes personenbezogener Daten unverzüglich und spätestens 48 Stunden, nachdem sie ihm bekannt geworden ist.',
            },
            {
              text: 'Die Meldung geht an die E-Mail-Adresse des Kontoinhabers und nennt, was geschehen ist, welche Daten und Personen wahrscheinlich betroffen sind, die wahrscheinlichen Folgen und die ergriffenen oder vorgeschlagenen Maßnahmen. Einzelheiten, die noch nicht bekannt sind, folgen, sobald sie vorliegen.',
            },
            {
              text: 'MCPEmails unterstützt den Kunden bei der Meldung an Behörden und der Benachrichtigung betroffener Personen. Die Meldung an den Kunden ist kein Eingeständnis eines Verschuldens.',
            },
          ],
        },
      ],
    },
    {
      id: 'retention',
      h: '8. Aufbewahrung und Löschung',
      blocks: [
        {
          table: {
            head: ['Daten', 'Wie sie gespeichert werden', 'Wie lange'],
            rows: [
              [
                'E-Mail-Inhalte, die gelesen, durchsucht oder sofort gesendet werden',
                'Nicht gespeichert. Werden in derselben Antwort an den Client des Kunden übergeben',
                'Nicht aufbewahrt',
              ],
              [
                'Zugangsdaten zu Postfächern',
                'Mit AES-256-GCM verschlüsselt',
                'Werden in dem Moment gelöscht, in dem das Postfach getrennt oder das Konto gelöscht wird. In den verschlüsselten täglichen Datenbank-Backups bleiben sie, bis diese ablaufen, bis zu 8 Tage länger',
              ],
              [
                'Einstellungen des Postfachs (Adresse, Anzeigename, Servereinstellungen, Signatur)',
                'Datenbank',
                'Werden 30 Tage nach dem Trennen des Postfachs oder dem Löschen des Kontos gelöscht',
              ],
              [
                'Nachrichten, die für einen späteren Zeitpunkt geplant sind',
                'Vollständige Nachricht, mit AES-256-GCM verschlüsselt',
                'Die Nachricht wird 7 Tage, nachdem sie gesendet wurde, fehlgeschlagen ist oder abgebrochen wurde, gelöscht. Nur Zeitpunkt und Status bleiben als Sendeverlauf erhalten, und dieser wird 30 Tage nach dem Löschen des Kontos gelöscht',
              ],
              [
                'Sendevorgänge, die zur Freigabe zurückgehalten werden',
                'Nachricht, Empfänger und Betreff, mit AES-256-GCM verschlüsselt',
                'Die Freigabefrist beträgt standardmäßig 24 Stunden. Eigentümer oder Administratoren können bis zu 14 Tage wählen. Für automatische Weiterleitungen gelten mindestens 7 Tage. Der Nachrichteninhalt wird 7 Tage nach Entscheidung oder Ablauf gelöscht, der Freigabe-Eintrag mit verschlüsselten Empfängern und Betreff nach 90 Tagen',
              ],
              [
                'Aktivitätsprotokoll',
                'Name des Tools, Postfach, Zeitpunkt, Status, Dauer und Fehlercode. Keine Nachrichtentexte',
                'Wird bei Free und Personal nach 90 Tagen gelöscht, bei Pro und Business nach 2 Jahren. Das Dashboard zeigt bei Free nur die letzten 30 Tage',
              ],
              [
                'Verbindungsprotokoll der KI-Clients',
                'Anmeldungen und Token-Erneuerungen von KI-Clients, mit IP-Adresse und User-Agent',
                'IP-Adresse und User-Agent werden nach 30 Tagen gelöscht',
              ],
              [
                'Aufzeichnungen über Läufe von Automatisierungen',
                'Betreff und Absender jeder Nachricht, die eine Automatisierung bearbeitet hat, auf 120 Zeichen gekürzt, und das Ergebnis',
                'Werden nach 90 Tagen gelöscht',
              ],
              [
                'Erinnerungen und Nachfass-Erinnerungen',
                'Verschlüsselter Verweis auf die Nachricht (Betreff, Absender, Empfänger)',
                'Werden 90 Tage nach Abschluss der Erinnerung gelöscht (180 Tage, wenn sie fehlgeschlagen ist)',
              ],
              [
                'Tools zum Abbestellen',
                'Absenderliste aus einem Scan, verschlüsselt; Anfragen, die der Kunde sendet, mit Name und Adresse des Absenders',
                'Scan-Ergebnisse werden nach 1 Tag gelöscht. Gesendete Anfragen werden 30 Tage nach dem Löschen des Kontos gelöscht',
              ],
              [
                'Aufzeichnungen zur Sendesicherheit',
                'Einweg-Hashes von Empfängern und Inhalten, mit denen Massenversand gestoppt wird',
                'Werden nach 2 Tagen gelöscht',
              ],
              [
                'Löschung des Kontos',
                'API-Schlüssel werden widerrufen, Postfächer getrennt, Zugangsdaten gelöscht und der Workspace geschlossen, alles sofort',
                'Alles oben Genannte wird innerhalb von 30 Tagen nach dem Löschen des Kontos gelöscht und verlässt die verschlüsselten Backups bis zu 8 Tage danach',
              ],
            ],
          },
        },
        {
          ol: [
            {
              label: 'Rückgabe.',
              text: 'MCPEmails speichert keine E-Mail-Inhalte, die der Kunde zurückbenötigen könnte. Die E-Mails des Kunden bleiben durchgehend bei seinem E-Mail-Anbieter.',
            },
            {
              label: 'Widerruf.',
              text: 'Der Kunde kann MCPEmails jederzeit und ohne Rückfrage den Zugriff entziehen, indem er das App-Passwort oder die OAuth-Freigabe bei seinem E-Mail-Anbieter widerruft oder das Postfach im Dashboard trennt.',
            },
            {
              label: 'Frühere Löschung.',
              text: 'Auf schriftliche Anfrage löscht MCPEmails die verbleibenden Datensätze eines Kunden früher, als die Tabelle oben vorsieht, sofern das Recht nicht verlangt, sie aufzubewahren.',
            },
          ],
        },
      ],
    },
    {
      id: 'general',
      h: '9. Überprüfungen, Haftung und allgemeine Bestimmungen',
      blocks: [
        {
          ol: [
            {
              label: 'Überprüfungen.',
              text: 'MCPEmails beantwortet angemessene schriftliche Fragen zur Einhaltung seiner Pflichten innerhalb von 30 Tagen. Reicht das nicht aus, kann der Kunde einmal im Jahr auf eigene Kosten eine Überprüfung durchführen, mit einer Ankündigungsfrist von 30 Tagen, während der Geschäftszeiten und auf Grundlage einer Vertraulichkeitsvereinbarung. Eine Aufsichtsbehörde kann jederzeit prüfen.',
            },
            {
              label: 'Haftung.',
              text: 'Die Haftung nach diesem AVV folgt den Beschränkungen in den Bedingungen, außer soweit das Datenschutzrecht sie nicht zulässt.',
            },
            {
              label: 'Anwendbares Recht.',
              text: 'Dieser AVV unterliegt norwegischem Recht, und für Streitigkeiten sind wie in den Bedingungen die Gerichte in Bergen, Norwegen, zuständig. Für die Standardvertragsklauseln gilt deren eigene Rechtswahlklausel.',
            },
            {
              label: 'Änderungen.',
              text: 'MCPEmails kann diesen AVV anpassen, um Änderungen des Rechts oder des Dienstes abzubilden, per E-Mail an den Kontoinhaber mindestens 30 Tage, bevor die Änderung wirksam wird. Eine Änderung verringert den Schutz personenbezogener Daten nicht.',
            },
            {
              label: 'Kontakt.',
              text: 'Datenschutz: privacy@mcpemails.com. Sicherheitsmeldungen: security@mcpemails.com.',
            },
          ],
        },
      ],
    },
    {
      id: 'annex-a',
      h: 'Anhang A. Kunden, die anderen Datenschutzgesetzen unterliegen, einschließlich POPIA',
      blocks: [
        {
          p: 'Dieser Anhang gilt, wenn der Kunde einem Datenschutzgesetz außerhalb des EWR unterliegt. MCPEmails gewährt nach diesem Gesetz denselben Schutz wie nach der DSGVO, und die Begriffe dieses AVV sind im Sinne der nächstliegenden Entsprechung in diesem Gesetz zu lesen.',
        },
        { h3: 'A.1 Südafrika (POPIA)' },
        {
          p: 'Im Sinne des POPIA ist der Kunde die „responsible party“ (verantwortliche Stelle), MCPEmails der „operator“ (Betreiber), und dieser AVV ist der schriftliche Vertrag, den Section 21(1) POPIA verlangt.',
        },
        {
          ol: [
            {
              label: 'Ermächtigung und Vertraulichkeit (Section 20 POPIA).',
              text: 'MCPEmails verarbeitet die personenbezogenen Informationen des Kunden nur mit Wissen oder Ermächtigung des Kunden, wie in Abschnitt 3.1 festgelegt. Es behandelt diese Informationen vertraulich und legt sie nicht offen, es sei denn, das Recht verlangt es oder es ist zur Erfüllung dieses AVV erforderlich.',
            },
            {
              label: 'Sicherheitsmaßnahmen (Sections 19 und 21(1) POPIA).',
              text: 'MCPEmails richtet die Sicherheitsmaßnahmen aus Abschnitt 4 ein und erhält sie aufrecht. Sie sind darauf ausgelegt, die Integrität und Vertraulichkeit personenbezogener Informationen zu sichern und ihren Verlust, ihre Beschädigung sowie den unrechtmäßigen Zugriff auf sie oder ihre unrechtmäßige Verarbeitung zu verhindern, wie Section 19 POPIA es verlangt.',
            },
            {
              label: 'Meldung eines unbefugten Zugriffs (Section 21(2) POPIA).',
              text: 'MCPEmails benachrichtigt den Kunden sofort, wenn berechtigter Grund zu der Annahme besteht, dass eine unbefugte Person auf die personenbezogenen Informationen des Kunden zugegriffen oder sie erlangt hat. Die 48-Stunden-Frist aus Abschnitt 7 ist eine äußerste Grenze und verzögert diese Benachrichtigung nicht.',
            },
            {
              label: 'Angelegenheiten betroffener Personen und des Regulators.',
              text: 'MCPEmails unterstützt den Kunden dabei, seine Pflichten gegenüber betroffenen Personen und gegenüber dem Information Regulator zu erfüllen, einschließlich der Benachrichtigungen nach Section 22 POPIA.',
            },
          ],
        },
        { h3: 'A.2 Übermittlungen aus Südafrika (Section 72(1)(a) POPIA)' },
        {
          p: 'Personenbezogene Informationen fließen vom Kunden in Südafrika zu MCPEmails in Norwegen und von dort zu den Unterauftragsverarbeitern aus Abschnitt 5. Die Parteien vereinbaren, dass dieser AVV eine verbindliche Vereinbarung ist, die den Informationen ein Schutzniveau gibt, das den Bedingungen für die rechtmäßige Verarbeitung nach dem POPIA im Wesentlichen entspricht, und zwar wie folgt:',
        },
        {
          ol: [
            {
              label: 'Einhaltung der Bedingungen.',
              text: 'MCPEmails verarbeitet die Informationen nur für den Zweck aus Abschnitt 2, bewahrt sie nicht länger auf, als Abschnitt 8 erlaubt, sichert sie nach Abschnitt 4 und hilft betroffenen Personen, ihre Rechte über den Kunden auszuüben.',
            },
            {
              label: 'Gleichwertiges Recht beim Empfänger.',
              text: 'MCPEmails unterliegt in Norwegen der DSGVO, die ihrerseits einen Schutz gewährt, der dem POPIA im Wesentlichen entspricht.',
            },
            {
              label: 'Weiterübermittlungen.',
              text: 'MCPEmails übermittelt die Informationen nur an die Unterauftragsverarbeiter aus Abschnitt 5 weiter, zu schriftlichen Bedingungen, die nicht schwächer sind als dieser AVV, und an Empfänger außerhalb des EWR nur unter den Garantien aus Abschnitt 6. Es übermittelt die Informationen an keinen anderen Dritten, außer wenn das Recht es verlangt, und dann nur, nachdem es den Kunden informiert hat, sofern das Recht dies erlaubt.',
            },
          ],
        },
        { h3: 'A.3 Andere Gesetze' },
        {
          ol: [
            {
              label: 'Vereinigtes Königreich.',
              text: 'Für einen Kunden, der der UK GDPR unterliegt, unterzeichnet MCPEmails auf Anfrage das International Data Transfer Addendum (Version B1.0) des britischen Information Commissioner zu den Standardvertragsklauseln.',
            },
            {
              label: 'Schweiz.',
              text: 'Für einen Kunden, der dem Schweizer Bundesgesetz über den Datenschutz unterliegt, schließen Verweise auf die DSGVO dieses Gesetz ein, und die Standardvertragsklauseln gelten mit den Änderungen, die der Eidgenössische Datenschutz- und Öffentlichkeitsbeauftragte verlangt.',
            },
            {
              label: 'Jedes andere Gesetz.',
              text: 'Verlangt ein anderes Gesetz eine bestimmte Meldefrist, Vertragsklausel oder ein bestimmtes Übermittlungsdokument, kann der Kunde unter privacy@mcpemails.com anfragen, und MCPEmails vereinbart angemessene Ergänzungen, die den Dienst nicht ändern.',
            },
          ],
        },
      ],
    },
    {
      id: 'signatures',
      h: 'Unterschriften (optional, für ein gegengezeichnetes Exemplar)',
      blocks: [
        {
          table: {
            head: ['', 'Auftragsverarbeiter', 'Verantwortlicher'],
            rows: [
              ['Unternehmen', '{entity} (MCPEmails)', ''],
              ['Org.-Nr.', '{orgNumber}', ''],
              ['Name', 'Asgeir Albretsen', ''],
              ['Funktion', 'Vorsitzender des Verwaltungsrats', ''],
              ['Datum', '', ''],
              ['Unterschrift', '', ''],
            ],
          },
        },
      ],
    },
  ],
};
