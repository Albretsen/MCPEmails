const translation = {
  title: 'Donner à votre agent IA l\'accès à vos e-mails',
  description:
    'Donnez à votre agent IA un accès en lecture et en envoi à une vraie boîte via MCP : Gmail, Outlook, iCloud, Fastmail ou IMAP. Sécurité et configuration.',
  coverAlt: 'Comment donner à votre agent IA un accès à la messagerie via MCP, par MCPEmails',
  content: `Pour donner à un agent IA un accès à la messagerie, vous connectez votre boîte mail à un serveur MCP et vous pointez votre agent vers une seule URL de point de terminaison. L'agent dispose alors d'un petit ensemble d'outils pour lire, rechercher et envoyer des e-mails. Le plus difficile, ce n'est pas l'agent, c'est de faire tout cela sans laisser fuiter votre mot de passe dans un prompt, un journal ou une base vectorielle. C'est ce dernier kilomètre qui fait l'objet de ce guide.

Si vous voulez juste la voie rapide : connectez une boîte mail dans le tableau de bord, collez le point de terminaison MCP dans [claude.ai](https://claude.ai), Claude Desktop, Cursor ou votre propre agent, et appelez d'abord \`inbox_list\`. Le reste de cet article explique ce qui se passe réellement, pourquoi le modèle de sécurité est important et comment câbler chaque fournisseur pris en charge.

## Ce que signifie vraiment « l'e-mail via MCP »

Le [Model Context Protocol](https://modelcontextprotocol.io) est une manière standardisée d'exposer des outils à un modèle de langage via HTTP. Un serveur e-mail MCP présente votre boîte mail non pas comme de l'IMAP brut, mais comme une poignée de verbes typés que l'agent peut appeler : lister les messages, en lire un, rechercher, envoyer, répondre. L'agent raisonne sur ces verbes. Il ne touche jamais au protocole de messagerie sous-jacent, et il ne voit jamais vos identifiants.

C'est toute l'idée derrière [MCPEmails](/). Un point de terminaison, un ensemble d'outils, n'importe quel client compatible MCP. Si vous voulez l'explication de l'architecture depuis les fondations, l'article complémentaire [qu'est-ce qu'un serveur e-mail MCP](/blog/what-is-an-mcp-email-server) la décrit en termes simples.

## Pourquoi le dernier kilomètre est difficile

Brancher un modèle sur la messagerie semble trivial jusqu'à ce que vous l'essayiez pour de vrai. Trois choses posent problème :

1. **L'authentification diffère selon chaque fournisseur.** Outlook et Microsoft 365 veulent OAuth via l'identité Microsoft. Gmail veut un mot de passe d'application Google, que Google ne permet de créer qu'une fois la validation en deux étapes activée. iCloud veut un mot de passe spécifique à l'application, et Fastmail sa propre connexion ou un mot de passe d'application. Chacun a son propre cycle de rafraîchissement des jetons et ses propres modes de défaillance.
2. **Les identifiants sont radioactifs.** Un mot de passe de boîte mail qui traîne dans une transcription de discussion ou une ligne de journal est une fuite qui ne demande qu'à arriver. Vous ne pouvez pas laisser le modèle détenir le secret.
3. **L'e-mail est mal adapté aux agents.** MIME, en-têtes de fil de discussion, HTML contre texte brut, pièces jointes, dossiers qui sont en réalité des étiquettes. Le modèle a besoin d'une réponse propre, pas de RFC 5322.

La solution naïve du bricolage maison (donner au modèle une bibliothèque IMAP et votre mot de passe) échoue sur ces trois points à la fois. La plupart des dépôts « Gmail MCP server » sur GitHub s'arrêtent exactement là.

## Comment MCPEmails résout le problème

Quatre décisions de conception font le gros du travail. Ce sont elles qui font que je confie ma propre boîte mail à cet outil.

### L'e-mail est récupéré en direct et jamais stocké

Chaque appel d'outil contacte votre fournisseur en temps réel : IMAP/SMTP pour Gmail, iCloud, Fastmail et les autres, ou Microsoft Graph pour Outlook. Les corps de message, les objets et les pièces jointes sont remis à l'agent puis immédiatement écartés. Les e-mails que lit votre agent ne sont ni mis en cache, ni indexés, ni entreposés. Ce qui est conservé : l'identifiant chiffré de chaque boîte mail, ainsi que ce dont a besoin une fonction que vous activez, par exemple un e-mail programmé ou un envoi en attente de votre approbation. Si vous voulez la version longue des raisons pour lesquelles cela compte, lisez [pourquoi « l'e-mail jamais stocké » est important](/blog/why-email-never-stored-matters).

### Les identifiants sont chiffrés au repos en AES-256-GCM

Le mot de passe d'application ou le jeton OAuth de chaque boîte mail est chiffré avant d'être écrit dans la base de données. Il est déchiffré sur nos serveurs uniquement lorsqu'une requête en a besoin, et il n'est jamais envoyé à votre agent. La clé de chiffrement est conservée comme secret serveur, séparée de la base de données. Ainsi, même une fuite de la base de données ne livre à un attaquant que du texte chiffré, pas votre boîte mail.

### L'envoi passe par votre propre fournisseur

Lorsque l'agent envoie ou répond, l'e-mail part via votre Gmail, votre Microsoft 365 ou votre serveur SMTP. MCPEmails ne relaie jamais depuis son propre domaine. Votre délivrabilité et la réputation de votre domaine restent entièrement les vôtres : pas de roulette du dossier spam liée à une IP partagée.

### C'est du MCP standard via HTTP

Le serveur parle Streamable HTTP conformément à la spécification MCP 2025-06-18. Aucun SDK à installer, aucun client personnalisé. Il s'intègre dans tout ce qui parle MCP.

## Les outils dont dispose votre agent

Une poignée d'outils consolidés, basés sur des actions, couvrent toute la surface : lire, composer, organiser, plus d'autres pour les dossiers, la planification et les contacts. L'agent commence toujours par \`inbox_list\` pour découvrir ce qui est connecté et récupérer l'ID de chaque boîte mail ; il ne code jamais en dur un UUID.

- \`inbox_list\` : découvrir les comptes connectés et leurs capacités
- \`email_read\` (action \`list\`) : paginé, du plus récent au plus ancien, par boîte mail
- \`email_read\` (action \`read\`) : texte brut analysé, HTML assaini en option, pièces jointes en option
- \`email_read\` (action \`search\`) : champs structurés (expéditeur, objet, dates, non lu) traduits dans la recherche propre à chaque fournisseur
- \`email_compose\` (action \`send\`) : composer avec CC/CCI, HTML et pièces jointes jusqu'à 15 MB au total
- \`email_compose\` (action \`reply\`) : pareil, et il définit pour vous les en-têtes de fil de discussion (In-Reply-To, References)
- \`email_organize\` : déplacer, copier, marquer ou archiver (une action par appel)

Une chose à savoir d'emblée : les outils eux-mêmes fonctionnent en **requête et réponse**. Le serveur répond quand votre agent le sollicite, et la façon la plus simple de réagir aux nouveaux e-mails est d'interroger selon un calendrier, par exemple \`email_read\` (action \`list\`) avec \`unread: true\`. Si vous préférez du push, les espaces de travail Pro et Business peuvent ajouter un webhook sous **Clés API** dans le tableau de bord : MCPEmails envoie alors un POST signé à votre URL quand un nouveau message arrive, avec les identifiants des messages que votre agent ouvre avec \`email_read\`. Le [guide de construction d'un répondeur automatique](/blog/build-email-auto-responder-mcp-agent) montre les deux approches.

Une exécution de tri matinal se lit ainsi :

\`\`\`json
{
  "step1": "inbox_list                  → finds your work Gmail",
  "step2": "email_read (action list)    → last 24h, unread: true",
  "step3": "email_read (action read)    → full body for anything urgent",
  "step4": "email_compose (action reply) → draft, or just summarize and wait"
}
\`\`\`

Aucun mot de passe n'a transité sur le réseau. L'agent détenait des capacités, pas des identifiants. Pour plus d'idées, consultez [7 choses qu'un agent IA peut faire avec un accès à la boîte mail](/blog/7-things-ai-agent-can-do-with-inbox-access) et le [parcours plus approfondi de tri et de synthèse](/blog/ai-agent-triage-summarize-inbox).

## Fournisseurs pris en charge et comment chacun se connecte

Vous connectez une boîte mail une seule fois dans **Tableau de bord → Boîtes → Connecter la boîte**. La manière de vous authentifier dépend du fournisseur.

### Fournisseurs OAuth (connexion, sans mot de passe)

- **Outlook / Microsoft 365** : OAuth 2.0 via la connexion avec Microsoft, par Microsoft Graph et non par IMAP. Les comptes personnels Outlook.com, Hotmail, Live et MSN se connectent directement. Les comptes professionnels ou scolaires Microsoft 365 peuvent d'abord nécessiter qu'un administrateur informatique approuve l'application une seule fois pour toute l'organisation ; le tableau de bord vous donne un lien à lui envoyer. Détails de configuration dans [connecter Outlook et Microsoft 365 à un agent IA](/blog/connect-outlook-microsoft-365-ai-agent-mcp).

### Fournisseurs à mot de passe d'application

Gmail, iCloud, Fastmail, Yahoo, Zoho, Yandex et toute boîte mail IMAP générique se connectent avec un mot de passe spécifique à l'application. Vous générez le mot de passe dans les paramètres de sécurité de votre fournisseur et le collez dans MCPEmails. Les mots de passe d'application Gmail se créent dans votre compte Google, et Google exige la validation en deux étapes pour en créer un. Les mots de passe iCloud proviennent d'account.apple.com ; Fastmail accepte aussi un mot de passe d'application (créez-en un dans les paramètres de Fastmail), ou **Se connecter avec Fastmail** sans aucun mot de passe, et Zoho propose **Se connecter avec Zoho**. Ils empruntent tous le même transport IMAP/SMTP et partagent un ensemble de fonctionnalités identique. Le parcours complet se trouve dans [connecter iCloud, Fastmail ou n'importe quelle boîte IMAP à Claude](/blog/connect-icloud-fastmail-imap-to-claude).

## Connexion de votre client IA

Même point de terminaison, mêmes outils, deux façons d'entrer selon que votre client parle OAuth ou non.

### Clients compatibles OAuth (sans clé API)

claude.ai, Claude Desktop, Cursor et les clients similaires se connectent avec OAuth 2.0 Authorization Code + PKCE et l'enregistrement dynamique de client RFC 7591. Dans claude.ai, c'est **Customize → Connectors → + Add → Add custom connector**, collez l'URL du point de terminaison MCP, cliquez sur **Continue**, puis sur **Add**, connectez-vous à votre compte MCPEmails et approuvez. Le jeton porte exactement l'accès que vous choisissez sur l'écran de consentement : **Lecture seule**, **Standard** (ajoute l'envoi et les brouillons), **Accès complet** (ajoute la programmation, les dossiers et la suppression), ou **Personnalisé**, où vous activez ou désactivez chaque permission une par une. Pour des guides pas à pas, consultez [configurer Claude avec votre boîte mail](/blog/connect-claude-to-email) et [ajouter vos e-mails à ChatGPT](/blog/connect-chatgpt-to-email).

### Clients sans OAuth (clé API)

Cline, JetBrains, les scripts personnalisés et le cURL brut utilisent une clé API à scopes définis. Créez-en une dans **Tableau de bord → Clés API**, choisissez ses scopes et copiez-la (elle n'est affichée qu'une fois). Transmettez-la sous la forme \`Authorization: Bearer YOUR_API_KEY\`. La configuration complète pour ces clients se trouve dans [l'e-mail pour les agents IA dans Cursor, Cline et VS Code](/blog/email-for-ai-agents-cursor-cline-vscode), et le compromis entre les deux approches est traité dans [OAuth contre clés API pour l'accès des IA à la messagerie](/blog/oauth-vs-api-keys-ai-email-access).

Dans les deux cas, vous révoquez n'importe quelle connexion depuis le tableau de bord en un clic. Récupérez l'URL exacte du point de terminaison depuis [la documentation](/docs) ; copiez-la de là plutôt que de la saisir à la main.

## Est-ce sûr ? Et les limites de débit

Oui, et l'article [est-il sûr de donner à un agent IA un accès à la messagerie](/blog/is-it-safe-to-give-ai-agent-email-access) expose l'argumentaire complet. Le modèle détient des capacités à scopes définis, pas votre mot de passe ; les identifiants sont chiffrés ; les e-mails qu'il lit ne sont pas stockés ; l'envoi reste sur votre fournisseur ; l'accès se révoque en un clic.

Côté limites de débit, chaque espace de travail a un plafond par minute qui évolue avec votre forfait (voir [tarifs](/pricing)), et chaque clé API reçoit des fenêtres par minute, par heure et par jour dimensionnées selon ce forfait : une seule clé peut utiliser tout le plafond, et plusieurs clés le partagent. Lorsque vous atteignez une limite, le serveur renvoie une erreur réessayable avec une valeur \`retry_after\` en secondes. Respectez-la. Et ne réessayez jamais aveuglément un envoi via \`email_compose\`, sinon vous enverriez des doublons : \`email_read\` avec l'action \`send_status\` indique s'il est parti.

## Tarifs

Les forfaits sont facturés au nombre de boîtes connectées. Les clés API sont illimitées à tous les niveaux, et les forfaits diffèrent aussi sur la limite de pointe, l'historique des analyses, les fonctionnalités d'équipe et le support.

- **Gratuit.** Pour toujours, sans carte. Une boîte connectée, des analyses d'utilisation, le centre d'aide et le support par e-mail.
- **Personal.** Plus de boîtes pour une seule personne, une limite de pointe plus élevée, un historique d'analyses plus long, le support prioritaire par e-mail.
- **Pro.** Pour une personne qui gère une activité professionnelle : encore plus de boîtes, une limite de pointe plus élevée encore, des années d'historique d'analyses et les webhooks pour les nouveaux messages.
- **Business.** Tout ce que contient Pro, pour une équipe, avec des membres sans coût supplémentaire. Les boîtes de chacun restent privées, les boîtes partagées sont communes à toute l'entreprise, un lot de boîtes est inclus avec un tarif par boîte au-delà, avec des rôles, des administrateurs qui valident les envois retenus, un journal d'audit exportable en CSV et un espace de travail distinct par client ou activité.

Les tarifs et le nombre de boîtes à jour sont sur la [page des tarifs](/pricing).

## Pour commencer

Connectez une boîte mail, collez le point de terminaison dans votre agent et appelez \`inbox_list\`. C'est tout l'onboarding. [Commencez gratuitement](/signup) ou parcourez le [guide de démarrage rapide](/docs#quickstart) : votre agent lira de vrais e-mails en quelques minutes.`,
};

export default translation;
