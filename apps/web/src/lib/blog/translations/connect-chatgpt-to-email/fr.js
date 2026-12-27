const translation = {
  title: 'Connecter ChatGPT à vos e-mails : Yahoo, iCloud, Outlook et IMAP',
  description:
    'Pas à pas : connectez Gmail, Outlook, iCloud, Fastmail ou toute boîte IMAP à ChatGPT via un connecteur MCP, et à OpenAI Codex depuis le terminal. Aucun e-mail stocké.',
  coverAlt:
    'Connecter ChatGPT et OpenAI Codex à Gmail, Outlook, iCloud, Fastmail et aux e-mails IMAP avec MCPEmails',
  content: `Pour une boîte sur votre propre domaine, utilisez le [connecteur IMAP pour ChatGPT](/connect/imap/chatgpt). Ajoutez la boîte à MCPEmails, puis choisissez **Any Mailbox** dans ChatGPT. Pour Gmail ou Outlook, vérifiez si votre espace de travail propose déjà l'accès dont vous avez besoin.

Deux surfaces OpenAI sont concernées, et elles se configurent différemment. ChatGPT exécute un flux OAuth dans le navigateur : aucune clé API à coller. OpenAI Codex tourne dans votre terminal et se connecte lui aussi dans le navigateur, après une seule commande. Même endpoint, mêmes outils.

**Accéder à :** [Configuration ChatGPT](#étape-2-ajouter-le-connecteur-dans-chatgpt) · [OpenAI Codex](#openai-codex-dans-le-terminal) · [Dépannage](#dépannage)

## Connecter sa messagerie professionnelle à ChatGPT

Commencez par vérifier les applications autorisées par votre entreprise. Si une application de messagerie approuvée est déjà disponible dans ChatGPT, testez-la d'abord avec un message fictif. Pour une adresse comme commandes@example.com hébergée ailleurs que chez Gmail ou Outlook, [identifiez votre hébergeur](/connect/custom-domain) et connectez la boîte de réception à l'étape 1. Choisissez la [connexion ChatGPT](#étape-2-ajouter-le-connecteur-dans-chatgpt) que votre espace de travail autorise.

Limitez la première connexion à une seule boîte professionnelle. Envoyez-vous un message test depuis Outlook ou le webmail avec un objet unique, puis essayez ceci dans une nouvelle conversation.

> Cherche « Commande test 218 » uniquement dans commandes@example.com. Indique l'expéditeur, la date et l'objet. Laisse le message en place et ne modifie rien.

Si commandes@ transfère les messages vers votre adresse personnelle, connecter cette boîte risque aussi d'exposer des e-mails sans rapport. Demandez une boîte séparée à votre service informatique avant de [mettre en place une file partagée](/for/customer-support).

## Ce dont vous avez besoin

- **ChatGPT, quelle que soit l'offre.** Any Mailbox s'installe sur toutes les offres ChatGPT, y compris Free, Go et Plus. Dans un espace de travail Business ou Enterprise, un administrateur doit parfois l'autoriser d'abord. Les [serveurs MCP personnalisés](https://help.openai.com/en/articles/12584461) ont leurs propres conditions.
- **Un compte MCPEmails gratuit.** [Créez-le ici](/signup). L'offre gratuite accepte une boîte connectée et ne demande pas de carte.
- **Une boîte e-mail.** Gmail, Outlook ou Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex, ou tout service parlant IMAP et SMTP.

Si votre espace de travail ChatGPT n'autorise ni Any Mailbox ni un serveur MCP personnalisé, la même boîte et la même URL fonctionnent déjà dans [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) et les autres [clients pris en charge](/docs/clients).

## Étape 1 : Connecter votre boîte à MCPEmails

Dans le tableau de bord MCPEmails, ouvrez **Boîtes**, puis **Connecter la boîte**, puis choisissez votre fournisseur.

### Gmail et Google Workspace

Gmail se connecte avec un mot de passe d'application Google en IMAP. Activez la validation en deux étapes, créez le mot de passe d'application sur myaccount.google.com/apppasswords et collez les 16 lettres avec votre adresse Gmail complète ; votre mot de passe Google habituel ne fonctionne pas. Un administrateur Google Workspace peut désactiver les mots de passe d'application pour le domaine : demandez-lui si l'option n'apparaît pas. Le [guide Gmail](/blog/connect-gmail-to-claude) détaille les étapes.

### iCloud, Fastmail, Yahoo et Zoho

Ces fournisseurs demandent un mot de passe spécifique à l'application, pas celui que vous tapez sur le web. Créez-le chez le fournisseur, choisissez ce fournisseur dans MCPEmails et collez-le. Fastmail et Zoho ont aussi un bouton de connexion sur leur carte : **Se connecter avec Fastmail** et **Se connecter avec Zoho**. Le [guide iCloud, Fastmail et IMAP](/blog/connect-icloud-fastmail-imap-to-claude) donne les étapes exactes.

### Outlook et Microsoft 365

Outlook se connecte avec la connexion Microsoft, pas avec un mot de passe d'application : choisissez **Outlook**, cliquez sur **Se connecter avec Microsoft** et approuvez. Les comptes personnels Outlook.com, Hotmail, Live et MSN se connectent directement. Les comptes professionnels ou scolaires Microsoft 365 peuvent d'abord nécessiter qu'un administrateur informatique approuve l'application une seule fois pour toute l'organisation ; le tableau de bord vous donne un lien à lui envoyer. Le [guide Outlook et Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) donne les détails.

### Toute autre boîte IMAP

Choisissez **IMAP / SMTP**, puis **Saisir les identifiants**. Comparez les noms de serveur et les ports avec les réglages de votre hébergeur. Utilisez le mot de passe de la boîte ou un mot de passe d'application, selon ce qu'il exige. Sous **Paramètres avancés**, vous pouvez saisir un nom d'utilisateur distinct ou choisir **Réception seule**. Consultez la [matrice des fournisseurs](/docs/providers) et les [guides de configuration](/connect).

Connectez plusieurs boîtes si votre forfait le permet. ChatGPT les découvre avec \`inbox_list\`, vous ne collez donc jamais d'identifiant de boîte dans un prompt.

## Étape 2 : Ajouter le connecteur dans ChatGPT

**Le plus simple : l'annuaire de plugins.** Depuis le 16 novembre 2026, MCPEmails figure dans l'annuaire de plugins de ChatGPT sous le nom **Any Mailbox**. Ouvrez [Any Mailbox](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) dans ChatGPT. Le lien fonctionne aussi sur téléphone. Dans l'application de bureau, ouvrez **Plugins** dans la barre latérale et cherchez Any Mailbox. Cliquez sur **Install plugin** si le bouton s'affiche, puis sur **Connect** quand on vous le propose, et connectez-vous à MCPEmails. Any Mailbox s'installe sur toutes les offres ChatGPT, y compris Free, Go et Plus. Dans un espace de travail Business ou Enterprise, un administrateur doit parfois l'autoriser d'abord. Si votre espace de travail ne l'autorise pas, ajoutez un serveur MCP personnalisé avec les étapes ci-dessous.

1. Sur chatgpt.com, ouvrez **Plugins**, cliquez sur le bouton plus et choisissez **Add custom MCP server**. Dans un espace de travail Business, c'est un administrateur ou un propriétaire qui le fait.
2. Nommez-le MCPEmails.
3. Sous **Connection**, collez cette URL :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Choisissez **OAuth**, cochez **I understand and want to continue** et cliquez sur **Create as a plugin**.
5. Connectez-vous avec MCPEmails et approuvez.
6. Installez le plugin que vous venez de créer, ouvrez une nouvelle conversation, tapez **@** et choisissez MCPEmails. Ce choix vaut pour ce message : mentionnez à nouveau MCPEmails avec @ quand une question de suivi a besoin de vos e-mails.

Choisissez OAuth, pas l'option sans authentification. Ce serveur refuse les appels anonymes : un connecteur créé sans authentification semble correct à la configuration puis échoue à son premier appel d'outil, ce qui est l'ordre le plus déroutant. Avec OAuth, ChatGPT s'enregistre lui-même et réalise un flux de code d'autorisation avec PKCE : aucun client id à créer, aucun secret nulle part. OpenAI déplace ces menus de temps en temps, alors consultez la [page de configuration ChatGPT](/docs/chatgpt) pour le chemin actuel.

## Étape 3 : N'accordez que les scopes nécessaires

L'écran de consentement est le nôtre, pas celui d'OpenAI. Pour ChatGPT, il s'ouvre sur **Accès complet**, parce que ChatGPT ne revient pas plus tard demander davantage d'accès. Choisissez un niveau plus restreint avant de cliquer sur **Autoriser l'accès** si vous le souhaitez : **Lecture seule** suffit pour trier, résumer et retrouver des choses, et met toute action irréversible hors de portée. **Personnaliser les autorisations** liste les neuf autorisations (lecture, recherche, envoi, dossiers, suppression, brouillons, contacts, planification et automatisations). Par défaut, l'écran donne aussi accès à toutes les boîtes de l'espace de travail, y compris celles que vous connecterez plus tard ; choisissez-y des boîtes précises pour le limiter.

En accorder trop peu se rattrape. Quand un outil a besoin d'une autorisation qui manque à la connexion de ChatGPT, le résultat de l'outil indique laquelle et demande à ChatGPT de se reconnecter. Un propriétaire ou un administrateur de l'espace de travail peut aussi exiger une [approbation humaine](/blog/approve-ai-agent-email-sends) en réglant une boîte sur **Vérifier avant l’envoi** dans le tableau de bord, ce qui retient chaque envoi, réponse, transfert, envoi de brouillon et envoi planifié jusqu'à ce qu'une personne connectée l'approuve.

## Étape 4 : Donnez à ChatGPT une première tâche sûre

Commencez en lecture seule :

> Résume mes trois e-mails non lus les plus récents et signale ce qui demande une réponse aujourd'hui. N'envoie, ne déplace et ne supprime rien.

ChatGPT trouve d'abord la boîte, puis lit uniquement les messages nécessaires. Une fois que cela fonctionne, essayez :

- « Trouve la facture Stripe du mois dernier et indique-moi le montant. »
- « Rédige une réponse au dernier message d'Alex, mais laisse-la en brouillon. »
- « Montre-moi les newsletters de cette semaine que je pourrais archiver, et attends ma confirmation. »

Pour des routines réutilisables, partez du [guide de tri de boîte de réception](/blog/ai-agent-triage-summarize-inbox) ou de la [collection de prompts de workflow](/blog/ai-agent-email-workflows-and-prompts).

## Ce que ChatGPT peut faire une fois connecté

Essayez ces tâches dans l'ordre. Chacune exige les autorisations correspondantes.

- **Lecture seule**. Demandez quelles boîtes sont connectées, puis cherchez un expéditeur et un objet dans une adresse. Demandez le texte d'une pièce jointe prise en charge.
- **Standard**. Enregistrez une réponse comme brouillon et relisez-la dans votre application de messagerie. L'envoi exige aussi SMTP.
- **Accès complet ou autorisations personnalisées**. Déplacez un message vers un dossier existant ou programmez une réponse. Vérifiez la règle d'envoi de la boîte avant de compter sur un envoi automatique.

Une limite à anticiper : dans une conversation, ChatGPT vérifie les nouveaux e-mails quand vous le lui demandez, pas au moment où un message arrive. Rien dans le connecteur ne réveille ChatGPT de lui-même. (Votre propre code, lui, peut être réveillé : les espaces de travail Pro et Business peuvent ajouter sous Clés API un webhook qui envoie un POST à votre URL quand un nouveau message arrive.)

## OpenAI Codex dans le terminal

Codex est une surface différente de ChatGPT sur le web, et il se configure avec une commande. Le terminal se connecte désormais via le navigateur, il n'y a donc aucune clé à créer :

1. Lancez \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`. Codex détecte que le serveur prend en charge OAuth et ouvre votre navigateur.
2. Connectez-vous à MCPEmails, choisissez sur l'écran de consentement l'accès accordé à Codex, puis cliquez sur **Autoriser l'accès**.
3. Si le navigateur ne s'est pas ouvert, lancez \`codex mcp login mcpemails\`.

Sur une machine sans navigateur, une clé dans un en-tête Bearer reste la bonne voie. Dans le tableau de bord, ouvrez **Clés API** et créez une clé en cochant uniquement les scopes dont cet agent a besoin. Placez-la dans une variable d'environnement et passez le nom de cette variable à \`codex mcp add\` avec \`--bearer-token-env-var\`. Codex envoie alors la clé dans l'en-tête \`Authorization: Bearer\`. Les connexions par clé et les connexions OAuth atteignent le même endpoint et voient le même catalogue d'outils. La seule différence tient à l'origine du jeton. Pour vérifier l'endpoint au préalable, le [guide HTTP brut](/docs/curl) contient un appel \`tools/list\` d'une ligne, et [OAuth ou clés API](/blog/oauth-vs-api-keys-ai-email-access) explique quand chaque voie convient.

Limitez l'accès au strict nécessaire. La lecture seule est généralement le bon choix pour un agent de développement : un agent capable de résumer un fil de support est utile, un agent capable d'envoyer du courrier sans surveillance relève d'une autre catégorie de risque.

## Dépannage

- **Aucune option pour ajouter un serveur MCP personnalisé.** Les serveurs MCP personnalisés s'ajoutent sur chatgpt.com dans un navigateur, pas dans l'app mobile. OpenAI les propose uniquement aux espaces de travail Business, Enterprise et Edu, et dans un espace de travail Business c'est un administrateur ou un propriétaire qui le crée. Sur les autres offres, utilisez Any Mailbox.
- **Le connecteur échoue à son premier appel d'outil.** Il a probablement été créé sans authentification. Supprimez-le et recréez-le avec OAuth.
- **Le connecteur est créé, mais ChatGPT répond sans toucher à vos e-mails.** Tapez **@** et sélectionnez **Any Mailbox**, ou le nom que vous avez donné à votre serveur personnalisé.
- **Le fournisseur refuse votre mot de passe.** Vérifiez le nom d'utilisateur et si votre fournisseur exige un mot de passe d'application. Certains fournisseurs n'en délivrent qu'une fois l'authentification à deux facteurs activée.
- **Une connexion IMAP personnalisée expire.** Vérifiez l'hôte, le port et le mode TLS. Le port 993 utilise normalement TLS implicite ; le port 143 utilise normalement STARTTLS.
- **ChatGPT se connecte mais ne voit aucun e-mail.** Vérifiez que la boîte est active dans le tableau de bord, que la connexion détient \`read:email\`, et demandez à ChatGPT d'appeler d'abord \`inbox_list\`.

## FAQ

**ChatGPT peut-il lire et envoyer mes e-mails ?**
Via le plugin Any Mailbox ou un serveur MCP personnalisé, oui : lecture, recherche, envoi, réponse, transfert, organisation et planification, toujours limités aux scopes approuvés lors de la configuration.

**Ai-je besoin d'une clé API pour ChatGPT ?**
Non. Choisissez OAuth et ChatGPT s'enregistre lui-même et complète le flux. Les clés API servent aux scripts et aux machines sans navigateur.

**Codex se configure-t-il de la même façon ?**
Non. Codex se configure depuis le terminal : lancez \`codex mcp add mcpemails --url https://mcpemails.com/api/mcp\`, et Codex ouvre le navigateur pour la même connexion. Une clé API limitée dans un en-tête \`Authorization: Bearer\` sert aux machines sans navigateur. Même endpoint, mêmes outils.

**Mes e-mails sont-ils stockés sur vos serveurs ?**
MCPEmails récupère les messages chez votre fournisseur quand ils sont demandés. Il chiffre les identifiants des boîtes et peut conserver le contenu nécessaire à des fonctions comme les approbations en attente et les envois programmés. ChatGPT reçoit les résultats des outils selon les réglages de données de votre espace de travail.

**Combien cela coûte-t-il ?**
L'offre Gratuit couvre une boîte connectée, avec les limites indiquées sur la page des [tarifs](/pricing). Les forfaits payants ajoutent des boîtes.

## Étape suivante

[Commencez gratuitement](/signup), ajoutez la boîte et ouvrez Any Mailbox dans ChatGPT. Demandez-lui à quelles boîtes il a accès. Consultez le [guide de configuration ChatGPT](/docs/chatgpt) ou la [référence des outils](/docs).`,
};

export default translation;
