const translation = {
  title: 'ChatGPT mit E-Mail verbinden: Yahoo, iCloud, Outlook und IMAP',
  description:
    'Verbinden Sie Ihr Postfach über Any Mailbox mit ChatGPT. Prüfen Sie IMAP-Zugang und Berechtigungen. Mit Anleitung für eigene MCP-Server und Codex.',
  coverAlt:
    'ChatGPT und OpenAI Codex mit Gmail, Outlook, iCloud, Fastmail und IMAP-E-Mail verbinden, mit MCPEmails',
  content: `Für eine eigene Domain folgen Sie der [IMAP-Anleitung für ChatGPT](/connect/imap/chatgpt). Verbinden Sie Ihr Postfach mit MCPEmails und wählen Sie in ChatGPT **Any Mailbox**. Prüfen Sie bei Gmail und Outlook zunächst, ob Ihr Arbeitsbereich den nötigen Zugriff schon anbietet.

Zwei Oberflächen von OpenAI sind beteiligt, und sie werden unterschiedlich eingerichtet. ChatGPT durchläuft einen OAuth-Ablauf im Browser, Sie müssen also keinen API-Schlüssel einfügen. OpenAI Codex läuft in Ihrem Terminal und meldet sich nach einem einzigen Befehl ebenfalls im Browser an. Gleicher Endpunkt, gleiche Tools.

**Direkt zu:** [Einrichtung in ChatGPT](#schritt-2-konnektor-in-chatgpt-hinzufügen) · [OpenAI Codex](#openai-codex-im-terminal) · [Fehlerbehebung](#fehlerbehebung)

## So verbinden Sie Ihre geschäftliche E-Mail mit ChatGPT

Prüfen Sie zuerst, welche Apps Ihr Arbeitgeber zulässt. Wenn Sie in ChatGPT bereits Zugriff auf eine freigegebene E-Mail-App haben, probieren Sie sie zuerst mit einer Testnachricht aus. Für eine Adresse wie orders@example.com, die nicht bei Gmail oder Outlook liegt, [ermitteln Sie Ihren E-Mail-Anbieter](/connect/custom-domain) und verbinden in Schritt 1 das Postfach, in dem die Nachrichten ankommen. Wählen Sie die [ChatGPT-Verbindung](#schritt-2-konnektor-in-chatgpt-hinzufügen), die Ihr Arbeitsbereich erlaubt.

Beschränken Sie die erste Verbindung auf ein geschäftliches Postfach. Senden Sie aus Outlook oder dem Webmail eine Testnachricht mit einem eindeutigen Betreff und probieren Sie dann in einem neuen Chat Folgendes.

> Durchsuchen Sie nur orders@example.com nach „Order test 218“. Zeigen Sie Absender, Datum und Betreff. Lassen Sie die Nachricht, wo sie ist, und ändern Sie nichts.

Wenn orders@ an Ihre persönliche Adresse weiterleitet, könnte die Verbindung dieses Postfachs auch Nachrichten offenlegen, die nichts damit zu tun haben. Bitten Sie die IT um ein eigenes Postfach, bevor Sie [eine gemeinsame Warteschlange einrichten](/for/customer-support).

## Was Sie brauchen

- **ChatGPT, in jedem Tarif.** Any Mailbox lässt sich in jedem ChatGPT-Tarif installieren, auch in Free, Go und Plus. In einem Business- oder Enterprise-Arbeitsbereich muss ein Admin das Plugin möglicherweise erst freigeben. Für [eigene MCP-Server](https://help.openai.com/en/articles/12584461) gelten gesonderte Voraussetzungen.
- **Ein kostenloses MCPEmails-Konto.** [Hier erstellen](/signup). Der kostenlose Tarif umfasst ein verbundenes Postfach und braucht keine Karte.
- **Ein Postfach.** Gmail, Outlook oder Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex oder alles, was IMAP und SMTP spricht.

Wenn Ihr ChatGPT-Arbeitsbereich weder Any Mailbox noch einen benutzerdefinierten MCP-Server zulässt, funktionieren dasselbe Postfach und dieselbe URL bereits in [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) und den anderen [unterstützten Clients](/docs/clients).

## Schritt 1: Postfach mit MCPEmails verbinden

Öffnen Sie im Dashboard von MCPEmails **Postfächer**, dann **Postfach verbinden**, und wählen Sie Ihren Anbieter.

### Gmail und Google Workspace

Gmail verbindet sich mit einem Google-App-Passwort über IMAP. Aktivieren Sie die Bestätigung in zwei Schritten, erstellen Sie das App-Passwort unter myaccount.google.com/apppasswords und fügen Sie die 16 Buchstaben zusammen mit Ihrer vollständigen Gmail-Adresse ein; Ihr normales Google-Passwort funktioniert nicht. Ein Google-Workspace-Administrator kann App-Passwörter für die Domain abschalten, fragen Sie ihn also, wenn die Option fehlt. Die [Gmail-Anleitung](/blog/connect-gmail-to-claude) enthält die Schritte.

### iCloud, Fastmail, Yahoo und Zoho

Diese Anbieter verlangen ein app-spezifisches Passwort, nicht das Passwort, das Sie im Web eingeben. Erstellen Sie eines beim Anbieter, wählen Sie den Anbieter in MCPEmails und fügen Sie es ein. Fastmail und Zoho haben auf ihrer Karte außerdem eine Schaltfläche zum Anmelden: **Mit Fastmail anmelden** und **Mit Zoho anmelden**. Die [Anleitung für iCloud, Fastmail und IMAP](/blog/connect-icloud-fastmail-imap-to-claude) enthält die genauen Schritte.

### Outlook und Microsoft 365

Outlook verbindet sich über „Mit Microsoft anmelden“, nicht mit einem App-Passwort: Wählen Sie **Outlook**, klicken Sie auf **Mit Microsoft verbinden** und stimmen Sie zu. Private Konten bei Outlook.com, Hotmail, Live und MSN sind sofort verbunden. Bei Arbeits- oder Schulkonten von Microsoft 365 muss unter Umständen zuerst ein IT-Administrator die App einmal für die gesamte Organisation freigeben; das Dashboard gibt Ihnen dafür einen Link, den Sie weiterleiten können. Details stehen in der [Anleitung für Outlook und Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp).

### Jedes andere IMAP-Postfach

Wählen Sie **IMAP / SMTP** und dann **Zugangsdaten eingeben**. Prüfen Sie Servernamen und Ports anhand der Einstellungen Ihres Anbieters. Verwenden Sie je nach Anbieter das Postfachpasswort oder ein App-Passwort. Unter **Erweiterte Einstellungen** können Sie einen anderen Benutzernamen angeben oder **Nur empfangen** wählen. Siehe [Anbieterübersicht](/docs/providers) und [Anleitungen](/connect).

Verbinden Sie mehr als ein Postfach, wenn Ihr Tarif das erlaubt. ChatGPT findet sie über \`inbox_list\`, Sie fügen also nie eine Postfach-ID in einen Prompt ein.

## Schritt 2: Konnektor in ChatGPT hinzufügen

**Am schnellsten: das Plugin-Verzeichnis.** Seit dem 16. November 2026 ist MCPEmails im Plugin-Verzeichnis von ChatGPT als **Any Mailbox** gelistet. Öffnen Sie [Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) in ChatGPT. Der Link funktioniert auch auf dem Smartphone. In der Desktop-App öffnen Sie **Plugins** in der Seitenleiste und suchen nach Any Mailbox. Wählen Sie **Install plugin**, falls es angezeigt wird, dann **Connect**, wenn Sie dazu aufgefordert werden, und melden Sie sich bei MCPEmails an. Any Mailbox lässt sich in jedem ChatGPT-Tarif installieren, auch in Free, Go und Plus. In einem Business- oder Enterprise-Workspace muss ein Admin das Plugin möglicherweise erst freigeben. Erlaubt Ihr Workspace es nicht, fügen Sie mit den folgenden Schritten einen benutzerdefinierten MCP-Server hinzu.

1. Öffnen Sie auf chatgpt.com **Plugins**, wählen Sie die Plus-Schaltfläche und dann **Benutzerdefinierten MCP-Server hinzufügen**. In einem Business-Workspace erledigt das ein Admin oder Owner.
2. Nennen Sie ihn MCPEmails.
3. Fügen Sie unter **Verbindung** diese URL ein:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Wählen Sie **OAuth**, setzen Sie das Häkchen bei **Ich verstehe und möchte fortfahren** und klicken Sie auf **Als Plugin erstellen**.
5. Melden Sie sich bei MCPEmails an und bestätigen Sie.
6. Installieren Sie das gerade erstellte Plugin, öffnen Sie einen neuen Chat, tippen Sie **@** und wählen Sie MCPEmails. Die Auswahl gilt für diese eine Nachricht. Erwähnen Sie MCPEmails also erneut mit @, wenn eine Folgefrage Ihre E-Mails braucht.

Wählen Sie OAuth, nicht „keine Authentifizierung“. Dieser Server lehnt anonyme Aufrufe ab. Ein Konnektor ohne Authentifizierung sieht bei der Einrichtung also gut aus und scheitert dann beim ersten Tool-Aufruf, was verwirrend ist. Mit OAuth registriert sich ChatGPT selbst und durchläuft einen Authorization-Code-Ablauf mit PKCE: keine Client-ID zu erstellen, nirgends ein Client-Secret. OpenAI verschiebt diese Menüs von Zeit zu Zeit. Den aktuellen Weg finden Sie auf der [Einrichtungsseite für ChatGPT](/docs/chatgpt).

## Schritt 3: Nur die nötigen Berechtigungen genehmigen

Der Zustimmungsbildschirm gehört uns, nicht OpenAI. Für ChatGPT öffnet er mit **Vollzugriff**, weil ChatGPT später nicht zurückkommt, um mehr Zugriff anzufragen. Wählen Sie eine engere Stufe, bevor Sie auf **Zugriff erlauben** klicken, wenn Sie das möchten: **Nur-Lese-Zugriff** reicht für Triage, Zusammenfassungen und das Finden von Dingen und schließt jede unumkehrbare Aktion aus. **Berechtigungen anpassen** listet alle neun Berechtigungen auf (Lesen, Suchen, Senden, Ordner, Löschen, Entwürfe, Kontakte, Planen und Automatisierungen). Standardmäßig erlaubt der Bildschirm außerdem den Zugriff auf jedes Postfach im Workspace, auch auf später verbundene; wählen Sie dort bestimmte Postfächer aus, um das einzuschränken.

Zu wenig zu gewähren lässt sich beheben. Braucht ein Tool eine Berechtigung, die der Verbindung von ChatGPT fehlt, nennt das Tool-Ergebnis die fehlende Berechtigung und bittet ChatGPT, sich neu zu verbinden. Ein Inhaber oder Admin des Workspace kann außerdem eine [Freigabe durch einen Menschen](/blog/approve-ai-agent-email-sends) verlangen, indem er ein Postfach im Dashboard auf **Vor dem Senden prüfen** stellt. Dann wartet jedes Senden, Antworten, Weiterleiten, Senden eines Entwurfs und geplante Senden, bis eine angemeldete Person es freigibt.

## Schritt 4: ChatGPT eine sichere erste Aufgabe geben

Beginnen Sie nur mit Lesen:

> Fassen Sie meine drei neuesten ungelesenen E-Mails zusammen und markieren Sie alles, was heute eine Antwort braucht. Senden, verschieben oder löschen Sie nichts.

ChatGPT sucht zuerst das Postfach und liest dann nur die Nachrichten, die es braucht. Wenn das funktioniert, probieren Sie:

- „Finden Sie die Rechnung von Stripe aus dem letzten Monat und nennen Sie mir den Betrag.“
- „Entwerfen Sie eine Antwort auf die letzte Nachricht von Alex, aber lassen Sie sie als Entwurf liegen.“
- „Zeigen Sie mir die Newsletter dieser Woche, die ich archivieren könnte, und warten Sie auf meine Bestätigung.“

Für wiederkehrende Abläufe beginnen Sie mit dem [Playbook zur Posteingangs-Triage](/blog/ai-agent-triage-summarize-inbox) oder der [Sammlung von Workflow-Prompts](/blog/ai-agent-email-workflows-and-prompts).

## Was ChatGPT nach der Verbindung kann

Probieren Sie diese Aufgaben der Reihe nach. Jede braucht die passenden Berechtigungen.

- **Nur-Lese-Zugriff**. Fragen Sie, welche Postfächer verbunden sind, und suchen Sie dann in einer Adresse nach einem Absender und Betreff. Fragen Sie nach dem Text eines unterstützten Anhangs.
- **Standard**. Speichern Sie eine Antwort als Entwurf und prüfen Sie ihn in Ihrem Mailprogramm. Zum Senden brauchen Sie auch SMTP.
- **Vollzugriff oder eigene Berechtigungen**. Verschieben Sie eine Nachricht in einen vorhandenen Ordner oder planen Sie eine Antwort. Prüfen Sie die Versandregel des Postfachs, bevor Sie sich auf automatischen Versand verlassen.

Eine Grenze sollten Sie einplanen: Im Chat sieht ChatGPT nach neuen E-Mails, wenn Sie darum bitten, nicht in dem Moment, in dem eine Nachricht eintrifft. Nichts im Konnektor weckt ChatGPT von selbst. (Eigener Code lässt sich dagegen wecken: Pro- und Business-Workspaces können unter API-Schlüssel einen Webhook anlegen, der bei neuen E-Mails einen POST an Ihre URL schickt.)

## OpenAI Codex im Terminal

Codex ist eine andere Oberfläche als ChatGPT im Web und wird mit einem Befehl eingerichtet. Das Terminal meldet sich inzwischen über den Browser an, Sie müssen also keinen Schlüssel erstellen:

1. Führen Sie \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\` aus. Codex erkennt, dass der Server OAuth unterstützt, und öffnet Ihren Browser.
2. Melden Sie sich bei MCPEmails an, wählen Sie auf dem Zustimmungsbildschirm, wie viel Zugriff Codex erhält, und klicken Sie auf **Zugriff erlauben**.
3. Hat sich der Browser nicht geöffnet, führen Sie \`codex mcp login mcpemails\` aus.

Auf einem Rechner ohne Browser bleibt ein Schlüssel als Bearer-Header der Weg. Öffnen Sie im Dashboard **API-Schlüssel** und erstellen Sie einen Schlüssel nur mit den Berechtigungen, die dieser Agent braucht. Speichern Sie ihn in einer Umgebungsvariable und übergeben Sie deren Namen mit \`--bearer-token-env-var\` an \`codex mcp add\`. Codex sendet den Schlüssel dann im Header \`Authorization: Bearer\`. Verbindungen per Schlüssel und per OAuth treffen denselben Endpunkt und sehen denselben Tool-Katalog. Der einzige Unterschied ist, woher das Token stammt. Um den Endpunkt vorab zu prüfen, enthält die [Anleitung für rohes HTTP](/docs/curl) einen einzeiligen \`tools/list\`-Aufruf, und [OAuth oder API-Schlüssel](/blog/oauth-vs-api-keys-ai-email-access) erklärt, wann welcher Weg passt.

Schränken Sie den Zugriff eng ein. Für einen Coding-Agenten ist Nur-Lese-Zugriff meist richtig: Einer, der einen Support-Verlauf zusammenfassen kann, ist nützlich, einer, der unbeaufsichtigt E-Mails senden kann, ist eine ganz andere Risikoklasse.

## Fehlerbehebung

- **Keine Option, einen benutzerdefinierten MCP-Server hinzuzufügen.** Benutzerdefinierte MCP-Server werden auf chatgpt.com im Browser hinzugefügt, nicht in der Mobil-App. OpenAI bietet sie nur Business-, Enterprise- und Edu-Workspaces an, und in einem Business-Workspace erstellt ihn ein Admin oder Owner. In den anderen Tarifen nutzen Sie Any Mailbox.
- **Der Konnektor scheitert beim ersten Tool-Aufruf.** Er wurde vermutlich ohne Authentifizierung erstellt. Löschen Sie ihn und erstellen Sie ihn mit OAuth neu.
- **Der Konnektor ist erstellt, aber ChatGPT antwortet, ohne Ihre E-Mails anzufassen.** Tippen Sie **@** und wählen Sie **Any Mailbox** oder den Namen, den Sie Ihrem eigenen Server gegeben haben.
- **Der Anbieter lehnt Ihr Passwort ab.** Prüfen Sie den Anmeldenamen und ob Ihr Anbieter ein App-Passwort verlangt. Manche Anbieter stellen eines erst aus, wenn die Zwei-Faktor-Authentifizierung aktiv ist.
- **Eine eigene IMAP-Verbindung läuft in ein Timeout.** Prüfen Sie Host, Port und TLS-Modus. Port 993 nutzt normalerweise implizites TLS, Port 143 normalerweise STARTTLS.
- **ChatGPT ist verbunden, sieht aber keine E-Mails.** Prüfen Sie, ob das Postfach im Dashboard aktiv ist, ob die Verbindung \`read:email\` hat, und bitten Sie ChatGPT, zuerst \`inbox_list\` aufzurufen.

## FAQ

**Kann ChatGPT meine E-Mails lesen und senden?**
Über das Plugin Any Mailbox oder einen benutzerdefinierten MCP-Server, ja: lesen, suchen, senden, antworten, weiterleiten, organisieren und planen, jeweils beschränkt auf die Berechtigungen, die Sie bei der Einrichtung genehmigen.

**Brauche ich für ChatGPT einen API-Schlüssel?**
Nein. Wählen Sie OAuth, dann registriert sich ChatGPT selbst und schließt den Ablauf ab. API-Schlüssel sind für Skripte und für Rechner ohne Browser gedacht.

**Wird Codex genauso eingerichtet?**
Nein. Codex wird im Terminal eingerichtet: Führen Sie \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\` aus, dann öffnet Codex den Browser für dieselbe Anmeldung. Ein API-Schlüssel mit eingeschränkten Berechtigungen in einem \`Authorization: Bearer\`-Header ist für Rechner ohne Browser gedacht. Gleicher Endpunkt, gleiche Tools.

**Werden meine E-Mails auf Ihren Servern gespeichert?**
MCPEmails ruft Nachrichten bei Bedarf von Ihrem Anbieter ab. Es speichert die Zugangsdaten der Postfächer verschlüsselt und kann Inhalte aufbewahren, die Funktionen wie ausstehende Freigaben und geplante Sendungen brauchen. ChatGPT erhält die Tool-Ergebnisse gemäß den Dateneinstellungen Ihres Arbeitsbereichs.

**Was kostet es?**
Free umfasst ein verbundenes Postfach, mit den Limits, die auf der [Preisseite](/pricing) stehen. Kostenpflichtige Tarife bieten mehr Postfächer.

## Nächster Schritt

[Kostenlos starten](/signup), Postfach verbinden und Any Mailbox in ChatGPT öffnen. Fragen Sie, auf welche Postfächer es zugreifen kann. Weitere Informationen finden Sie in der [Einrichtungsanleitung für ChatGPT](/docs/chatgpt) und der [Tool-Referenz](/docs).`,
};

export default translation;
