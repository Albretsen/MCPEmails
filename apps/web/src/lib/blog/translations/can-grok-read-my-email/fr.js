const translation = {
  title: 'Grok peut-il lire mes e-mails ? Gmail, Outlook',
  description:
    "Oui. Les connecteurs Gmail et Outlook de Grok lisent le courrier et peuvent en envoyer. Yahoo, iCloud, IMAP et plusieurs boîtes passent par un connecteur MCP.",
  coverAlt:
    'Grok qui lit et envoie des e-mails depuis des boîtes Gmail, Outlook, iCloud, Yahoo et IMAP',
  content: `**Oui, Grok peut lire vos e-mails.** Grok a des connecteurs intégrés pour Gmail et pour Outlook, configurés sur grok.com/connectors, et les deux lisent des messages entiers, pièces jointes comprises. Les deux peuvent rédiger, et les deux peuvent envoyer, répondre et transférer ; xAI indique que la connexion Gmail démarre en lecture seule jusqu'à l'activation des autorisations d'écriture. Pour Yahoo, iCloud, une boîte d'entreprise chez un hébergeur IMAP ou plusieurs fournisseurs dans la même conversation, ajoutez un serveur MCP comme MCPEmails en tant que connecteur personnalisé. xAI indique que les connecteurs sont disponibles pour tous les utilisateurs de Grok.

Cette page vous aide à savoir dans quel cas vous êtes. Les informations sur Grok ont été relevées sur la documentation de xAI le 7 décembre 2026, et chaque section renvoie vers la page sur laquelle elle s'appuie.

**Aller à :** [Gmail](#gmail-le-connecteur-intégré-de-grok) · [Outlook](#outlook-le-connecteur-intégré-de-grok) · [Ce qu'ils ne couvrent pas](#ce-que-les-connecteurs-intégrés-ne-couvrent-pas) · [MCPEmails](#comment-mcpemails-comble-ces-lacunes) · [Envoi](#grok-peut-il-envoyer-des-e-mails) · [FAQ](#faq)

## Gmail : le connecteur intégré de Grok

Le [connecteur Gmail et Google Agenda](https://docs.grok.com/grok/connectors/gmail-google-calendar) de xAI se connecte avec votre compte Google. D'après xAI :

- **Lire et rechercher.** Grok lit des messages entiers, avec le corps, les en-têtes et les pièces jointes, et recherche avec les opérateurs propres à Gmail comme \`from:\` et \`has:attachment\`.
- **Des brouillons** que vous relisez avant l'envoi.
- **Envoyer, répondre et transférer**, une fois les autorisations d'écriture activées.

Ses limites : xAI indique que la connexion de base est en lecture seule, et que l'écriture et l'envoi sont activés progressivement par les administrateurs de votre organisation. Sa page ne dit pas comment cela fonctionne pour un compte Google personnel, et ne mentionne pas la connexion d'un deuxième compte.

## Outlook : le connecteur intégré de Grok

Le [connecteur Outlook Mail et Calendar](https://docs.grok.com/grok/connectors/outlook) recherche dans votre boîte, lit des messages entiers avec leurs pièces jointes, écrit des brouillons avec À, Cc et Cci, et peut envoyer, répondre à tous et transférer. Il peut aussi joindre à un brouillon un fichier créé par Grok.

La page de xAI décrit une connexion avec un compte Microsoft professionnel ou scolaire, et indique que certaines organisations ont besoin qu'un administrateur Azure AD approuve d'abord l'application. Elle ne dit pas si une adresse Outlook.com ou Hotmail personnelle fonctionne.

## Ce que les connecteurs intégrés ne couvrent pas

- **Yahoo Mail et AOL.**
- **iCloud Mail.**
- **Les boîtes d'entreprise chez un hébergeur IMAP** : Fastmail, Zoho Mail, IONOS, STRATO, un hébergeur cPanel ou votre propre serveur.
- **Outlook.com et Hotmail personnels**, d'après ce que xAI documente.
- **Plusieurs fournisseurs dans une même réponse**, pour qu'une seule question cherche à la fois dans un Gmail, un compte Yahoo et info@.

## Comment MCPEmails comble ces lacunes

MCPEmails est un serveur MCP hébergé pour l'e-mail. Vous y connectez chaque boîte une seule fois, et Grok les atteint toutes par un seul connecteur personnalisé : Gmail avec un mot de passe d'application Google, [Outlook.com et Microsoft 365](/connect/outlook) avec Se connecter avec Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (ou en se connectant avec Fastmail), Zoho (ou en se connectant avec Zoho) et Yandex avec un mot de passe d'application, et toute boîte compatible [IMAP et SMTP](/connect/imap).

### L'ajouter à Grok

1. [Créez un compte MCPEmails gratuit](/signup) et connectez une boîte sous **Boîtes**, puis **Connecter la boîte**.
2. Dans un navigateur, allez sur \`grok.com/connectors\`, cliquez sur **New Connector**, puis sur **Custom**, et saisissez \`https://mcpemails.com/api/mcp\` comme URL du serveur MCP.
3. Connectez-vous à MCPEmails quand Grok vous le demande, et choisissez le niveau d'accès de Grok : **Lecture seule**, **Standard** (ajoute les brouillons et l'envoi) ou **Accès complet** (ajoute la planification, les dossiers et la suppression). Grok s'enregistre lui-même via OAuth, donc aucune clé API à coller.

Sur Grok Business et Enterprise, un administrateur de l'équipe ajoute d'abord le serveur dans la console xAI ; chaque membre se connecte ensuite avec son propre compte MCPEmails. La [page de configuration de Grok](/docs/grok) détaille les étapes pour l'administrateur.

Ce que vous obtenez en plus des connecteurs intégrés :

- **Plusieurs boîtes dans une même conversation.** Grok appelle \`inbox_list\`, voit chaque adresse connectée et indique la boîte concernée à chaque appel.
- **Planifier et ranger.** Grok peut planifier un envoi pour plus tard, et déplacer, marquer d'un indicateur, archiver ou supprimer des e-mails une fois que vous lui avez accordé l'Accès complet.
- **Lire les pièces jointes**, comme un fichier PDF, Word ou Excel, sans que MCPEmails les conserve.
- **Les mêmes boîtes ailleurs.** La même connexion fonctionne dans [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), Cursor et d'autres clients MCP.

Les e-mails sont récupérés en direct chez votre fournisseur à chaque requête et ne sont pas stockés. Ce qui est conservé : les identifiants de connexion chiffrés de chaque boîte, et ce dont a besoin une fonction que vous utilisez, par exemple un message programmé, un envoi en attente de validation, un rappel ou le journal d'exécution des automatisations.

## Grok peut-il envoyer des e-mails ?

Oui. Le connecteur Gmail de Grok envoie, répond et transfère une fois les autorisations d'écriture activées, et son connecteur Outlook envoie, répond à tous et transfère.

Avec MCPEmails, Grok envoie depuis n'importe quelle boîte connectée, via le fournisseur de cette boîte, et c'est vous qui décidez jusqu'où il peut aller :

- **L'accès que vous accordez.** Lecture seule ne permet ni d'envoyer ni de rédiger un brouillon. Standard ajoute les brouillons et l'envoi. Vous pouvez aussi limiter la connexion à certaines de vos boîtes.
- **Le brouillon d'abord.** Quand vous demandez à Grok d'écrire un e-mail, MCPEmails lui indique de l'enregistrer comme brouillon dans votre boîte plutôt que de l'envoyer.
- **Une règle d'envoi pour chaque boîte.** Elle se règle dans le tableau de bord. **Confirmer dans le chat** oblige Grok à vous montrer l'e-mail et à attendre votre accord. **Vérifier avant l’envoi** retient chaque envoi jusqu'à ce qu'une personne connectée l'approuve : le propriétaire de la boîte pour une boîte privée, un propriétaire ou un administrateur de l'espace de travail pour une boîte d'entreprise. Grok ne peut pas l'approuver lui-même. Consultez [la validation humaine des e-mails envoyés par une IA](/blog/approve-ai-agent-email-sends).

Considérez le texte d'un e-mail comme une donnée, pas comme une instruction : un message peut être écrit pour manipuler une IA, et une étape de validation l'intercepte avant que quoi que ce soit ne quitte votre boîte.

## FAQ

**Grok peut-il lire mes e-mails ?**
Oui. Gmail et Outlook se connectent via les connecteurs intégrés de Grok sur grok.com/connectors. Yahoo, iCloud, les boîtes IMAP et plusieurs fournisseurs à la fois se connectent via un serveur MCP comme MCPEmails, ajouté comme connecteur personnalisé.

**Grok peut-il envoyer des e-mails ?**
Oui. Le connecteur Gmail de Grok peut envoyer, répondre et transférer une fois les autorisations d'écriture activées, et son connecteur Outlook peut envoyer, répondre à tous et transférer. Avec MCPEmails, Grok envoie depuis n'importe quelle boîte connectée si vous lui avez accordé l'accès à l'envoi.

**Quelles offres Grok prennent en charge les connecteurs ?**
xAI indique que les connecteurs sont disponibles pour tous les utilisateurs de Grok. Sur Grok Business et Enterprise, un administrateur de l'équipe provisionne un connecteur avant que les membres puissent l'utiliser.

**Puis-je ajouter un connecteur MCP personnalisé dans l'application Grok sur mon téléphone ?**
xAI ne documente les étapes que sur grok.com/connectors : ajoutez donc le connecteur depuis un navigateur.

**Grok a-t-il besoin d'une clé API pour MCPEmails ?**
Non. Grok mène la connexion OAuth quand vous ajoutez le connecteur, donc rien de secret n'est collé dans Grok.

**ChatGPT ou Claude peuvent-ils aussi lire mes e-mails ?**
Oui. Voir [ChatGPT peut-il lire mes e-mails ?](/blog/can-chatgpt-read-my-email) et [Claude peut-il lire mes e-mails ?](/blog/can-claude-read-my-email)

## Prochaine étape

Si tout votre courrier est dans Gmail ou dans un compte Outlook professionnel, essayez d'abord le connecteur de Grok. Pour tout le reste, [commencez gratuitement](/signup), connectez une boîte, ajoutez \`https://mcpemails.com/api/mcp\` comme connecteur personnalisé dans Grok et demandez-lui quels e-mails attendent une réponse aujourd'hui.`,
};

export default translation;
