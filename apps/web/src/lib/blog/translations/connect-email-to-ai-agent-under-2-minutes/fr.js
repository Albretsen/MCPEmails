const translation = {
  title: 'Connecter votre e-mail à un agent IA en 2 minutes',
  description: 'Connectez votre e-mail à un agent IA en moins de 2 minutes : Gmail, Outlook, iCloud, Fastmail ou toute boîte IMAP via MCP. Aucun e-mail n’est jamais stocké.',
  coverAlt: 'Connectez votre e-mail à un agent IA en moins de 2 minutes : Gmail, Outlook, iCloud, Fastmail et IMAP via MCP',
  content: `Vous connectez votre e-mail à un agent IA en deux gestes : connectez la boîte de réception dans le tableau de bord MCPEmails, puis pointez votre agent vers une seule URL d’endpoint. Avec un client compatible OAuth comme claude.ai, c’est tout. Pas de code, pas de SDK, et les e-mails que lit votre agent ne sont pas stockés : chaque lecture interroge votre fournisseur en direct, puis est aussitôt jetée dès que l’agent l’a reçue.

C’est le guide rapide. Choisissez votre fournisseur ci-dessous, suivez les quatre ou cinq étapes, et vous aurez Claude (ou Cursor, ou un script maison) en train de lire et d’envoyer de vrais e-mails à peu près le temps qu’il faut pour relire ce paragraphe deux fois. Pour la version plus approfondie « qu’est-ce que c’est et est-ce sûr », commencez par le [guide complet pour donner à votre agent IA un accès à l’e-mail](/blog/how-to-give-your-ai-agent-email-access).

## L’étape commune à tous les fournisseurs : connectez votre client

Avant de toucher au moindre fournisseur, décidez comment votre agent IA va dialoguer avec MCPEmails. Il y a deux chemins, et tous deux utilisent le même endpoint et les mêmes outils.

**Chemin A : client OAuth (claude.ai, Claude Desktop, Cursor).** Pas de clé d’API. Vous collez une URL et approuvez une connexion :

1. Dans claude.ai, allez dans **Customize → Connectors**, cliquez sur **+ Add**, puis sur **Add custom connector**.
2. Saisissez un nom, collez l’endpoint \`https://mcpemails.com/api/mcp\`, puis cliquez sur **Continue** et sur **Add**.
3. Connectez-vous à votre compte MCPEmails et choisissez le niveau d’accès de Claude : **Lecture seule**, **Standard** (ajoute l’envoi et les brouillons) ou **Accès complet** (ajoute la programmation, les dossiers et la suppression).

C’est tout pour le côté client. Les jetons sont limités exactement à ce que vous avez approuvé, et vous pouvez révoquer la connexion depuis le tableau de bord en un clic. Si vous voulez voir les compromis détaillés, lisez [OAuth ou clés d’API pour l’accès à l’e-mail par l’IA](/blog/oauth-vs-api-keys-ai-email-access). Pour un guide propre à un client, voyez comment [connecter Claude à vos e-mails](/blog/connect-claude-to-email) ou [connecter ChatGPT à vos e-mails](/blog/connect-chatgpt-to-email).

**Chemin B : client à clé d’API (Cline, JetBrains, cURL, agents maison).** Pour tout ce qui n’a pas d’OAuth intégré :

1. Allez dans **Tableau de bord → Clés API** et créez une clé.
2. Choisissez ses portées (\`read:email\`, \`send:email\`).
3. Copiez-la une seule fois (elle n’est affichée qu’une fois) et passez-la dans un en-tête : \`Authorization: Bearer <your-api-key>\`, là encore vers \`https://mcpemails.com/api/mcp\`.

Si vous vivez dans un éditeur, la [configuration de l’e-mail pour Cursor, Cline et VS Code](/blog/email-for-ai-agents-cursor-cline-vscode) couvre ce chemin de bout en bout.

Passons à la boîte de réception. Chaque fournisseur ci-dessous démarre de la même façon : **Tableau de bord → Boîtes → Connecter la boîte**, puis choisissez votre fournisseur.

## Connectez chaque fournisseur

### Gmail (mot de passe d’application)

Par défaut, Gmail se connecte avec un mot de passe d’application Google, en IMAP.

1. Activez la validation en deux étapes sur votre compte Google, puis créez un mot de passe d’application sur **myaccount.google.com/apppasswords**. Il compte 16 lettres minuscules en quatre groupes.
2. **Tableau de bord → Boîtes → Connecter la boîte → Gmail.**
3. Saisissez votre adresse Gmail complète, collez le mot de passe d’application et cliquez sur **Connecter la boîte**.
4. La connexion est testée auprès de Gmail et la boîte apparaît connectée. Terminé.

Votre mot de passe Google habituel ne fonctionne pas ici et n’est jamais nécessaire. En IMAP, les libellés Gmail apparaissent comme des dossiers, et les recherches utilisent les champs structurés de MCPEmails (expéditeur, objet, date, non lus, etc.) plutôt que les opérateurs de recherche de Gmail. Vous pouvez révoquer le mot de passe d’application à tout moment depuis la même page Google. Si vous êtes sur Google Workspace et que la page des mots de passe d’application n’apparaît pas, votre administrateur les a peut-être désactivés pour le domaine. Le [guide Gmail](/blog/connect-gmail-to-claude) donne les détails.

### Outlook / Microsoft 365 (connexion avec Microsoft)

Outlook se connecte avec une connexion Microsoft plutôt qu’avec un mot de passe. Pas de mot de passe d’application ni de réglages IMAP.

1. **Tableau de bord → Boîtes → Connecter la boîte → Outlook.**
2. Cliquez sur **Se connecter avec Microsoft** et connectez-vous avec votre compte Microsoft sur la page de Microsoft.
3. Approuvez les autorisations.
4. La boîte de réception apparaît connectée. L’envoi passe par Microsoft Graph, c’est donc un message normal depuis votre propre compte.

Les comptes personnels Outlook.com, Hotmail, Live et MSN se connectent ainsi, sans intervention d’un administrateur. Les comptes professionnels ou scolaires Microsoft 365 peuvent nécessiter qu’un administrateur informatique approuve d’abord l’application : beaucoup d’organisations empêchent les employés d’approuver eux-mêmes l’accès à leur boîte. Dans ce cas, le tableau de bord vous donne un lien à envoyer à votre administrateur informatique, qui approuve l’application une seule fois pour toute l’organisation, puis vous vous connectez comme ci-dessus. Le [guide de configuration d’Outlook et Microsoft 365](/blog/connect-outlook-microsoft-365-ai-agent-mcp) détaille la marche à suivre.

### iCloud (mot de passe d’application)

iCloud ne propose pas d’OAuth aux tiers, vous générez donc un mot de passe d’application. Cela prend une minute de plus.

1. Allez sur [account.apple.com](https://account.apple.com), connectez-vous et ouvrez la section **Sign-In and Security**.
2. Sous **App-Specific Passwords**, créez-en un nouveau et nommez-le « MCPEmails ».
3. Copiez le mot de passe généré (il ressemble à \`xxxx-xxxx-xxxx-xxxx\`).
4. Dans **Tableau de bord → Boîtes → Connecter la boîte → iCloud**, saisissez votre adresse iCloud et collez ce mot de passe d’application.

iCloud fonctionne sur IMAP/SMTP en coulisses, vous disposez donc du même jeu d’outils que tout le monde.

### Fastmail (connexion ou mot de passe d’application)

Fastmail vous donne deux options. La plus rapide : sur la carte Fastmail dans MCPEmails, cliquez sur **Se connecter avec Fastmail** et approuvez l’accès sur la page de Fastmail. Ou utilisez un mot de passe d’application :

1. Dans Fastmail, ouvrez **Settings → Privacy & Security → Integrations** (ou **App Passwords**).
2. Créez un nouveau mot de passe d’application. Donnez-lui l’accès au courrier (IMAP/SMTP) et nommez-le « MCPEmails ».
3. Copiez le mot de passe que Fastmail génère.
4. Dans **Tableau de bord → Boîtes → Connecter la boîte → Fastmail**, saisissez votre adresse Fastmail et collez-le.

C’est tout : du côté de l’agent, Fastmail se comporte exactement comme les autres fournisseurs IMAP.

### IMAP générique (Yahoo, Zoho, Yandex et les autres)

Tout ce qui parle IMAP/SMTP fonctionne via un seul connecteur. Le principe est identique à iCloud et Fastmail : créez un mot de passe d’application chez votre fournisseur, puis collez-le. Zoho propose aussi **Se connecter avec Zoho**, qui ne demande aucun mot de passe d’application.

1. Dans les paramètres de sécurité de votre fournisseur, créez un **mot de passe d’application** (Yahoo, Zoho et Yandex le cachent tous dans la sécurité du compte). Utilisez un vrai mot de passe d’application, pas votre mot de passe de connexion ; la plupart des fournisseurs bloquent de toute façon désormais l’IMAP avec mot de passe simple.
2. **Tableau de bord → Boîtes → Connecter la boîte**, puis la carte de votre fournisseur (Yahoo, Zoho et Yandex ont la leur) ou **IMAP** pour tout autre hébergeur.
3. Saisissez votre adresse e-mail et le mot de passe d’application. MCPEmails détecte automatiquement les serveurs courants ; si le vôtre est inhabituel, indiquez l’hôte et le port IMAP et SMTP que votre fournisseur précise.
4. Enregistrez. La boîte de réception se connecte et est prête.

Pour les particularités de chaque fournisseur sur iCloud, Fastmail et la longue traîne des hôtes IMAP, l’[analyse approfondie d’iCloud, Fastmail et IMAP](/blog/connect-icloud-fastmail-imap-to-claude) est la référence de dépannage.

## Premier appel : découvrir, puis agir

Quel que soit le fournisseur choisi, le premier geste de l’agent est toujours le même. Faites-lui appeler \`inbox_list\` pour découvrir ce qui est connecté et récupérer l’\`inbox_id\` de chaque boîte ; l’agent ne copie-colle jamais un UUID. À partir de là, il s’appuie sur un petit ensemble d’outils consolidés : \`email_read\` (avec un \`action\` de \`list\`, \`read\` ou \`search\`), \`email_compose\` (\`send\`, \`reply\` ou \`forward\`) et \`email_organize\` pour déplacer, marquer et archiver, plus \`folder\`, \`draft\`, \`schedule\` et \`contact_search\` :

\`\`\`json
{
  "tools": [
    "inbox_list",
    "email_read",
    "email_compose",
    "email_organize"
  ]
}
\`\`\`

Un bon test rapide : demandez à votre agent « résume mes trois e-mails non lus les plus récents ». Il exécutera \`inbox_list\`, puis \`email_read\` avec \`action: "list"\` et \`unread: true\`, puis \`email_read\` avec \`action: "read"\` sur chacun. Si cela fonctionne, votre connexion est active.

Une réserve à poser d’emblée : un agent dans une conversation réagit au nouveau courrier en le vérifiant selon une planification, pas en recevant une notification. C’est le bon modèle pour la plupart des flux de travail, et c’est ainsi que fonctionnent les modèles de [tri et résumé de la boîte de réception](/blog/ai-agent-triage-summarize-inbox). Si votre propre code a besoin d’un push, les espaces de travail Pro et Business peuvent ajouter sous Clés API un webhook qui envoie un POST à votre URL quand un nouveau message arrive.

## Pourquoi c’est sûr de le faire rapidement

Ici, la rapidité ne vient pas de raccourcis sur la sécurité. Les e-mails que lit votre agent sont récupérés en direct à chaque appel et ne sont pas stockés : les corps, les objets et les pièces jointes sont remis à l’agent puis abandonnés immédiatement. Ce qui est conservé par boîte de réception : votre jeton OAuth ou votre mot de passe d’application, chiffré au repos en AES-256-GCM et déchiffré sur nos serveurs uniquement lorsqu’une requête en a besoin, ainsi que ce dont a besoin une fonction que vous utilisez, par exemple un message programmé ou un envoi en attente d’approbation. L’identifiant n’est jamais envoyé à votre agent. L’envoi passe toujours par votre propre fournisseur, donc la réputation de votre domaine reste la vôtre. Si vous voulez l’architecture en détail, lisez [pourquoi « l’e-mail n’est jamais stocké » compte vraiment](/blog/why-email-never-stored-matters).

## Pour conclure

C’est tout : une connexion de boîte de réception, un endpoint, une poignée d’outils. Le forfait Gratuit connecte une boîte, ne coûte rien et ne demande pas de carte ; les forfaits payants en ajoutent. Consultez les [tarifs](/pricing). Prêt à l’essayer ? [Commencez gratuitement](/signup), connectez votre boîte de réception et collez l’endpoint dans votre agent.`,
};

export default translation;
