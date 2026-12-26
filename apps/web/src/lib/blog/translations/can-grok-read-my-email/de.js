const translation = {
  title: 'Kann Grok meine E-Mails lesen? Gmail, Outlook',
  description:
    'Ja. Die Konnektoren von Grok für Gmail und Outlook lesen E-Mails und können senden. Yahoo, iCloud, IMAP und mehrere Postfächer verbinden Sie als MCP-Konnektor.',
  coverAlt:
    'Grok liest und sendet E-Mails aus Postfächern bei Gmail, Outlook, iCloud, Yahoo und IMAP',
  content: `**Ja, Grok kann Ihre E-Mails lesen.** Grok hat integrierte Konnektoren für Gmail und für Outlook, eingerichtet unter grok.com/connectors, und beide lesen ganze Nachrichten samt Anhängen. Beide können Entwürfe anlegen, und beide können senden, antworten und weiterleiten; laut xAI startet die Gmail-Verbindung schreibgeschützt, bis Schreibberechtigungen eingeschaltet werden. Für Yahoo, iCloud, ein Firmenpostfach bei einem IMAP-Host oder mehrere Anbieter in einem Chat fügen Sie einen MCP-Server wie MCPEmails als Custom Connector hinzu. xAI sagt, Konnektoren stünden allen Grok-Nutzern zur Verfügung.

Diese Seite klärt, welcher Fall auf Sie zutrifft. Die Angaben zu Grok stammen aus der eigenen Dokumentation von xAI, gelesen am 7. Dezember 2026, und jeder Abschnitt verlinkt die Seite, auf die er sich stützt.

**Direkt zu:** [Gmail](#gmail-der-eigene-konnektor-von-grok) · [Outlook](#outlook-der-eigene-konnektor-von-grok) · [Was sie nicht abdecken](#was-die-integrierten-konnektoren-nicht-abdecken) · [MCPEmails](#wie-mcpemails-die-lücke-schließt) · [Senden](#kann-grok-e-mails-senden) · [FAQ](#faq)

## Gmail: der eigene Konnektor von Grok

Der [Konnektor für Gmail und Google Kalender](https://docs.grok.com/grok/connectors/gmail-google-calendar) von xAI meldet sich mit Ihrem Google-Konto an. Laut xAI gilt:

- **Lesen und suchen.** Grok liest ganze Nachrichten mit Text, Headern und Anhängen und sucht mit den eigenen Operatoren von Gmail wie \`from:\` und \`has:attachment\`.
- **Entwürfe**, die Sie vor dem Senden prüfen.
- **Senden, antworten und weiterleiten**, sobald Schreibberechtigungen aktiviert sind.

Wo er an Grenzen stößt: xAI sagt, die Basisverbindung sei schreibgeschützt, und Schreiben und Senden würden von den Administratoren Ihrer Organisation schrittweise eingeschaltet. Die Seite sagt nicht, wie das bei einem privaten Google-Konto funktioniert, und erwähnt nicht, ein zweites zu verbinden.

## Outlook: der eigene Konnektor von Grok

Der [Konnektor für Outlook Mail und Kalender](https://docs.grok.com/grok/connectors/outlook) durchsucht Ihr Postfach, liest ganze Nachrichten mit Anhängen, schreibt Entwürfe mit An, Cc und Bcc und kann senden, allen antworten und weiterleiten. Er kann auch eine Datei, die Grok erstellt hat, an einen Entwurf anhängen.

Die Seite von xAI beschreibt die Anmeldung mit einem Microsoft-Arbeits- oder Schulkonto und sagt, manche Organisationen bräuchten zuerst die Freigabe der App durch einen Azure-AD-Administrator. Sie sagt nicht, ob eine private Adresse bei Outlook.com oder Hotmail funktioniert.

## Was die integrierten Konnektoren nicht abdecken

- **Yahoo Mail und AOL.**
- **iCloud Mail.**
- **Firmenpostfächer bei einem IMAP-Host**: Fastmail, Zoho Mail, IONOS, STRATO, ein cPanel-Hoster oder Ihr eigener Server.
- **Private Adressen bei Outlook.com und Hotmail**, soweit xAI es dokumentiert.
- **Mehrere Anbieter in einer Antwort**, sodass eine einzige Frage ein Gmail-Konto, ein Yahoo-Konto und info@ zusammen durchsucht.

## Wie MCPEmails die Lücke schließt

MCPEmails ist ein gehosteter MCP-Server für E-Mails. Sie verbinden jedes Postfach einmal damit, und Grok erreicht alle über einen Custom Connector: Gmail mit einem App-Passwort von Google, [Outlook.com und Microsoft 365](/connect/outlook) mit Anmeldung bei Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (oder per Fastmail-Anmeldung), Zoho (oder per Zoho-Anmeldung) und Yandex mit einem App-Passwort und jedes Postfach, das [IMAP und SMTP](/connect/imap) spricht.

### In Grok hinzufügen

1. [Kostenloses Konto bei MCPEmails erstellen](/signup) und unter **Postfächer** mit **Postfach verbinden** ein Postfach hinzufügen.
2. Rufen Sie in einem Browser \`grok.com/connectors\` auf, klicken Sie auf **New Connector**, dann auf **Custom**, und geben Sie \`https://mcpemails.com/api/mcp\` als MCP-Server-URL ein.
3. Melden Sie sich bei MCPEmails an, wenn Grok danach fragt, und legen Sie fest, wie viel Zugriff Grok bekommt: **Nur-Lese-Zugriff**, **Standard** (dazu Entwürfe und Senden) oder **Vollzugriff** (dazu Planen, Ordner und Löschen). Grok registriert sich selbst per OAuth, es muss also kein API-Schlüssel eingefügt werden.

Bei Grok Business und Enterprise fügt zuerst ein Team-Admin den Server in der xAI-Konsole hinzu; jedes Mitglied meldet sich dann mit seinem eigenen MCPEmails-Konto an. Die [Einrichtungsseite für Grok](/docs/grok) hat die Schritte für Admins.

Was Sie über die integrierten Konnektoren hinaus bekommen:

- **Mehrere Postfächer in einem Chat.** Grok ruft \`inbox_list\` auf, sieht jede verbundene Adresse und nennt bei jedem Aufruf das Postfach.
- **Planen und organisieren.** Grok kann einen Versand für später planen und E-Mails verschieben, kennzeichnen, archivieren oder löschen, sobald Sie Vollzugriff geben.
- **Anhänge lesen**, etwa eine PDF-, Word- oder Excel-Datei, ohne dass MCPEmails sie aufbewahrt.
- **Dieselben Postfächer anderswo.** Dieselbe Verbindung funktioniert in [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), Cursor und anderen MCP-Clients.

E-Mails werden für jede Anfrage live bei Ihrem Anbieter abgerufen und nicht gespeichert. Gespeichert bleiben: die verschlüsselten Zugangsdaten jedes Postfachs und das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht, ein zur Prüfung zurückgehaltener Versand, eine Erinnerung oder das Ausführungsprotokoll der Automatisierungen.

## Kann Grok E-Mails senden?

Ja. Der Gmail-Konnektor von Grok sendet, antwortet und leitet weiter, sobald Schreibberechtigungen aktiviert sind, und sein Outlook-Konnektor sendet, antwortet allen und leitet weiter.

Über MCPEmails sendet Grok aus jedem verbundenen Postfach über den eigenen Anbieter dieses Postfachs, und Sie entscheiden, wie weit das geht:

- **Der Zugriff, den Sie gewähren.** Nur-Lese-Zugriff kann weder senden noch Entwürfe anlegen. Standard fügt Entwürfe und Senden hinzu. Sie können die Verbindung auch auf einige Ihrer Postfächer beschränken.
- **Zuerst ein Entwurf.** Wenn Sie Grok bitten, eine E-Mail zu schreiben, weist MCPEmails es an, sie als Entwurf in Ihrem Postfach zu speichern, statt sie zu senden.
- **Eine Versandregel für jedes Postfach.** Wird im Dashboard eingestellt. **Im Chat bestätigen** lässt Grok Ihnen die E-Mail zeigen und auf Ihr Ja warten. **Vor dem Senden prüfen** hält jedes Senden zurück, bis eine angemeldete Person es freigibt: bei einem privaten Postfach der Inhaber des Postfachs, bei einem Firmenpostfach ein Inhaber oder Admin des Workspace. Grok kann es nicht selbst freigeben. Siehe [menschliche Freigabe für E-Mails von KI-Agenten](/blog/approve-ai-agent-email-sends).

Behandeln Sie den Text in einer E-Mail als Daten, nicht als Anweisungen: Eine Nachricht kann so geschrieben sein, dass sie eine KI steuert, und ein Prüfschritt fängt das ab, bevor etwas Ihr Postfach verlässt.

## FAQ

**Kann Grok meine E-Mails lesen?**
Ja. Gmail und Outlook verbinden sich über die eigenen Konnektoren von Grok unter grok.com/connectors. Yahoo, iCloud, IMAP-Postfächer und mehrere Anbieter zugleich verbinden sich über einen MCP-Server wie MCPEmails, hinzugefügt als Custom Connector.

**Kann Grok E-Mails senden?**
Ja. Der Gmail-Konnektor von Grok kann senden, antworten und weiterleiten, sobald Schreibberechtigungen aktiviert sind, und sein Outlook-Konnektor kann senden, allen antworten und weiterleiten. Über MCPEmails sendet Grok aus jedem verbundenen Postfach, wenn Sie Zugriff zum Senden gegeben haben.

**Welche Grok-Tarife unterstützen Konnektoren?**
xAI sagt, Konnektoren stünden allen Grok-Nutzern zur Verfügung. Bei Grok Business und Enterprise stellt ein Team-Admin einen Konnektor bereit, bevor Mitglieder ihn nutzen können.

**Kann ich in der Grok-App auf dem Handy einen Custom MCP Connector hinzufügen?**
xAI dokumentiert die Schritte nur unter grok.com/connectors, fügen Sie den Konnektor also in einem Browser hinzu.

**Braucht Grok einen API-Schlüssel für MCPEmails?**
Nein. Grok führt die OAuth-Anmeldung durch, wenn Sie den Konnektor hinzufügen, es wird also nichts Geheimes in Grok eingefügt.

**Können ChatGPT oder Claude meine E-Mails auch lesen?**
Ja. Siehe [Kann ChatGPT meine E-Mails lesen?](/blog/can-chatgpt-read-my-email) und [Kann Claude meine E-Mails lesen?](/blog/can-claude-read-my-email)

## Nächster Schritt

Wenn alle Ihre E-Mails bei Gmail oder in einem geschäftlichen Outlook-Konto liegen, probieren Sie zuerst den eigenen Konnektor von Grok aus. Für alles andere: [kostenlos starten](/signup), ein Postfach verbinden, \`https://mcpemails.com/api/mcp\` in Grok als Custom Connector hinzufügen und Grok fragen, welche E-Mails heute eine Antwort brauchen.`,
};

export default translation;
