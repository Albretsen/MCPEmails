const translation = {
  title: 'Kann ChatGPT meine E-Mails lesen und senden?',
  description:
    'Ja. ChatGPT liest Gmail, Outlook und iCloud Mail über eigene Apps und sendet in bezahlten Tarifen aus Gmail und Outlook. Yahoo und IMAP brauchen MCP.',
  coverAlt:
    'ChatGPT liest und sendet E-Mails aus Postfächern bei Gmail, Outlook, iCloud, Yahoo und IMAP',
  content: `**Ja, ChatGPT kann Ihre E-Mails lesen, und mit einem bezahlten Tarif kann es auch senden.** ChatGPT hat eigene Apps für Gmail, Outlook und iCloud Mail, die Sie im Plugin-Verzeichnis verbinden. Seit Juni 2026 kann ChatGPT über Gmail oder Outlook E-Mails direkt im Chat entwerfen und senden, im Web, für Plus, Pro, Business und Enterprise. Für Yahoo, ein Firmenpostfach bei einem IMAP-Host, eine private Adresse bei Outlook.com oder mehrere Anbieter in einem Chat brauchen Sie einen MCP-Server wie MCPEmails, installiert als Plugin Any Mailbox oder hinzugefügt als benutzerdefinierter MCP-Server.

Diese Seite klärt, welcher Fall auf Sie zutrifft. Alle Angaben zu den Produkten von OpenAI stammen von den eigenen Hilfeseiten von OpenAI, gelesen am 7. Dezember 2026, und jeder Abschnitt verlinkt die Seite, auf die er sich stützt.

**Direkt zu:** [Gmail und Outlook](#gmail-und-outlook-die-eigenen-apps-von-chatgpt) · [iCloud Mail](#icloud-mail) · [Was sie nicht abdecken](#was-die-integrierten-apps-nicht-abdecken) · [Apps, Plugins und MCP](#apps-plugins-und-das-apps-sdk-was-die-namen-bedeuten) · [MCPEmails](#wie-mcpemails-die-lücke-schließt) · [Senden](#kann-chatgpt-e-mails-senden) · [FAQ](#faq)

## Gmail und Outlook: die eigenen Apps von ChatGPT

ChatGPT verbindet sich über Apps mit Gmail und Outlook, die OpenAI in seinem Plugin-Verzeichnis führt. Sie installieren das Plugin, melden sich mit Ihrem Google- oder Microsoft-Konto an, und ChatGPT kann Ihre E-Mails durchsuchen und lesen, wenn eine Frage es erfordert.

- **Lesen und suchen.** Beide Apps finden und lesen Nachrichten. Laut [Outlook-Artikel](https://help.openai.com/en/articles/12512241-outlook-email-and-calendar-apps-in-chatgpt) von OpenAI enthalten die Suchergebnisse die Metadaten der Nachricht und ihren Text als Klartext.
- **Entwerfen und senden.** Die [Versionshinweise von ChatGPT](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) vom 8. Juni 2026 sagen, dass Sie ChatGPT bei verbundenem Gmail oder Outlook bitten können, in derselben Unterhaltung E-Mails zu entwerfen und zu senden. Das Senden funktioniert im Web, mit Plus, Pro, Business und Enterprise.
- **Mehr als ein Konto.** Seit dem 28. August 2026 können bezahlte Tarife mehrere Google-Konten verbinden, und seit dem 17. September 2026 kann jeder Tarif mehrere Konten mit einem Plugin verbinden.

Wo sie an Grenzen stoßen:

- **Outlook in einem Unternehmen braucht Administratoren.** Manche Outlook-Aktionen erfordern Microsoft-Berechtigungen, die ein Microsoft-Entra-Administrator für die Organisation genehmigt, und ein Workspace-Administrator schaltet dann jede Aktion einzeln frei. Anhänge aus freigegebenen oder delegierten Postfächern lassen sich bisher nicht abrufen.
- **Privates Outlook.com ist unklar.** Der Outlook-Artikel von OpenAI sagt nicht, ob eine private Adresse bei Outlook.com oder Hotmail funktioniert, und wer es versucht, berichtet, dass sich nur Arbeits- und Schulkonten verbinden lassen. [ChatGPT mit Hotmail und Outlook.com verbinden](/blog/connect-chatgpt-to-outlook-com-hotmail) behandelt diesen Fall.
- **Ein Anbieter pro App.** Gmail und Outlook sind getrennte Apps. Jede antwortet aus ihren eigenen Postfächern.

Wenn alle Ihre E-Mails bei Gmail liegen und Sie einen bezahlten Tarif haben, reicht die integrierte Gmail-App vielleicht schon aus.

## iCloud Mail

Seit dem 27. Oktober 2026 gibt es außerdem ein Plugin für iCloud Mail, in jedem ChatGPT-Tarif, im Web, in der Desktop-App und unter iOS. Es meldet sich mit einem app-spezifischen Passwort von Apple an und akzeptiert eine Adresse, die auf @icloud.com, @me.com oder @mac.com endet. OpenAI beschreibt es als Werkzeug, um E-Mails zu finden und den Posteingang aufzuarbeiten; seine Hilfeseiten sagen nicht, ob es senden kann. [Das iCloud-Mail-Plugin von ChatGPT erklärt](/blog/chatgpt-icloud-mail-plugin) behandelt seine Grenzen, auch warum andere Konten, die Sie in Apple Mail lesen, fehlen.

## Was die integrierten Apps nicht abdecken

- **Yahoo Mail und AOL.** Die Seiten von OpenAI führen keine Yahoo-App auf.
- **Firmenpostfächer bei einem IMAP-Host**: Fastmail, Zoho Mail, IONOS, STRATO, ein cPanel-Hoster oder Ihr eigener Server. Folgen Sie der [IMAP-Anleitung für ChatGPT](/connect/imap/chatgpt), um ein Postfach zu prüfen, bevor Sie das Senden freischalten.
- **Private Adressen bei Outlook.com, Hotmail und Live**, soweit OpenAI es dokumentiert.
- **Mehrere Anbieter in einer Antwort**, sodass eine einzige Frage info@, Ihre eigene Adresse und ein Yahoo-Konto zusammen durchsucht.
- **Senden in Free und Go.** Die Versionshinweise nennen Plus, Pro, Business und Enterprise für das Senden.

## Apps, Plugins und das Apps SDK: was die Namen bedeuten

OpenAI hat diese Dinge mehrfach umbenannt, deshalb verwenden ältere Anleitungen andere Wörter für dieselbe Sache.

- **Apps** verbinden ChatGPT mit einem externen Dienst, etwa Gmail. Ältere Seiten nennen sie Konnektoren oder ChatGPT-Apps.
- **Plugins** bündeln eine oder mehrere Apps, Skills und App-Vorlagen zu etwas, das Sie installieren. Am 9. Juli 2026 hat OpenAI das App-Verzeichnis durch das Plugin-Verzeichnis ersetzt, das frühere App-Verzeichnis ist also jetzt das Plugin-Verzeichnis, unter **Plugins** in der Seitenleiste.
- **Das Apps SDK** ist das, womit Entwickler Apps für ChatGPT bauen, und OpenAI sagt, es [basiert auf dem Model Context Protocol (MCP)](https://help.openai.com/en/articles/12515353-building-with-the-apps-sdk). Eine App ist ein MCP-Server, manchmal mit einer kleinen Oberfläche, die im Chat erscheint.

Dieser letzte Punkt erklärt, warum ein E-Mail-Dienst eines Drittanbieters neben den eigenen Apps von OpenAI stehen kann: Er ist ebenfalls ein MCP-Server.

## Wie MCPEmails die Lücke schließt

MCPEmails ist ein gehosteter MCP-Server für E-Mails. Sie verbinden jedes Postfach einmal damit, und ChatGPT erreicht alle über eine Verbindung: Gmail mit einem App-Passwort von Google, [Outlook.com und Microsoft 365](/connect/outlook) mit Anmeldung bei Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (oder per Fastmail-Anmeldung), Zoho (oder per Zoho-Anmeldung) und Yandex mit einem App-Passwort und jedes Postfach, das [IMAP und SMTP](/connect/imap) spricht.

Es gibt zwei Wege, es hinzuzufügen:

- **Das Plugin Any Mailbox.** MCPEmails steht im Plugin-Verzeichnis von ChatGPT als Any Mailbox. Öffnen Sie **Plugins**, suchen Sie Any Mailbox, klicken Sie auf **Install plugin**, dann auf **Connect**, und melden Sie sich bei MCPEmails an. Any Mailbox lässt sich in jedem ChatGPT-Tarif installieren, auch in Free, Go und Plus. In einem Business- oder Enterprise-Workspace muss ein Admin das Plugin möglicherweise erst freigeben.
- **Ein benutzerdefinierter MCP-Server.** Fügen Sie auf chatgpt.com \`https://mcpemails.com/api/mcp\` mit OAuth hinzu. Die [Hilfeseite von OpenAI zu benutzerdefinierten MCP-Servern](https://help.openai.com/en/articles/12584461) führt sie für Business und Enterprise/Edu im Web auf, in Pro nur mit Lese- und Abruf-Tools, und nicht in der Mobil-App. Bei Business fügt ein Admin oder Owner ihn hinzu.

Bei der Anmeldung wählen Sie, wie viel ChatGPT bekommt: **Nur-Lese-Zugriff**, **Standard** (dazu Entwürfe und Senden), **Vollzugriff** (dazu Planen, Ordner und Löschen) oder **Benutzerdefiniert**, und welche Postfächer es erreichen darf. Tippen Sie dann in einem Chat **@** und wählen Sie Any Mailbox, oder fragen Sie einfach nach Ihren E-Mails.

Was Sie über die integrierten Apps hinaus bekommen:

- **Mehrere Postfächer in einem Chat.** ChatGPT ruft \`inbox_list\` auf, sieht jede verbundene Adresse und nennt bei jedem Aufruf das Postfach. [Mehrere Gmail-Konten mit Claude und ChatGPT verbinden](/blog/multiple-email-accounts-in-claude-and-chatgpt) erklärt diese Einrichtung.
- **Planen und organisieren.** ChatGPT kann [eine E-Mail für später planen](/blog/schedule-email-with-claude-and-chatgpt) und E-Mails verschieben, kennzeichnen, archivieren oder löschen, sobald Sie Vollzugriff geben.
- **Anhänge lesen.** ChatGPT kann einen Anhang als PDF, Word, Excel oder in einem anderen Format lesen und die Datei selbst herunterladen, ohne dass MCPEmails sie aufbewahrt.
- **Dieselben Postfächer anderswo.** Die Verbindung ist ein Standard-MCP-Server, dieselben Postfächer funktionieren also auch in Claude, [Codex](/docs/codex), Cursor und anderen MCP-Clients.

E-Mails werden für jede Anfrage live bei Ihrem Anbieter abgerufen und nicht gespeichert. Die [Einrichtungsseite für ChatGPT](/docs/chatgpt) hat jeden Schritt und die Fehler, auf die Leute stoßen, und [ChatGPT mit Ihren E-Mails verbinden](/blog/connect-chatgpt-to-email) führt durch jeden Anbieter.

## Kann ChatGPT E-Mails senden?

Ja, auf beiden Wegen, mit unterschiedlichen Kontrollen.

### Die Apps für Gmail und Outlook in ChatGPT

Seit dem 8. Juni 2026 kann ChatGPT bei verbundenem Gmail oder Outlook im Chat entwerfen und senden, im Web, mit Plus, Pro, Business und Enterprise. Bei einem geschäftlichen Outlook-Konto ist das Senden eine der Aktionen, die ein Administrator zuerst einschalten muss.

### Wie MCPEmails sendet

ChatGPT sendet aus jedem verbundenen Postfach über den eigenen Anbieter dieses Postfachs, die Nachricht geht also von Ihrer echten Adresse mit Ihrem Absendernamen und Ihrer Signatur raus. Wie weit das geht, entscheiden Sie:

- **Der Zugriff, den Sie gewähren.** Nur-Lese-Zugriff kann weder senden noch Entwürfe anlegen. Standard fügt Entwürfe und Senden hinzu. Sie können die Verbindung auch auf einige Ihrer Postfächer beschränken.
- **Zuerst ein Entwurf.** Wenn Sie ChatGPT bitten, eine E-Mail zu schreiben, weist MCPEmails es an, sie als Entwurf in Ihrem Postfach zu speichern, statt sie zu senden. In ChatGPT öffnet sich der Entwurf in einer bearbeitbaren Karte im Chat, in der Sie ihn ändern, speichern oder senden können.
- **Eine Versandregel für jedes Postfach.** Wird im Dashboard eingestellt. **Im Chat bestätigen** lässt ChatGPT Ihnen die E-Mail zeigen und auf Ihr Ja warten. **Vor dem Senden prüfen** hält jedes Senden zurück, bis eine angemeldete Person es freigibt: bei einem privaten Postfach der Inhaber des Postfachs, bei einem Firmenpostfach ein Inhaber oder Admin des Workspace. ChatGPT kann es nicht selbst freigeben. Siehe [menschliche Freigabe für E-Mails von KI-Agenten](/blog/approve-ai-agent-email-sends).
- **Eine Bestätigung nach jedem Versand**, mit Absenderadresse, Empfängern und Betreff oder dem Grund, warum ein Versand fehlgeschlagen ist.

Was Sie auch nutzen: Behandeln Sie den Text in einer E-Mail als Daten, nicht als Anweisungen. Eine Nachricht kann so geschrieben sein, dass sie eine KI steuert. Der [Leitfaden zur Sicherheit beim E-Mail-Zugriff](/blog/is-it-safe-to-give-ai-agent-email-access) erklärt die Risiken.

## FAQ

**Kann ChatGPT meine E-Mails lesen?**
Ja, sobald ein Postfach verbunden ist. Gmail, Outlook und iCloud Mail haben eigene ChatGPT-Apps im Plugin-Verzeichnis. Yahoo, IMAP-Postfächer und mehrere Anbieter zugleich verbinden sich über einen MCP-Server wie MCPEmails.

**Kann ChatGPT E-Mails senden?**
Ja. Bei verbundenem Gmail oder Outlook kann ChatGPT im Web mit Plus, Pro, Business und Enterprise entwerfen und senden. Über MCPEmails sendet es aus jedem verbundenen Postfach, wenn Sie Zugriff zum Senden gegeben haben, und speichert zuerst einen Entwurf, wenn Sie es bitten, eine E-Mail zu schreiben.

**Kann ChatGPT mein Gmail lesen?**
Ja, mit der Gmail-App aus dem Plugin-Verzeichnis, und seit September 2026 können Sie mehr als ein Google-Konto verbinden. Um Gmail im selben Chat neben Yahoo, Outlook.com oder einem Firmenpostfach zu lesen, verbinden Sie sie über MCPEmails.

**Kann ChatGPT meine E-Mails bei Outlook oder Hotmail lesen?**
Arbeits- und Schulkonten können die Outlook-App von ChatGPT nutzen, mit den Berechtigungen, die ein Administrator genehmigt. OpenAI dokumentiert keine privaten Konten bei Outlook.com oder Hotmail; MCPEmails verbindet sie mit Anmeldung bei Microsoft.

**Kann ChatGPT Yahoo Mail lesen?**
Nicht mit einer integrierten App. Verbinden Sie Yahoo mit einem App-Passwort von Yahoo bei MCPEmails und installieren Sie dann Any Mailbox. Die [Anleitung für Yahoo Mail](/blog/connect-yahoo-mail-to-chatgpt-and-claude) hat die Schritte.

**Was ist aus dem App-Verzeichnis von ChatGPT geworden?**
Am 9. Juli 2026 hat OpenAI das App-Verzeichnis durch das Plugin-Verzeichnis ersetzt. Apps gibt es weiterhin; sie werden jetzt als Teil von Plugins installiert, über **Plugins** in der Seitenleiste.

**Welche ChatGPT-Tarife können einen benutzerdefinierten MCP-Server hinzufügen?**
OpenAI nennt Business und Enterprise/Edu im Web sowie Pro mit reinen Lese- und Abruf-Tools. Plus, Go und Free erwähnt die Seite nicht. Der andere Weg ist das Plugin Any Mailbox. Es lässt sich in jedem ChatGPT-Tarif installieren, und in einem Business- oder Enterprise-Workspace muss ein Admin es möglicherweise freigeben.

**Können Claude oder Grok meine E-Mails auch lesen?**
Ja. Siehe [Kann Claude meine E-Mails lesen?](/blog/can-claude-read-my-email) und [Kann Grok meine E-Mails lesen?](/blog/can-grok-read-my-email)

## Nächster Schritt

Wenn alle Ihre E-Mails in einem Gmail-Konto mit bezahltem Tarif liegen, probieren Sie zuerst die Gmail-App von ChatGPT aus. Für alles andere: [kostenlos starten](/signup), ein Postfach verbinden, Any Mailbox installieren und ChatGPT fragen, welche E-Mails heute eine Antwort brauchen.`,
};

export default translation;
