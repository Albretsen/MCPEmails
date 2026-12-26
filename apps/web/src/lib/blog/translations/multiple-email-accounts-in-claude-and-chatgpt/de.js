const translation = {
  title: 'Mehrere Gmail-Konten mit Claude und ChatGPT verbinden',
  description:
    'Mehrere Gmail-Konten mit Claude verbinden, über „Add another account“. Wann Claudes Konnektor genügt und wann ein MCP-Konnektor für alle Postfächer passt.',
  coverAlt:
    'Mehrere berufliche und private E-Mail-Konten über einen MCP-Konnektor mit Claude und ChatGPT verbunden',
  content: `**Ja, Sie können mehrere Gmail-Konten mit Claude verbinden.** Seit dem 16. Dezember 2026 nimmt Claudes eigener Gmail-Konnektor mehr als ein Google-Konto auf: Öffnen Sie unter **Anpassen** den Eintrag **Gmail** und wählen Sie **Add another account** (weiteres Konto hinzufügen). Das Gmail-Plugin von ChatGPT kann das seit August 2026. Wenn alle Ihre Postfächer Gmail-Konten sind, brauchen Sie nicht mehr.

Diese Anleitung zeigt zuerst diese Schritte. Danach geht es um das, was die integrierten Konnektoren auslassen: Ihre eigene Adresse, info@, vertrieb@ und das Rechnungspostfach bei verschiedenen Anbietern, beantwortet in einer Unterhaltung und in beiden Assistenten.

**Direkt zu:** [Mehrere Gmail-Konten in Claude](#mehrere-gmail-konten-mit-claude-verbinden) · [Integrierte Konnektoren](#was-die-integrierten-konnektoren-können) · [Ein Konnektor für alle Postfächer](#ein-konnektor-für-alle-postfächer) · [Einrichtung in Claude](#in-claude-hinzufügen) · [Einrichtung in ChatGPT](#in-chatgpt-hinzufügen) · [Tarife](#wie-viele-postfächer-jeder-tarif-verbindet)

## Mehrere Gmail-Konten mit Claude verbinden

1. Öffnen Sie in Claude **Anpassen** und dort **Gmail**.
2. Wählen Sie **Add another account** (weiteres Konto hinzufügen) und melden Sie sich mit dem nächsten Google-Konto an.
3. Fragen Sie in einer Unterhaltung über alle Konten hinweg, zum Beispiel „Suche in meinem beruflichen und meinem privaten Gmail nach der Hetzner-Rechnung“.

[Das Changelog von Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) führt das als Beta für die Einzeltarife Free, Pro und Max auf, auf claude.ai, in der Desktop-App, auf iOS und Android. Derselbe Schritt fügt weitere Konten für Google Calendar und Google Drive hinzu.

**Für wen das genügt.** Für alle, deren E-Mails vollständig in Gmail liegen und die sie nur in Claude brauchen. Es gibt nichts zu installieren.

**Wann MCPEmails besser passt:**

- **Gmail neben anderen Anbietern.** Outlook.com, iCloud, Yahoo oder ein Firmenpostfach auf eigener Domain oder bei einem beliebigen IMAP-Hoster, in derselben Unterhaltung wie Gmail.
- **Dieselben Postfächer in jedem Assistenten.** Eine Verbindung funktioniert in Claude, ChatGPT, Cursor und anderen MCP-Clients.
- **Mehr Kontrolle über das Senden.** Eine Nachricht kann auf Ihre Freigabe auf mcpemails.com warten, außerhalb der Unterhaltung. Eine Verbindung kann auf Nur-Lesen beschränkt sein. Nachrichten lassen sich für später planen.

## Was die integrierten Konnektoren können

Beide Assistenten bringen eigene E-Mail-Konnektoren mit, und die haben sich schnell entwickelt. Hier der Stand vom Dezember 2026.

- **ChatGPT.** Seit Ende August 2026 können die eigenen Plugins für Gmail, Google Calendar und Google Contacts bei Plus, Pro, Business und Enterprise mehr als ein Konto halten, sodass ein privates und ein berufliches Gmail in derselben Unterhaltung sein können. Im September hat OpenAI mehrere Konten auf weitere Plugins ausgeweitet. Wenn alle Ihre Postfächer Google-Konten sind, reicht Ihnen vielleicht das eigene Plugin von ChatGPT.
- **Claude.** Seit dem 16. Dezember 2026 kann der Gmail-Konnektor mehr als ein Google-Konto halten, als Beta in den Einzeltarifen Free, Pro und Max. Die [Schritte stehen oben](#mehrere-gmail-konten-mit-claude-verbinden).

Wofür keiner von beiden gebaut ist: das Postfach, das eine Firma tatsächlich auf ihrer eigenen Domain betreibt, wenn diese Domain nicht bei Google oder Microsoft liegt. IONOS, Zoho Mail, Namecheap Private Email, STRATO, Migadu, ein cPanel-Hoster oder Ihr eigener Server. Diese sprechen IMAP und SMTP, und um sie zu erreichen, braucht es etwas, das IMAP spricht. [So verbinden Sie jedes E-Mail-Konto mit Claude oder ChatGPT](/blog/connect-any-email-to-claude-and-chatgpt) zeigt jeden Weg, auch die anderen gehosteten Dienste und die selbst betriebenen.

## Ein Konnektor für alle Postfächer

MCPEmails ist ein gehosteter MCP-Server. Sie verbinden jedes Postfach einmal damit, und Ihr KI-Client erreicht alle über eine URL:

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **Beliebige Mischung von Anbietern.** Gmail und Google Workspace (Google-App-Passwort), Outlook und Microsoft 365 („Mit Microsoft anmelden“), iCloud, Fastmail, Yahoo, Zoho, Yandex und jedes Postfach, das IMAP und SMTP spricht. Unter [connect](/connect) gibt es eine Seite pro Hoster, darunter [IONOS](/connect/ionos), [Zoho Mail](/connect/zoho), [Namecheap](/connect/namecheap), [STRATO](/connect/strato), [Migadu](/connect/migadu), [Google Workspace](/connect/google-workspace) und [Microsoft 365](/connect/office365).
- **Dieselben Postfächer in beiden Assistenten.** Es ist ein Standard-MCP-Server, die eine Verbindung funktioniert also in Claude und in ChatGPT, ebenso in Cursor, VS Code und anderen MCP-Clients. Fügen Sie ein Postfach einmal hinzu, und jeder Client sieht es.
- **Der Agent weiß, welches Postfach welches ist.** Er ruft \`inbox_list\` auf und erhält jede verbundene Adresse mit ihrem Anzeigenamen. Jedes andere Tool nennt das Postfach, mit dem es arbeitet, Sie sagen also einfach „in vertrieb@“.
- **Antworten gehen von der richtigen Adresse raus.** Jedes Postfach sendet über seinen eigenen Anbieter oder SMTP-Server, mit eigenem Absendernamen und eigener Signatur. Eine Antwort in einem Verlauf in support@ geht von support@ raus.

Die E-Mails, die ein Assistent liest, werden für jede Anfrage live abgerufen und nicht gespeichert. Aufbewahrt wird, was warten muss oder was eine von Ihnen eingeschaltete Funktion braucht, etwa eine Nachricht, die Sie für später planen, oder ein Versand, der auf Ihre Freigabe wartet.

## Die Postfächer verbinden

Öffnen Sie im Dashboard von MCPEmails **Postfächer**, dann **Postfach verbinden**, einmal pro Postfach:

- **Firmenpostfach auf eigener Domain.** Wählen Sie **IMAP** und geben Sie die Adresse ein. Gängige Hoster werden an der Adresse erkannt, eine Google-Workspace-Domain an ihren Mail-Einträgen, die Einstellungen füllen sich also selbst aus. Verwenden Sie das Passwort oder App-Passwort, das Ihr Hoster verlangt.
- **Gmail oder Google Workspace.** Ein Google-App-Passwort über IMAP. Google bietet es erst an, wenn die Bestätigung in zwei Schritten aktiv ist, und bei Workspace kann Ihr Administrator App-Passwörter und IMAP abschalten.
- **Outlook oder Microsoft 365.** „Mit Microsoft anmelden“. Bei einem Arbeits- oder Schulkonto muss unter Umständen der IT-Administrator die App einmal für die gesamte Organisation freigeben.

Geben Sie jedem Postfach einen klaren Anzeigenamen, etwa „Acme Vertrieb“ statt „arbeit2“. Daran unterscheidet der Agent die Postfächer, und diesen Namen sehen die Empfänger.

## In Claude hinzufügen

In claude.ai oder Claude Desktop:

1. Öffnen Sie **Anpassen → Konnektoren**.
2. Klicken Sie auf **+ Hinzufügen** und dann auf **Benutzerdefinierten Konnektor hinzufügen**. Nennen Sie ihn MCPEmails, fügen Sie \`https://mcpemails.com/api/mcp\` ein und klicken Sie auf **Weiter**.
3. Übernehmen Sie die erkannten Anmeldeeinstellungen, klicken Sie auf **Hinzufügen**, melden Sie sich bei MCPEmails an und stimmen Sie zu.
4. Klicken Sie in einem Chat unten links auf **+**, wählen Sie **Konnektoren** und schalten Sie MCPEmails ein.

Der Free-Tarif von Claude erlaubt einen benutzerdefinierten Konnektor, Pro und Max haben keine Begrenzung. Bei Team und Enterprise fügt ein Owner ihn unter **Organisationseinstellungen → Konnektoren** hinzu, und Mitglieder klicken unter **Anpassen → Konnektoren** auf **Verbinden**.

Jedes verbundene Postfach ist jetzt verfügbar. Details stehen in der [Anleitung für Claude](/blog/connect-claude-to-email).

Für zwei geschäftliche Outlook-Konten lesen Sie [mehrere Microsoft 365-Konten mit Claude verbinden](/blog/multiple-microsoft-365-accounts-in-claude). Die Anleitung enthält einen Test für jede Adresse und einen eigenen Weg für delegierte Postfächer.

## In ChatGPT hinzufügen

**Am schnellsten: das Plugin-Verzeichnis.** Seit dem 16. November 2026 ist MCPEmails im Plugin-Verzeichnis von ChatGPT als **Any Mailbox** gelistet. Öffnen Sie in ChatGPT **Plugins**, suchen Sie nach Any Mailbox, klicken Sie auf **Install plugin** und dann auf **Connect**, und melden Sie sich bei MCPEmails an. Any Mailbox lässt sich in jedem ChatGPT-Tarif installieren, auch in Free, Go und Plus. In einem Business- oder Enterprise-Workspace muss ein Admin das Plugin möglicherweise erst freigeben. Erlaubt Ihr Workspace es nicht, fügen Sie mit den folgenden Schritten einen benutzerdefinierten MCP-Server hinzu.

Ein kostenpflichtiger ChatGPT-Tarif kann auf chatgpt.com im Browser einen benutzerdefinierten MCP-Server hinzufügen; in der Mobil-App geht das nicht. Die Hilfeseite von OpenAI führt Business und Enterprise/Edu auf, wo ein Admin oder Owner ihn für den Workspace hinzufügt, und nur Lese- und Abruf-Tools in Pro; Go und Plus werden nicht erwähnt.

1. Öffnen Sie **Plugins**, dann **Persönlich**, klicken Sie oben rechts auf **Hinzufügen** und wählen Sie **Benutzerdefinierten MCP-Server hinzufügen**.
2. Nennen Sie ihn MCPEmails, fügen Sie \`https://mcpemails.com/api/mcp\` unter **Verbindung** ein, wählen Sie **OAuth**, setzen Sie das Häkchen bei **Ich verstehe und möchte fortfahren** und klicken Sie auf **Als Plugin erstellen**.
3. Melden Sie sich bei MCPEmails an und stimmen Sie zu.
4. Tippen Sie in einem Chat **@** und wählen Sie MCPEmails. Die Auswahl gilt für diese eine Nachricht. Erwähnen Sie MCPEmails also erneut mit @, wenn eine Folgefrage Ihre E-Mails braucht.

Die [Anleitung für ChatGPT](/blog/connect-chatgpt-to-email) behandelt die Menüs und die häufigen Fehler.

## Prompts, die mehrere Postfächer nutzen

> Gehen Sie vertrieb@ und info@ durch und listen Sie jede Anfrage aus dieser Woche auf, die noch niemand beantwortet hat. Eine gemeinsame Liste, jeweils mit dem Postfach, aus dem sie stammt. Senden oder verschieben Sie nichts.

> Finden Sie die Hetzner-Rechnung aus dem August. Durchsuchen Sie alle verbundenen Postfächer und sagen Sie mir, in welchem sie liegt.

> Entwerfen Sie von support@ eine Antwort auf die neueste Beschwerde zur Lieferung. Zeigen Sie sie mir, bevor Sie sie senden.

In Pro und Business kann ein Aufruf alle Postfächer auf einmal durchsuchen. In Free und Personal erreicht ein Aufruf ein Postfach. „Alle Postfächer durchsuchen“ heißt dann, dass der Agent die Suche einmal pro Postfach ausführt und die Antworten zusammenführt. Bitten Sie um eine gemeinsame Liste, sonst bekommen Sie womöglich einen Bericht pro Konto. [Mehrere E-Mail-Konten mit KI verwalten](/blog/manage-multiple-email-accounts-with-ai) geht tiefer auf Berechtigungen, Absenderidentität und die Prüfung pro Postfach ein.

## Ein Mensch bleibt am Senden-Knopf

Stellen Sie die **Versandregel** eines Postfachs auf **Vor dem Senden prüfen**, und jedes Senden, Antworten, Weiterleiten, Senden eines Entwurfs und geplante Senden aus diesem Postfach wartet auf die Freigabe durch eine angemeldete Person: auf der Seite **Freigaben** im Dashboard, über die Freigabe-E-Mail oder in der MCPEmails-App auf dem Smartphone. Die Einstellung gilt pro Postfach: Das Rechnungspostfach kann zurückgehalten werden, während Ihr eigenes frei sendet. Sie ist in jedem Tarif enthalten, auch in Free. Siehe [Freigabe durch einen Menschen für KI-E-Mails](/blog/approve-ai-agent-email-sends).

## Wie viele Postfächer jeder Tarif verbindet

- **Free:** ein Postfach.
- **Personal:** mehrere Postfächer, für eine Person.
- **Pro:** noch mehr Postfächer, weiterhin mit einem Login.
- **Business:** ein Kontingent enthaltener Postfächer mit einem Preis pro weiterem Postfach, und für den Fall, dass eine zweite Person einen eigenen Login braucht.

Eine Firma mit info@, vertrieb@ und rechnungen@ plus Ihrer eigenen Adresse hat vier Postfächer, womit Sie bei Pro landen. Aktuelle Postfachzahlen und Preise stehen auf der [Preisseite](/pricing), und [MCPEmails für Unternehmen](/for/business) zeigt, wie eine Person alle Firmenpostfächer mit einem Agenten betreut.

Wenn zwei Personen support@ beantworten, [geben Sie jeder Person eigene Berechtigungen für das Postfach](/blog/shared-inbox-chatgpt-claude).

## FAQ

**Wie verbinde ich mehrere Gmail-Konten mit Claude?**
Öffnen Sie in Claude **Anpassen**, dann **Gmail**, wählen Sie **Add another account** (weiteres Konto hinzufügen) und melden Sie sich mit dem nächsten Google-Konto an. Anthropic führt das als Beta für die Einzeltarife Free, Pro und Max auf.

**Kann Claude mehr als ein E-Mail-Konto gleichzeitig nutzen?**
Ja. Claudes eigener Gmail-Konnektor kann mehrere Google-Konten halten. Für andere Anbieter oder eine Mischung verbinden Sie jedes Postfach mit MCPEmails, fügen Sie Claude einen benutzerdefinierten Konnektor hinzu, und Claude sieht alle und nennt bei jedem Aufruf das Postfach.

**Kann ChatGPT mehr als ein E-Mail-Konto nutzen?**
Das eigene Gmail-Plugin kann inzwischen mehrere Google-Konten halten. Für Postfächer, die nicht bei Google liegen, etwa eine Firmenadresse bei IONOS, Zoho oder einem cPanel-Hoster, installieren Sie MCPEmails als Plugin Any Mailbox, und jedes verbundene Postfach ist verfügbar.

**Brauche ich einen eigenen Konnektor pro Postfach?**
Nein. Eine Konnektor-URL deckt alle Postfächer in Ihrem MCPEmails-Workspace ab, und dieselbe URL funktioniert in Claude, ChatGPT und anderen MCP-Clients.

**Geht eine Antwort von der richtigen Adresse raus?**
Ja. Jedes Postfach sendet über seinen eigenen Anbieter oder Mailserver mit eigenem Anzeigenamen und eigener Signatur. Um bei einem IMAP-Postfach von einer anderen Adresse zu senden, fügen Sie diese in den Einstellungen des Postfachs im Dashboard hinzu und bestätigen sie mit dem Code, der an diese Adresse gesendet wird. Outlook sendet von der verbundenen Adresse, und eine nicht bestätigte Absenderadresse wird abgelehnt.

**Werden die E-Mails aus all diesen Konten gespeichert?**
Die E-Mails, die ein Assistent liest, nicht: Sie werden bei jeder Anfrage live von Ihrem Anbieter abgerufen und verworfen. Gespeichert werden die verschlüsselte Zugangsberechtigung für jedes Postfach und das, was eine von Ihnen eingeschaltete Funktion braucht, etwa eine geplante Nachricht. Siehe [Sicherheit](/security).

## Nächster Schritt

[Kostenlos starten](/signup) mit Ihrem meistgenutzten Postfach, den Konnektor von MCPEmails zu Claude oder ChatGPT hinzufügen und fragen, was heute eine Antwort braucht. Verbinden Sie die anderen Postfächer, wenn Sie eine Antwort statt mehrerer möchten.`,
};

export default translation;
