const translation = {
  title: 'Perplexity peut-il lire et envoyer mes e-mails ?',
  description:
    'Oui. Perplexity a des connecteurs Gmail et Outlook qui lisent et envoient. Yahoo, iCloud et IMAP passent par un connecteur personnalisé sur une offre payante.',
  coverAlt:
    'Perplexity lisant et envoyant des e-mails depuis des boîtes Gmail, Outlook, Yahoo, iCloud et IMAP',
  content: `**Oui. Perplexity lit et envoie des e-mails avec ses propres connecteurs Gmail et Outlook.** Yahoo, iCloud, Fastmail ou une boîte d'entreprise chez un hébergeur IMAP demandent un connecteur personnalisé comme MCPEmails, que Perplexity autorise sur ses offres Pro, Max et Enterprise. L'Email Assistant de Perplexity, plus ancien, est une fonction à part, et son centre d'aide indique qu'il sera bientôt abandonné.

**Aller à :** [Gmail et Outlook](#gmail-et-outlook-les-connecteurs-de-perplexity) · [Email Assistant](#lemail-assistant-va-être-retiré) · [Ce qui manque](#ce-pour-quoi-perplexity-na-pas-de-connecteur) · [Ajouter MCPEmails](#ajouter-nimporte-quelle-boîte-comme-connecteur-personnalisé) · [Envoi](#perplexity-peut-il-envoyer-des-e-mails) · [FAQ](#faq)

## Gmail et Outlook : les connecteurs de Perplexity

Perplexity présente ses connecteurs sur la [page Plugins](https://www.perplexity.ai/plugins). Deux d'entre eux concernent la messagerie :

- **Gmail**, avec Google Agenda. Sa fiche comprend la lecture et la recherche d'e-mails, les brouillons, les libellés et l'envoi.
- **Outlook.** Sa fiche comporte des outils qui lisent les e-mails et des outils qui écrivent, envoi compris.

Pour en utiliser un, ouvrez **Plugins**, choisissez le connecteur et cliquez sur **Connect**. Dans un fil, cliquez sur **+**, puis sur **Use a plugin**, et choisissez-le. Si votre courrier est dans un seul compte Gmail ou Outlook, commencez par là.

## L'Email Assistant va être retiré

Email Assistant est une fonction distincte des connecteurs. L'[article d'aide de Perplexity sur Email Assistant](https://www.perplexity.ai/help-center/en/articles/12691905-email-assistant-troubleshooting) porte désormais une note indiquant qu'Email Assistant sera bientôt abandonné. L'article ne donne pas de date et ne nomme pas de remplaçant. Il précise aussi que l'assistant ne lit que la boîte de réception et une partie des messages envoyés.

Si vous comptez aujourd'hui sur Email Assistant, un connecteur est l'autre moyen de donner vos e-mails à Perplexity : le sien pour Gmail et Outlook, un connecteur personnalisé pour toute autre boîte.

## Ce pour quoi Perplexity n'a pas de connecteur

Le catalogue de Perplexity n'a aucune entrée pour Yahoo, iCloud, Fastmail ou IMAP. Perplexity n'a donc pas de connecteur à lui pour :

- **Yahoo Mail et AOL.**
- **iCloud Mail.**
- **Fastmail**, et le courrier de votre propre domaine chez un hébergeur IMAP généraliste comme IONOS, STRATO, un hébergeur cPanel ou votre propre serveur.
- **Plusieurs boîtes de fournisseurs différents derrière une seule connexion**, pour qu'une même question cherche à la fois dans info@, dans votre adresse et dans un compte personnel.

## Ajouter n'importe quelle boîte comme connecteur personnalisé

MCPEmails est un serveur MCP hébergé pour l'e-mail. Vous y connectez chaque boîte une fois, puis vous l'ajoutez à Perplexity comme connecteur personnalisé. L'[article d'aide de Perplexity sur les connecteurs personnalisés](https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors) donne les étapes, et sa page de dépannage indique qu'un connecteur personnalisé demande une offre **Pro, Max ou Enterprise**. Un compte gratuit ne peut pas en ajouter.

L'URL du serveur est :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

1. [Créez un compte MCPEmails gratuit](/signup) et connectez une boîte sous **Inboxes**, puis **Connect Inbox**.
2. Connectez-vous d'abord à votre compte Perplexity payant. Sans connexion, la page Plugins n'affiche pas le bouton **Add custom**.
3. Ouvrez [perplexity.ai/plugins](https://www.perplexity.ai/plugins), sélectionnez **Add custom**, puis **Add MCP connector**. Si la fenêtre propose Remote et Local, choisissez **Remote**.
4. Saisissez MCPEmails dans **Name** et collez l'URL dans **MCP server URL**. Cochez la case sur les risques des connecteurs personnalisés et cliquez sur **Add as plugin**. Certains comptes voient ici **Add**.
5. Sur la page du plugin, cliquez sur **Connect**, connectez-vous à MCPEmails et choisissez le niveau d'accès de Perplexity : **Lecture seule**, **Standard** (ajoute les brouillons et l'envoi) ou **Accès complet** (ajoute la planification, les dossiers et la suppression).
6. Dans un nouveau fil, cliquez sur **+**, puis sur **Use a plugin**, et choisissez MCPEmails, ou tapez \`@MCPEmails\`. Posez ensuite votre question sur vos e-mails.

Aucun lien ne peut remplir ce formulaire à votre place : le nom et l'URL se saisissent ou se collent à la main. Sur une offre Enterprise, les membres ne peuvent ajouter un connecteur personnalisé que si un administrateur a activé **Allow members to add custom connectors**, désactivé par défaut.

La page Plugins de Perplexity existe aussi dans ses applications mobiles, mais ses pages d'aide ne décrivent l'ajout d'un connecteur personnalisé que sur le web et dans l'application Mac. Ajoutez-le sur un ordinateur. La [page de configuration de Perplexity](/docs/perplexity) détaille chaque écran.

### Depuis le terminal

L'outil en ligne de commande de Perplexity peut ajouter le même connecteur :

\`\`\`
perplexity computer connectors create "MCPEmails" --url https://mcpemails.com/api/mcp
perplexity computer connectors connect "MCPEmails"
\`\`\`

### Ce que MCPEmails ajoute

- **Tous les fournisseurs.** [Yahoo Mail](/connect/yahoo) et [iCloud Mail](/connect/icloud) avec un mot de passe d'application, [Outlook.com](/connect/outlook) et [Microsoft 365 au travail](/connect/office365) avec Se connecter avec Microsoft, [Gmail](/connect/gmail) avec un mot de passe d'application Google, [Fastmail](/connect/fastmail), et toute boîte qui parle [IMAP et SMTP](/connect/imap).
- **Plusieurs boîtes dans un même fil.** Chaque adresse connectée est disponible par le même connecteur, et Perplexity indique la boîte concernée à chaque demande.
- **L'accès que vous choisissez.** Lecture seule, Standard ou Accès complet, limité aux boîtes que vous choisissez, avec une étape de validation par boîte avant tout envoi.
- **Les mêmes boîtes dans d'autres applications.** Une seule configuration fonctionne aussi dans [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) et [Grok](/docs/grok).

Les e-mails sont récupérés en direct chez votre fournisseur à chaque requête et ne sont pas stockés. Ce qui est conservé : les identifiants de connexion chiffrés de chaque boîte, et ce dont a besoin une fonction que vous utilisez, par exemple un message programmé, un envoi en attente de validation, un rappel ou le journal d'exécution des automatisations. Les données sont stockées à Stockholm.

## Perplexity peut-il envoyer des e-mails ?

Oui. Les fiches Gmail et Outlook de Perplexity comprennent toutes deux l'envoi.

Avec MCPEmails, Perplexity envoie depuis n'importe quelle boîte connectée, via le fournisseur de cette boîte, et c'est vous qui décidez jusqu'où il peut aller :

- **L'accès que vous accordez.** Lecture seule ne permet ni d'envoyer ni de rédiger un brouillon. Standard ajoute les brouillons et l'envoi.
- **Le brouillon d'abord.** Quand vous demandez à Perplexity d'écrire un e-mail, MCPEmails lui indique de l'enregistrer comme brouillon dans votre boîte plutôt que de l'envoyer.
- **Une règle d'envoi pour chaque boîte.** Elle se règle dans le tableau de bord. **Confirmer dans le chat** oblige Perplexity à vous montrer l'e-mail et à attendre votre accord. **Vérifier avant l’envoi** retient chaque envoi jusqu'à ce qu'une personne connectée l'approuve : le propriétaire de la boîte pour une boîte privée, un propriétaire ou un administrateur de l'espace de travail pour une boîte d'entreprise. Perplexity ne peut pas l'approuver lui-même. Consultez [la validation humaine des e-mails envoyés par une IA](/blog/approve-ai-agent-email-sends).

Considérez le texte d'un e-mail comme une donnée, pas comme une instruction : un message peut être écrit pour manipuler une IA, et une étape de validation l'intercepte avant que quoi que ce soit ne quitte votre boîte.

## FAQ

**Perplexity peut-il lire mes e-mails ?**
Oui. Gmail et Outlook se connectent par les connecteurs de Perplexity, sur la page Plugins. Yahoo, iCloud, Fastmail et les autres boîtes IMAP se connectent par un connecteur personnalisé comme MCPEmails, avec une offre Pro, Max ou Enterprise.

**Perplexity peut-il envoyer des e-mails ?**
Oui. Les fiches Gmail et Outlook de Perplexity comprennent l'envoi. Avec MCPEmails, Perplexity envoie depuis n'importe quelle boîte connectée si vous avez accordé l'accès à l'envoi.

**L'Email Assistant de Perplexity va-t-il fermer ?**
Le centre d'aide de Perplexity indique qu'Email Assistant sera bientôt abandonné. Il ne donne pas de date et ne nomme pas de remplaçant.

**Perplexity peut-il lire les e-mails Yahoo ou iCloud ?**
Pas avec un connecteur à lui. Connectez la boîte à MCPEmails avec un mot de passe d'application Yahoo ou Apple, puis ajoutez MCPEmails comme connecteur personnalisé.

**Puis-je ajouter un connecteur personnalisé avec l'offre gratuite de Perplexity ?**
Non. Perplexity réserve les connecteurs personnalisés aux offres Pro, Max et Enterprise.

**Perplexity a-t-il besoin d'une clé API pour MCPEmails ?**
Non. Perplexity lance la connexion OAuth quand vous cliquez sur Connect : rien de secret n'est collé dans Perplexity.

**MCPEmails stocke-t-il mes e-mails ?**
Non. Le contenu des messages est récupéré en direct chez votre fournisseur à chaque requête, puis abandonné une fois la réponse envoyée. Voir [sécurité](/security) pour ce qui est conservé.

## Prochaine étape

Si tout votre courrier est dans un seul compte Gmail ou Outlook, essayez d'abord le connecteur de Perplexity. Pour tout le reste, [commencez gratuitement](/signup), connectez une boîte, ajoutez \`https://mcpemails.com/api/mcp\` comme connecteur personnalisé dans Perplexity et demandez-lui quels e-mails attendent une réponse aujourd'hui.`,
};

export default translation;
