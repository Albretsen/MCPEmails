const translation = {
  title: 'Claude mit jeder E-Mail verbinden: iCloud, Apple Mail, Yahoo, IMAP',
  description:
    'So verbinden Sie Claude über MCP mit iCloud, Yahoo, Outlook oder jedem IMAP-Postfach, auch mit Konten, die Sie in Apple Mail lesen. Zwei Minuten, ohne Code, nichts wird gespeichert.',
  coverAlt:
    'Claude mit Gmail, Outlook, iCloud, Fastmail, Yahoo, Zoho und IMAP-E-Mail verbinden, mit MCPEmails',
  content: `Um Claude mit Ihren E-Mails zu verbinden, verbinden Sie das Postfach einmal mit MCPEmails, fügen MCPEmails dann mit einer Schaltfläche zu Claude hinzu und melden sich an. Das funktioniert mit iCloud, Yahoo, Outlook, Gmail, Fastmail, Zoho und jedem anderen IMAP-Postfach, auch mit Konten, die Sie in Apple Mail lesen. Claudes eigene Konnektoren decken Gmail und Microsoft 365 ab; MCPEmails ergänzt die anderen Anbieter, bringt mehrere Postfächer in einen Chat und lässt Sie vor dem Senden eine Freigabe verlangen.

Sie schreiben keinen Code, installieren kein SDK und brauchen keinen API-Schlüssel, wenn Sie sich über den OAuth-Ablauf von Claude verbinden. E-Mails werden bei jeder Anfrage live von Ihrem Anbieter abgerufen und von MCPEmails nicht gespeichert.

**Direkt zu Ihrem Anbieter:** [Gmail](#gmail-und-google-workspace) · [iCloud](#icloud-mail) · [Apple Mail](#apple-mail) · [Fastmail](#fastmail) · [Outlook](#outlook-und-microsoft-365) · [Yahoo, Zoho, Yandex oder eigener IMAP-Server](#yahoo-zoho-yandex-und-eigener-imap-server)

## So verbinden Sie Ihre Firmen-E-Mail mit Claude

Klären Sie zuerst, ob Ihr Unternehmen Claude den Zugriff auf dieses Postfach erlaubt. Prüfen Sie Ihren [geschäftlichen E-Mail-Anbieter](/connect/custom-domain), auch wenn Sie Ihre Nachrichten in Apple Mail oder Outlook lesen. Ein gehostetes Postfach braucht unter Umständen die IMAP-Einstellungen Ihres Anbieters, während [Microsoft 365](/connect/office365) die Anmeldung bei Microsoft nutzt.

Verbinden Sie das Postfach in Schritt 1. Wenn Sie den Konnektor in Schritt 2 autorisieren, prüfen Sie den Namen des Workspace und beschränken Sie den Zugriff auf die Firmenadresse, die Sie brauchen. Bitten Sie Claude in einer neuen Unterhaltung, die verbundenen Adressen aufzulisten, ohne Nachrichten zu öffnen. Taucht eine Adresse auf, die nichts damit zu tun hat, prüfen Sie die Berechtigungen der Verbindung, bevor Sie suchen.

Für zwei geschäftliche Anmeldungen folgen Sie [mehrere Microsoft 365-Konten in Claude](/blog/multiple-microsoft-365-accounts-in-claude). Wenn mehrere Personen support@ beantworten, lesen Sie [gemeinsame Team-Postfächer](/for/teams).

## Was Sie brauchen

- **Claude** im Web (claude.ai), in Claude Desktop oder auf dem Smartphone. Benutzerdefinierte Konnektoren gibt es in jedem Claude-Tarif: Free erlaubt einen, Pro, Max und Ultra erlauben mehr.
- Ein kostenloses **MCPEmails**-Konto: [hier erstellen](/signup).
- Ein E-Mail-Postfach. Outlook verbindet sich über „Mit Microsoft anmelden“. Gmail, iCloud, Fastmail (oder per Fastmail-Anmeldung), Yahoo, Zoho (oder per Zoho-Anmeldung) und die meisten anderen Anbieter nutzen ein App-Passwort.

## Schritt 1: Postfach mit MCPEmails verbinden

Öffnen Sie im Dashboard von MCPEmails **Postfächer → Postfach verbinden** und wählen Sie Ihren Anbieter.

### Gmail und Google Workspace

Wählen Sie **Gmail**, erstellen Sie unter myaccount.google.com/apppasswords ein Google-App-Passwort (Google bietet es erst an, wenn die Bestätigung in zwei Schritten aktiv ist) und fügen Sie die 16 Buchstaben zusammen mit Ihrer vollständigen Gmail-Adresse ein. Ihr normales Google-Passwort funktioniert hier nicht, und Sie können das App-Passwort jederzeit widerrufen. Folgen Sie der [Gmail-Anleitung](/blog/connect-gmail-to-claude), wenn ein Workspace-Administrator App-Passwörter für Ihre Domain abgeschaltet hat. Siehe auch [Gmail-Einstellungen und -Limits](/connect/gmail) und die [Einrichtungsseite für Google Workspace](/connect/google-workspace).

### iCloud Mail

Erstellen Sie in Ihrem Apple Account ein app-spezifisches Passwort, wählen Sie **iCloud** und geben Sie dieses Passwort ein, nicht Ihr normales Apple-Account-Passwort. Die [Anleitung für iCloud und IMAP](/blog/connect-icloud-fastmail-imap-to-claude) enthält die genauen Schritte beim Anbieter. Siehe auch [iCloud Mail mit Claude verbinden](/connect/icloud).

### Apple Mail

Apple Mail ist ein E-Mail-Programm, daher verbindet sich Claude mit dem Konto dahinter und nicht mit der App. Eine iCloud-Adresse verbinden Sie wie oben beschrieben. Ein Gmail-, Outlook-, Yahoo- oder Arbeitskonto verbinden Sie über den jeweiligen Anbieter. Ordner, die nur „Auf meinem Mac“ liegen, sind auf keinem Server, deshalb kann Claude sie nicht sehen. Auf Ihrem Mac muss nichts laufen.

### Fastmail

Wählen Sie **Fastmail** und klicken Sie auf **Mit Fastmail anmelden**, oder erstellen Sie in Fastmail ein App-Passwort mit Mail-Zugriff und fügen Sie es in MCPEmails ein. Bewahren Sie das erzeugte Passwort auf, bis der Verbindungstest erfolgreich war. Siehe [Fastmail-Einstellungen für Claude](/connect/fastmail).

### Outlook und Microsoft 365

Outlook verbindet sich über „Mit Microsoft anmelden“, nicht mit einem App-Passwort: Wählen Sie **Outlook**, klicken Sie auf **Mit Microsoft verbinden** und stimmen Sie zu. Private Konten bei Outlook.com, Hotmail, Live und MSN sind sofort verbunden. Bei Arbeits- oder Schulkonten von Microsoft 365 muss unter Umständen zuerst ein IT-Administrator die App einmal für die gesamte Organisation freigeben; das Dashboard gibt Ihnen dafür einen Link, den Sie weiterleiten können. Details stehen in der [Anleitung für Outlook und Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp). Siehe die [Einrichtungsseite für Outlook](/connect/outlook) oder die [Einrichtungsseite für Microsoft 365](/connect/office365).

### Yahoo, Zoho, Yandex und eigener IMAP-Server

Yahoo, Zoho und Yandex haben jeweils eine eigene Karte: Erstellen Sie beim Anbieter ein App-Passwort, wählen Sie seine Karte und geben Sie Adresse und Passwort ein. Zoho bietet außerdem **Mit Zoho anmelden**. Für jeden anderen Host wählen Sie **IMAP**. Gängige Einstellungen werden automatisch erkannt; bei eigenen Domains brauchen Sie unter Umständen IMAP/SMTP-Host, Port und Sicherheitsmodus von Ihrem Anbieter. Die Einstellungen finden Sie auf den Seiten zu [Yahoo Mail](/connect/yahoo), [Zoho Mail](/connect/zoho), [Yandex Mail](/connect/yandex) und [eigenem IMAP](/connect/imap). Sie können auch [alle unterstützten Anbieter](/connect) durchsehen.

Sie können mehr als ein Postfach verbinden. Claude findet sie über \`inbox_list\`, Sie müssen also keine Postfach-IDs in einen Prompt kopieren.

Sie brauchen Hilfe für einen bestimmten Anbieter? Lesen Sie die [Zwei-Minuten-Anleitung für mehrere Anbieter](/blog/connect-email-to-ai-agent-under-2-minutes), die eigene [Gmail-Anleitung](/blog/connect-gmail-to-claude) oder die [Anleitung für iCloud, Fastmail und IMAP](/blog/connect-icloud-fastmail-imap-to-claude).

## Schritt 2: MCPEmails zu Claude hinzufügen

[**MCPEmails zu Claude hinzufügen**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) öffnet Claudes Formular **Benutzerdefinierten Konnektor hinzufügen** mit ausgefüllter Server-URL. Claude weist darauf hin, dass ein externer Link das Formular ausgefüllt hat. Prüfen Sie, ob die URL der unten entspricht, und machen Sie dann bei Schritt 4 weiter.

- **Am Smartphone:** Derselbe Link funktioniert. Öffnet sich die Claude-App ohne das Formular, öffnen Sie den Link im Browser Ihres Smartphones.
- **Team oder Enterprise:** Ein Owner nutzt denselben Link. Er öffnet das Formular der Organisation, und der Konnektor wird dann jedem Mitglied angeboten.

So fügen Sie ihn in claude.ai oder Claude Desktop von Hand hinzu:

1. Öffnen Sie **Anpassen → Konnektoren**.
2. Klicken Sie auf **+ Hinzufügen** und dann auf **Benutzerdefinierten Konnektor hinzufügen**.
3. Fügen Sie diese URL ein und geben Sie den Namen MCPEmails ein, wenn das Formular danach fragt:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Klicken Sie auf **Weiter**, übernehmen Sie die Anmeldeoption, die Claude erkannt hat, und klicken Sie auf **Hinzufügen**. Manche Versionen des Formulars haben ein zweites **Weiter**.
5. Klicken Sie auf **Verbinden**, falls Claude das anzeigt, melden Sie sich dann bei MCPEmails an und wählen Sie, wie viel Zugriff Claude bekommt: **Nur-Lese-Zugriff**, **Standard** (dazu Senden und Entwürfe) oder **Vollzugriff** (dazu Planen, Ordner und Löschen). Unter **Benutzerdefiniert** schalten Sie jede Berechtigung einzeln ein oder aus.
6. Klicken Sie in einem Chat unten links auf **+**, wählen Sie **Konnektoren** und schalten Sie MCPEmails ein.

In einem Team- oder Enterprise-Tarif fügt ein Owner den Konnektor einmal unter **Organisationseinstellungen → Konnektoren** hinzu. Mitglieder öffnen dann **Anpassen → Konnektoren**, suchen MCPEmails und klicken auf **Verbinden**.

Mehr ist auf der Claude-Seite nicht nötig. OAuth beschränkt die Verbindung auf die Berechtigungen, die Sie genehmigen, und Sie können sie jederzeit in MCPEmails widerrufen. Nutzen Sie einen Client ohne OAuth-Unterstützung, verwenden Sie stattdessen einen API-Schlüssel mit eingeschränkten Berechtigungen; [OAuth oder API-Schlüssel](/blog/oauth-vs-api-keys-ai-email-access) erklärt diesen Weg. Bei Problemen speziell mit Claude hilft die [Einrichtungsseite für Claude](/docs/claude).

## Schritt 3: Claude eine sichere erste Aufgabe geben

Beginnen Sie mit einer reinen Leseanfrage:

> Fassen Sie meine drei neuesten ungelesenen E-Mails zusammen und markieren Sie alles, was heute eine Antwort braucht.

Claude sucht zuerst das verbundene Postfach, listet dann die relevanten Nachrichten auf und liest sie. Wenn das funktioniert, probieren Sie:

- „Finden Sie die Rechnung von Stripe aus dem letzten Monat und nennen Sie mir den Betrag.“
- „Entwerfen Sie eine Antwort auf die letzte Nachricht von Alex, aber senden Sie sie nicht.“
- „Zeigen Sie mir die Newsletter dieser Woche, die ich archivieren kann.“
- „Was habe ich im E-Mail-Verlauf mit Acme zugesagt?“

Für wiederkehrende Abläufe nutzen Sie das [Playbook zur Posteingangs-Triage](/blog/ai-agent-triage-summarize-inbox) oder die [Möglichkeiten, Claude Ihr Postfach verwalten zu lassen](/blog/best-ways-to-let-claude-manage-your-inbox).

## Was Claude nach der Verbindung kann

MCPEmails gibt Claude gezielte E-Mail-Tools statt eines Passworts oder einer rohen IMAP-Verbindung:

- **Lesen und suchen:** \`email_read\` listet Nachrichten auf, liest vollständige Nachrichten und durchsucht E-Mails nach Absender, Betreff, Datum, Ungelesen-Status und weiteren strukturierten Feldern. Bei Gmail erscheinen Labels als Ordner.
- **Senden, antworten und weiterleiten:** \`email_compose\` sendet über Ihren eigenen Anbieter und Ihre eigene Adresse.
- **Organisieren:** \`email_organize\` verschiebt, labelt, markiert und archiviert Nachrichten.
- **Entwürfe, Ordner, Planung und Kontakte:** \`draft\`, \`folder\`, \`schedule\` und \`contact_search\` decken den Rest eines praktischen E-Mail-Workflows ab.

Claude liest Ihre E-Mails, indem es Tools aufruft: Es sieht nach neuen Nachrichten, wenn Sie darum bitten, und nichts wird in dem Moment in den Chat geschoben, in dem eine E-Mail eintrifft. Braucht Ihr eigener Code einen Push, können Pro- und Business-Workspaces im Dashboard unter **API-Schlüssel** einen signierten Webhook für neue E-Mails anlegen.

## Fehlerbehebung bei Verbindung und Claude-Einrichtung

- **Der Anbieter lehnt das Passwort ab:** Verwenden Sie ein vom Anbieter erzeugtes App-Passwort, nicht das Passwort, mit dem Sie sich im Web anmelden. Erzeugen Sie es neu, nachdem Sie die Zwei-Faktor-Authentifizierung aktiviert haben, falls das verlangt wird.
- **Eine eigene IMAP-Verbindung läuft in ein Timeout:** Prüfen Sie IMAP/SMTP-Host, Port und TLS-Modus des Anbieters. Port 993 nutzt normalerweise implizites TLS, Port 143 normalerweise STARTTLS.
- **Claude ist verbunden, sieht aber keine E-Mails:** Prüfen Sie zuerst, ob das Postfach in MCPEmails aktiv ist, verbinden Sie Claude dann neu und genehmigen Sie **read:email**. Bitten Sie Claude, **inbox_list** aufzurufen, bevor es Nachrichten liest.
- **Claude kann lesen, aber nicht senden:** Verbinden Sie Claude neu, diesmal mit **send:email**, und prüfen Sie, ob die Verbindung zum Anbieter SMTP oder das native Senden des Anbieters unterstützt.

Kommen Sie immer noch nicht weiter? Prüfen Sie in der [Anbieter-Übersicht](/docs/providers) die Funktionen, [öffnen Sie dann die Einrichtungsanleitung](/docs#quickstart) und testen Sie eine reine Leseanfrage, bevor Sie das Senden freischalten.

## Ist es sicher, Claude mit E-Mail zu verbinden?

Ja, sofern Sie der Verbindung nur den Zugriff geben, den sie braucht, und ein Mensch bei ausgehenden Aktionen beteiligt bleibt.

- **E-Mails werden nicht gespeichert.** MCPEmails ruft Nachrichteninhalte bei jedem Aufruf live ab und verwirft sie nach der Übergabe. Gespeichert bleiben die verschlüsselte Zugangsberechtigung, die für die erneute Verbindung zu Ihrem Anbieter nötig ist, und das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht oder ein Versand, der auf Freigabe wartet.
- **Ihr Anbieter behält die Kontrolle über die Authentifizierung.** Outlook nutzt OAuth, MCPEmails sieht also nie Ihr Microsoft-Passwort. Bei Gmail und anderen Anbietern mit App-Passwort ist das App-Passwort eine separate Zugangsberechtigung, nicht Ihr Kontopasswort, und Sie können es jederzeit widerrufen.
- **Berechtigungen sind ausdrücklich.** Geben Sie Nur-Lese-Zugriff, wenn Claude nie senden soll. Fügen Sie Sendezugriff nur hinzu, wenn Sie ihn brauchen, und widerrufen Sie jeden Zugriffsweg jederzeit.

Behandeln Sie jeden E-Mail-Text als nicht vertrauenswürdige Eingabe. Lassen Sie Claude erst einen Entwurf schreiben, bevor es sendet, prüfen Sie Nachrichten an Externe, und lassen Sie Anweisungen in einer E-Mail nie Ihre eigene Absicht übersteuern. Der [Sicherheitsleitfaden zum E-Mail-Zugriff](/blog/is-it-safe-to-give-ai-agent-email-access) erklärt das Bedrohungsmodell ausführlicher.

## FAQ

**Kann sich Claude mit Gmail, Outlook oder iCloud verbinden?**
Gmail verbindet sich mit einem Google-App-Passwort, Outlook über „Mit Microsoft anmelden“ und iCloud über ein app-spezifisches Passwort. Bei einem Arbeits- oder Schulkonto von Microsoft 365 muss unter Umständen zuerst ein IT-Administrator die App einmal freigeben. MCPEmails unterstützt außerdem Fastmail und allgemeines IMAP, womit auch Dienste wie Yahoo und Zoho abgedeckt sind.

**Brauche ich einen API-Schlüssel?**
Nein, nicht für den OAuth-Konnektor von Claude. Fügen Sie die Endpunkt-URL ein und melden Sie sich an. API-Schlüssel sind für MCP-Clients ohne eingebautes OAuth gedacht.

**Kann Claude E-Mails senden?**
Ja, wenn Sie \`send:email\` gewähren. Beginnen Sie mit Nur-Lese-Zugriff oder lassen Sie Claude zuerst Antwortentwürfe schreiben, wenn Sie einen Prüfschritt möchten.

**Speichert MCPEmails mein Postfach?**
Nein. Nachrichten werden live von Ihrem Anbieter gelesen und verworfen. MCPEmails speichert die verschlüsselte Zugangsberechtigung, die für diese Live-Anfragen nötig ist, und das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht oder einen Versand, der auf Freigabe wartet.

## Nächster Schritt

[Kostenlos starten](/signup), Postfach verbinden, \`https://mcpemails.com/api/mcp\` zu Claude hinzufügen und Claude bitten, Ihre ungelesenen E-Mails zusammenzufassen. Die vollständige Referenz der MCP-Tools und die Funktionen je Anbieter finden Sie in der [Dokumentation](/docs).`,
};

export default translation;
