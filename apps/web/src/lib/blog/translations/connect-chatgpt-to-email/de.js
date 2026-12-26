const translation = {
  title: 'Geschäftliche E-Mail mit eigener Domain in ChatGPT nutzen',
  description:
    'Verbinden Sie ein Firmenpostfach mit eigener Domain über Any Mailbox mit ChatGPT: Mailhoster finden, IMAP-Daten eintragen, Zugriff auf ein Postfach begrenzen.',
  coverAlt:
    'ChatGPT und OpenAI Codex mit Gmail, Outlook, iCloud, Fastmail und IMAP-E-Mail verbinden, mit MCPEmails',
  content: `Um eine geschäftliche E-Mail-Adresse mit eigener Domain mit ChatGPT zu verbinden, fügen Sie das Postfach mit den IMAP- und SMTP-Einstellungen Ihres Mailhosters zu MCPEmails hinzu, öffnen dann [Any Mailbox in ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e), wählen **Connect** und melden sich an. Any Mailbox ist das Plugin von MCPEmails im Plugin-Verzeichnis von ChatGPT und lässt sich in jedem ChatGPT-Tarif installieren. Die eigenen Plugins von ChatGPT für Gmail und Outlook erreichen Postfächer, die bei Google und Microsoft liegen. Eine Adresse bei einem Webhoster oder auf Ihrem eigenen Server braucht deshalb diesen Weg.

Diese Anleitung gilt für eine Adresse wie orders@example.com. Für eine private Adresse bei Outlook.com, Hotmail, Yahoo, iCloud oder Gmail nutzen Sie die [Einrichtungsseite für ChatGPT](/docs/chatgpt), die für jede eine Anleitung verlinkt.

**Direkt zu:** [Mailhoster finden](#schritt-1-herausfinden-wer-das-postfach-hostet) · [Postfach verbinden](#schritt-2-postfach-mit-mcpemails-verbinden) · [Zu ChatGPT hinzufügen](#schritt-3-any-mailbox-in-chatgpt-öffnen) · [Fehlerbehebung](#fehlerbehebung)

## So verbinden Sie Ihre geschäftliche E-Mail mit ChatGPT

Prüfen Sie zuerst, welche Apps Ihr Arbeitgeber erlaubt. Wenn Sie in ChatGPT schon Zugriff auf eine freigegebene E-Mail-App haben, probieren Sie sie zuerst mit einer Testnachricht aus. Für eine Adresse wie orders@example.com, die außerhalb von Gmail oder Outlook liegt, [ermitteln Sie Ihren E-Mail-Anbieter](/connect/custom-domain) und verbinden Sie in Schritt 2 das Postfach, das die Nachrichten empfängt. Wählen Sie die [Verbindung zu ChatGPT](#schritt-3-any-mailbox-in-chatgpt-öffnen), die Ihr Arbeitsbereich zulässt.

Beschränken Sie die erste Verbindung auf ein einziges geschäftliches Postfach. Wenn orders@ an Ihre private Adresse weiterleitet, könnte die Verbindung dieses Postfachs auch Nachrichten offenlegen, die nichts damit zu tun haben. Bitten Sie die IT um ein eigenes Postfach, bevor Sie [eine gemeinsame Warteschlange einrichten](/for/customer-support).

## Was Sie brauchen

- **ChatGPT, in jedem Tarif.** Any Mailbox lässt sich in jedem ChatGPT-Tarif installieren, auch in Free, Go und Plus. In einem Business- oder Enterprise-Arbeitsbereich muss ein Admin das Plugin möglicherweise erst freigeben.
- **Ein kostenloses MCPEmails-Konto.** [Hier erstellen](/signup). Der kostenlose Tarif umfasst ein verbundenes Postfach und braucht keine Karte.
- **Die Anmeldedaten des Postfachs.** Die vollständige E-Mail-Adresse, ihr Passwort oder ein App-Passwort und die Namen der IMAP- und SMTP-Server Ihres Mailhosters.

## Schritt 1: Herausfinden, wer das Postfach hostet

Die Domain in Ihrer Adresse verrät nicht, wo das Postfach liegt. Drei Fälle decken die meisten Firmenadressen ab:

- **Google Workspace.** Das Postfach ist ein Gmail-Postfach, und das eigene Gmail-Plugin von ChatGPT reicht vielleicht schon, wenn Ihr Arbeitsbereich es erlaubt. Um es über Any Mailbox zu nutzen, verbinden Sie es mit einem Google-App-Passwort. Siehe [Einrichtung für Google Workspace](/connect/google-workspace).
- **Microsoft 365.** OpenAI beschreibt sein eigenes Outlook-Plugin für Arbeits- und Schulkonten, mit Genehmigung eines Administrators. Über Any Mailbox wählen Sie **Outlook** und klicken auf **Mit Microsoft verbinden**. Bei einem Arbeits- oder Schulkonto von Microsoft 365 muss unter Umständen ein IT-Administrator die App einmal für die gesamte Organisation freigeben; das Dashboard gibt Ihnen dafür einen Link, den Sie weiterleiten können. Siehe [Einrichtung für Microsoft 365](/connect/office365).
- **Ein Webhoster oder Ihr eigener Server.** Ein Postfach bei IONOS, STRATO, einem cPanel-Hoster oder auf einem Mailserver Ihres Unternehmens ist ein IMAP-Postfach. ChatGPT hat dafür kein eigenes Plugin. Der Rest dieser Anleitung behandelt diesen Fall.

Wenn Sie nicht wissen, welcher Fall zutrifft, geben Sie die Adresse in die [Suche nach IMAP- und SMTP-Einstellungen](/tools/email-settings-lookup) ein. Sie liest die MX-Einträge der Domain und zeigt, welcher Anbieter das Postfach betreibt, mit Servernamen und Ports.

## Schritt 2: Postfach mit MCPEmails verbinden

Öffnen Sie im Dashboard von MCPEmails **Postfächer**, dann **Postfach verbinden**. Wählen Sie **IMAP / SMTP**, dann **Zugangsdaten eingeben**. Prüfen Sie Servernamen und Ports anhand der Angaben Ihres Hosters. Verwenden Sie das Postfachpasswort oder bei Bedarf ein App-Passwort. Unter **Erweiterte Einstellungen** können Sie einen anderen Benutzernamen angeben oder **Nur empfangen** wählen.

Die [Seite zum IMAP-Konnektor für ChatGPT](/connect/imap/chatgpt) erklärt jedes Feld, und für [IONOS](/connect/ionos/chatgpt) und [STRATO](/connect/strato/chatgpt) gibt es Seiten mit den jeweiligen Servernamen. Alle anderen Hoster stehen in den [Anleitungen](/connect) und in der [Anbieterübersicht](/docs/providers).

Verbinden Sie mehr als ein Postfach, wenn Ihr Tarif das erlaubt. ChatGPT findet sie über \`inbox_list\`, Sie fügen also nie eine Postfach-ID in einen Prompt ein.

## Schritt 3: Any Mailbox in ChatGPT öffnen

[**Any Mailbox in ChatGPT öffnen**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) und **Connect** wählen (oder zuerst **Install plugin**, falls Sie das sehen). Wenn Sie abgemeldet sind, bittet ChatGPT Sie, sich anzumelden, und bringt Sie auf dieselbe Seite zurück. Der Link funktioniert auch am Smartphone. In der Desktop-App öffnen Sie **Plugins** in der Seitenleiste und suchen nach Any Mailbox.

In einem Business- oder Enterprise-Arbeitsbereich muss ein Admin Any Mailbox möglicherweise erst freigeben. Erlaubt der Arbeitsbereich es nicht, kann ein Admin MCPEmails stattdessen als benutzerdefinierten MCP-Server hinzufügen. OpenAI bietet [benutzerdefinierte MCP-Server](https://help.openai.com/en/articles/12584461) für Business-, Enterprise- und Edu-Arbeitsbereiche an, nur auf chatgpt.com:

1. Öffnen Sie auf chatgpt.com **Plugins**, wählen Sie die Plus-Schaltfläche und dann **Benutzerdefinierten MCP-Server hinzufügen**.
2. Nennen Sie ihn MCPEmails und fügen Sie unter **Verbindung** diese URL ein:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. Wählen Sie **OAuth**, setzen Sie das Häkchen bei **Ich verstehe und möchte fortfahren** und klicken Sie auf **Als Plugin erstellen**.
4. Melden Sie sich bei MCPEmails an und bestätigen Sie.
5. Tippen Sie in einem Chat **@** und wählen Sie MCPEmails. Die Auswahl gilt für diese eine Nachricht. Erwähnen Sie MCPEmails also erneut mit @, wenn eine Folgefrage Ihre E-Mails braucht.

OpenAI verschiebt diese Menüs von Zeit zu Zeit. Den aktuellen Weg finden Sie auf der [Einrichtungsseite für ChatGPT](/docs/chatgpt).

## Schritt 4: ChatGPT auf das geschäftliche Postfach beschränken

Der Zustimmungsbildschirm gehört uns, nicht OpenAI. Für ChatGPT öffnet er mit **Vollzugriff**, weil ChatGPT später nicht zurückkommt, um mehr Zugriff anzufragen. Wählen Sie für eine erste Verbindung **Nur-Lese-Zugriff** und **Bestimmte Postfächer**, entfernen Sie den Haken bei jedem Postfach außer der geschäftlichen Adresse und klicken Sie dann auf **Zugriff erlauben**. **Nur-Lese-Zugriff** reicht für Triage, Zusammenfassungen und das Finden von Dingen und schließt jede unumkehrbare Aktion aus. **Berechtigungen anpassen** listet alle neun Berechtigungen auf (Lesen, Suchen, Senden, Ordner, Löschen, Entwürfe, Kontakte, Planen und Automatisierungen).

Zu wenig zu gewähren lässt sich beheben. Braucht ein Tool eine Berechtigung, die der Verbindung von ChatGPT fehlt, nennt das Tool-Ergebnis die fehlende Berechtigung und bittet ChatGPT, sich neu zu verbinden. Der Inhaber eines Postfachs kann im Dashboard außerdem eine [Freigabe durch einen Menschen](/blog/approve-ai-agent-email-sends) verlangen. Dann wartet jedes Senden, Antworten, Weiterleiten, Senden eines Entwurfs und geplante Senden, bis eine Person es freigibt.

## Schritt 5: Mit einer Nachricht prüfen

Senden Sie aus Outlook oder dem Webmailer eine Testnachricht mit einem eindeutigen Betreff an die geschäftliche Adresse und probieren Sie dann Folgendes in einem neuen Chat.

> Durchsuchen Sie nur orders@example.com nach „Order test 218“. Zeigen Sie Absender, Datum und Betreff. Lassen Sie die Nachricht, wo sie ist, und ändern Sie nichts.

Wenn ChatGPT antwortet, ohne in Ihre E-Mails zu sehen, tippen Sie **@** und wählen Sie Any Mailbox. Wenn die Suche funktioniert, probieren Sie:

- „Finden Sie die Rechnung von Stripe aus dem letzten Monat und nennen Sie mir den Betrag.“
- „Entwerfen Sie eine Antwort auf die letzte Nachricht von Alex, aber lassen Sie sie als Entwurf liegen.“
- „Zeigen Sie mir die Newsletter dieser Woche, die ich archivieren könnte, und warten Sie auf meine Bestätigung.“

Für wiederkehrende Abläufe beginnen Sie mit dem [Playbook zur Posteingangs-Triage](/blog/ai-agent-triage-summarize-inbox) oder der [Sammlung von Workflow-Prompts](/blog/ai-agent-email-workflows-and-prompts).

## Was ChatGPT nach der Verbindung kann

Probieren Sie diese Aufgaben der Reihe nach aus. Jede setzt die passenden Berechtigungen voraus.

- **Nur-Lese-Zugriff**. Fragen Sie, welche Postfächer verbunden sind, und suchen Sie dann in einer Adresse nach Absender und Betreff. Fragen Sie nach dem Text eines unterstützten Anhangs.
- **Standard**. Speichern Sie eine Antwort als Entwurf und prüfen Sie sie in Ihrem E-Mail-Programm. Zum Senden brauchen Sie auch SMTP.
- **Vollzugriff oder eigene Berechtigungen**. Verschieben Sie eine Nachricht in einen vorhandenen Ordner oder planen Sie eine Antwort. Prüfen Sie die Freigabeeinstellungen des Postfachs, bevor Sie sich auf automatische Zustellung verlassen.

Eine Grenze sollten Sie einplanen: Im Chat sieht ChatGPT nach neuen E-Mails, wenn Sie darum bitten, nicht in dem Moment, in dem eine Nachricht eintrifft. Nichts im Konnektor weckt ChatGPT von selbst. (Eigener Code lässt sich dagegen wecken: Pro- und Business-Workspaces können unter API-Schlüssel einen Webhook anlegen, der bei neuen E-Mails einen POST an Ihre URL schickt.)

## Fehlerbehebung

- **ChatGPT antwortet, ohne Ihre E-Mails anzufassen.** Tippen Sie **@** und wählen Sie **Any Mailbox** oder den Namen, den Sie Ihrem eigenen Server gegeben haben.
- **Any Mailbox lässt sich in Ihrem Arbeitsbereich nicht installieren.** In einem Business- oder Enterprise-Arbeitsbereich entscheidet ein Admin, welche Plugins Mitglieder nutzen dürfen. Bitten Sie ihn, das Plugin freizugeben.
- **Keine Option, einen benutzerdefinierten MCP-Server hinzuzufügen.** Benutzerdefinierte MCP-Server werden auf chatgpt.com im Browser hinzugefügt, nicht in den Smartphone-Apps, und OpenAI bietet sie für Business-, Enterprise- und Edu-Arbeitsbereiche an. In einem Business-Arbeitsbereich kann nur ein Admin oder Owner einen erstellen.
- **Der Anbieter lehnt Ihr Passwort ab.** Prüfen Sie den Anmeldenamen und ob Ihr Anbieter ein App-Passwort verlangt. Manche Anbieter stellen eines erst aus, wenn die Zwei-Faktor-Authentifizierung aktiv ist.
- **Eine eigene IMAP-Verbindung läuft in ein Timeout.** Prüfen Sie Host, Port und TLS-Modus. Port 993 nutzt normalerweise implizites TLS, Port 143 normalerweise STARTTLS.
- **ChatGPT ist verbunden, sieht aber keine E-Mails.** Prüfen Sie, ob das Postfach im Dashboard aktiv ist, ob die Verbindung \`read:email\` enthält, und bitten Sie ChatGPT, zuerst \`inbox_list\` aufzurufen.
- **ChatGPT liest E-Mails, kann aber nicht senden.** Prüfen Sie, ob SMTP für das Postfach verbunden ist und die Verbindung die Berechtigung zum Senden hat. Verlangt das Postfach eine Freigabe, sehen Sie im Dashboard unter Freigaben nach, ob ein Versand zurückgehalten wird.

## FAQ

**Kann ich meine geschäftliche E-Mail mit ChatGPT verbinden?**
Ja. Verbinden Sie das Postfach mit MCPEmails, öffnen Sie Any Mailbox in ChatGPT und melden Sie sich an. Das funktioniert für eine Adresse mit eigener Domain, egal ob das Postfach bei einem Webhoster, bei Google Workspace oder bei Microsoft 365 liegt.

**Funktioniert ChatGPT mit IMAP-E-Mail?**
Von sich aus nicht. Die eigenen E-Mail-Plugins von ChatGPT sind für Gmail, Outlook und iCloud Mail. Any Mailbox verbindet jedes Postfach, das IMAP und SMTP spricht.

**Brauche ich für ChatGPT einen API-Schlüssel?**
Nein. Any Mailbox meldet sich per OAuth an, ebenso ein benutzerdefinierter MCP-Server, wenn Sie OAuth wählen. API-Schlüssel sind für Skripte und für Clients gedacht, die keine Anmeldung im Browser durchlaufen können. OpenAI Codex hat eine eigene [Einrichtungsseite](/docs/codex).

**Werden meine E-Mails auf Ihren Servern gespeichert?**
MCPEmails ruft Nachrichten bei Bedarf bei Ihrem Anbieter ab. Es speichert die Zugangsdaten des Postfachs verschlüsselt und kann Inhalte aufbewahren, die für Funktionen wie ausstehende Freigaben und geplante Sendungen nötig sind. ChatGPT erhält die Tool-Ergebnisse gemäß den Dateneinstellungen Ihres Arbeitsbereichs.

**Was kostet es?**
Free umfasst ein verbundenes Postfach. Kostenpflichtige Tarife bieten mehr Postfächer; siehe die [Preisseite](/pricing).

## Nächster Schritt

[Kostenlos starten](/signup), Postfach verbinden und Any Mailbox in ChatGPT öffnen. Fragen Sie, auf welche Postfächer es zugreifen kann. Für andere Postfächer siehe die [Einrichtungsseite für ChatGPT](/docs/chatgpt) oder die [Tool-Referenz](/docs).`,
};

export default translation;
