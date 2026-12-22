const translation = {
  title: 'Connecter ChatGPT à vos e-mails : Yahoo, iCloud, Outlook et IMAP',
  description:
    'Pas à pas : connectez Gmail, Outlook, iCloud, Fastmail ou toute boîte IMAP à ChatGPT via un connecteur MCP, et à OpenAI Codex via une clé limitée. Aucun e-mail stocké.',
  coverAlt:
    'Connecter ChatGPT et OpenAI Codex à Gmail, Outlook, iCloud, Fastmail et aux e-mails IMAP avec MCPEmails',
  content: `ChatGPT ne peut pas atteindre une boîte e-mail tout seul. Il lui faut un serveur MCP devant votre messagerie, et MCPEmails est ce serveur : connectez une boîte une fois, pointez ChatGPT vers une seule URL, et il dispose des mêmes outils de messagerie que vos e-mails soient chez Gmail, Outlook ou Microsoft 365, iCloud, Fastmail, Yahoo, Zoho ou sur un serveur IMAP auto-hébergé.

Deux surfaces OpenAI sont concernées, et elles s'authentifient différemment. ChatGPT exécute un flux OAuth dans le navigateur : aucune clé API à coller. OpenAI Codex tourne dans votre terminal et utilise plutôt une clé limitée comme jeton bearer. Même endpoint, mêmes outils.

**Accéder à :** [Configuration ChatGPT](#étape-2-ajouter-le-connecteur-dans-chatgpt) · [OpenAI Codex](#openai-codex-dans-le-terminal) · [Dépannage](#dépannage)

## Connecter sa messagerie professionnelle à ChatGPT

Vérifiez les applications autorisées par votre entreprise. Si une application de messagerie approuvée est déjà disponible dans ChatGPT, testez-la avec un message fictif. Pour une adresse hébergée ailleurs que chez Google ou Microsoft, [identifiez votre hébergeur](/connect/custom-domain), connectez la boîte de réception à l’étape 1 et suivez les instructions de l’étape 2.

Limitez l’accès à un seul compte professionnel. Envoyez-vous un message depuis le webmail et remplacez l’exemple par votre adresse.

> Cherche « Commande test 218 » uniquement dans commandes@example.com. Indique l’expéditeur, la date et l’objet. Ne modifie rien.

Si commandes@ transfère les messages vers votre boîte personnelle, sa connexion risque d’exposer d’autres e-mails. Demandez une boîte dédiée avant de [partager les demandes](/for/customer-support).

## Ce dont vous avez besoin

- **Un abonnement ChatGPT payant, sur le web.** La [page d'aide d'OpenAI sur les serveurs MCP personnalisés](https://help.openai.com/en/articles/12584461) les propose pour les espaces de travail Business et Enterprise/Edu sur chatgpt.com, avec les outils de lecture et de récupération seulement sur Pro ; elle ne mentionne ni Go ni Plus. Impossible d'en ajouter un depuis l'app mobile. Sur Business et Enterprise, un administrateur ou propriétaire l'ajoute et le publie pour l'espace de travail.
- **Un compte MCPEmails gratuit.** [Créez-le ici](/signup). L'offre gratuite accepte une boîte connectée et ne demande pas de carte.
- **Une boîte e-mail.** Gmail, Outlook ou Microsoft 365, iCloud, Fastmail, Yahoo, Zoho, Yandex, ou tout service parlant IMAP et SMTP.

Si votre abonnement ChatGPT ne permet pas d'ajouter un serveur MCP personnalisé, la même boîte et la même URL fonctionnent déjà dans [Claude](/docs/claude), [Cursor](/docs/cursor), [VS Code](/docs/vscode) et les autres [clients pris en charge](/docs/clients).

## Étape 1 : Connecter votre boîte à MCPEmails

Dans le tableau de bord MCPEmails, ouvrez **Inboxes**, puis **Connect Inbox**, puis choisissez votre fournisseur.

### Gmail et Google Workspace

Gmail se connecte avec un mot de passe d'application Google en IMAP. Activez la validation en deux étapes, créez le mot de passe d'application sur myaccount.google.com/apppasswords et collez les 16 lettres avec votre adresse Gmail complète ; votre mot de passe Google habituel ne fonctionne pas. Un administrateur Google Workspace peut désactiver les mots de passe d'application pour le domaine : demandez-lui si l'option n'apparaît pas. Le [guide Gmail](/blog/connect-gmail-to-claude) détaille les étapes.

### iCloud, Fastmail, Yahoo et Zoho

Ces fournisseurs demandent un mot de passe spécifique à l'application, pas celui que vous tapez sur le web. Créez-le chez le fournisseur, choisissez ce fournisseur dans MCPEmails et collez-le. Le [guide iCloud, Fastmail et IMAP](/blog/connect-icloud-fastmail-imap-to-claude) donne les étapes exactes.

### Outlook et Microsoft 365

Outlook se connecte avec la connexion Microsoft, pas avec un mot de passe d'application : choisissez **Outlook**, cliquez sur **Se connecter avec Microsoft** et approuvez. Les comptes personnels Outlook.com, Hotmail, Live et MSN se connectent directement. Les comptes professionnels ou scolaires Microsoft 365 peuvent d'abord nécessiter qu'un administrateur informatique approuve l'application une seule fois pour toute l'organisation ; le tableau de bord vous donne un lien à lui envoyer. Le [guide Outlook et Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) donne les détails.

### Toute autre boîte IMAP

Choisissez **IMAP** et saisissez l'adresse et le mot de passe d'application. Les réglages courants sont détectés automatiquement ; un domaine personnalisé peut exiger l'hôte, le port et le mode de sécurité fournis par votre fournisseur. La [matrice des fournisseurs](/docs/providers) indique ce que chacun prend en charge, et il existe une page par fournisseur dans [connect](/connect), dont [Gmail](/connect/gmail), [Outlook](/connect/outlook), [Microsoft 365](/connect/office365), [iCloud](/connect/icloud) et [IMAP générique](/connect/imap).

Connectez plusieurs boîtes si votre forfait le permet. ChatGPT les découvre avec \`inbox_list\`, vous ne collez donc jamais d'identifiant de boîte dans un prompt.

## Étape 2 : Ajouter le connecteur dans ChatGPT

**Le plus simple : l'annuaire de plugins.** Depuis le 16 novembre 2026, MCPEmails figure dans l'annuaire de plugins de ChatGPT sous le nom **Any Mailbox**. Dans ChatGPT, ouvrez **Plugins**, cherchez Any Mailbox, cliquez sur **Install plugin**, puis sur **Connect**, et connectez-vous à MCPEmails. Any Mailbox s'installe sur toutes les offres ChatGPT, y compris Free, Go et Plus. Dans un espace de travail Business ou Enterprise, un administrateur doit parfois l'autoriser d'abord. Si votre espace de travail ne l'autorise pas, ajoutez un serveur MCP personnalisé avec les étapes ci-dessous.

1. Sur chatgpt.com, ouvrez **Plugins**, puis **Personal**, et cliquez sur **Add** en haut à droite.
2. Choisissez **Add custom MCP server** et nommez-le MCPEmails.
3. Sous **Connection**, collez cette URL :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

4. Choisissez **OAuth**, cochez **I understand and want to continue** et cliquez sur **Create as a plugin**.
5. Connectez-vous avec MCPEmails et approuvez.
6. Dans une conversation, tapez **@** et choisissez MCPEmails. Ce choix vaut pour ce message : mentionnez à nouveau MCPEmails avec @ quand une question de suivi a besoin de vos e-mails.

Choisissez OAuth, pas l'option sans authentification. Ce serveur refuse les appels anonymes : un connecteur créé sans authentification semble correct à la configuration puis échoue à son premier appel d'outil, ce qui est l'ordre le plus déroutant. Avec OAuth, ChatGPT s'enregistre lui-même et réalise un flux de code d'autorisation avec PKCE : aucun client id à créer, aucun secret nulle part. OpenAI déplace ces menus de temps en temps, alors consultez la [page de configuration ChatGPT](/docs/chatgpt) pour le chemin actuel.

## Étape 3 : N'accordez que les scopes nécessaires

L'écran de consentement est le nôtre, pas celui d'OpenAI. Pour ChatGPT, il s'ouvre sur **Accès complet**, parce que ChatGPT ne revient pas plus tard demander davantage d'accès. Choisissez un niveau plus restreint avant de cliquer sur **Autoriser l'accès** si vous le souhaitez : **Lecture seule** suffit pour trier, résumer et retrouver des choses, et met toute action irréversible hors de portée. **Personnaliser les autorisations** liste les neuf autorisations (lecture, recherche, envoi, dossiers, suppression, brouillons, contacts, planification et automatisations). Par défaut, l'écran donne aussi accès à toutes les boîtes de l'espace de travail, y compris celles que vous connecterez plus tard ; choisissez-y des boîtes précises pour le limiter.

En accorder trop peu se rattrape. Quand un outil a besoin d'une autorisation qui manque à la connexion de ChatGPT, le résultat de l'outil indique laquelle et demande à ChatGPT de se reconnecter. Le propriétaire d'une boîte peut aussi exiger une [approbation humaine](/blog/approve-ai-agent-email-sends) dans le tableau de bord, qui retient chaque envoi, réponse, transfert, envoi de brouillon et envoi planifié jusqu'à ce qu'une personne le libère.

## Étape 4 : Donnez à ChatGPT une première tâche sûre

Commencez en lecture seule :

> Résume mes trois e-mails non lus les plus récents et signale ce qui demande une réponse aujourd'hui. N'envoie, ne déplace et ne supprime rien.

ChatGPT trouve d'abord la boîte, puis lit uniquement les messages nécessaires. Une fois que cela fonctionne, essayez :

- « Trouve la facture Stripe du mois dernier et indique-moi le montant. »
- « Rédige une réponse au dernier message d'Alex, mais laisse-la en brouillon. »
- « Montre-moi les newsletters de cette semaine que je pourrais archiver, et attends ma confirmation. »

Pour des routines réutilisables, partez du [guide de tri de boîte de réception](/blog/ai-agent-triage-summarize-inbox) ou de la [collection de prompts de workflow](/blog/ai-agent-email-workflows-and-prompts).

## Ce que ChatGPT peut faire une fois connecté

MCPEmails donne à ChatGPT des outils ciblés plutôt qu'un mot de passe ou une connexion IMAP brute :

- **Lire et rechercher :** \`email_read\` couvre list, read, read_batch, search et attachment. La recherche utilise des champs structurés comme l'expéditeur, l'objet, la date et le statut non lu, et les libellés Gmail apparaissent comme des dossiers.
- **Envoyer, répondre et transférer :** \`email_compose\` envoie via votre propre fournisseur et votre propre adresse.
- **Organiser :** \`email_organize\`, \`email_search_and_move\` et \`email_delete\`.
- **Brouillons, dossiers et planification :** \`draft\`, \`draft_list\`, \`folder\`, \`folder_list\`, \`schedule\` et \`schedule_list\`.
- **Le reste :** \`contact_search\`, \`signature_get\`, \`signature_set\`, plus \`automation\` et \`automation_read\` pour les règles récurrentes.

Une limite à anticiper : dans une conversation, ChatGPT vérifie les nouveaux e-mails quand vous le lui demandez, pas au moment où un message arrive. Rien dans le connecteur ne réveille ChatGPT de lui-même. (Votre propre code, lui, peut être réveillé : les espaces de travail Pro et Business peuvent ajouter sous Clés API un webhook qui envoie un POST à votre URL quand un nouveau message arrive.)

## OpenAI Codex dans le terminal

Codex est une surface différente des connecteurs ChatGPT, et le flux OAuth par navigateur n'y est pas la bonne voie. Un client en terminal s'authentifie plutôt avec un jeton bearer :

1. Dans le tableau de bord, ouvrez **API Keys** et créez une clé en cochant uniquement les scopes dont cet agent a besoin.
2. Copiez-la immédiatement. La clé commence par \`mcpe_\` suivi de 64 caractères hexadécimaux et n'est affichée qu'une fois.
3. Enregistrez \`https://mcpemails.com/api/mcp\` comme serveur MCP en HTTP dans la configuration MCP propre à Codex, en passant la clé dans un en-tête \`Authorization: Bearer\`.

Les connexions par clé et les connexions OAuth atteignent le même endpoint et voient le même catalogue d'outils. La seule différence tient à l'origine du jeton. Pour vérifier l'endpoint au préalable, le [guide HTTP brut](/docs/curl) contient un appel \`tools/list\` d'une ligne, et [OAuth ou clés API](/blog/oauth-vs-api-keys-ai-email-access) explique quand chaque voie convient.

Limitez la clé au strict nécessaire. La lecture seule est généralement le bon choix pour un agent de développement : un agent capable de résumer un fil de support est utile, un agent capable d'envoyer du courrier sans surveillance relève d'une autre catégorie de risque.

## Dépannage

- **Aucune option pour ajouter un serveur MCP personnalisé.** Les serveurs MCP personnalisés s'ajoutent sur chatgpt.com dans un navigateur, pas dans l'app mobile. OpenAI les propose pour Business et Enterprise/Edu, avec les outils de lecture et de récupération seulement sur Pro, donc dans un espace Business ou Enterprise un administrateur ou propriétaire doit parfois l'ajouter.
- **Le connecteur échoue à son premier appel d'outil.** Il a probablement été créé sans authentification. Supprimez-le et recréez-le avec OAuth.
- **Le connecteur est créé, mais ChatGPT répond sans toucher à vos e-mails.** MCPEmails n'a pas été choisi pour ce message. Tapez **@**, choisissez MCPEmails, puis reposez la question.
- **Le fournisseur refuse votre mot de passe.** Utilisez un mot de passe d'application généré par le fournisseur, pas votre mot de passe web. Certains fournisseurs n'en délivrent qu'une fois l'authentification à deux facteurs activée.
- **Une connexion IMAP personnalisée expire.** Vérifiez l'hôte, le port et le mode TLS. Le port 993 utilise normalement TLS implicite ; le port 143 utilise généralement STARTTLS.
- **ChatGPT se connecte mais ne voit aucun e-mail.** Vérifiez que la boîte est active dans le tableau de bord, que la connexion détient \`read:email\`, et demandez à ChatGPT d'appeler d'abord \`inbox_list\`.

## FAQ

**ChatGPT peut-il lire et envoyer mes e-mails ?**
Via un connecteur MCP personnalisé, oui : lecture, recherche, envoi, réponse, transfert, organisation et planification, toujours limités aux scopes approuvés lors de la configuration.

**Ai-je besoin d'une clé API pour ChatGPT ?**
Non. Choisissez OAuth et ChatGPT s'enregistre lui-même et complète le flux. Les clés API servent aux clients incapables d'exécuter un flux navigateur, comme Codex et les scripts.

**Codex se configure-t-il de la même façon ?**
Non. Codex est une surface en terminal : il utilise une clé API limitée dans un en-tête \`Authorization: Bearer\` au lieu du flux OAuth par navigateur. Même endpoint, mêmes outils.

**Mes e-mails sont-ils stockés sur vos serveurs ?**
Non. Chaque message est récupéré en direct chez votre fournisseur pour la requête qui l'a demandé, puis supprimé. Seul l'identifiant chiffré du fournisseur est conservé. [Pourquoi ne jamais stocker les e-mails compte](/blog/why-email-never-stored-matters) explique le raisonnement.

**Combien cela coûte-t-il ?**
L'offre gratuite couvre une boîte connectée, avec les limites indiquées sur la page des [tarifs](/pricing). Les forfaits payants ajoutent des boîtes.

## Étape suivante

[Commencez gratuitement](/signup), connectez une boîte, ajoutez \`https://mcpemails.com/api/mcp\` à ChatGPT et demandez-lui de résumer vos e-mails non lus. La [page de configuration ChatGPT](/docs/chatgpt) donne le chemin actuel ; la [documentation](/docs) donne la référence complète des outils.`,
};

export default translation;
