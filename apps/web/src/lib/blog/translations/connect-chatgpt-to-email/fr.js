const translation = {
  title: 'Connecter l\'e-mail pro de votre domaine à ChatGPT',
  description:
    'Connectez à ChatGPT une boîte professionnelle sur votre propre domaine avec Any Mailbox : hébergeur, réglages IMAP, accès limité à une boîte et test.',
  coverAlt:
    'Connecter ChatGPT et OpenAI Codex à Gmail, Outlook, iCloud, Fastmail et aux e-mails IMAP avec MCPEmails',
  content: `Pour connecter à ChatGPT une adresse professionnelle sur votre propre domaine, ajoutez la boîte à MCPEmails avec les réglages IMAP et SMTP de votre hébergeur de messagerie, puis ouvrez [Any Mailbox dans ChatGPT](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e), sélectionnez **Connect** et connectez-vous. Any Mailbox est le plugin MCPEmails de l'annuaire de plugins de ChatGPT, et il s'installe sur toutes les offres ChatGPT. Les plugins Gmail et Outlook de ChatGPT atteignent les boîtes hébergées chez Google et Microsoft : une adresse chez un hébergeur web ou sur votre propre serveur passe donc par cette voie.

Ce guide concerne une adresse comme orders@example.com. Pour une adresse personnelle Outlook.com, Hotmail, Yahoo, iCloud ou Gmail, utilisez la [page de configuration de ChatGPT](/docs/chatgpt), qui renvoie vers un guide pour chacune.

**Accéder à :** [Trouver votre hébergeur](#étape-1-trouver-qui-héberge-la-boîte) · [Connecter la boîte](#étape-2-connecter-la-boîte-à-mcpemails) · [L'ajouter à ChatGPT](#étape-3-ouvrir-any-mailbox-dans-chatgpt) · [Dépannage](#dépannage)

## Connecter sa messagerie professionnelle à ChatGPT

Commencez par vérifier quelles applications votre employeur autorise. Si vous avez déjà accès à une application de messagerie approuvée dans ChatGPT, essayez-la d'abord avec un message de test. Pour une adresse comme orders@example.com hébergée ailleurs que chez Gmail ou Outlook, [identifiez votre fournisseur de messagerie](/connect/custom-domain) et connectez la boîte qui reçoit les messages à l'étape 2. Choisissez la [connexion ChatGPT](#étape-3-ouvrir-any-mailbox-dans-chatgpt) que votre espace de travail autorise.

Limitez la première connexion à une seule boîte professionnelle. Si orders@ transfère vers votre adresse personnelle, connecter cette boîte pourrait aussi exposer des messages sans rapport. Demandez au service informatique une boîte séparée avant de [mettre en place une file partagée](/for/customer-support).

## Ce dont vous avez besoin

- **ChatGPT, quelle que soit l'offre.** Any Mailbox s'installe sur toutes les offres ChatGPT, y compris Free, Go et Plus. Dans un espace de travail Business ou Enterprise, un administrateur doit peut-être l'autoriser d'abord.
- **Un compte MCPEmails gratuit.** [Créez-le ici](/signup). L'offre gratuite comprend une boîte connectée et ne demande pas de carte.
- **Les identifiants de la boîte.** L'adresse e-mail complète, son mot de passe ou un mot de passe d'application, et les noms des serveurs IMAP et SMTP de votre hébergeur de messagerie.

## Étape 1 : Trouver qui héberge la boîte

Le domaine de votre adresse ne dit pas où se trouve la boîte. Trois cas couvrent la plupart des adresses d'entreprise :

- **Google Workspace.** La boîte est une boîte Gmail, et le plugin Gmail de ChatGPT peut suffire si votre espace de travail l'autorise. Pour l'utiliser avec Any Mailbox, connectez-la avec un mot de passe d'application Google. Voir la [configuration de Google Workspace](/connect/google-workspace).
- **Microsoft 365.** OpenAI décrit son propre plugin Outlook pour les comptes professionnels et scolaires, avec l'accord d'un administrateur. Avec Any Mailbox, choisissez **Outlook** et cliquez sur **Se connecter avec Microsoft**. Un compte professionnel ou scolaire Microsoft 365 peut avoir besoin qu'un administrateur informatique approuve l'application une fois pour toute l'organisation ; le tableau de bord vous donne un lien à lui envoyer. Voir la [configuration de Microsoft 365](/connect/office365).
- **Un hébergeur web ou votre propre serveur.** Une boîte chez IONOS, STRATO, un hébergeur cPanel ou sur un serveur de messagerie géré par votre entreprise est une boîte IMAP. ChatGPT n'a pas de plugin à lui pour ce cas. La suite de ce guide en traite.

Si vous ne savez pas lequel est le vôtre, saisissez l'adresse dans l'[outil de recherche des réglages IMAP et SMTP](/tools/email-settings-lookup). Il lit les enregistrements MX du domaine et indique quel fournisseur gère la boîte, avec les noms de serveur et les ports.

## Étape 2 : Connecter la boîte à MCPEmails

Dans le tableau de bord MCPEmails, ouvrez **Inboxes**, puis **Connect Inbox**. Choisissez **IMAP / SMTP**, puis l'option qui permet de saisir les identifiants. Vérifiez les noms de serveur et les ports d'après les réglages de votre hébergeur. Utilisez le mot de passe de la boîte ou un mot de passe d'application, selon ce qui est exigé. Dans les réglages avancés, vous pouvez saisir un nom d'utilisateur distinct ou choisir la réception seule.

La [page du connecteur IMAP pour ChatGPT](/connect/imap/chatgpt) explique chaque champ, et [IONOS](/connect/ionos/chatgpt) et [STRATO](/connect/strato/chatgpt) ont des pages avec leurs propres noms de serveur. Tous les autres hébergeurs figurent dans les [guides de configuration](/connect) et la [matrice des fournisseurs](/docs/providers).

Connectez plusieurs boîtes si votre offre le permet. ChatGPT les découvre avec \`inbox_list\` : vous ne collez jamais d'identifiant de boîte dans un prompt.

## Étape 3 : Ouvrir Any Mailbox dans ChatGPT

[**Ouvrez Any Mailbox dans ChatGPT**](https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e) et sélectionnez **Connect** (ou d'abord **Install plugin**, si vous le voyez). Si vous êtes déconnecté, ChatGPT vous demande de vous connecter et vous ramène à la même page. Le lien fonctionne aussi sur téléphone. Dans l'application de bureau, ouvrez **Plugins** dans la barre latérale et cherchez Any Mailbox.

Dans un espace de travail Business ou Enterprise, un administrateur doit peut-être autoriser Any Mailbox d'abord. Si l'espace de travail ne l'autorise pas, un administrateur peut ajouter MCPEmails comme serveur MCP personnalisé. OpenAI propose les [serveurs MCP personnalisés](https://help.openai.com/en/articles/12584461) aux espaces de travail Business, Enterprise et Edu, sur chatgpt.com uniquement :

1. Sur chatgpt.com, ouvrez **Plugins**, sélectionnez le bouton plus et choisissez **Add custom MCP server**.
2. Nommez-le MCPEmails et collez cette URL sous **Connection** :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

3. Choisissez **OAuth**, cochez **I understand and want to continue** et cliquez sur **Create as a plugin**.
4. Connectez-vous avec MCPEmails et approuvez.
5. Dans une conversation, tapez **@** et choisissez MCPEmails. Ce choix vaut pour ce message : mentionnez de nouveau MCPEmails avec @ quand une question suivante a besoin de vos e-mails.

OpenAI déplace ces menus de temps en temps : consultez la [page de configuration de ChatGPT](/docs/chatgpt) pour le chemin actuel.

## Étape 4 : Limiter ChatGPT à la boîte professionnelle

L'écran de consentement est le nôtre, pas celui d'OpenAI. Pour ChatGPT, il s'ouvre sur **Accès complet**, parce que ChatGPT ne revient pas plus tard demander davantage d'accès. Pour une première connexion, choisissez **Lecture seule** et des boîtes précises, décochez toutes les boîtes sauf l'adresse professionnelle, puis cliquez sur **Autoriser l'accès**. **Lecture seule** suffit pour trier, résumer et retrouver des choses, et met toute action irréversible hors de portée. **Personnaliser les autorisations** liste les neuf autorisations (lecture, recherche, envoi, dossiers, suppression, brouillons, contacts, planification et automatisations).

En accorder trop peu se rattrape. Quand un outil a besoin d'une autorisation qui manque à la connexion de ChatGPT, le résultat de l'outil indique laquelle et demande à ChatGPT de se reconnecter. Le propriétaire d'une boîte peut aussi exiger une [approbation humaine](/blog/approve-ai-agent-email-sends) dans le tableau de bord, qui retient chaque envoi, réponse, transfert, envoi de brouillon et envoi planifié jusqu'à ce qu'une personne le libère.

## Étape 5 : Vérifier avec un message

Envoyez un message de test à l'adresse professionnelle depuis Outlook ou le webmail, avec un objet unique, puis essayez ceci dans une nouvelle conversation.

> Cherche uniquement dans orders@example.com « Commande test 218 ». Affiche l'expéditeur, la date et l'objet. Laisse le message en place et ne modifie rien.

Si ChatGPT répond sans consulter vos e-mails, tapez **@** et choisissez Any Mailbox. Une fois que la recherche fonctionne, essayez :

- « Trouve la facture Stripe du mois dernier et indique-moi le montant. »
- « Rédige une réponse au dernier message d'Alex, mais laisse-la en brouillon. »
- « Montre-moi les newsletters de cette semaine que je pourrais archiver, et attends ma confirmation. »

Pour des routines réutilisables, partez du [guide de tri de boîte de réception](/blog/ai-agent-triage-summarize-inbox) ou de la [collection de prompts de workflow](/blog/ai-agent-email-workflows-and-prompts).

## Ce que ChatGPT peut faire une fois connecté

Essayez ces tâches dans l'ordre. Chacune demande les autorisations correspondantes.

- **Lecture seule**. Demandez quelles boîtes sont connectées, puis cherchez dans une adresse un expéditeur et un objet. Demandez le texte d'une pièce jointe prise en charge.
- **Standard**. Enregistrez une réponse en brouillon et relisez-la dans votre application de messagerie. L'envoi demande aussi SMTP.
- **Accès complet ou autorisations personnalisées**. Déplacez un message vers un dossier existant ou planifiez une réponse. Vérifiez les réglages d'approbation de la boîte avant de compter sur un envoi automatique.

Une limite à prévoir : dans une conversation, ChatGPT vérifie l'arrivée de nouveaux e-mails quand vous le lui demandez, pas à l'instant où un message arrive. Rien dans le connecteur ne réveille ChatGPT de lui-même. (Votre propre code, lui, peut être réveillé : les espaces de travail Pro et Business peuvent ajouter sous API Keys un webhook qui appelle votre URL à l'arrivée d'un nouvel e-mail.)

## Dépannage

- **ChatGPT répond sans toucher à vos e-mails.** Tapez **@** et sélectionnez **Any Mailbox**, ou le nom que vous avez donné à votre serveur personnalisé.
- **Any Mailbox ne peut pas être installé dans votre espace de travail.** Dans un espace de travail Business ou Enterprise, un administrateur décide quels plugins les membres peuvent utiliser. Demandez-lui de l'autoriser.
- **Aucune option pour ajouter un serveur MCP personnalisé.** Les serveurs MCP personnalisés s'ajoutent sur chatgpt.com dans un navigateur, pas dans les applications mobiles, et OpenAI les propose aux espaces de travail Business, Enterprise et Edu. Dans un espace de travail Business, seul un administrateur ou un propriétaire peut en créer un.
- **Le fournisseur refuse votre mot de passe.** Vérifiez l'identifiant de connexion et si votre fournisseur exige un mot de passe d'application. Certains fournisseurs n'en délivrent qu'une fois l'authentification à deux facteurs activée.
- **Une connexion IMAP personnalisée expire.** Vérifiez l'hôte, le port et le mode TLS. Le port 993 utilise normalement le TLS implicite ; le port 143 utilise normalement STARTTLS.
- **ChatGPT se connecte mais ne voit aucun e-mail.** Vérifiez que la boîte est active dans le tableau de bord, que la connexion détient \`read:email\`, et demandez à ChatGPT d'appeler d'abord \`inbox_list\`.
- **ChatGPT lit les e-mails mais ne peut pas envoyer.** Vérifiez que SMTP est connecté pour la boîte et que la connexion a l'autorisation d'envoyer. Si la boîte exige une approbation, cherchez un envoi retenu sous Approvals dans le tableau de bord.

## FAQ

**Puis-je connecter l'e-mail de mon entreprise à ChatGPT ?**
Oui. Connectez la boîte à MCPEmails, ouvrez Any Mailbox dans ChatGPT et connectez-vous. Cela fonctionne pour une adresse sur votre propre domaine, que la boîte soit chez un hébergeur web, chez Google Workspace ou chez Microsoft 365.

**ChatGPT fonctionne-t-il avec les e-mails IMAP ?**
Pas tout seul. Les plugins de messagerie de ChatGPT sont prévus pour Gmail, Outlook et iCloud Mail. Any Mailbox connecte toute boîte qui parle IMAP et SMTP.

**Ai-je besoin d'une clé API pour ChatGPT ?**
Non. Any Mailbox se connecte avec OAuth, et un serveur MCP personnalisé aussi quand vous choisissez OAuth. Les clés API servent aux scripts et aux clients qui ne peuvent pas ouvrir une connexion dans le navigateur. OpenAI Codex a sa propre [page de configuration](/docs/codex).

**Mes e-mails sont-ils stockés sur vos serveurs ?**
MCPEmails récupère les messages auprès de votre fournisseur quand ils sont demandés. Il chiffre les identifiants de la boîte et peut conserver le contenu nécessaire à des fonctions comme les approbations en attente et les envois planifiés. ChatGPT reçoit les résultats des outils selon les réglages de données de votre espace de travail.

**Combien cela coûte-t-il ?**
L'offre gratuite couvre une boîte connectée. Les offres payantes ajoutent des boîtes ; voir la [page des tarifs](/pricing).

## Étape suivante

[Commencez gratuitement](/signup), ajoutez la boîte et ouvrez Any Mailbox dans ChatGPT. Demandez-lui à quelles boîtes il a accès. Pour d'autres boîtes, voir le [guide de configuration de ChatGPT](/docs/chatgpt) ou la [référence des outils](/docs).`,
};

export default translation;
