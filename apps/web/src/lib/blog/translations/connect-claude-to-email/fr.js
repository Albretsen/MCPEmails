const translation = {
  title: 'Connecter Claude à votre e-mail : iCloud, Apple Mail, Yahoo, IMAP',
  description:
    'Comment connecter Claude à iCloud, Yahoo, Outlook ou toute boîte IMAP via MCP, y compris les comptes que vous lisez dans Apple Mail. Deux minutes, sans code, rien de stocké.',
  coverAlt:
    'Connecter Claude à Gmail, Outlook, iCloud, Fastmail, Yahoo, Zoho et aux e-mails IMAP avec MCPEmails',
  content: `Pour connecter Claude à votre messagerie, connectez la boîte à MCPEmails une seule fois, puis ajoutez MCPEmails à Claude avec un bouton et connectez-vous. Cela fonctionne avec iCloud, Yahoo, Outlook, Gmail, Fastmail, Zoho et toute autre boîte IMAP, y compris les comptes que vous lisez dans Apple Mail. Les connecteurs de Claude couvrent Gmail et Microsoft 365 ; MCPEmails ajoute les autres fournisseurs, réunit plusieurs boîtes dans une même conversation et vous permet d'exiger une approbation avant tout envoi.

Vous n'avez aucun code à écrire, aucun SDK à installer et aucune clé API à utiliser lorsque vous passez par le flux OAuth de Claude. Les e-mails sont récupérés en direct auprès de votre fournisseur pour chaque requête et MCPEmails ne les stocke pas.

**Accéder à votre fournisseur :** [Gmail](#gmail-et-google-workspace) · [iCloud](#icloud-mail) · [Apple Mail](#apple-mail) · [Fastmail](#fastmail) · [Outlook](#outlook-et-microsoft-365) · [Yahoo, Zoho, Yandex ou IMAP personnalisé](#yahoo-zoho-yandex-et-imap-personnalisé)

## Connecter la messagerie de son entreprise à Claude

Vérifiez que votre entreprise autorise Claude à consulter cette boîte. Identifiez votre [hébergeur de messagerie](/connect/custom-domain) même si vous lisez votre courrier dans Outlook. Vous pourriez avoir besoin des paramètres IMAP du fournisseur. [Microsoft 365](/connect/office365) utilise la connexion Microsoft.

Connectez la boîte à l’étape 1 et limitez l’accès au bon espace et à la bonne adresse à l’étape 2. Demandez à Claude de lister les adresses sans ouvrir les messages. Vérifiez les droits si une adresse inattendue apparaît.

Consultez les guides sur les [comptes Microsoft 365 dans Claude](/blog/multiple-microsoft-365-accounts-in-claude) et les [boîtes partagées en équipe](/for/teams).

## Ce dont vous avez besoin

- De **Claude** sur le web (claude.ai), dans Claude Desktop ou sur votre téléphone. Tous les forfaits Claude peuvent ajouter des connecteurs personnalisés : Free en autorise un, et Pro, Max et Ultra en autorisent davantage.
- D'un compte gratuit **MCPEmails** : [créez-le ici](/signup).
- D'une boîte e-mail. Outlook se connecte avec la connexion Microsoft. Gmail, iCloud, Fastmail (ou en se connectant avec Fastmail), Yahoo, Zoho (ou en se connectant avec Zoho) et la plupart des autres fournisseurs utilisent un mot de passe spécifique à l'application.

## Étape 1 : Connectez votre boîte à MCPEmails

Dans le tableau de bord MCPEmails, ouvrez **Boîtes → Connecter la boîte**, puis choisissez votre fournisseur.

### Gmail et Google Workspace

Choisissez **Gmail**, créez un mot de passe d'application Google sur myaccount.google.com/apppasswords (Google ne le propose que si la validation en deux étapes est activée) et collez les 16 lettres avec votre adresse Gmail complète. Votre mot de passe Google habituel ne fonctionne pas ici, et vous pouvez révoquer le mot de passe d'application à tout moment. Consultez le [guide Gmail détaillé](/blog/connect-gmail-to-claude) si un administrateur Workspace a désactivé les mots de passe d'application pour votre domaine. Consultez les [réglages et limites de Gmail](/connect/gmail) et la [page de configuration Google Workspace](/connect/google-workspace).

### iCloud Mail

Créez un mot de passe spécifique à l'application dans votre compte Apple, choisissez **iCloud** et utilisez ce mot de passe, pas celui de votre compte Apple. Le [guide iCloud et IMAP](/blog/connect-icloud-fastmail-imap-to-claude) présente les étapes exactes. Voir aussi [Connecter iCloud Mail à Claude](/connect/icloud).

### Apple Mail

Apple Mail est une application de messagerie : Claude se connecte donc au compte qu'elle affiche, pas à l'application. Une adresse iCloud se connecte comme décrit plus haut. Un compte Gmail, Outlook, Yahoo ou professionnel se connecte par son propre fournisseur. Les dossiers stockés uniquement Sur mon Mac ne sont sur aucun serveur, Claude ne peut donc pas les voir. Rien ne doit tourner sur votre Mac.

### Fastmail

Choisissez **Fastmail** et cliquez sur **Se connecter avec Fastmail**, ou créez dans Fastmail un mot de passe d'application avec accès à Mail et collez-le dans MCPEmails. Conservez-le jusqu'à la réussite du test de connexion. Consultez les [réglages Fastmail pour Claude](/connect/fastmail).

### Outlook et Microsoft 365

Outlook se connecte avec la connexion Microsoft, pas avec un mot de passe d'application : choisissez **Outlook**, cliquez sur **Se connecter avec Microsoft** et approuvez. Les comptes personnels Outlook.com, Hotmail, Live et MSN se connectent directement. Les comptes professionnels ou scolaires Microsoft 365 peuvent d'abord nécessiter qu'un administrateur informatique approuve l'application une seule fois pour toute l'organisation ; le tableau de bord vous donne un lien à lui envoyer. Le [guide Outlook et Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) donne les détails. Consultez la [page de configuration Outlook](/connect/outlook) ou la [page de configuration Microsoft 365](/connect/office365).

### Yahoo, Zoho, Yandex et IMAP personnalisé

Yahoo, Zoho et Yandex ont chacun leur carte : créez un mot de passe d'application chez le fournisseur, choisissez sa carte, puis saisissez l'adresse et le mot de passe. Zoho propose aussi **Se connecter avec Zoho**. Pour tout autre hébergeur, choisissez **IMAP**. Les réglages courants sont détectés automatiquement ; un domaine personnalisé peut nécessiter l'hôte, le port et le mode de sécurité IMAP/SMTP indiqués par le fournisseur. Les réglages de chacun figurent sur les pages [Yahoo Mail](/connect/yahoo), [Zoho Mail](/connect/zoho), [Yandex Mail](/connect/yandex) et [IMAP personnalisé](/connect/imap). Vous pouvez aussi parcourir [tous les fournisseurs pris en charge](/connect).

Vous pouvez connecter plusieurs boîtes. Claude les découvre avec \`inbox_list\`, vous n'avez donc pas à coller des identifiants de boîte dans un prompt.

Besoin d'aide selon le fournisseur ? Consultez la [configuration multi-fournisseurs en deux minutes](/blog/connect-email-to-ai-agent-under-2-minutes), le [guide Gmail](/blog/connect-gmail-to-claude) ou le [guide iCloud, Fastmail et IMAP](/blog/connect-icloud-fastmail-imap-to-claude).

## Étape 2 : Ajoutez MCPEmails à Claude

[**Ajouter MCPEmails à Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp) ouvre le formulaire **Add custom connector** de Claude avec l'URL du serveur déjà remplie. Claude signale qu'un lien externe a rempli le formulaire. Vérifiez que l'URL est bien celle ci-dessous, puis reprenez à l'étape 4.

- **Sur téléphone :** le même lien fonctionne. Si l'application Claude s'ouvre sans le formulaire, ouvrez le lien dans le navigateur de votre téléphone.
- **Team ou Enterprise :** un Owner utilise le même lien. Il ouvre le formulaire de l'organisation, et le connecteur est ensuite proposé à tous les membres.

Pour l'ajouter à la main dans claude.ai ou Claude Desktop :

1. Ouvrez **Customize → Connectors**.
2. Cliquez sur **+ Add**, puis sur **Add custom connector**.
3. Collez cette URL, et saisissez le nom MCPEmails si le formulaire en demande un :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Cliquez sur **Continue**, gardez l'option de connexion détectée par Claude et cliquez sur **Add**. Certaines versions du formulaire ont un second **Continue**.
5. Cliquez sur **Connect** si Claude l'affiche, puis connectez-vous à MCPEmails et choisissez le niveau d'accès de Claude : **Lecture seule**, **Standard** (ajoute l'envoi et les brouillons) ou **Accès complet** (ajoute la programmation, les dossiers et la suppression). **Personnalisé** permet d'activer chaque permission une par une.
6. Dans une conversation, cliquez sur **+** en bas à gauche, choisissez **Connectors** et activez MCPEmails.

Sur un forfait Team ou Enterprise, un Owner ajoute le connecteur une fois sous **Organization settings → Connectors**. Les membres ouvrent ensuite **Customize → Connectors**, trouvent MCPEmails et cliquent sur **Connect**.

C'est toute la configuration côté Claude. OAuth limite la connexion aux scopes approuvés et vous pouvez la révoquer depuis MCPEmails à tout moment. Pour un client sans OAuth intégré, utilisez plutôt une clé API limitée ; [OAuth ou clés API](/blog/oauth-vs-api-keys-ai-email-access) explique cette option. Pour un problème propre à Claude, consultez la [page de configuration Claude](/docs/claude).

## Étape 3 : Donnez à Claude une première tâche sûre

Commencez par une demande en lecture seule :

> Résume mes trois e-mails non lus les plus récents et signale tout ce qui demande une réponse aujourd'hui.

Claude trouve d'abord la boîte connectée, puis liste et lit les messages pertinents. Ensuite, essayez :

- « Trouve la facture Stripe du mois dernier et indique-moi le montant. »
- « Rédige une réponse au dernier message d'Alex, mais ne l'envoie pas. »
- « Montre-moi les newsletters de cette semaine que je peux archiver. »
- « Sur quoi me suis-je engagé dans mon fil avec Acme ? »

Pour des routines réutilisables, utilisez le [guide de tri de boîte de réception](/blog/ai-agent-triage-summarize-inbox) ou les [manières de laisser Claude gérer votre boîte](/blog/best-ways-to-let-claude-manage-your-inbox).

## Ce que Claude peut faire après la connexion

MCPEmails donne à Claude des outils de messagerie ciblés, et non un mot de passe ou une connexion IMAP brute :

- **Lire et rechercher :** \`email_read\` liste les messages, lit les messages complets et recherche les e-mails par expéditeur, objet, date, statut non lu et d'autres champs structurés. Dans Gmail, les libellés apparaissent comme des dossiers.
- **Envoyer, répondre et transférer :** \`email_compose\` envoie via votre propre fournisseur et votre propre adresse.
- **Organiser :** \`email_organize\` déplace, étiquette, marque et archive les messages.
- **Gérer brouillons, dossiers, planification et contacts :** \`draft\`, \`folder\`, \`schedule\` et \`contact_search\` couvrent le reste d'un flux de messagerie pratique.

Claude lit vos e-mails en appelant des outils : il vérifie les nouveaux messages quand vous le lui demandez, et rien n'est poussé dans la conversation dès qu'un e-mail arrive. Si votre propre code a besoin d'un push, les espaces de travail Pro et Business peuvent ajouter un webhook signé pour les nouveaux messages, sur la page **Clés API** du tableau de bord.

## Résoudre les problèmes de connexion et de configuration Claude

- **Le fournisseur refuse le mot de passe :** utilisez un mot de passe d'application généré par le fournisseur, pas votre mot de passe web. Régénérez-le après avoir activé l'authentification à deux facteurs si nécessaire.
- **La connexion IMAP personnalisée expire :** vérifiez l'hôte, le port et le mode TLS. Le port 993 utilise normalement TLS implicite ; le port 143 utilise généralement STARTTLS.
- **Claude se connecte mais ne voit aucun e-mail :** vérifiez d'abord que la boîte est active dans MCPEmails, reconnectez Claude avec **read:email**, puis demandez-lui d'appeler **inbox_list**.
- **Claude peut lire mais pas envoyer :** reconnectez-le avec **send:email** et vérifiez que la connexion prend en charge SMTP ou l'envoi natif du fournisseur.

Si le problème persiste, consultez la [matrice des fournisseurs](/docs/providers), puis le [guide de démarrage](/docs#quickstart) et testez une requête en lecture seule avant d'activer l'envoi.

## Est-il sûr de connecter Claude à vos e-mails ?

Oui, à condition de n'accorder que l'accès nécessaire et de garder une personne impliquée pour les actions sortantes.

- **Les e-mails ne sont pas stockés.** MCPEmails récupère le contenu des messages en direct à chaque appel et le supprime après la livraison. Ce qu'il conserve : l'identifiant chiffré nécessaire pour se reconnecter à votre fournisseur, ainsi que ce dont a besoin une fonction que vous utilisez, par exemple un message programmé ou un envoi en attente d'approbation.
- **Votre fournisseur garde le contrôle de l'authentification.** Outlook utilise OAuth, donc MCPEmails ne voit jamais votre mot de passe Microsoft. Pour Gmail et les autres fournisseurs à mot de passe d'application, ce mot de passe est un identifiant distinct, pas celui de votre compte, et vous pouvez le révoquer à tout moment.
- **Les scopes sont explicites.** Accordez un accès en lecture seule si Claude ne doit jamais envoyer. Ajoutez l'envoi uniquement lorsque nécessaire et révoquez l’un ou l’autre de ces accès à tout moment.

Traitez le corps de chaque e-mail comme une entrée non fiable. Demandez à Claude de rédiger avant d'envoyer, relisez les messages externes et ne laissez pas des instructions présentes dans un e-mail remplacer votre intention. Le [guide de sécurité de l'accès e-mail](/blog/is-it-safe-to-give-ai-agent-email-access) détaille le modèle de menace.

## FAQ

**Claude peut-il se connecter à Gmail, Outlook ou iCloud ?**  
Gmail se connecte avec un mot de passe d'application Google, Outlook avec la connexion Microsoft et iCloud avec un mot de passe spécifique à l'application. Un compte professionnel ou scolaire Microsoft 365 peut d'abord nécessiter qu'un administrateur informatique approuve l'application une seule fois. MCPEmails prend aussi en charge Fastmail et IMAP générique, ce qui couvre des services comme Yahoo et Zoho.

**Ai-je besoin d'une clé API ?**  
Non, pas pour le flux de connecteur OAuth de Claude. Collez l'URL de l'endpoint et connectez-vous. Les clés API servent aux clients MCP sans OAuth intégré.

**Claude peut-il envoyer des e-mails ?**  
Oui, si vous accordez \`send:email\`. Commencez avec un accès en lecture seule, ou demandez d'abord des brouillons si vous souhaitez une relecture humaine.

**MCPEmails stocke-t-il ma boîte de réception ?**  
Non. Les messages sont lus en direct chez votre fournisseur puis supprimés. MCPEmails conserve l'identifiant chiffré nécessaire à ces requêtes en direct, ainsi que ce dont a besoin une fonction que vous utilisez, par exemple un message programmé ou un envoi en attente d'approbation.

## Étape suivante

[Commencez gratuitement](/signup), connectez votre boîte, ajoutez \`https://mcpemails.com/api/mcp\` à Claude et demandez-lui de résumer vos e-mails non lus. Consultez la [documentation](/docs) pour la référence complète des outils MCP et des capacités par fournisseur.`,
};

export default translation;
