const translation = {
  title: 'Mehrere E-Mail-Konten mit Grok verbinden: so geht es',
  description:
    'Die Konnektoren von Grok decken Gmail und Outlook ab. Mehrere Postfächer beliebiger Anbieter in einem Chat fügen Sie über einen Custom Connector hinzu.',
  coverAlt:
    'Grok liest mehrere Postfächer zugleich: Gmail, Outlook, Yahoo, iCloud und eine Firmenadresse per IMAP',
  content: `**Verbinden Sie jedes Postfach mit MCPEmails und fügen Sie MCPEmails dann einmal als Custom Connector zu Grok hinzu.** Grok sieht danach jede verbundene Adresse, ob Gmail, Outlook, Yahoo, iCloud oder ein Firmenpostfach bei einem IMAP-Host, und nennt bei jeder Anfrage das Postfach. Die eigenen Konnektoren von Grok decken nur Gmail und Outlook ab, und die Dokumentation beschreibt nicht, wie man ein zweites Konto derselben Art hinzufügt.

**Direkt zu:** [Die eigenen Konnektoren von Grok](#was-die-eigenen-konnektoren-von-grok-abdecken) · [Einrichtung](#ein-konnektor-für-jedes-postfach) · [Fragen](#über-mehrere-postfächer-fragen) · [Ihre Grenzen](#festlegen-was-grok-sehen-und-senden-darf) · [Grok Bot](#grok-bot) · [Terminal](#grok-im-terminal) · [Teams](#grok-business-und-enterprise) · [FAQ](#faq)

## Was die eigenen Konnektoren von Grok abdecken

Grok hat zwei eigene E-Mail-Konnektoren, beide eingerichtet unter grok.com/connectors:

- **[Gmail und Google Kalender](https://docs.grok.com/grok/connectors/gmail-google-calendar).** Meldet sich mit einem Google-Konto an.
- **[Outlook Mail und Kalender](https://docs.grok.com/grok/connectors/outlook).** Die Dokumentation von Grok beschreibt die Anmeldung mit einem Microsoft-Arbeits- oder Schulkonto.

Keine der beiden Seiten beschreibt, wie man ein zweites Postfach derselben Art verbindet. Für Grok Bot heißt es in der Dokumentation derzeit, dass seine Gmail-App jeweils ein Postfach hält, und das kann sich ändern. Grok hat keinen eigenen Konnektor für Yahoo Mail, iCloud Mail oder ein allgemeines IMAP-Postfach.

Zwei Gmail-Konten, ein Gmail neben einem Yahoo oder eine private Adresse neben info@ und sales@ brauchen also einen anderen Weg.

## Ein Konnektor für jedes Postfach

MCPEmails ist ein gehosteter MCP-Server für E-Mails. Jedes Postfach wird einmal damit verbunden, und Grok erreicht alle über einen Custom Connector.

1. [Kostenloses Konto bei MCPEmails erstellen](/signup).
2. Klicken Sie unter **Postfächer** einmal pro Postfach auf **Postfach verbinden**: [Gmail](/connect/gmail) mit einem App-Passwort von Google, [Outlook.com](/connect/outlook) und [geschäftliches Microsoft 365](/connect/office365) mit Anmeldung bei Microsoft, [Yahoo Mail](/connect/yahoo) und [iCloud Mail](/connect/icloud) mit einem App-Passwort und jedes andere Postfach mit seinen Einstellungen für [IMAP und SMTP](/connect/imap).
3. Öffnen Sie, bei Grok angemeldet, \`grok.com/connectors\` in einem Browser. Klicken Sie auf **New Connector**, dann auf **Custom**.
4. Tragen Sie im Formular **Custom Connector** MCPEmails als **Name** ein und fügen Sie \`https://mcpemails.com/api/mcp\` als **Server URL** ein. Lassen Sie **Headers** leer und klicken Sie auf **Add MCP**.
5. Ein Pop-up öffnet die Anmeldung bei MCPEmails. Wählen Sie **Alle Postfächer** oder **Bestimmte Postfächer** und den Zugriff, den Grok bekommt: **Nur-Lese-Zugriff**, **Standard** (dazu Entwürfe und Senden) oder **Vollzugriff** (dazu Planen, Ordner und Löschen).

Laut der Dokumentation von Grok stehen Konnektoren, auch eigene, allen Grok-Nutzern zur Verfügung. Grok hat keinen Link, der dieses Formular ausfüllt, und die Dokumentation nennt die Schritte für den Custom Connector für grok.com im Browser. Fügen Sie ihn also dort hinzu.

Wie viele Postfächer möglich sind, hängt von Ihrem MCPEmails-Tarif ab: Ein Postfach ist kostenlos, Personal verbindet drei und Pro bis zu zehn.

## Über mehrere Postfächer fragen

Nennen Sie nach dem Verbinden das Postfach in Ihrer Frage, oder fragen Sie nach allen:

- „Welche Postfächer habe ich?“
- „Was ist seit Freitag in sales@ und in meinem Yahoo angekommen?“
- „Durchsuche jedes Postfach nach der Rechnung des Hosting-Anbieters.“
- „Entwirf eine Antwort von meiner Arbeitsadresse, nicht von Gmail.“

Grok listet zuerst die verbundenen Adressen auf und nennt bei jeder Anfrage eine. Eine Antwort geht also aus dem Postfach hinaus, in dem die Nachricht angekommen ist, über den eigenen Anbieter dieses Postfachs, mit dessen Absendernamen und Signatur.

## Festlegen, was Grok sehen und senden darf

- **Welche Postfächer.** Mit **Bestimmte Postfächer** sieht Grok nur die, bei denen Sie den Haken gesetzt haben. **Alle Postfächer** schließt Postfächer ein, die Sie später hinzufügen.
- **Wie viel Zugriff.** Nur-Lese-Zugriff kann weder senden noch Entwürfe anlegen. Standard fügt Entwürfe und Senden hinzu. Vollzugriff fügt Planen, Ordner und Löschen hinzu.
- **Zuerst ein Entwurf.** Wenn Sie Grok bitten, eine E-Mail zu schreiben, weist MCPEmails es an, sie als Entwurf in Ihrem Postfach zu speichern, statt sie zu senden.
- **Eine Versandregel für jedes Postfach.** Im Dashboard lässt **Im Chat bestätigen** Grok Ihnen die E-Mail zeigen und auf Ihr Ja warten. **Vor dem Senden prüfen** hält jedes Senden aus diesem Postfach zurück, bis eine angemeldete Person es freigibt: bei einem privaten Postfach der Inhaber des Postfachs, bei einem Firmenpostfach ein Inhaber oder Admin des Workspace. Eine gemeinsame Adresse kann auf Freigabe warten, während Ihre eigene es nicht tut. Siehe [menschliche Freigabe für E-Mails von KI-Agenten](/blog/approve-ai-agent-email-sends).

E-Mails werden für jede Anfrage live bei Ihrem Anbieter abgerufen und nicht gespeichert. Gespeichert bleiben: die verschlüsselten Zugangsdaten jedes Postfachs und das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht, ein zur Prüfung zurückgehaltener Versand, eine Erinnerung oder das Ausführungsprotokoll der Automatisierungen. Die Daten werden in Stockholm gespeichert.

## Grok Bot

Grok Bot ist ein eigenes Produkt neben dem Grok-Chat, in den Tarifen Premium, Super und Ultra. Manchen anderen Konten wird ein Testguthaben angeboten. Er nimmt denselben Konnektor an. Auf der [Einrichtungsseite für Grok Bot](/docs/grok-bot) steht jeder Schritt.

- **Desktop-App:** Wählen Sie **Connect apps**, dann **Add a custom connector**. Tragen Sie MCPEmails als **Name** ein, stellen Sie **Type** auf **Remote HTTPS**, fügen Sie \`https://mcpemails.com/api/mcp\` als **Server URL** ein und klicken Sie auf **Add plugin**. Klicken Sie dann auf **Authenticate** und melden Sie sich an.
- **Smartphone:** Bitten Sie den Bot, den MCP-Server über seine URL hinzuzufügen, tippen Sie dann auf **Authorize** und melden Sie sich an.
- **Mit einem Link:** [Dieser Prompt-Link](https://cursor.com/grok-bot/link/v1/prompt?text=Add%20this%20MCP%20server%20as%20a%20custom%20connector%20named%20MCPEmails%3A%20https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) öffnet eine Seite mit einer Schaltfläche, die Grok Bot mit der Bitte als vorbereiteter Nachricht öffnet. Es wird nichts gesendet, bevor Sie die Nachricht senden, und der Link setzt die Grok-Bot-App und einen primären Bot voraus.

In einem Team kann die MCP-Richtlinie eines Admins einen Server sperren. Fragen Sie also den Admin, wenn der Konnektor nicht erscheint.

Grok Bot auf einem Mac kann auch die Mail-App auf diesem Mac lesen, iCloud Mail eingeschlossen, solange der Mac eingeschaltet ist. MCPEmails ist gehostet und funktioniert deshalb auch, wenn jeder Computer aus ist, sowie unter Windows und auf Smartphones.

## Grok im Terminal

Grok Build, das Coding-Tool, fügt den Server mit einem Befehl hinzu:

\`\`\`
grok mcp add --transport http mcpemails https://mcpemails.com/api/mcp
\`\`\`

Starten Sie dann \`grok\`, geben Sie \`/mcps\` ein, wählen Sie den Server und drücken Sie \`i\`, um sich anzumelden.

## Grok Business und Enterprise

In Team-Tarifen fügt zuerst ein Admin den Konnektor hinzu: Öffnen Sie unter console.x.ai **Grok Business**, **Connectors**, **+ Add Connector**, dann **Other**. Danach verbindet sich jedes Mitglied und meldet sich mit seinem eigenen MCPEmails-Konto an. So erreicht jede Person ihre eigenen Postfächer.

## FAQ

**Kann Grok mehr als ein E-Mail-Konto verbinden?**
Ja, über einen MCPEmails-Konnektor, der jedes Postfach enthält, das Sie verbinden. Die Seiten zu den eigenen Konnektoren von Grok für Gmail und Outlook beschreiben nicht, wie man ein zweites Konto hinzufügt.

**Kann Grok zwei Gmail-Konten gleichzeitig nutzen?**
Über MCPEmails ja: Verbinden Sie jedes Gmail-Konto mit seinem eigenen App-Passwort von Google, und beide erscheinen in Grok über den einen Konnektor.

**Kann Grok E-Mails bei Yahoo oder iCloud lesen?**
Nicht mit einem eigenen Konnektor. Beide verbinden sich mit einem App-Passwort mit MCPEmails und erscheinen dann in Grok neben Ihren anderen Postfächern. Siehe [Yahoo Mail in Grok](/connect/yahoo/grok) und [iCloud Mail in Grok](/connect/icloud/grok).

**Funktioniert das im kostenlosen Grok-Tarif?**
Laut der Dokumentation von Grok stehen Konnektoren, auch eigene, allen Grok-Nutzern zur Verfügung. Grok Bot braucht einen Tarif Premium, Super oder Ultra oder ein Testguthaben.

**Woher weiß Grok, aus welchem Postfach gesendet werden soll?**
Jede Anfrage nennt ein Postfach. Sagen Sie Grok, welche Adresse es nutzen soll, oder lassen Sie es aus dem Postfach antworten, in dem die Nachricht angekommen ist.

**Kann ich ein Postfach aus Grok heraushalten?**
Ja. Wählen Sie Bestimmte Postfächer, wenn Sie sich aus Grok bei MCPEmails anmelden, und lassen Sie bei diesem Postfach den Haken weg.

**Können ChatGPT oder Claude dieselben Postfächer nutzen?**
Ja. Dasselbe MCPEmails-Konto funktioniert in [ChatGPT](/docs/chatgpt), [Claude](/docs/claude) und anderen MCP-Clients. Für Grok allein siehe [Kann Grok meine E-Mails lesen?](/blog/can-grok-read-my-email)

## Nächster Schritt

[Kostenlos starten](/signup), das erste Postfach verbinden, \`https://mcpemails.com/api/mcp\` unter grok.com/connectors als Custom Connector hinzufügen und Grok fragen, welche Postfächer es sieht.`,
};

export default translation;
