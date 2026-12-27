const translation = {
  title: 'Kann Copilot Gmail lesen? Die Antwort für jeden Copilot',
  description:
    'Ja in der privaten Copilot-App, die einen Gmail-Konnektor hat. Outlook, Microsoft 365 Copilot, Copilot Studio und GitHub Copilot funktionieren jeweils anders.',
  coverAlt:
    'Die Copilot-App, Outlook, Microsoft 365 Copilot und GitHub Copilot neben einem Gmail-Postfach',
  content: `**Ja, die private Copilot-App kann Gmail lesen.** Sie hat einen Gmail-Konnektor, mit Google Kalender und Kontakten, unter Ihrem Profil und dann Connectors. Die anderen Copilots unterscheiden sich: Copilot im neuen Outlook für Windows arbeitet mit einem Gmail-Konto, wenn ein passendes Microsoft-365-Abonnement besteht, Microsoft 365 Copilot im Beruf hängt davon ab, was Ihr Admin freigibt, und GitHub Copilot liest Gmail über einen MCP-Server wie MCPEmails.

**Direkt zu:** [Copilot-App](#die-copilot-app) · [Copilot in Outlook](#copilot-in-outlook) · [Microsoft 365 Copilot](#microsoft-365-copilot-im-beruf) · [Copilot Studio](#copilot-studio) · [GitHub Copilot](#github-copilot) · [Andere Postfächer](#yahoo-icloud-und-andere-postfächer) · [FAQ](#faq)

## Die Copilot-App

**Kurz gesagt: ja, mit Microsofts eigenem Gmail-Konnektor.**

Gemeint ist der Copilot auf copilot.com, in Windows und in den Apps für iPhone und Android, genutzt mit einem privaten Microsoft-Konto. Microsofts [Seite zum Verbinden von Copilot mit anderen Diensten](https://support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services) nennt vier Konnektoren: OneDrive, Outlook.com, Google Drive sowie Gmail mit Google Kalender und Kontakten.

1. Klicken Sie auf Ihr Profil, dann auf **Connectors**.
2. Klicken Sie neben Gmail auf **Connect**, dann auf **Continue to Gmail**, und melden Sie sich bei Google an.
3. Klicken Sie in einem Chat auf die Plus-Schaltfläche, dann auf **Use connectors**, und fragen Sie nach Ihren E-Mails.

Microsoft beschreibt das Finden und Abrufen von E-Mails und Kontaktdaten. Die Seite erwähnt nicht, dass Copilot Gmail-Entwürfe anlegt oder Gmail sendet.

Die Liste ist fest. Die Seite beschreibt keinen Weg, einen weiteren E-Mail-Dienst, eine Serveradresse oder einen eigenen Konnektor hinzuzufügen. MCPEmails lässt sich [der privaten Copilot-App also nicht hinzufügen](/docs/copilot).

## Copilot in Outlook

**Kurz gesagt: ja, für ein Gmail-Konto im neuen Outlook für Windows, mit einem Microsoft-365-Abonnement auf einem passenden Konto.**

Microsofts [Seite zu Konten anderer Anbieter in Outlook](https://support.microsoft.com/en-us/outlook/link-non-microsoft-email-accounts-to-your-existing-microsoft-subscription-for-premium-benefits) sagt, dass Gmail-, Yahoo- und iCloud-Konten Copilot-Funktionen im neuen Outlook für Windows nutzen können. Die Bedingung: Ihr Abonnement von Microsoft 365 Single (Personal), Family oder Premium läuft auf einem Microsoft-Konto mit derselben E-Mail-Adresse wie dieses Postfach.

Zur Einrichtung öffnen Sie **View**, dann **View settings** (oder **File**, dann **Account info**), gehen zu **Accounts**, **Your accounts**, wählen das Konto, klicken auf **Manage** und dann auf **Add Account**.

## Microsoft 365 Copilot im Beruf

**Kurz gesagt: nur, wenn Ihre Organisation einen Weg freigegeben hat.**

Microsoft 365 Copilot ist das Produkt für Beruf, Schule und Uni. Es liest das Outlook-Postfach Ihres Arbeitskontos. Für Gmail enthält Microsofts Plugin-Katalog für Microsoft 365 Copilot ein von Microsoft veröffentlichtes Gmail-Plugin, und ein Admin entscheidet, welche Plugins die Personen in der Organisation nutzen dürfen. Fragen Sie Ihren IT-Administrator, ob es eingeschaltet ist.

## Copilot Studio

**Kurz gesagt: ja, wenn die Person, die den Agenten baut, einen MCP-Server hinzufügt.**

In Copilot Studio baut ein Unternehmen seine eigenen Agenten. Ein Agent kann unter **Tools**, **Add a tool**, **New tool**, **Model Context Protocol** einen MCP-Server erhalten, mit **OAuth 2.0** und **Dynamic discovery** als Anmeldung. Mit MCPEmails als diesem Server erreicht der Agent Gmail und jedes andere verbundene Postfach, und er lässt sich in Teams und Microsoft 365 Copilot veröffentlichen. Auf der [Einrichtungsseite für Copilot Studio](/docs/copilot-studio) steht jeder Schritt.

## GitHub Copilot

**Kurz gesagt: von sich aus nicht, mit einem MCP-Server ja.**

GitHub Copilot ist der Coding-Assistent in VS Code, Visual Studio, der GitHub-Copilot-App und im Terminal. Die Liste der verifizierten Konnektoren von GitHub enthält keinen für Gmail, Yahoo, iCloud oder IMAP-E-Mail. MCP-Server nimmt GitHub Copilot aber an, und MCPEmails ist einer:

1. [Kostenloses Konto bei MCPEmails erstellen](/signup) und unter **Postfächer** mit **Postfach verbinden** Ihr Gmail verbinden. Gmail verbindet sich mit einem [App-Passwort von Google](/connect/gmail).
2. Öffnen Sie in VS Code die Befehlspalette und führen Sie **Chat: Open Customizations** aus. Wählen Sie **MCP Servers**, dann **Add Server (+)**, wählen Sie **HTTP**, fügen Sie \`https://mcpemails.com/api/mcp\` ein und nennen Sie den Server \`mcpemails\`. Wählen Sie **Global**, dann **Copilot Global**.
3. Bestätigen Sie die Anmeldeaufforderung und legen Sie im Browser fest, was Copilot darf: **Nur-Lese-Zugriff**, **Standard** (dazu Entwürfe und Senden) oder **Vollzugriff**.

In der [Copilot CLI](/docs/copilot-cli) sind das zwei Zeilen:

\`\`\`
copilot mcp add --transport http mcpemails https://mcpemails.com/api/mcp
/mcp auth mcpemails
\`\`\`

Die erste Zeile läuft in Ihrer Shell. Die zweite läuft in \`copilot\`, falls \`/mcp\` anzeigt, dass der Server eine Anmeldung braucht.

Zwei Dinge sollten Sie wissen. In Visual Studio sind die Tools eines neuen Servers zunächst ausgeschaltet, schalten Sie sie also ein. In Copilot Business und Enterprise ist die Richtlinie **MCP servers in Copilot** aus, bis ein Admin sie einschaltet. Auf den Einrichtungsseiten für [GitHub Copilot](/docs/github-copilot) und [VS Code](/docs/vscode) steht jeder Schritt.

## Yahoo, iCloud und andere Postfächer

Dieselbe Aufteilung gilt für E-Mails außerhalb von Gmail:

- **Die Copilot-App** verbindet nur Outlook.com und Gmail.
- **Copilot im neuen Outlook für Windows** deckt auch Yahoo- und iCloud-Konten ab, nach der Abonnement-Regel oben. Microsofts Seite nennt diese drei Kontotypen und kein anderes IMAP-Postfach.
- **GitHub Copilot und Copilot Studio** erreichen jedes Postfach, das Sie mit MCPEmails verbinden: [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com](/connect/outlook), [geschäftliches Microsoft 365](/connect/office365), [Fastmail](/connect/fastmail) und jedes Postfach, das [IMAP und SMTP](/connect/imap) spricht, auch mehrere gleichzeitig.

Über MCPEmails werden E-Mails für jede Anfrage live bei Ihrem Anbieter abgerufen und nicht gespeichert. Gespeichert bleiben: die verschlüsselten Zugangsdaten jedes Postfachs und das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht, ein zur Prüfung zurückgehaltener Versand, eine Erinnerung oder das Ausführungsprotokoll der Automatisierungen. Die Daten werden in Stockholm gespeichert.

## Kann Copilot Gmail senden?

Für die Copilot-App beschreibt Microsofts Seite das Finden und Abrufen von E-Mails und erwähnt das Senden nicht.

Über MCPEmails kann Copilot in GitHub Copilot oder in einem Agenten aus Copilot Studio aus jedem verbundenen Postfach senden, und Sie entscheiden, wie weit das geht:

- **Der Zugriff, den Sie gewähren.** Nur-Lese-Zugriff kann weder senden noch Entwürfe anlegen. Standard fügt Entwürfe und Senden hinzu.
- **Zuerst ein Entwurf.** Wenn Sie Copilot bitten, eine E-Mail zu schreiben, weist MCPEmails es an, sie als Entwurf in Ihrem Postfach zu speichern, statt sie zu senden.
- **Eine Versandregel für jedes Postfach.** Wird im Dashboard eingestellt. **Im Chat bestätigen** lässt Copilot Ihnen die E-Mail zeigen und auf Ihr Ja warten. **Vor dem Senden prüfen** hält jedes Senden zurück, bis eine angemeldete Person es freigibt: bei einem privaten Postfach der Inhaber des Postfachs, bei einem Firmenpostfach ein Inhaber oder Admin des Workspace. Copilot kann es nicht selbst freigeben. Siehe [menschliche Freigabe für E-Mails von KI-Agenten](/blog/approve-ai-agent-email-sends).

## FAQ

**Kann Copilot Gmail lesen?**
Die private Copilot-App kann es, über ihren Gmail-Konnektor unter Ihrem Profil und dann Connectors. Copilot im neuen Outlook für Windows kann es, mit einem Microsoft-365-Abonnement auf einem Microsoft-Konto mit derselben Adresse. GitHub Copilot kann es über einen MCP-Server wie MCPEmails.

**Wie verbinde ich Gmail mit Copilot?**
Klicken Sie in der Copilot-App auf Ihr Profil, dann auf Connectors, dann neben Gmail auf Connect, dann auf Continue to Gmail, und melden Sie sich bei Google an.

**Kann Copilot E-Mails aus Gmail senden?**
Microsofts Seite zur Copilot-App beschreibt das Finden und Abrufen von E-Mails und erwähnt das Senden nicht. Über MCPEmails können GitHub Copilot und Agenten aus Copilot Studio aus einem verbundenen Gmail Entwürfe anlegen und senden, wenn Sie Zugriff zum Senden gegeben haben.

**Kann ich der Copilot-App einen eigenen Konnektor oder MCP-Server hinzufügen?**
Nein. Die private Copilot-App hat eine feste Liste von Konnektoren. MCP-Server lassen sich in GitHub Copilot und in Copilot Studio hinzufügen.

**Kann Copilot E-Mails bei Yahoo oder iCloud lesen?**
Copilot im neuen Outlook für Windows kann es, nach derselben Abonnement-Regel wie bei Gmail. Die Copilot-App kann es nicht. GitHub Copilot kann es über MCPEmails.

**Speichert MCPEmails meine E-Mails?**
Nein. Der Inhalt von Nachrichten wird bei jeder Anfrage live bei Ihrem Anbieter abgerufen und verworfen, sobald die Antwort gesendet ist. Unter [Sicherheit](/security) steht, was gespeichert bleibt.

## Nächster Schritt

Für Gmail in der Copilot-App nutzen Sie Microsofts eigenen Konnektor. Für Gmail neben anderen Postfächern in GitHub Copilot oder einem Agenten aus Copilot Studio: [kostenlos starten](/signup), ein Postfach verbinden und \`https://mcpemails.com/api/mcp\` als MCP-Server hinzufügen.`,
};

export default translation;
