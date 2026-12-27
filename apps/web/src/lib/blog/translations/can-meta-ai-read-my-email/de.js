const translation = {
  title: 'Kann Meta AI meine E-Mails lesen? Meta AI, Muse, WhatsApp',
  description:
    'Meta AI verbindet Apps aus einer festen Liste. Muse, Metas Agenten-App, hat Konnektoren für Gmail und Outlook und nimmt einen eigenen für Yahoo, iCloud, IMAP.',
  coverAlt:
    'Meta AI, Muse und WhatsApp neben Postfächern bei Gmail, Outlook, Yahoo, iCloud und IMAP',
  content: `**Meta AI, der Assistent in der eigenen App und in WhatsApp, Instagram und Messenger, kann E-Mails nur aus den Apps auf seiner festen Liste lesen und keinen weiteren E-Mail-Dienst hinzufügen.** Muse, Metas separate Agenten-App, hat eigene Konnektoren für Gmail und Outlook Mail und nimmt außerdem einen eigenen Konnektor an. So erreicht Muse über MCPEmails Yahoo, iCloud oder jedes IMAP-Postfach. In WhatsApp können Sie mit Muse chatten, ein eigener Konnektor lässt sich aber nur in der Muse-App verbinden.

**Direkt zu:** [Meta AI](#meta-ai-eine-feste-liste-von-apps) · [Muse](#muse-gmail-outlook-mail-und-eigene-konnektoren) · [WhatsApp](#whatsapp-instagram-und-messenger) · [Andere Postfächer](#jedes-postfach-mit-muse-verbinden) · [Senden](#kann-muse-e-mails-senden) · [FAQ](#faq)

## Meta AI: eine feste Liste von Apps

Meta AI ist der Assistent auf meta.ai, in der Meta-AI-App und in WhatsApp, Instagram, Messenger und Facebook. Metas [Hilfeseite zum Verbinden von Apps mit Meta AI](https://www.meta.com/help/artificial-intelligence/1066348732357744/) behandelt Kalender, E-Mail und andere Apps von Drittanbietern. Alle stammen aus der Liste, die Meta Ihnen zeigt:

- **In der App:** Öffnen Sie das Menü, dann **Settings**, **Apps**, wählen Sie eine App, tippen Sie auf **Connect** und dann auf **Yes, connect**.
- **Im Web:** Klicken Sie auf Ihr Profilbild, dann auf **Settings**, **Apps**, und verbinden Sie auf dieselbe Weise.

Die Seite beschreibt keinen Weg, einen Dienst hinzuzufügen, der nicht auf dieser Liste steht: keine Serveradresse zum Eintragen und keinen eigenen Konnektor. Steht Ihr E-Mail-Anbieter in Ihrem Konto nicht auf der Liste, kann Meta AI dieses Postfach nicht lesen, und MCPEmails lässt sich nicht zu Meta AI hinzufügen.

## Muse: Gmail, Outlook Mail und eigene Konnektoren

Muse ist ein anderes Produkt als Meta AI. Es ist Metas Agenten-App, auf muse.ai und auf Smartphones. Die beiden halten ihre Verbindungen getrennt: Ein Dienst, den Sie in Meta AI verbunden haben, ist in Muse nicht verbunden, und umgekehrt.

Muse führt seine integrierten Konnektoren unter **Settings**, dann **Connectors** auf. Für E-Mail sind das **Gmail** und **Outlook Mail**. Liegen alle Ihre E-Mails bei einem davon, verbinden Sie das Postfach zuerst dort.

Muse nimmt außerdem **eigene Konnektoren** an. Metas [Hilfeseite zu Konnektoren in Muse](https://www.meta.com/help/superintelligence/1687253048996149/) sagt, dass Sie einen erstellen, indem Sie Muse in einem Chat darum bitten, und dass Meta eigene Konnektoren nicht prüft. Das ist der Weg für die E-Mails, für die Muse keinen Konnektor hat:

- **Yahoo Mail und AOL.**
- **iCloud Mail.**
- **Firmenpostfächer bei einem IMAP-Host**: Fastmail, IONOS, STRATO, GMX, ein cPanel-Hoster oder Ihr eigener Server.
- **Mehrere Postfächer verschiedener Anbieter in einem Chat.**

Meta bietet Muse Erwachsenen in den USA, Kanada, dem Vereinigten Königreich, der EU, Norwegen, der Schweiz, Japan, Korea, Brasilien, Mexiko, Australien und weiteren Märkten an. Laut Meta unterscheiden sich die angezeigten Konnektoren je nach Markt und Konto.

## WhatsApp, Instagram und Messenger

In WhatsApp können zwei verschiedene Assistenten auftauchen, und sie lassen sich leicht verwechseln.

- **Meta AI in WhatsApp** ist der Assistent mit der oben beschriebenen festen Liste von Apps.
- **Muse in WhatsApp** ist ein Chat mit Ihrem Muse-Agenten. [Die Hilfeseite von WhatsApp](https://faq.whatsapp.com/1135041965850388/) sagt, dass eigene Konnektoren vorerst nur in der Muse-App verbunden werden können und dass Muse in WhatsApp noch in einer begrenzten Zahl von Ländern getestet wird.

Die Einrichtung unten beginnt also in der Muse-App oder auf muse.ai, nie in WhatsApp. Laut Meta lässt sich Muse auch aus Nachrichten in Messenger und Instagram nutzen. Erledigen Sie die Einrichtung in jedem Fall in der Muse-App.

## Jedes Postfach mit Muse verbinden

MCPEmails ist ein gehosteter MCP-Server für E-Mails. Sie verbinden jedes Postfach einmal damit, und Muse erreicht alle über einen eigenen Konnektor. Diesen Prompt braucht Muse:

\`\`\`
Erstelle einen eigenen Konnektor namens MCPEmails für den MCP-Remoteserver unter https://mcpemails.com/api/mcp mit Streamable HTTP und OAuth. Zeige mir den Anmeldelink.
\`\`\`

1. [Kostenloses Konto bei MCPEmails erstellen](/signup) und unter **Postfächer** mit **Postfach verbinden** ein Postfach hinzufügen.
2. Öffnen Sie einen neuen Chat in der Muse-App oder auf muse.ai und fügen Sie den Prompt oben ein.
3. Muse postet eine Karte für den Konnektor. Klicken Sie auf **Connect**. Meta weist darauf hin, dass es eigene Konnektoren nicht prüft.
4. Prüfen Sie, ob die Anmeldeseite auf mcpemails.com liegt, melden Sie sich an und legen Sie fest, wie viel Zugriff Muse bekommt: **Nur-Lese-Zugriff**, **Standard** (dazu Entwürfe und Senden) oder **Vollzugriff** (dazu Planen, Ordner und Löschen). Wählen Sie **Bestimmte Postfächer**, um nur einige Ihrer Postfächer freizugeben.
5. Fragen Sie zurück in Muse, welche Postfächer es sieht. Bei jeder Tool-Anfrage bittet Muse Sie, **Allow once**, **Always allow** oder **Deny** zu wählen.

Halten Sie Postfachpasswörter aus dem Chat heraus. Fragt Muse nach einem Passwort oder einem Schlüssel, bitten Sie es um den OAuth-Anmeldelink. Um die Verbindung zu entfernen, öffnen Sie in Muse **Settings**, dann **Connectors**.

Für jedes Postfach gibt es eine eigene Anleitung: [Yahoo Mail in Muse](/connect/yahoo/muse), [iCloud Mail in Muse](/connect/icloud/muse) und [jedes IMAP-Postfach in Muse](/connect/imap/muse). Die [Einrichtungsseite für Muse](/docs/muse) behandelt auch Muse Code im Terminal.

### Was MCPEmails ergänzt

- **Jeder Anbieter.** [Yahoo Mail](/connect/yahoo) und [iCloud Mail](/connect/icloud) mit einem App-Passwort, [Outlook.com](/connect/outlook) und [geschäftliches Microsoft 365](/connect/office365) mit Anmeldung bei Microsoft, [Gmail](/connect/gmail) mit einem App-Passwort von Google und jedes Postfach, das [IMAP und SMTP](/connect/imap) spricht.
- **Mehrere Postfächer in einem Chat.** Jede verbundene Adresse steht über den einen Konnektor zur Verfügung, und Muse nennt bei jeder Anfrage das Postfach.
- **Zugriff, den Sie festlegen.** Nur-Lese-Zugriff, Standard oder Vollzugriff, beschränkt auf die Postfächer, die Sie auswählen, mit einem Prüfschritt pro Postfach, bevor etwas gesendet wird.
- **Dieselben Postfächer in anderen Apps.** Eine Einrichtung funktioniert auch in [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) und [Grok](/docs/grok).

E-Mails werden für jede Anfrage live bei Ihrem Anbieter abgerufen und nicht gespeichert. Gespeichert bleiben: die verschlüsselten Zugangsdaten jedes Postfachs und das, was eine von Ihnen genutzte Funktion braucht, etwa eine geplante Nachricht, ein zur Prüfung zurückgehaltener Versand, eine Erinnerung oder das Ausführungsprotokoll der Automatisierungen. Die Daten werden in Stockholm gespeichert.

## Kann Muse E-Mails senden?

Über MCPEmails ja, aus jedem verbundenen Postfach, über den eigenen Anbieter dieses Postfachs. Sie entscheiden, wie weit das geht:

- **Der Zugriff, den Sie gewähren.** Nur-Lese-Zugriff kann weder senden noch Entwürfe anlegen. Standard fügt Entwürfe und Senden hinzu.
- **Zuerst ein Entwurf.** Wenn Sie Muse bitten, eine E-Mail zu schreiben, weist MCPEmails es an, sie als Entwurf in Ihrem Postfach zu speichern, statt sie zu senden.
- **Eine Versandregel für jedes Postfach.** Wird im Dashboard eingestellt. **Im Chat bestätigen** lässt Muse Ihnen die E-Mail zeigen und auf Ihr Ja warten. **Vor dem Senden prüfen** hält jedes Senden zurück, bis eine angemeldete Person es freigibt: bei einem privaten Postfach der Inhaber des Postfachs, bei einem Firmenpostfach ein Inhaber oder Admin des Workspace. Muse kann es nicht selbst freigeben. Siehe [menschliche Freigabe für E-Mails von KI-Agenten](/blog/approve-ai-agent-email-sends).
- **Die eigene Rückfrage von Muse.** Muse bittet Sie, jede Tool-Anfrage zu erlauben, sofern Sie nicht Always allow gewählt haben.

Was die eigenen Konnektoren von Muse für Gmail und Outlook Mail dürfen, sehen Sie, wenn Sie den Konnektor in Muse unter **Settings**, **Connectors** öffnen.

Behandeln Sie den Text in einer E-Mail als Daten, nicht als Anweisungen: Eine Nachricht kann so geschrieben sein, dass sie eine KI steuert, und ein Prüfschritt fängt das ab, bevor etwas Ihr Postfach verlässt. Der [Leitfaden zur Sicherheit beim E-Mail-Zugriff](/blog/is-it-safe-to-give-ai-agent-email-access) erklärt die Risiken.

## FAQ

**Kann Meta AI meine E-Mails lesen?**
Nur aus einer App auf der eigenen Liste von Meta AI, verbunden unter Settings, Apps. Meta AI kann keinen weiteren E-Mail-Dienst hinzufügen. Muse, Metas separate Agenten-App, hat Konnektoren für Gmail und Outlook Mail und nimmt eigene Konnektoren für andere Postfächer an.

**Ist Muse dasselbe wie Meta AI?**
Nein. Es sind getrennte Produkte mit getrennten Verbindungen. Wer einen Dienst im einen verbindet, hat ihn im anderen nicht verbunden.

**Kann ich meine E-Mails mit Meta AI in WhatsApp verbinden?**
Meta AI in WhatsApp nutzt dieselbe feste Liste von Apps wie die Meta-AI-App. Muse in WhatsApp ist ein eigener Chat, und laut der Hilfeseite von WhatsApp lässt sich ein eigener Konnektor vorerst nur in der Muse-App verbinden.

**Kann Muse Gmail und Outlook lesen?**
Ja. Gmail und Outlook Mail sind integrierte Konnektoren in Muse, unter Settings, Connectors.

**Kann Muse E-Mails bei Yahoo oder iCloud lesen?**
Von sich aus nicht. Verbinden Sie das Postfach mit einem App-Passwort von Yahoo oder Apple mit MCPEmails und bitten Sie Muse dann, einen eigenen Konnektor für MCPEmails zu erstellen.

**Wo ist Muse verfügbar?**
Meta bietet Muse Erwachsenen in den USA, Kanada, dem Vereinigten Königreich, der EU, Norwegen, der Schweiz, Japan, Korea, Brasilien, Mexiko, Australien und weiteren Märkten an. Die Konnektoren unterscheiden sich je nach Markt und Konto.

**Speichert MCPEmails meine E-Mails?**
Nein. Der Inhalt von Nachrichten wird bei jeder Anfrage live bei Ihrem Anbieter abgerufen und verworfen, sobald die Antwort gesendet ist. Unter [Sicherheit](/security) steht, was gespeichert bleibt.

## Nächster Schritt

Wenn alle Ihre E-Mails bei Gmail oder Outlook liegen, probieren Sie zuerst den eigenen Konnektor von Muse aus. Für alles andere: [kostenlos starten](/signup), ein Postfach verbinden, den Prompt in Muse einfügen und fragen, welche E-Mails heute eine Antwort brauchen.`,
};

export default translation;
