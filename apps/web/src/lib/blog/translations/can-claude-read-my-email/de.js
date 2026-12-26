const translation = {
  title: 'Kann Claude meine E-Mails lesen und senden?',
  description:
    'Ja, bei Gmail und Outlook über die Konnektoren von Claude. Für Yahoo, iCloud, IMAP und mehrere Anbieter zugleich brauchen Sie einen MCP-Server.',
  coverAlt:
    'Claude liest und sendet E-Mails aus Postfächern bei Gmail, Microsoft 365, Yahoo, iCloud und IMAP',
  content: `**Ja. Claude kann Ihre E-Mails lesen und E-Mails senden, aus jedem Postfach, das Sie mit Claude verbunden haben.** Gmail und Outlook verbinden Sie über die eigenen Konnektoren von Claude, die lesen, suchen und senden. Für Yahoo, iCloud, ein Firmenpostfach bei einem IMAP-Host oder mehrere Anbieter in einem Chat brauchen Sie einen MCP-Server wie MCPEmails.

| Ihr Postfach | So erreicht Claude es | Kann Claude senden? |
| --- | --- | --- |
| Gmail | Der Gmail-Konnektor von Claude | Ja. Claude fragt standardmäßig vor jedem Versand |
| Outlook.com, Hotmail, Live | Der Microsoft 365-Konnektor von Claude, in den Tarifen Free, Pro, Max und Ultra | Ja, außer Nachrichten mit Anhängen |
| Microsoft 365 im Beruf oder in der Schule | Der Microsoft 365-Konnektor von Claude, sobald ein Administrator ihn genehmigt hat | Erst wenn ein Administrator die Schreib-Tools einschaltet, und nicht mit Anhängen |
| Yahoo, iCloud, IMAP, eigene Domain | MCPEmails, zu Claude als benutzerdefinierter Konnektor hinzugefügt | Ja, mit dem Zugriff, den Sie gewähren |
| Mehrere Anbieter in einem Chat | MCPEmails | Ja, jeweils von der eigenen Adresse |

Diese Seite klärt, welcher Fall auf Sie zutrifft. Die Angaben zu den Produkten von Anthropic und Google stammen von deren eigenen Seiten, gelesen im Oktober 2026 und im Dezember 2026 erneut geprüft. Diese Produkte ändern sich oft, deshalb verlinkt jeder Abschnitt die Seite, auf die er sich stützt.

**Direkt zu:** [Gmail](#gmail-der-eigene-konnektor-von-claude) · [Microsoft 365](#outlook-und-microsoft-365-geschäftliche-konten-und-private-konten-in-den-einzeltarifen) · [Was die integrierten Konnektoren nicht abdecken](#was-die-integrierten-konnektoren-nicht-abdecken) · [MCPEmails](#wie-mcpemails-die-lücke-schließt) · [Senden](#kann-claude-e-mails-senden) · [FAQ](#faq)

## Gmail: der eigene Konnektor von Claude

Der Gmail-Konnektor ist im Konnektorverzeichnis von Claude mit Google als Hersteller aufgeführt und läuft auf dem Gmail-MCP-Server von Google (\`gmailmcp.googleapis.com\`). Sie schalten ihn in den Konnektor-Einstellungen von Claude ein und melden sich mit Ihrem Google-Konto an.

Was er kann, laut [Hilfeartikel von Anthropic](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors) und [Eintrag im Verzeichnis](https://claude.com/connectors/gmail):

- **Lesen und suchen.** Ihre E-Mails mit Fragen in normaler Sprache durchsuchen und ganze Konversationen lesen.
- **Entwerfen, senden, antworten und weiterleiten.** Der Artikel von Anthropic nennt alle vier.
- **Organisieren.** Mit Labels ordnen und Nachrichten oder Konversationen in den Papierkorb verschieben.
- **Vorher fragen.** Standardmäßig bittet Claude vor jedem Senden, Antworten oder Weiterleiten um Ihre Zustimmung. Im Auto-Modus können diese Aktionen ohne Rückfrage laufen, es sei denn, eine automatische Prüfung stuft eine als riskant ein oder Ihre Organisation verlangt eine Zustimmung. In den Tarifen Team und Enterprise muss ein Inhaber den Konnektor zuerst für die Organisation aktivieren und entscheidet, ob Mitglieder diese Aktionen ohne Rückfrage laufen lassen dürfen.
- **Anhänge öffnen**, bis etwa 12 MB pro Anhang. In einem Chat müssen dafür Codeausführung und Dateierstellung eingeschaltet sein.

Wo er an Grenzen stößt:

- **Große Anhänge.** Claude kann einen Gmail-Anhang über etwa 12 MB nicht öffnen, und laut Anthropic ist das Öffnen von Anhängen nicht in jeder Organisation verfügbar.
- **Mehr als ein Google-Konto ist eine Beta.** Seit dem 16. Dezember 2026 können Sie unter **Anpassen** Gmail öffnen, **Add another account** (weiteres Konto hinzufügen) wählen, und Claude durchsucht alle Konten in einem Chat. [Das Changelog von Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) führt das für die Einzeltarife Free, Pro und Max auf.

Google [dokumentiert denselben Gmail-MCP-Server](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) außerdem für andere MCP-Clients. Sie richten ihn in einem eigenen Google-Cloud-Projekt mit einem eigenen OAuth-Client ein, und seine Tool-Liste umfasst jetzt auch Senden, Antworten und Weiterleiten. Er erreicht weiterhin nur Gmail.

Wenn Gmail Ihr einziges Postfach und Claude Ihre einzige KI-App ist, reicht der integrierte Konnektor vielleicht schon aus.

## Outlook und Microsoft 365: geschäftliche Konten, und private Konten in den Einzeltarifen

Der Microsoft 365-Konnektor von Claude liest Outlook-E-Mails von Arbeits- und Schulkonten im Microsoft 365-Mandanten eines Unternehmens und, in den Tarifen Free, Pro, Max und Ultra, von einem privaten Microsoft-Konto.

- **Lesen und Suchen** umfassen Ihr Hauptpostfach, dessen Archivordner und freigegebene Postfächer, die Sie öffnen dürfen.
- **Senden.** Bei einem Arbeits- oder Schulkonto startet der Konnektor schreibgeschützt. Sobald die Schreib-Tools aktiviert sind, kann Claude E-Mails senden und weiterleiten sowie Entwürfe erstellen, bearbeiten und löschen. Bei einem privaten Konto sind die Schreib-Tools enthalten, und Claude fragt vor dem Senden. Nachrichten mit Anhängen lehnen die Schreib-Tools in beiden Fällen ab.
- **Ein Administrator muss geschäftliche Konten freigeben.** Ein Globaler Administrator von Microsoft Entra in Ihrer Organisation muss einwilligen, bevor sich dort jemand verbinden kann, und noch einmal, bevor die Schreib-Tools funktionieren. Ein privates Konto braucht keinen Administrator.
- **Private Konten funktionieren in den Einzeltarifen.** Laut dem [Artikel von Anthropic](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) verbindet sich ein Konto bei Outlook.com, Hotmail, Live oder MSN in Free, Pro, Max und Ultra, während die Tarife Team und Enterprise diese Option nicht angezeigt bekommen.

Eine private Adresse bei Outlook.com, Hotmail oder Live hat in einem Einzeltarif also einen integrierten Weg in Claude, ohne Anhänge. Für einen Team- oder Enterprise-Tarif, für Anhänge oder mehrere Postfächer zeigt [Claude mit Outlook.com und Hotmail verbinden](/blog/connect-claude-to-outlook-com-hotmail) den Weg über einen benutzerdefinierten Konnektor.

## Was die integrierten Konnektoren nicht abdecken

Legt man beide nebeneinander, erreicht keiner der integrierten Konnektoren diese Postfächer:

- **Yahoo Mail und AOL.**
- **iCloud Mail.**
- **Private Adressen bei Outlook.com, Hotmail und Live** in einem Team- oder Enterprise-Tarif, der die Option für private Konten nicht angezeigt bekommt.
- **Firmenpostfächer bei einem IMAP-Host**: Fastmail, Zoho Mail, IONOS, STRATO, ein cPanel-Hoster oder Ihr eigener Server.
- **Mehrere Anbieter hinter einer Verbindung**, sodass eine einzige Frage info@, Ihre eigene Adresse und ein privates Gmail-Konto zusammen durchsucht.

Fastmail und Zoho Mail betreiben eigene MCP-Server, die Sie als benutzerdefinierte Konnektoren zu Claude hinzufügen können. Jeder davon erreicht nur die Postfächer seines eigenen Anbieters. Keiner der beiden Hilfeartikel von Claude erwähnt, dass sich ein Versand für später planen lässt. Der [Vergleich der integrierten Konnektoren von Claude und ChatGPT](/native-connectors-vs-mcp) führt jede Funktion mit Quelle und Prüfdatum auf.

## Wie MCPEmails die Lücke schließt

MCPEmails ist ein gehosteter MCP-Server. Sie verbinden jedes Postfach einmal damit, fügen dann eine einzige Konnektor-URL zu Claude hinzu, und Claude kann aus jedem verbundenen Postfach lesen, suchen und senden:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Jeder Anbieter.** [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [privates Outlook.com](/connect/outlook) und [geschäftliches Microsoft 365](/connect/office365) (beide mit Anmeldung bei Microsoft), [Gmail](/connect/gmail) mit einem App-Passwort von Google, [Fastmail](/connect/fastmail) per Fastmail-Anmeldung oder mit einem App-Passwort, [Zoho Mail](/connect/zoho) und jedes Postfach, das [IMAP und SMTP](/connect/imap) spricht. Die [vollständige Anbieterliste](/connect) hat für jeden Host eine Seite mit den Einstellungen.
- **Mehrere Postfächer in einem Chat.** Claude ruft \`inbox_list\` auf und sieht jede verbundene Adresse mit Namen, deshalb funktioniert „Durchsuche sales@ und mein Gmail“ in einer einzigen Unterhaltung. [Mehrere E-Mail-Konten in Claude](/blog/multiple-email-accounts-in-claude-and-chatgpt) erklärt diese Einrichtung.
- **Von der richtigen Adresse senden.** Jedes Postfach sendet über seinen eigenen Anbieter, mit eigenem Absendernamen und eigener Signatur.
- **Planen und organisieren.** Mit Vollzugriff kann Claude einen Versand für später planen und E-Mails in jedem verbundenen Postfach verschieben, kennzeichnen, archivieren oder löschen.
- **Anhänge lesen.** Claude kann [einen Anhang als PDF, Word, Excel, PowerPoint oder in einem anderen Format lesen](/blog/extract-email-attachments-for-ai), ohne dass die Datei aufbewahrt wird.
- **Dieselben Postfächer in anderen Apps.** Es ist ein Standard-MCP-Server, dieselbe Einrichtung funktioniert also auch in ChatGPT, Cursor, VS Code und anderen MCP-Clients.

E-Mails werden für jede Anfrage live bei Ihrem Anbieter abgerufen und nicht gespeichert. Gespeichert bleiben: die verschlüsselten Zugangsdaten jedes Postfachs und das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht, ein zur Prüfung zurückgehaltener Versand, eine Erinnerung oder das Ausführungsprotokoll der Automatisierungen. Die Daten werden in Stockholm gespeichert.

### In Claude hinzufügen

1. [Kostenloses Konto bei MCPEmails erstellen](/signup) und unter **Postfächer** mit **Postfach verbinden** ein Postfach hinzufügen.
2. [**MCPEmails zu Claude hinzufügen**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) öffnen. Claudes Formular **Benutzerdefinierten Konnektor hinzufügen** öffnet sich mit ausgefüllter URL, am Computer oder am Smartphone. Von Hand: in claude.ai oder Claude Desktop **Anpassen → Konnektoren** öffnen, auf **+ Hinzufügen** und dann auf **Benutzerdefinierten Konnektor hinzufügen** klicken und \`https://mcpemails.com/api/mcp\` eingeben. Auf **Weiter** klicken, die erkannten Anmeldeeinstellungen übernehmen und auf **Hinzufügen** klicken.
3. Bei MCPEmails anmelden, wenn Claude danach fragt, und festlegen, wie viel Zugriff Claude bekommt: **Nur-Lese-Zugriff**, **Standard** (dazu Senden und Entwürfe) oder **Vollzugriff** (dazu Planen, Ordner und Löschen).

Die [Schritt-für-Schritt-Anleitung für Claude](/blog/connect-claude-to-email) geht jeden Bildschirm und jeden Anbieter durch, und die [Einrichtungsseite für Claude](/docs/claude) behandelt Fehler beim Konnektor.

## Kann Claude E-Mails senden?

Ja. Viele Seiten behaupten noch, Claude könne Ihre E-Mails nur lesen, doch die aktuellen Hilfeartikel von Anthropic sagen etwas anderes. Ob Claude senden kann, hängt vom Konnektor ab und davon, was Sie beim Verbinden erlaubt haben.

### Der Gmail-Konnektor von Claude

Laut [Google-Workspace-Artikel von Anthropic](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors), Ende Oktober 2026 erneut gelesen, kann der Gmail-Konnektor E-Mails entwerfen, Ihre gespeicherten Entwürfe auflisten sowie senden, antworten und weiterleiten. Standardmäßig bittet Claude vor jedem Senden, Antworten oder Weiterleiten um Ihre Zustimmung. In den Tarifen Team und Enterprise aktiviert ein Inhaber den Konnektor und entscheidet, ob Mitglieder diese Aktionen ohne Rückfrage laufen lassen dürfen.

Er sendet von einem Google-Konto, das Sie verbunden haben. Claude kann Anhänge bis etwa 12 MB pro Anhang öffnen, wenn Codeausführung und Dateierstellung eingeschaltet sind.

### Der Microsoft 365-Konnektor von Claude

Bei einem Arbeits- oder Schulkonto startet er schreibgeschützt. Sobald die Schreib-Tools aktiviert sind, wofür ein Globaler Administrator von Microsoft Entra die erweiterten Berechtigungen genehmigen muss, kann Claude E-Mails senden und weiterleiten sowie Entwürfe erstellen, bearbeiten und löschen. Bei einem privaten Konto in Free, Pro, Max oder Ultra sind die Schreib-Tools enthalten, und Claude fragt vor dem Senden. In beiden Fällen lehnen die Schreib-Tools jede Nachricht mit Anhang ab.

### Wie MCPEmails sendet

Über MCPEmails sendet Claude aus jedem verbundenen Postfach: Gmail, Outlook, iCloud, Yahoo, ein Firmenpostfach per IMAP und mehr. Wie viel davon Claude darf, legen Sie an vier Stellen fest.

- **Der Zugriff, den Sie gewähren.** Wenn Sie MCPEmails zu Claude hinzufügen, wählen Sie **Nur-Lese-Zugriff** (Claude kann weder senden noch Entwürfe anlegen), **Standard** (dazu Entwürfe und Senden) oder **Vollzugriff** (dazu Planen, Ordner und Löschen). Sie können die Verbindung auch auf einige Ihrer Postfächer beschränken.
- **Zuerst ein Entwurf.** Wenn Sie Claude bitten, eine E-Mail zu schreiben, weist MCPEmails Claude an, sie als Entwurf in Ihrem Postfach zu speichern, statt sie zu senden. In Claude und ChatGPT öffnet sich der Entwurf in einer bearbeitbaren Karte im Chat, in der Sie Empfänger, Betreff und Text ändern, ihn speichern oder ihn senden können, mit ein paar Sekunden Zeit zum Rückgängigmachen. Er liegt außerdem im Entwürfe-Ordner Ihres Mailprogramms.
- **Eine Versandregel für jedes Postfach.** Wird im Dashboard eingestellt. **Im Chat bestätigen** lässt Claude Ihnen die E-Mail in der Unterhaltung zeigen und auf Ihr Ja warten, bevor gesendet wird. **Vor dem Senden prüfen** hält jedes Senden, Antworten, Weiterleiten und jeden Versand eines Entwurfs zurück, bis eine angemeldete Person ihn freigibt: bei einem privaten Postfach der Inhaber des Postfachs, bei einem Firmenpostfach ein Inhaber oder Admin des Workspace. Freigegeben wird im Dashboard, über die Freigabe-E-Mail oder in der MCPEmails-App auf dem Smartphone; Claude kann ihn nicht selbst freigeben. Siehe [menschliche Freigabe für E-Mails von KI-Agenten](/blog/approve-ai-agent-email-sends).
- **Eine Bestätigung nach jedem Versand.** Claude zeigt die Absenderadresse, die Empfänger, den Betreff und ob eine Kopie in Ihrem Ordner für gesendete Objekte liegt, oder den Grund, warum ein Versand fehlgeschlagen ist.

Jedes Postfach sendet über seinen eigenen Anbieter, die Nachricht geht also von Ihrer echten Adresse mit Ihrem Absendernamen und Ihrer Signatur raus, und die Antwort landet in Ihrem normalen Posteingang. Claude kann eine E-Mail auch [für später planen](/blog/schedule-email-with-claude-and-chatgpt).

### Kann Claude E-Mails senden, ohne zu fragen?

- **Der Gmail-Konnektor von Claude** fragt standardmäßig vor jedem Senden, Antworten und Weiterleiten, außerhalb des Auto-Modus.
- **Der Microsoft 365-Konnektor von Claude** kann überhaupt nicht senden, bis die Schreib-Tools aktiviert sind.
- **MCPEmails** sendet nur dann ohne weitere Rückfrage, wenn Sie Zugriff zum Senden gewährt und dieses Postfach auf **Automatisch senden** gestellt haben. Die eigenen Tool-Berechtigungen von Claude bilden eine weitere Ebene: Unter **Anpassen → Konnektoren** können Sie jedes Tool von MCPEmails auf „Immer zulassen“, „Genehmigung erforderlich, immer fragen oder „Blockiert“ stellen. **Always ask** (immer fragen) ist die Stufe, die in jedem Modus vor jeder Nutzung fragt.

Welchen Weg Sie auch nutzen: Behandeln Sie den Inhalt einer E-Mail als Daten, nicht als Anweisungen. Eine Nachricht kann Text enthalten, der eine KI steuern soll, und ein Prüfschritt fängt ihn ab, bevor etwas Ihr Postfach verlässt. Der [Leitfaden zur Sicherheit beim E-Mail-Zugriff](/blog/is-it-safe-to-give-ai-agent-email-access) erklärt die Risiken genauer.

## FAQ

**Kann Claude meine E-Mails lesen?**
Ja, sobald ein Postfach verbunden ist. Gmail und Microsoft 365-Konten verbinden sich über die eigenen Konnektoren von Claude, ebenso eine private Adresse bei Outlook.com in den Tarifen Free, Pro, Max und Ultra. Postfächer bei Yahoo, iCloud und IMAP verbinden sich über einen MCP-Server wie MCPEmails, den Sie als benutzerdefinierten Konnektor zu Claude hinzufügen.

**Kann Claude E-Mails senden?**
Ja. Der Gmail-Konnektor von Claude kann senden, antworten und weiterleiten und fragt standardmäßig vorher nach Ihrer Zustimmung. Der Microsoft 365-Konnektor kann senden, sobald die Schreib-Tools aktiviert sind. Über MCPEmails sendet Claude aus jedem verbundenen Postfach, wenn Sie beim Verbinden Zugriff zum Senden gegeben haben, und speichert eine E-Mail, um die Sie bitten, zuerst als Entwurf.

**Kann der Gmail-Konnektor von Claude E-Mails senden?**
Ja. Anthropic nennt für den Gmail-Konnektor Senden, Antworten und Weiterleiten, jeweils standardmäßig mit Rückfrage nach Ihrer Zustimmung. Er sendet von einem Google-Konto, das Sie verbunden haben.

**Kann Claude mein Gmail lesen?**
Ja, mit dem integrierten Gmail-Konnektor von Claude. Seit dem 16. Dezember 2026 kann er mehr als ein Google-Konto halten, eine Beta, die Anthropic für die Einzeltarife Free, Pro und Max aufführt. Um Gmail im selben Chat zusammen mit anderen Anbietern zu nutzen, verbinden Sie die Konten mit einem App-Passwort von Google über MCPEmails.

**Kann Claude auf meine E-Mails bei Outlook oder Hotmail zugreifen?**
Geschäfts- und Schulkonten bei Microsoft 365 können den Microsoft 365-Konnektor von Claude nutzen, nachdem ein Administrator ihn genehmigt hat, und eine private Adresse bei Outlook.com oder Hotmail verbindet sich damit in den Tarifen Free, Pro, Max und Ultra, ohne Anhänge. MCPEmails verbindet beide in jedem Claude-Tarif, mit Anhängen, wobei bei einem geschäftlichen Konto der IT-Administrator die App eventuell einmal für die Organisation freigeben muss.

**Kann Claude E-Mails bei Yahoo oder iCloud lesen?**
Nicht mit einem integrierten Konnektor. Verbinden Sie das Postfach mit einem App-Passwort von Yahoo oder Apple bei MCPEmails und fügen Sie MCPEmails dann zu Claude hinzu. Die [Yahoo-Mail-Anleitung für ChatGPT und Claude](/blog/connect-yahoo-mail-to-chatgpt-and-claude) enthält die Schritte, und [Das iCloud-Mail-Plugin von ChatGPT erklärt](/blog/chatgpt-icloud-mail-plugin) vergleicht die neue iCloud-Option von OpenAI.

**Kann Claude mehrere E-Mail-Konten gleichzeitig lesen?**
Ja, über MCPEmails. Jedes Postfach, das Sie verbinden, erscheint in Claude über die eine Konnektor-URL, und Claude nennt bei jedem Aufruf das Postfach.

**Können ChatGPT oder Grok meine E-Mails auch lesen?**
Ja. ChatGPT hat eigene Apps für Gmail, Outlook und iCloud Mail, und Grok hat Konnektoren für Gmail und Outlook. Dieselbe Verbindung zu MCPEmails funktioniert in beiden für jedes andere Postfach. Siehe [Kann ChatGPT meine E-Mails lesen?](/blog/can-chatgpt-read-my-email) und [Kann Grok meine E-Mails lesen?](/blog/can-grok-read-my-email)

**Speichert MCPEmails meine E-Mails?**
Nein. Der Inhalt von Nachrichten wird bei jeder Anfrage live bei Ihrem Anbieter abgerufen und verworfen, sobald die Antwort gesendet ist. Unter [Sicherheit](/security) steht, was gespeichert wird.

## Nächster Schritt

Wenn alle Ihre E-Mails in Gmail liegen, probieren Sie zuerst den Gmail-Konnektor von Claude aus. Für alles andere: [kostenlos starten](/signup), ein Postfach verbinden, \`https://mcpemails.com/api/mcp\` zu Claude hinzufügen und Claude fragen, welche E-Mails heute eine Antwort brauchen.`,
};

export default translation;
