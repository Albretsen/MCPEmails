const translation = {
  title: 'E-Mail in 2 Minuten mit einem KI-Agenten verbinden',
  description:
    'Verbinden Sie Ihre E-Mail in unter 2 Minuten mit einem KI-Agenten: Einrichtung für Gmail, Outlook, iCloud, Fastmail und IMAP über MCP. Nichts wird gespeichert.',
  coverAlt:
    'E-Mail in unter 2 Minuten mit einem KI-Agenten verbinden: Gmail, Outlook, iCloud, Fastmail und IMAP über MCP',
  content: `Sie verbinden Ihre E-Mail in zwei Schritten mit einem KI-Agenten: Postfach im Dashboard von MCPEmails verbinden, dann Ihren Agenten auf eine einzige Endpunkt-URL ausrichten. Mit einem OAuth-fähigen Client wie claude.ai war es das. Kein Code, kein SDK, und die E-Mails, die Ihr Agent liest, werden nicht gespeichert: Jeder Lesevorgang geht live an Ihren Anbieter und wird verworfen, sobald der Agent die Daten hat.

Dies ist die Schnellanleitung. Wählen Sie unten Ihren Anbieter, folgen Sie den vier oder fünf Schritten, und Claude (oder Cursor oder ein eigenes Skript) liest und sendet echte E-Mails, ungefähr in der Zeit, die Sie brauchen, um diesen Absatz zweimal zu lesen. Für die ausführliche Version zu „Was ist das, und ist es sicher?“ beginnen Sie mit dem [vollständigen Leitfaden zum E-Mail-Zugriff für Ihren KI-Agenten](/blog/how-to-give-your-ai-agent-email-access).

## Der Schritt, den alle Anbieter teilen: Client verbinden

Bevor Sie sich um einen Anbieter kümmern, legen Sie fest, wie Ihr KI-Agent mit MCPEmails spricht. Es gibt zwei Wege, und beide nutzen denselben Endpunkt und dieselben Tools.

**Weg A: OAuth-Client (claude.ai, Claude Desktop, Cursor).** Kein API-Schlüssel. Sie fügen eine URL ein und bestätigen eine Anmeldung:

1. Gehen Sie in claude.ai zu **Anpassen → Konnektoren**, klicken Sie auf **+ Hinzufügen** und dann auf **Benutzerdefinierten Konnektor hinzufügen**.
2. Geben Sie einen Namen ein, fügen Sie den Endpunkt \`https://mcpemails.com/api/mcp\` ein und klicken Sie dann auf **Weiter** und **Hinzufügen**.
3. Melden Sie sich bei Ihrem MCPEmails-Konto an und wählen Sie auf dem Zustimmungsbildschirm, wie viel Zugriff Claude bekommt: **Nur-Lese-Zugriff**, **Standard** (dazu Senden und Entwürfe) oder **Vollzugriff** (dazu Planen, Ordner und Löschen).

Das ist die gesamte Client-Seite. Tokens sind genau auf das beschränkt, was Sie genehmigt haben, und Sie können die Verbindung mit einem Klick im Dashboard widerrufen. Die Vor- und Nachteile im Detail stehen in [OAuth oder API-Schlüssel für den E-Mail-Zugriff von KI](/blog/oauth-vs-api-keys-ai-email-access). Eine Anleitung für einen bestimmten Client finden Sie unter [Claude mit Ihrer E-Mail verbinden](/blog/connect-claude-to-email) und [ChatGPT mit Ihrer E-Mail verbinden](/blog/connect-chatgpt-to-email).

**Weg B: Client mit API-Schlüssel (Cline, JetBrains, cURL, eigene Agenten).** Für alles ohne eingebautes OAuth:

1. Gehen Sie zu **Dashboard → API-Schlüssel** und erstellen Sie einen Schlüssel.
2. Wählen Sie seine Berechtigungen (\`read:email\`, \`send:email\`).
3. Kopieren Sie ihn (er wird nur einmal angezeigt) und übergeben Sie ihn als Header: \`Authorization: Bearer <Ihr-API-Schlüssel>\`, ebenfalls an \`https://mcpemails.com/api/mcp\`.

Wenn Sie hauptsächlich im Editor arbeiten, deckt die [E-Mail-Einrichtung für Cursor, Cline und VS Code](/blog/email-for-ai-agents-cursor-cline-vscode) diesen Weg vollständig ab.

Jetzt das Postfach. Jeder Anbieter unten beginnt gleich: **Dashboard → Postfächer → Postfach verbinden**, dann wählen Sie Ihren Anbieter.

## Jeden Anbieter verbinden

### Gmail (App-Passwort)

Gmail verbindet sich standardmäßig mit einem Google-App-Passwort über IMAP.

1. Aktivieren Sie die Bestätigung in zwei Schritten in Ihrem Google-Konto und erstellen Sie dann unter **myaccount.google.com/apppasswords** ein App-Passwort. Es besteht aus 16 Kleinbuchstaben in vier Gruppen.
2. **Dashboard → Postfächer → Postfach verbinden → Gmail.**
3. Geben Sie Ihre vollständige Gmail-Adresse ein, fügen Sie das App-Passwort ein und klicken Sie auf **Postfach verbinden**.
4. Die Verbindung wird gegen Gmail getestet, und das Postfach erscheint als verbunden. Fertig.

Ihr normales Google-Passwort funktioniert hier nicht und wird nie gebraucht. Über IMAP erscheinen Gmail-Labels als Ordner, und Suchen nutzen die strukturierten Felder von MCPEmails (Absender, Betreff, Datum, ungelesen und so weiter) statt der Gmail-eigenen Suchoperatoren. Sie können das App-Passwort jederzeit auf derselben Google-Seite widerrufen. Nutzen Sie Google Workspace und fehlt die Seite für App-Passwörter, hat Ihr Administrator App-Passwörter für die Domain womöglich abgeschaltet. Details stehen in der [Gmail-Anleitung](/blog/connect-gmail-to-claude).

### Outlook / Microsoft 365 („Mit Microsoft anmelden“)

Outlook verbindet sich über eine Microsoft-Anmeldung statt mit einem Passwort. Kein App-Passwort und keine IMAP-Einstellungen.

1. **Dashboard → Postfächer → Postfach verbinden → Outlook.**
2. Klicken Sie auf **Mit Microsoft verbinden** und melden Sie sich auf der Seite von Microsoft mit Ihrem Microsoft-Konto an.
3. Genehmigen Sie die Berechtigungen.
4. Das Postfach erscheint als verbunden. Gesendet wird über Microsoft Graph, es ist also eine normale Nachricht von Ihrem eigenen Konto.

Private Konten bei Outlook.com, Hotmail, Live und MSN verbinden sich so, ohne dass ein Admin beteiligt ist. Bei Arbeits- oder Schulkonten von Microsoft 365 muss unter Umständen zuerst ein IT-Administrator die App freigeben: Viele Organisationen verhindern, dass Mitarbeitende den Postfachzugriff selbst genehmigen. In dem Fall gibt Ihnen das Dashboard einen Link für Ihren IT-Administrator, der die App einmal für die gesamte Organisation freigibt, und danach verbinden Sie sich wie oben. Die [Anleitung für Outlook und Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) geht Schritt für Schritt durch.

### iCloud (app-spezifisches Passwort)

iCloud bietet Drittanbietern kein OAuth an, Sie erzeugen also ein app-spezifisches Passwort. Das kostet eine Minute mehr.

1. Rufen Sie [account.apple.com](https://account.apple.com) auf, melden Sie sich an und öffnen Sie den Bereich **Anmeldung und Sicherheit**.
2. Erstellen Sie unter **App-spezifische Passwörter** ein neues und benennen Sie es „MCPEmails“.
3. Kopieren Sie das erzeugte Passwort (es sieht aus wie \`xxxx-xxxx-xxxx-xxxx\`).
4. Geben Sie unter **Dashboard → Postfächer → Postfach verbinden → iCloud** Ihre iCloud-Adresse ein und fügen Sie das App-Passwort ein.

iCloud läuft im Hintergrund über IMAP/SMTP, Sie erhalten also dieselben Tools wie bei allen anderen.

### Fastmail (Anmeldung oder App-Passwort)

Fastmail bietet zwei Wege. Der schnellste: Wählen Sie unter **Dashboard → Postfächer → Postfach verbinden → Fastmail** die Option **Mit Fastmail anmelden** und bestätigen Sie den Zugriff auf der Seite von Fastmail. Oder Sie nutzen ein App-Passwort:

1. Öffnen Sie in Fastmail **Settings → Privacy & Security → Integrations** (oder **App Passwords**).
2. Erstellen Sie ein neues App-Passwort. Geben Sie ihm Mail-Zugriff (IMAP/SMTP) und nennen Sie es „MCPEmails“.
3. Kopieren Sie das Passwort, das Fastmail erzeugt.
4. Geben Sie unter **Dashboard → Postfächer → Postfach verbinden → Fastmail** Ihre Fastmail-Adresse ein und fügen Sie das Passwort ein.

Das war es. Aus Sicht des Agenten verhält sich Fastmail genau wie die anderen IMAP-Anbieter.

### Allgemeines IMAP (Yahoo, Zoho, Yandex und alle anderen)

Alles, was IMAP/SMTP spricht, funktioniert über einen Konnektor. Das Muster ist dasselbe wie bei iCloud und Fastmail: App-Passwort beim Anbieter erstellen, dann einfügen. Zoho bietet außerdem **Mit Zoho anmelden**, dafür brauchen Sie kein App-Passwort.

1. Erstellen Sie in den Sicherheitseinstellungen Ihres Anbieters ein **App-Passwort** (Yahoo, Zoho und Yandex verstecken es alle in der Kontosicherheit). Verwenden Sie ein echtes App-Passwort, nicht Ihr Anmeldepasswort; die meisten Anbieter blockieren IMAP mit normalem Passwort inzwischen ohnehin.
2. **Dashboard → Postfächer → Postfach verbinden**, dann die Karte Ihres Anbieters (Yahoo, Zoho und Yandex haben eine eigene) oder **IMAP** für jeden anderen Host.
3. Geben Sie Ihre E-Mail-Adresse und das App-Passwort ein. MCPEmails erkennt gängige Server automatisch; ist Ihrer ungewöhnlich, tragen Sie den IMAP- und SMTP-Host und Port ein, die Ihr Anbieter angibt.
4. Speichern. Das Postfach ist verbunden und einsatzbereit.

Für die Eigenheiten von iCloud, Fastmail und den vielen kleineren IMAP-Hostern ist der [ausführliche Leitfaden zu iCloud, Fastmail und IMAP](/blog/connect-icloud-fastmail-imap-to-claude) die Referenz zur Fehlerbehebung.

## Erster Aufruf: erst finden, dann handeln

Egal welchen Anbieter Sie gewählt haben, der erste Schritt des Agenten ist immer derselbe. Lassen Sie ihn \`inbox_list\` aufrufen, um zu sehen, was verbunden ist, und die \`inbox_id\` jedes Postfachs zu holen. Der Agent kopiert nie eine UUID. Danach arbeitet er mit einer kleinen Zahl zusammengefasster Tools: \`email_read\` (mit einer \`action\` aus \`list\`, \`read\` oder \`search\`), \`email_compose\` (\`send\`, \`reply\` oder \`forward\`) und \`email_organize\` zum Verschieben, Markieren und Archivieren, dazu \`folder\`, \`draft\`, \`schedule\` und \`contact_search\`:

\`\`\`json
{
  "tools": [
    "inbox_list",
    "email_read",
    "email_compose",
    "email_organize"
  ]
}
\`\`\`

Ein guter Funktionstest: Bitten Sie Ihren Agenten: „Fassen Sie meine drei neuesten ungelesenen E-Mails zusammen.“ Er ruft \`inbox_list\` auf, dann \`email_read\` mit \`action: "list"\` und \`unread: true\`, dann \`email_read\` mit \`action: "read"\` für jede Nachricht. Wenn das funktioniert, steht Ihre Verbindung.

Ein Hinweis, den Sie vorab kennen sollten: Ein Agent im Chat reagiert auf neue E-Mails, indem er in festen Abständen nachsieht, nicht durch eine Benachrichtigung. Für die meisten Workflows ist das das richtige Modell, und so funktionieren auch die Muster für [Triage und Zusammenfassung des Posteingangs](/blog/ai-agent-triage-summarize-inbox). Braucht Ihr eigener Code einen Push, können Pro- und Business-Workspaces unter API-Schlüssel einen Webhook anlegen, der bei neuen E-Mails einen POST an Ihre URL schickt.

## Warum das schnell und trotzdem sicher geht

Die Geschwindigkeit entsteht nicht dadurch, dass bei der Sicherheit gespart wird. Die E-Mails, die Ihr Agent liest, werden bei jedem Aufruf live abgerufen und nicht gespeichert: Texte, Betreffzeilen und Anhänge werden an den Agenten übergeben und sofort verworfen. Pro Postfach bleibt Ihr OAuth-Token oder App-Passwort gespeichert, im Ruhezustand verschlüsselt mit AES-256-GCM und auf unseren Servern nur dann entschlüsselt, wenn eine Anfrage es braucht, und dazu das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht oder ein Versand, der auf Freigabe wartet. Die Zugangsdaten werden nie an Ihren Agenten gesendet. Gesendet wird immer über Ihren eigenen Anbieter, die Reputation Ihrer Domain bleibt also Ihre. Die Architektur im Detail steht in [warum „E-Mails werden nie gespeichert“ wirklich zählt](/blog/why-email-never-stored-matters).

## Fazit

Das ist alles: eine Postfachverbindung, ein Endpunkt, eine Handvoll Tools. Der Tarif Free verbindet ein Postfach und braucht keine Karte; die kostenpflichtigen Tarife verbinden mehr. Siehe [Preise](/pricing). Bereit für einen Versuch? [Kostenlos starten](/signup), Postfach verbinden und den Endpunkt in Ihren Agenten einfügen.`,
};

export default translation;
