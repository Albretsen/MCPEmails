const translation = {
  title: 'Kann Perplexity meine E-Mails lesen und senden?',
  description:
    'Ja. Perplexity hat Konnektoren für Gmail und Outlook, die lesen und senden. Yahoo, iCloud und IMAP verbinden Sie im Bezahltarif als Custom Connector.',
  coverAlt:
    'Perplexity liest und sendet E-Mails aus Postfächern bei Gmail, Outlook, Yahoo, iCloud und IMAP',
  content: `**Ja. Perplexity liest und sendet E-Mails über seine eigenen Konnektoren für Gmail und Outlook.** Yahoo, iCloud, Fastmail oder ein Firmenpostfach bei einem IMAP-Host brauchen einen Custom Connector wie MCPEmails, den Perplexity in den Tarifen Pro, Max und Enterprise erlaubt. Der ältere Email Assistant von Perplexity ist eine eigene Funktion, und laut Hilfecenter wird er bald eingestellt.

**Direkt zu:** [Gmail und Outlook](#gmail-und-outlook-die-eigenen-konnektoren-von-perplexity) · [Email Assistant](#der-email-assistant-wird-eingestellt) · [Was fehlt](#wofür-perplexity-keinen-konnektor-hat) · [MCPEmails hinzufügen](#jedes-postfach-als-custom-connector-hinzufügen) · [Senden](#kann-perplexity-e-mails-senden) · [FAQ](#faq)

## Gmail und Outlook: die eigenen Konnektoren von Perplexity

Perplexity führt seine Konnektoren auf der [Seite Plugins](https://www.perplexity.ai/plugins) auf. Zwei davon sind für E-Mail:

- **Gmail**, zusammen mit Google Kalender. Der Eintrag umfasst das Lesen und Durchsuchen von E-Mails, Entwürfe, Labels und das Senden.
- **Outlook.** Der Eintrag hat Tools, die E-Mails lesen, und Tools, die schreiben, das Senden eingeschlossen.

Um einen zu nutzen, öffnen Sie **Plugins**, wählen den Konnektor und klicken auf **Connect**. Klicken Sie in einem Thread auf **+**, dann auf **Use a plugin**, und wählen Sie ihn aus. Liegen Ihre E-Mails in einem einzigen Gmail- oder Outlook-Konto, beginnen Sie dort.

## Der Email Assistant wird eingestellt

Der Email Assistant ist eine eigene Funktion neben den Konnektoren. Der [Hilfeartikel von Perplexity zum Email Assistant](https://www.perplexity.ai/help-center/en/articles/12691905-email-assistant-troubleshooting) trägt jetzt den Hinweis, dass der Email Assistant bald eingestellt wird. Der Artikel nennt kein Datum und keinen Ersatz. Er sagt auch, dass der Assistent nur den Posteingang und einen Teil der gesendeten E-Mails liest.

Wenn Sie sich heute auf den Email Assistant verlassen, ist ein Konnektor der andere Weg, Perplexity Ihre E-Mails zu geben: der eigene für Gmail und Outlook, ein Custom Connector für jedes andere Postfach.

## Wofür Perplexity keinen Konnektor hat

Der Katalog von Perplexity hat keinen Eintrag für Yahoo, iCloud, Fastmail oder IMAP. Perplexity hat also keinen eigenen Konnektor für:

- **Yahoo Mail und AOL.**
- **iCloud Mail.**
- **Fastmail** und E-Mails mit eigener Domain bei einem allgemeinen IMAP-Host wie IONOS, STRATO, einem cPanel-Hoster oder Ihrem eigenen Server.
- **Mehrere Postfächer verschiedener Anbieter hinter einer Verbindung**, sodass eine einzige Frage info@, Ihre eigene Adresse und ein privates Konto zusammen durchsucht.

## Jedes Postfach als Custom Connector hinzufügen

MCPEmails ist ein gehosteter MCP-Server für E-Mails. Sie verbinden jedes Postfach einmal damit und fügen ihn dann in Perplexity als Custom Connector hinzu. Der [Hilfeartikel von Perplexity zu Custom Connectors](https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors) nennt die Schritte, und die Seite zur Fehlerbehebung sagt, dass ein Custom Connector einen Tarif **Pro, Max oder Enterprise** braucht. Ein kostenloses Konto kann keinen hinzufügen.

Die Server-URL lautet:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

1. [Kostenloses Konto bei MCPEmails erstellen](/signup) und unter **Postfächer** mit **Postfach verbinden** ein Postfach hinzufügen.
2. Melden Sie sich zuerst bei Ihrem kostenpflichtigen Perplexity-Konto an. Abgemeldet zeigt die Seite Plugins keine Schaltfläche **Add custom**.
3. Öffnen Sie [perplexity.ai/plugins](https://www.perplexity.ai/plugins), wählen Sie **Add custom**, dann **Add MCP connector**. Bietet der Dialog Remote und Local an, wählen Sie **Remote**.
4. Tragen Sie MCPEmails als **Name** ein und fügen Sie die URL als **MCP server URL** ein. Setzen Sie den Haken beim Hinweis zu den Risiken von Custom Connectors und klicken Sie auf **Add as plugin**. Manche Konten sehen hier **Add**.
5. Klicken Sie auf der Seite des Plugins auf **Connect**, melden Sie sich bei MCPEmails an und legen Sie fest, wie viel Zugriff Perplexity bekommt: **Nur-Lese-Zugriff**, **Standard** (dazu Entwürfe und Senden) oder **Vollzugriff** (dazu Planen, Ordner und Löschen).
6. Klicken Sie in einem neuen Thread auf **+**, dann auf **Use a plugin**, und wählen Sie MCPEmails, oder tippen Sie \`@MCPEmails\`. Fragen Sie dann nach Ihren E-Mails.

Kein Link kann dieses Formular für Sie ausfüllen, Name und URL werden also von Hand getippt oder eingefügt. In einem Enterprise-Tarif können Mitglieder einen Custom Connector nur hinzufügen, wenn ein Admin **Allow members to add custom connectors** eingeschaltet hat. Standardmäßig ist das aus.

Die Seite Plugins gibt es auch in den Smartphone-Apps von Perplexity, die Hilfeseiten beschreiben das Hinzufügen eines Custom Connectors aber nur für das Web und die Mac-App. Fügen Sie ihn an einem Computer hinzu. Die [Einrichtungsseite für Perplexity](/docs/perplexity) behandelt jeden Bildschirm.

### Aus dem Terminal

Das Kommandozeilenprogramm von Perplexity kann denselben Konnektor hinzufügen:

\`\`\`
perplexity computer connectors create "MCPEmails" --url https://mcpemails.com/api/mcp
perplexity computer connectors connect "MCPEmails"
\`\`\`

### Was MCPEmails ergänzt

- **Jeder Anbieter.** [Yahoo Mail](/connect/yahoo) und [iCloud Mail](/connect/icloud) mit einem App-Passwort, [Outlook.com](/connect/outlook) und [geschäftliches Microsoft 365](/connect/office365) mit Anmeldung bei Microsoft, [Gmail](/connect/gmail) mit einem App-Passwort von Google, [Fastmail](/connect/fastmail) und jedes Postfach, das [IMAP und SMTP](/connect/imap) spricht.
- **Mehrere Postfächer in einem Thread.** Jede verbundene Adresse steht über den einen Konnektor zur Verfügung, und Perplexity nennt bei jeder Anfrage das Postfach.
- **Zugriff, den Sie festlegen.** Nur-Lese-Zugriff, Standard oder Vollzugriff, beschränkt auf die Postfächer, die Sie auswählen, mit einem Prüfschritt pro Postfach, bevor etwas gesendet wird.
- **Dieselben Postfächer in anderen Apps.** Eine Einrichtung funktioniert auch in [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) und [Grok](/docs/grok).

E-Mails werden für jede Anfrage live bei Ihrem Anbieter abgerufen und nicht gespeichert. Gespeichert bleiben: die verschlüsselten Zugangsdaten jedes Postfachs und das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht, ein zur Prüfung zurückgehaltener Versand, eine Erinnerung oder das Ausführungsprotokoll der Automatisierungen. Die Daten werden in Stockholm gespeichert.

## Kann Perplexity E-Mails senden?

Ja. Die Einträge von Perplexity für Gmail und Outlook umfassen beide das Senden.

Über MCPEmails sendet Perplexity aus jedem verbundenen Postfach über den eigenen Anbieter dieses Postfachs, und Sie entscheiden, wie weit das geht:

- **Der Zugriff, den Sie gewähren.** Nur-Lese-Zugriff kann weder senden noch Entwürfe anlegen. Standard fügt Entwürfe und Senden hinzu.
- **Zuerst ein Entwurf.** Wenn Sie Perplexity bitten, eine E-Mail zu schreiben, weist MCPEmails es an, sie als Entwurf in Ihrem Postfach zu speichern, statt sie zu senden.
- **Eine Versandregel für jedes Postfach.** Wird im Dashboard eingestellt. **Im Chat bestätigen** lässt Perplexity Ihnen die E-Mail zeigen und auf Ihr Ja warten. **Vor dem Senden prüfen** hält jedes Senden zurück, bis eine angemeldete Person es freigibt: bei einem privaten Postfach der Inhaber des Postfachs, bei einem Firmenpostfach ein Inhaber oder Admin des Workspace. Perplexity kann es nicht selbst freigeben. Siehe [menschliche Freigabe für E-Mails von KI-Agenten](/blog/approve-ai-agent-email-sends).

Behandeln Sie den Text in einer E-Mail als Daten, nicht als Anweisungen: Eine Nachricht kann so geschrieben sein, dass sie eine KI steuert, und ein Prüfschritt fängt das ab, bevor etwas Ihr Postfach verlässt.

## FAQ

**Kann Perplexity meine E-Mails lesen?**
Ja. Gmail und Outlook verbinden sich über die eigenen Konnektoren von Perplexity auf der Seite Plugins. Yahoo, iCloud, Fastmail und andere IMAP-Postfächer verbinden sich über einen Custom Connector wie MCPEmails, in einem Tarif Pro, Max oder Enterprise.

**Kann Perplexity E-Mails senden?**
Ja. Die Einträge von Perplexity für Gmail und Outlook umfassen das Senden. Über MCPEmails sendet Perplexity aus jedem verbundenen Postfach, wenn Sie Zugriff zum Senden gegeben haben.

**Wird der Email Assistant von Perplexity abgeschaltet?**
Laut Hilfecenter von Perplexity wird der Email Assistant bald eingestellt. Es nennt kein Datum und keinen Ersatz.

**Kann Perplexity E-Mails bei Yahoo oder iCloud lesen?**
Nicht mit einem eigenen Konnektor. Verbinden Sie das Postfach mit einem App-Passwort von Yahoo oder Apple mit MCPEmails und fügen Sie MCPEmails dann als Custom Connector hinzu.

**Kann ich im kostenlosen Perplexity-Tarif einen Custom Connector hinzufügen?**
Nein. Perplexity beschränkt Custom Connectors auf Pro, Max und Enterprise.

**Braucht Perplexity einen API-Schlüssel für MCPEmails?**
Nein. Perplexity führt die OAuth-Anmeldung durch, wenn Sie auf Connect klicken, es wird also nichts Geheimes in Perplexity eingefügt.

**Speichert MCPEmails meine E-Mails?**
Nein. Der Inhalt von Nachrichten wird bei jeder Anfrage live bei Ihrem Anbieter abgerufen und verworfen, sobald die Antwort gesendet ist. Unter [Sicherheit](/security) steht, was gespeichert bleibt.

## Nächster Schritt

Wenn alle Ihre E-Mails in einem einzigen Gmail- oder Outlook-Konto liegen, probieren Sie zuerst den eigenen Konnektor von Perplexity aus. Für alles andere: [kostenlos starten](/signup), ein Postfach verbinden, \`https://mcpemails.com/api/mcp\` in Perplexity als Custom Connector hinzufügen und fragen, welche E-Mails heute eine Antwort brauchen.`,
};

export default translation;
