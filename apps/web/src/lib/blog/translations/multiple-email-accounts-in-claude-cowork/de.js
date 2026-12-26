const translation = {
  title: 'Mehrere E-Mail-Konten in Claude Cowork nutzen',
  description:
    'Claude Cowork erreicht Gmail und Microsoft-Mail über die Konnektoren von Claude. So geben Sie einer Cowork-Aufgabe jedes Postfach, geschäftlich und privat.',
  coverAlt:
    'Geschäftliche und private E-Mail-Konten, darunter Gmail und Outlook.com, verbunden mit einer Aufgabe in Claude Cowork',
  content: `**Claude Cowork nutzt dieselben Konnektoren wie der Chat in Claude und hat deshalb dieselben Grenzen bei E-Mails: Google-Konten über den Gmail-Konnektor und ein Microsoft-Konto über den Microsoft 365-Konnektor, der ein privates Outlook.com-Konto nur in den Tarifen Free, Pro, Max und Ultra annimmt.** Seit dem 16. Dezember 2026 kann der Gmail-Konnektor mehr als ein Google-Konto halten, eine Beta, die Anthropic für die Einzeltarife Free, Pro und Max aufführt; das Changelog erwähnt Cowork nicht. Für eine private Adresse bei Outlook.com oder Hotmail in einem Team- oder Enterprise-Tarif, Yahoo oder iCloud, ein Firmenpostfach bei einem IMAP-Host oder den Versand mit Anhängen brauchen Sie einen benutzerdefinierten Konnektor. Mit einem MCP-Server wie MCPEmails gibt ein einziger benutzerdefinierter Konnektor einer Cowork-Aufgabe jedes Postfach, das Sie verbinden, jeweils mit Namen.

**Direkt zu:** [Integrierte Konnektoren](#was-die-integrierten-e-mail-konnektoren-von-cowork-erreichen) · [Mehrere Postfächer](#mehrere-postfächer-in-einer-cowork-aufgabe) · [Einrichtung](#einrichtung) · [Berechtigungen](#den-versand-unter-kontrolle-behalten) · [FAQ](#faq)

## Was die integrierten E-Mail-Konnektoren von Cowork erreichen

Im [Cowork-Leitfaden von Anthropic](https://support.claude.com/en/articles/13345190-get-started-with-cowork) werden Konnektoren auf derselben Seite **Anpassen → Konnektoren** verwaltet wie im Chat, und Chat und Cowork teilen sich in der Claude-App inzwischen ein gemeinsames Zuhause. Was Ihr Claude-Konto verbunden hat, kann auch eine Cowork-Aufgabe nutzen.

- **Gmail.** Der Gmail-Konnektor von Claude liest, durchsucht, entwirft und sendet. Seit dem 16. Dezember 2026 kann er mehr als ein Google-Konto halten: Öffnen Sie unter **Anpassen** den Eintrag Gmail und wählen Sie **Add another account** (weiteres Konto hinzufügen). [Das Changelog von Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) führt das als Beta für die Einzeltarife Free, Pro und Max auf, auf claude.ai sowie in den Desktop- und Mobil-Apps. Cowork und die Tarife Team und Enterprise erwähnt es nicht. Prüfen Sie deshalb, ob eine Cowork-Aufgabe beide Konten sieht, bevor Sie sich darauf verlassen.
- **Microsoft 365.** Der [Microsoft 365-Konnektor](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) nimmt ein Geschäfts- oder Schulkonto an, bei dem ein Globaler Administrator zuerst einwilligen muss und der Konnektor schreibgeschützt startet, oder in den Tarifen Free, Pro, Max und Ultra ein privates Microsoft-Konto wie @outlook.com oder @hotmail.com ohne Administrator. Die Tarife Team und Enterprise bekommen die private Option nicht angezeigt, und die Schreib-Tools lehnen Anhänge ab.
- **Alles andere.** Für Yahoo, iCloud, Fastmail, Zoho, IONOS oder Ihren eigenen Mailserver gibt es keinen integrierten Konnektor in Claude.

Eine übliche Mischung, etwa Gmail plus Yahoo, iCloud oder ein IMAP-Firmenpostfach, oder ein geschäftliches Postfach plus ein privates Outlook.com in einem Team-Tarif, passt mit den integrierten Konnektoren allein also nicht in Cowork.

## Mehrere Postfächer in einer Cowork-Aufgabe

[Benutzerdefinierte Konnektoren](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) sind entfernte MCP-Server, und laut Anthropic sind sie in Claude, Cowork und Claude Desktop verfügbar. Claude erreicht sie aus der Cloud von Anthropic, was für Cowork eine Folge hat: Ein lokaler MCP-Server, den Sie in \`claude_desktop_config.json\` eingerichtet haben, ist dort nicht verfügbar. Der Server muss im Internet erreichbar sein.

MCPEmails ist ein gehosteter MCP-Server, das ist also bereits der Fall. Sie verbinden jedes Postfach einmal damit, fügen eine einzige URL zu Claude hinzu, und jedes Postfach steht Ihren Cowork-Aufgaben zur Verfügung:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Jede Mischung von Anbietern.** [Gmail und Google Workspace](/connect/gmail) mit einem App-Passwort von Google, [privates Outlook.com, Hotmail und Live](/connect/outlook) und [geschäftliches Microsoft 365](/connect/office365) mit der Anmeldung bei Microsoft, [iCloud](/connect/icloud), [Yahoo](/connect/yahoo), [Fastmail](/connect/fastmail), [Zoho](/connect/zoho) und jedes Postfach, das [IMAP und SMTP](/connect/imap) spricht.
- **Jedes Postfach mit Namen.** Die Aufgabe ruft \`inbox_list\` auf und sieht jede verbundene Adresse mit ihrem Anzeigenamen, deshalb braucht „prüfe info@ und mein Outlook“ keine weitere Einrichtung.
- **Antworten von der richtigen Adresse.** Jedes Postfach sendet über seinen eigenen Anbieter, mit eigenem Absendernamen und eigener Signatur.
- **Nicht gespeichert.** Die E-Mails, die eine Aufgabe liest, werden für jede Anfrage live bei Ihrem Anbieter abgerufen und nicht auf unseren Servern aufbewahrt.

Eine private Adresse bei Outlook.com verbindet sich mit der Anmeldung bei Microsoft und braucht keinen Admin. Bei einem geschäftlichen Microsoft 365-Konto muss eventuell ein IT-Admin MCPEmails einmal für die Organisation freigeben; [Admin-Genehmigung für Microsoft 365](/docs/microsoft-365-admin-consent) erklärt, was er genehmigt, und gibt ihm den Link.

## Einrichtung

1. **Ihre Postfächer verbinden.** [Kostenloses Konto bei MCPEmails erstellen](/signup), **Postfächer** öffnen, dann **Postfach verbinden**, einmal pro Postfach. Geben Sie jedem einen klaren Anzeigenamen wie „Privates Outlook“ oder „Acme Vertrieb“: Daran unterscheidet Claude die Postfächer.
2. **Den Konnektor zu Claude hinzufügen.** Öffnen Sie **Anpassen → Konnektoren**, klicken Sie auf **+ Hinzufügen** und dann auf **Benutzerdefinierten Konnektor hinzufügen**. Geben Sie den Namen MCPEmails und \`https://mcpemails.com/api/mcp\` ein, klicken Sie auf **Weiter**, übernehmen Sie die erkannten Anmeldeeinstellungen und klicken Sie auf **Hinzufügen**. In Team und Enterprise fügt ein Inhaber ihn hinzu, und Mitglieder klicken auf **Verbinden**.
3. **Anmelden und den Zugriff wählen.** **Nur-Lese-Zugriff** für Aufgaben, die nur lesen, **Standard**, um Entwürfe und Senden hinzuzufügen, oder **Vollzugriff**, um Planen, Ordner und Löschen hinzuzufügen.
4. **In Cowork einschalten.** Öffnen Sie in einer Aufgabe das Menü **+** und schalten Sie MCPEmails bei den Konnektoren ein.

Die [Einrichtungsanleitung für Claude](/blog/connect-claude-to-email) zeigt jeden Bildschirm, und [benutzerdefinierte Konnektoren in Claude erklärt](/blog/claude-custom-connectors-explained) behandelt, was ein benutzerdefinierter Konnektor kann und was nicht.

Cowork selbst gibt es in den Tarifen Pro, Max, Team und Enterprise von Claude. Der Free-Tarif von MCPEmails verbindet ein Postfach; für mehrere Postfächer brauchen Sie einen bezahlten Tarif, aufgeführt auf der [Preisseite](/pricing).

## Den Versand unter Kontrolle behalten

Eine Cowork-Aufgabe arbeitet viele Schritte selbstständig ab, legen Sie also vorher fest, was sie ohne Rückfrage tun darf.

- **In Claude.** Laut Cowork-Leitfaden von Anthropic können Sie jedes Konnektor-Tool auf **Immer zulassen**, **Genehmigung erforderlich** oder **Blockiert** stellen. Stellen Sie die Tools von MCPEmails zum Senden auf **Genehmigung erforderlich**, hält Claude vor jedem Versand an. In Team und Enterprise kann Ihre Organisation für Schreib-Tools ohnehin eine Genehmigung verlangen.
- **In MCPEmails.** Jedes Postfach hat eine **Versandregel**. **Im Chat bestätigen** lässt Claude Ihnen die E-Mail zeigen und auf Ihr Ja warten. **Vor dem Senden prüfen** hält jeden Versand zurück, bis eine angemeldete Person ihn freigibt, was Claude nicht für Sie tun kann: bei einem privaten Postfach der Inhaber des Postfachs, bei einem Firmenpostfach ein Inhaber oder Admin des Workspace. Siehe [menschliche Freigabe für E-Mails von KI-Agenten](/blog/approve-ai-agent-email-sends).
- **Zuerst ein Entwurf.** Wenn Sie um eine E-Mail bitten, weist MCPEmails Claude an, sie als Entwurf in diesem Postfach zu speichern, wo Sie sie lesen und bearbeiten können, bevor etwas gesendet wird.

E-Mails schreiben andere Leute, und manche davon sind darauf angelegt, eine KI zu steuern. Eine Aufgabe, die E-Mails liest und auch senden kann, sollte eine dieser Prüfungen eingeschaltet haben.

## Prompts für mehrere Postfächer

> Geh mit MCPEmails mein geschäftliches Postfach und mein privates Outlook durch und liste alles aus den letzten zwei Tagen auf, das eine Antwort von mir braucht. Eine Liste, jede Zeile mit dem Postfach markiert. Nichts senden oder verschieben.

> Finde mit MCPEmails die Flugbestätigung für nächste Woche. Durchsuche jedes verbundene Postfach und sag mir, in welchem sie liegt.

> Entwirf mit MCPEmails eine Antwort von sales@ auf die neueste Anfrage und speichere sie als Entwurf. Nicht senden.

Wenn Sie dieselbe Zusammenfassung jeden Morgen ohne Nachfragen möchten, legen Sie den ersten Prompt auf einen Zeitplan: [Tägliche E-Mail-Übersicht mit Claude und ChatGPT](/blog/daily-email-briefing-with-claude-and-chatgpt) behandelt die geplanten Aufgaben von Claude. [Mehrere Gmail-Konten mit Claude und ChatGPT verbinden](/blog/multiple-email-accounts-in-claude-and-chatgpt) behandelt dieselbe Einrichtung im Chat von Claude und in ChatGPT.

## FAQ

**Kann Claude Cowork zwei Gmail-Konten nutzen?**
Seit dem 16. Dezember 2026 kann der integrierte Gmail-Konnektor von Claude mehr als ein Google-Konto halten, eine Beta, die Anthropic für die Einzeltarife Free, Pro und Max aufführt. Cowork nutzt die Konnektoren Ihres Claude-Kontos, das Changelog von Anthropic erwähnt Cowork aber nicht. Sieht eine Aufgabe nicht beide Konten, verbinden Sie sie mit App-Passwörtern von Google bei MCPEmails und fügen Sie MCPEmails als benutzerdefinierten Konnektor hinzu; eine Cowork-Aufgabe sieht dann beide.

**Kann Cowork meine privaten E-Mails bei Outlook.com oder Hotmail lesen?**
In Free, Pro, Max oder Ultra ja, über den Microsoft 365-Konnektor von Claude, ohne Anhänge. In einem Team- oder Enterprise-Tarif, oder für Anhänge und weitere Postfächer daneben, verbinden Sie die Adresse mit der Anmeldung bei Microsoft mit MCPEmails und fügen Sie MCPEmails dann zu Claude hinzu. [Claude mit Outlook.com und Hotmail verbinden](/blog/connect-claude-to-outlook-com-hotmail) enthält die Schritte.

**Funktionieren benutzerdefinierte Konnektoren in Cowork?**
Ja. Laut Anthropic sind benutzerdefinierte Konnektoren in Claude, Cowork und Claude Desktop verfügbar. Es müssen entfernte Server sein, die im Internet erreichbar sind; ein lokaler Server aus der Konfigurationsdatei der Desktop-App ist in Cowork nicht verfügbar.

**Brauche ich einen Konnektor pro Postfach?**
Nein. Ein Konnektor von MCPEmails deckt jedes Postfach in Ihrem Workspace ab, und dieselbe URL funktioniert im Chat von Claude, in Cowork, in ChatGPT und in anderen MCP-Clients.

**Kann Claude aus Cowork E-Mails senden?**
Ja, aus jedem Postfach, das Sie mit Standard oder Vollzugriff verbunden haben. [Kann Claude meine E-Mails lesen und senden?](/blog/can-claude-read-my-email#kann-claude-e-mails-senden) vergleicht, wie jeder Konnektor mit dem Senden umgeht.

## Nächster Schritt

[Kostenlos starten](/signup), das Postfach verbinden, das Sie am häufigsten prüfen, MCPEmails zu Claude hinzufügen und eine Cowork-Aufgabe fragen, was heute eine Antwort braucht. Fügen Sie die anderen Postfächer hinzu, wenn Sie eine Antwort statt mehrerer wollen.`,
};

export default translation;
