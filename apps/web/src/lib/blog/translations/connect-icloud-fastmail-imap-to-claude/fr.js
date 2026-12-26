const translation = {
  title: 'Connecter iCloud, Fastmail ou IMAP à Claude',
  description:
    'Connectez iCloud, Fastmail ou toute boîte IMAP à Claude avec un mot de passe d’application : configuration pas à pas, l’endpoint MCP et ce que permet l’IMAP.',
  coverAlt: 'Connecter iCloud, Fastmail et n’importe quelle boîte IMAP à Claude via MCP',
  content: `Connecter iCloud, Fastmail ou n’importe quelle boîte IMAP à Claude demande une seule chose dont Outlook se passe : un **mot de passe d’application**. Vous le générez dans votre fournisseur de messagerie, vous le collez une fois dans MCPEmails, et Claude peut lire, rechercher et envoyer via cette boîte. Pas de chorégraphie OAuth, aucun réglage de serveur SMTP à mémoriser.

C’est la voie à suivre pour tout fournisseur qui n’est ni Gmail ni Microsoft. iCloud, Fastmail, Yahoo, Zoho, Yandex et tout hôte IMAP générique passent par le même transport IMAP/SMTP, ils partagent donc un jeu de fonctionnalités identique. Si vous arrivez à obtenir un mot de passe d’application auprès du fournisseur, vous pouvez le connecter. Gmail se connecte de la même façon, avec un mot de passe d’application Google via IMAP.

## Pourquoi ces fournisseurs utilisent un mot de passe d’application, et non OAuth

Outlook expose une API OAuth moderne, MCPEmails le connecte donc avec la connexion Microsoft plutôt que par un mot de passe. (Un compte professionnel ou scolaire Microsoft 365 peut d’abord nécessiter qu’un administrateur informatique approuve l’application une seule fois ; le [guide Outlook et Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) l’explique.) Gmail fonctionne comme les fournisseurs de ce guide : il se connecte avec un mot de passe d’application Google en IMAP, que Google ne permet de créer qu’une fois la validation en deux étapes activée. iCloud n’offre pas cette voie aux outils de messagerie tiers, et Fastmail la propose en plus d’un mot de passe. Pour la voie du mot de passe, ils vous remettent un **mot de passe d’application** : un long mot de passe généré aléatoirement, limité à une seule application, distinct du mot de passe réel de votre compte et révocable indépendamment.

Fastmail vous laisse le choix : **Se connecter avec Fastmail**, où vous approuvez l’accès sur la page de Fastmail sans mot de passe à copier, ou un mot de passe d’application généré dans les réglages de Fastmail, comme pour iCloud. Les deux passent par le même transport IMAP/SMTP.

Le mot de passe d’application devient l’unique identifiant que MCPEmails conserve pour cette boîte, [chiffré avec AES-256-GCM au repos](/blog/why-email-never-stored-matters) et déchiffré sur nos serveurs uniquement lorsqu’une requête en a besoin. Il n’est jamais envoyé à Claude. Les e-mails que lit Claude ne sont pas stockés : chaque appel d’outil les récupère en direct auprès du fournisseur, puis les supprime.

## Générer un mot de passe d’application pour iCloud

1. Rendez-vous sur [account.apple.com](https://account.apple.com) et connectez-vous avec votre Apple Account.
2. Dans la section **Sign-In and Security**, ouvrez **App-Specific Passwords**.
3. Cliquez sur le **+** (Generate an app-specific password), donnez-lui un libellé comme \`MCPEmails\`, puis confirmez avec le mot de passe de votre Apple Account.
4. Apple vous affiche un mot de passe au format \`abcd-efgh-ijkl-mnop\`. Copiez-le maintenant. Vous ne pourrez pas le revoir plus tard.

Vous aurez besoin de l’authentification à deux facteurs activée sur votre Apple Account : les mots de passe d’application ne sont pas disponibles sans elle. L’hôte IMAP d’iCloud est \`imap.mail.me.com\` et le SMTP est \`smtp.mail.me.com\`, mais MCPEmails les remplit pour vous lorsque vous choisissez iCloud comme fournisseur, vous n’aurez donc généralement pas à y toucher. La [page des réglages iCloud Mail](/connect/icloud) reprend les mêmes valeurs.

La connexion à Mail iCloud donne uniquement accès aux e-mails. Si votre espace de travail le permet, connectez séparément [Calendrier iCloud](/connect/icloud/calendar) et [Contacts iCloud](/connect/icloud/contacts).

## Générer un mot de passe d’application pour Fastmail

Passez cette section si vous utilisez Se connecter avec Fastmail.

1. Connectez-vous à Fastmail et ouvrez **Settings → Privacy & Security → Connected apps & API tokens** (les comptes plus anciens le nomment **App Passwords**).
2. Cliquez sur **New app password**.
3. Nommez-le (\`MCPEmails\` fait l’affaire) et, pour l’accès, choisissez **Mail (IMAP/SMTP)** afin qu’il puisse à la fois lire et envoyer.
4. Fastmail génère le mot de passe une seule fois. Copiez-le avant de fermer la boîte de dialogue.

L’hôte IMAP de Fastmail est \`imap.fastmail.com\` et le SMTP est \`smtp.fastmail.com\`. Là encore, choisir Fastmail dans MCPEmails les renseigne automatiquement. La [page des réglages Fastmail](/connect/fastmail) les reprend aussi.

## Connecter une boîte IMAP générique (tout le reste)

Pour Yahoo, Zoho, Yandex, un serveur de messagerie auto-hébergé ou toute autre solution dotée d’un endpoint IMAP, les étapes ont la même forme : obtenez un mot de passe d’application auprès du fournisseur (la plupart de ceux qui gèrent la 2FA en exigent un ; Zoho propose aussi **Se connecter avec Zoho**, sans mot de passe à copier), puis fournissez quatre choses à MCPEmails :

- **L’hôte et le port IMAP** (souvent \`993\` pour TLS)
- **L’hôte et le port SMTP** (souvent \`465\` ou \`587\`)
- Votre **adresse e-mail** comme nom d’utilisateur
- Le **mot de passe d’application** comme mot de passe

Si vous n’avez vraiment qu’un mot de passe classique et que le fournisseur ne propose pas de mots de passe d’application, cela fonctionnera aussi, mais le mot de passe d’application reste le bon choix. Il limite la zone d’impact. Révoquez-le et seule cette connexion s’arrête, pas tout votre compte. Pour les ports, les modes TLS et le dépannage sur tout autre hôte, consultez le [guide complet du connecteur IMAP](/blog/claude-imap-connector).

## Connecter la boîte dans MCPEmails

Une fois le mot de passe copié :

1. Ouvrez le dashboard et allez dans **Boîtes → Connecter la boîte**.
2. Choisissez votre fournisseur : **iCloud**, **Fastmail** ou **Generic IMAP**.
3. Collez votre adresse e-mail et le mot de passe d’application. Pour l’IMAP générique, confirmez aussi l’hôte et le port.
4. Enregistrez. La boîte est opérationnelle en moins d’une minute.

C’est tout. Si vous voulez la version la plus rapide possible, quel que soit le fournisseur, le [guide de connexion en moins de deux minutes](/blog/connect-email-to-ai-agent-under-2-minutes) couvre le tout de bout en bout.

## Pointer Claude vers votre boîte

Connecter la boîte et connecter Claude sont deux étapes distinctes. La boîte vit dans MCPEmails ; vous donnez maintenant à Claude l’endpoint [MCP](https://modelcontextprotocol.io) pour qu’il puisse appeler les outils.

Dans claude.ai :

1. Allez dans **Customize → Connectors**.
2. Cliquez sur **+ Add**, puis sur **Add custom connector**, et collez l’endpoint : \`https://mcpemails.com/api/mcp\`
3. Cliquez sur **Continue**, puis sur **Add**, connectez-vous avec votre compte MCPEmails et choisissez le niveau d’accès de Claude : **Lecture seule**, **Standard** (ajoute l’envoi et les brouillons) ou **Accès complet** (ajoute la programmation, les dossiers et la suppression).

Aucune clé API, aucun fichier de configuration. claude.ai utilise OAuth avec PKCE en coulisses, et le jeton que reçoit Claude est limité exactement à ce que vous avez approuvé. Si vous êtes sur un client qui ne gère pas OAuth (Cline, JetBrains, un script cURL), vous créez plutôt une clé limitée, ce que je détaille dans [l’accès e-mail pour Cursor, Cline et VS Code](/blog/email-for-ai-agents-cursor-cline-vscode).

Une fois connecté, demandez d’abord à Claude d’exécuter \`inbox_list\`. Cela renvoie votre boîte et son \`inbox_id\`, vous n’avez donc jamais à copier-coller un UUID. À partir de là, place aux [outils principaux](/docs) : \`email_read\` (lister, lire et rechercher des messages), \`email_compose\` (envoyer, répondre, transférer) et \`email_organize\`, plus quelques autres pour les dossiers, les brouillons, la planification et les contacts. Chacun s’utilise via un paramètre \`action\`.

Un prompt pour confirmer que tout fonctionne :

\`\`\`
Use inbox_list to find my iCloud inbox, then summarize my 5 most recent unread messages.
\`\`\`

## Comment fonctionne la suppression en IMAP

Voici le point que les gens oublient. Une suppression normale envoie le message à la corbeille chez tous les fournisseurs. Avec \`permanent: true\`, MCPEmails marque le message comme supprimé et l’efface (expunge) en IMAP, et utilise la suppression définitive de Microsoft Graph sur Outlook. Gmail via IMAP suit ensuite ses propres réglages IMAP : par défaut, effacer un message de la boîte de réception ou d’un libellé retire seulement ce libellé et le message reste dans Tous les messages, alors que l’effacer depuis la corbeille le supprime pour de bon.

Sur les autres hôtes IMAP, c’est plus simple. Fastmail, iCloud, Yahoo, Zoho, Yandex et l’IMAP générique prennent tous en charge le **hard expunge** : Claude peut supprimer définitivement un message, et pas seulement le mettre à la corbeille. Si vous voulez un agent qui fait vraiment le ménage derrière lui, l’IMAP (ou Outlook) le permet. Pratique, et aussi une raison d’être réfléchi quant aux scopes que vous accordez. L’expunge est irréversible.

La recherche se comporte elle aussi un peu différemment. Claude cherche avec des champs structurés (expéditeur, objet, dates, non lu), et MCPEmails les traduit pour chaque fournisseur. En IMAP, y compris pour Gmail connecté avec un mot de passe d’application, c’est la recherche IMAP : les opérateurs propres à Gmail ne s’appliquent donc pas. Bon à savoir si vous écrivez des prompts orientés recherche.

## Ce que vous pouvez construire une fois la connexion établie

Le fonctionnement est le même quel que soit le fournisseur, donc tout workflow que vous avez vu pour Gmail marche sur votre boîte Fastmail ou iCloud. En voici quelques-uns qui en valent la peine :

- Un tri matinal qui signale ce qui requiert un humain et rédige des réponses au reste. Voir [tri et synthèse de la boîte de réception](/blog/ai-agent-triage-summarize-inbox).
- Un répondeur automatique quasi en temps réel. Une réserve : dans une conversation, l’agent vérifie l’arrivée de nouveaux messages selon une planification ; pour du push, il faut un webhook de nouveau message, que les espaces de travail Pro et Business peuvent ajouter sous Clés API. Le [montage d’un répondeur automatique](/blog/build-email-auto-responder-mcp-agent) explique les deux approches.

Si vous hésitez encore à brancher l’e-mail sur un agent tout court, commencez par l’article pilier : [comment donner à votre agent IA l’accès à l’e-mail](/blog/how-to-give-your-ai-agent-email-access).

## Pour conclure

iCloud, Fastmail et l’IMAP ne sont pas des citoyens de seconde zone ici. Générez un mot de passe d’application, collez-le dans **Boîtes → Connecter la boîte**, pointez Claude vers l’[endpoint](/docs) et vous obtenez un agent avec un accès complet en lecture/envoi, plus une vraie suppression définitive. C’est [gratuit pour démarrer](/signup), sans carte, avec une boîte pour toujours.`,
};

export default translation;
