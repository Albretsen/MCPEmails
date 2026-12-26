const translation = {
  title: 'Connecter plusieurs comptes Gmail à Claude et ChatGPT',
  description:
    'Connectez plusieurs comptes Gmail à Claude avec Add another account. Quand le connecteur de Claude suffit, et quand un connecteur MCP unique convient mieux.',
  coverAlt:
    'Plusieurs comptes e-mail professionnels et personnels connectés à Claude et ChatGPT via un seul connecteur MCP',
  content: `**Oui, vous pouvez connecter plusieurs comptes Gmail à Claude.** Depuis le 16 décembre 2026, le connecteur Gmail de Claude accepte plus d'un compte Google : dans **Customize**, ouvrez **Gmail** et choisissez **Add another account** (ajouter un autre compte). Le plugin Gmail de ChatGPT le fait depuis août 2026. Si toutes vos boîtes sont des comptes Gmail, vous n'avez besoin de rien d'autre.

Ce guide commence par ces étapes. Il couvre ensuite ce que les connecteurs intégrés laissent de côté : votre propre adresse, info@, ventes@ et la boîte des factures chez des fournisseurs différents, avec une réponse dans une seule conversation et dans les deux assistants.

**Aller à :** [Plusieurs comptes Gmail dans Claude](#connecter-plusieurs-comptes-gmail-à-claude) · [Connecteurs intégrés](#ce-que-font-les-connecteurs-intégrés) · [Un connecteur pour toutes les boîtes](#un-seul-connecteur-pour-toutes-les-boîtes) · [Configuration Claude](#lajouter-à-claude) · [Configuration ChatGPT](#lajouter-à-chatgpt) · [Offres](#combien-de-boîtes-chaque-offre-connecte)

## Connecter plusieurs comptes Gmail à Claude

1. Dans Claude, ouvrez **Customize**, puis **Gmail**.
2. Choisissez **Add another account** (ajouter un autre compte) et connectez-vous avec le compte Google suivant.
3. Dans une conversation, interrogez-les ensemble, par exemple « cherche la facture Hetzner dans mon Gmail professionnel et dans mon Gmail personnel ».

[Le journal des modifications d'Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) présente cette fonction comme une bêta pour les forfaits individuels Free, Pro et Max, sur claude.ai, l'application de bureau, iOS et Android. La même étape ajoute d'autres comptes Google Calendar et Google Drive.

**Pour qui cela suffit.** Pour toute personne dont le courrier est entièrement dans Gmail et qui n'en a besoin que dans Claude. Il n'y a rien à installer.

**Quand MCPEmails convient mieux :**

- **Gmail à côté d'autres fournisseurs.** Outlook.com, iCloud, Yahoo ou une boîte d'entreprise sur son propre domaine ou chez n'importe quel hébergeur IMAP, dans la même conversation que Gmail.
- **Les mêmes boîtes dans chaque assistant.** Une seule connexion fonctionne dans Claude, ChatGPT, Cursor et d'autres clients MCP.
- **Plus de contrôle sur les envois.** Un envoi peut attendre votre approbation sur mcpemails.com, hors de la conversation. Une connexion peut être en lecture seule. Les envois peuvent être programmés pour plus tard.

## Ce que font les connecteurs intégrés

Les deux assistants proposent leurs propres connecteurs de messagerie, et ceux-ci évoluent vite. Voici où ils en étaient en décembre 2026.

- **ChatGPT.** Depuis fin août 2026, ses propres plugins Gmail, Google Calendar et Google Contacts peuvent accueillir plus d'un compte sur Plus, Pro, Business et Enterprise, si bien qu'un Gmail personnel et un Gmail professionnel peuvent cohabiter dans la même conversation. En septembre, OpenAI a étendu les comptes multiples à d'autres plugins. Si toutes vos boîtes sont des comptes Google, le plugin de ChatGPT peut suffire.
- **Claude.** Depuis le 16 décembre 2026, le connecteur Gmail peut accueillir plus d'un compte Google, en bêta sur les forfaits individuels Free, Pro et Max. Les [étapes sont plus haut](#connecter-plusieurs-comptes-gmail-à-claude).

Ce qu'aucun des deux ne sait faire, c'est atteindre la boîte qu'une entreprise utilise réellement sur son propre domaine quand ce domaine n'est ni chez Google ni chez Microsoft : IONOS, Zoho Mail, Namecheap Private Email, STRATO, Migadu, un hébergeur cPanel ou votre propre serveur. Ces boîtes parlent IMAP et SMTP, et pour les atteindre il faut un outil qui parle IMAP. [Comment connecter n'importe quel compte e-mail à Claude ou ChatGPT](/blog/connect-any-email-to-claude-and-chatgpt) passe en revue toutes les voies, y compris les autres services hébergés et les solutions auto-hébergées.

## Un seul connecteur pour toutes les boîtes

MCPEmails est un serveur MCP hébergé. Vous y connectez chaque boîte une fois, et votre client IA les atteint toutes via une seule URL :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **N'importe quel mélange de fournisseurs.** Gmail et Google Workspace (mot de passe d'application Google), Outlook et Microsoft 365 (connexion avec Microsoft), iCloud, Fastmail, Yahoo, Zoho, Yandex, et toute boîte qui parle IMAP et SMTP. Il existe une page par hébergeur dans [connect](/connect), dont [IONOS](/connect/ionos), [Zoho Mail](/connect/zoho), [Namecheap](/connect/namecheap), [STRATO](/connect/strato), [Migadu](/connect/migadu), [Google Workspace](/connect/google-workspace) et [Microsoft 365](/connect/office365).
- **Les mêmes boîtes dans les deux assistants.** C'est un serveur MCP standard : la même connexion fonctionne dans Claude et dans ChatGPT, ainsi que dans Cursor, VS Code et d'autres clients MCP. Ajoutez une boîte une fois, et tous les clients la voient.
- **L'agent sait quelle boîte est laquelle.** Il appelle \`inbox_list\` et obtient chaque adresse connectée avec son nom affiché. Tous les autres outils nomment la boîte sur laquelle ils agissent : il vous suffit de dire « dans ventes@ », en langage courant.
- **Les réponses partent de la bonne adresse.** Chaque boîte envoie via son propre fournisseur ou serveur SMTP, avec son propre nom d'expéditeur et sa propre signature. Une réponse à un fil de support@ part de support@.

Le courrier que lit un assistant est récupéré en direct à chaque requête et n'est pas stocké. Ce qui est conservé, c'est ce qui doit attendre ou ce dont a besoin une fonction que vous activez, par exemple un message que vous planifiez pour plus tard ou un envoi retenu jusqu'à votre approbation.

## Connecter les boîtes

Dans le tableau de bord MCPEmails, ouvrez **Boîtes**, puis **Connecter la boîte**, une fois par boîte :

- **Boîte d'entreprise sur son propre domaine.** Choisissez **IMAP** et saisissez l'adresse. Les hébergeurs courants sont reconnus à partir de l'adresse, et un domaine Google Workspace est reconnu grâce à ses enregistrements de messagerie : les réglages se remplissent donc tout seuls. Utilisez le mot de passe ou le mot de passe d'application exigé par votre hébergeur.
- **Gmail ou Google Workspace.** Un mot de passe d'application Google, en IMAP. Google n'en propose qu'une fois la validation en deux étapes activée, et sur Workspace votre administrateur peut désactiver les mots de passe d'application et l'IMAP.
- **Outlook ou Microsoft 365.** Connexion avec Microsoft. Un compte professionnel ou scolaire peut nécessiter qu'un administrateur informatique approuve l'application une seule fois pour toute l'organisation.

Donnez à chaque boîte un nom affiché clair, par exemple « Acme Ventes » plutôt que « travail2 ». C'est ce que l'agent lit pour les distinguer, et c'est le nom que voient les destinataires.

## L'ajouter à Claude

Dans claude.ai ou Claude Desktop :

1. Ouvrez **Customize → Connectors**.
2. Cliquez sur **+ Add**, puis sur **Add custom connector**. Nommez-le MCPEmails, collez \`https://mcpemails.com/api/mcp\` et cliquez sur **Continue**.
3. Gardez les paramètres de connexion détectés, cliquez sur **Add**, connectez-vous à MCPEmails et approuvez.
4. Dans une conversation, cliquez sur **+** en bas à gauche, choisissez **Connectors** et activez MCPEmails.

Le forfait Free de Claude autorise un connecteur personnalisé, Pro et Max n'ont pas de limite. Sur Team et Enterprise, un Owner l'ajoute sous **Organization settings → Connectors** et les membres cliquent sur **Connect** sous **Customize → Connectors**.

Toutes les boîtes que vous avez connectées sont maintenant disponibles. Le [guide Claude](/blog/connect-claude-to-email) donne les détails.

Vous avez deux comptes professionnels ? [Connectez plusieurs comptes Microsoft 365 à Claude](/blog/multiple-microsoft-365-accounts-in-claude) et testez chaque adresse séparément.

## L'ajouter à ChatGPT

**Le plus simple : l'annuaire de plugins.** Depuis le 16 novembre 2026, MCPEmails figure dans l'annuaire de plugins de ChatGPT sous le nom **Any Mailbox**. Dans ChatGPT, ouvrez **Plugins**, cherchez Any Mailbox, cliquez sur **Install plugin**, puis sur **Connect**, et connectez-vous à MCPEmails. Any Mailbox s'installe sur toutes les offres ChatGPT, y compris Free, Go et Plus. Dans un espace de travail Business ou Enterprise, un administrateur doit parfois l'autoriser d'abord. Si votre espace de travail ne l'autorise pas, ajoutez un serveur MCP personnalisé avec les étapes ci-dessous.

Un abonnement ChatGPT payant peut ajouter un serveur MCP personnalisé sur chatgpt.com dans un navigateur ; l'app mobile ne le permet pas. La page d'aide d'OpenAI nomme Business et Enterprise/Edu, où un administrateur ou propriétaire l'ajoute pour l'espace de travail, et les outils de lecture et de récupération seulement sur Pro ; Go et Plus ne sont pas mentionnés.

1. Ouvrez **Plugins**, puis **Personal**, cliquez sur **Add** en haut à droite et choisissez **Add custom MCP server**.
2. Nommez-le MCPEmails, collez \`https://mcpemails.com/api/mcp\` sous **Connection**, choisissez **OAuth**, cochez **I understand and want to continue** et cliquez sur **Create as a plugin**.
3. Connectez-vous avec MCPEmails et approuvez.
4. Dans une conversation, tapez **@** et choisissez MCPEmails. Ce choix vaut pour ce message : mentionnez à nouveau MCPEmails avec @ quand une question de suivi a besoin de vos e-mails.

Le [guide ChatGPT](/blog/connect-chatgpt-to-email) détaille les menus et les erreurs courantes.

## Des prompts qui utilisent plusieurs boîtes

> Parcours ventes@ et info@ et liste toutes les demandes de cette semaine auxquelles personne n'a répondu. Une seule liste combinée, étiquetée avec la boîte d'origine. N'envoie et ne déplace rien.

> Trouve la facture Hetzner du mois d'août. Cherche dans toutes les boîtes connectées et dis-moi dans laquelle elle se trouve.

> Rédige depuis support@ une réponse à la dernière réclamation de livraison. Montre-la-moi avant de l'envoyer.

Avec Pro et Business, un seul appel peut chercher dans toutes les boîtes à la fois. Avec les formules Gratuit et Personal, un appel atteint une seule boîte : « cherche dans toutes les boîtes » revient donc à ce que l'agent lance la recherche une fois par boîte et fusionne les réponses. Demandez une seule liste combinée, sinon vous risquez d'obtenir un rapport par compte. [Gérer plusieurs comptes e-mail avec l'IA](/blog/manage-multiple-email-accounts-with-ai) approfondit le cadrage des demandes, l'identité d'expéditeur et la validation boîte par boîte.

## Garder un humain sur le bouton d'envoi

Réglez la **Règle d’envoi** d'une boîte sur **Vérifier avant l’envoi**, et chaque envoi, réponse, transfert, envoi de brouillon et envoi planifié depuis cette boîte attend l'approbation d'une personne connectée : sur la page **Approbations** du tableau de bord, depuis l'e-mail d'approbation ou dans l'application mobile MCPEmails. Le réglage se fait boîte par boîte : la boîte des factures peut être retenue pendant que la vôtre envoie librement. Il est inclus dans toutes les offres, y compris l'offre gratuite. Voir [la validation humaine des envois par un agent IA](/blog/approve-ai-agent-email-sends).

## Combien de boîtes chaque offre connecte

- **Offre gratuite :** une boîte.
- **Personal :** quelques boîtes, pour une seule personne.
- **Pro :** plus de boîtes, toujours avec un seul identifiant.
- **Business :** un lot de boîtes incluses avec un tarif par boîte au-delà, et quand une deuxième personne a besoin de son propre identifiant.

Une entreprise avec info@, ventes@ et factures@ plus votre propre adresse, cela fait quatre boîtes, ce qui vous place sur Pro. Le nombre de boîtes et les prix actuels figurent sur la [page des tarifs](/pricing), et [MCPEmails pour les entreprises](/for/business) montre comment une seule personne gère toutes les boîtes de l'entreprise depuis un seul agent.

Si deux personnes répondent depuis support@, [attribuez des droits à chacune sur cette boîte](/blog/shared-inbox-chatgpt-claude).

## FAQ

**Comment connecter plusieurs comptes Gmail à Claude ?**
Dans Claude, ouvrez **Customize**, puis **Gmail**, choisissez **Add another account** (ajouter un autre compte) et connectez-vous avec le compte Google suivant. Anthropic présente cette fonction comme une bêta pour les forfaits individuels Free, Pro et Max.

**Claude peut-il utiliser plusieurs comptes e-mail à la fois ?**
Oui. Le connecteur Gmail de Claude peut accueillir plusieurs comptes Google. Pour d'autres fournisseurs, ou un mélange, connectez chaque boîte à MCPEmails, ajoutez un seul connecteur personnalisé à Claude, et Claude les voit toutes et nomme la boîte à chaque appel.

**ChatGPT peut-il utiliser plusieurs comptes e-mail ?**
Son propre plugin Gmail peut désormais accueillir plusieurs comptes Google. Pour les boîtes qui ne sont pas chez Google, comme une adresse d'entreprise chez IONOS, Zoho ou un hébergeur cPanel, installez MCPEmails sous la forme du plugin Any Mailbox, et toutes les boîtes connectées sont disponibles.

**Faut-il un connecteur distinct par boîte ?**
Non. Une seule URL de connecteur couvre toutes les boîtes de votre espace de travail MCPEmails, et la même URL fonctionne dans Claude, ChatGPT et les autres clients MCP.

**Une réponse partira-t-elle de la bonne adresse ?**
Oui. Chaque boîte envoie via son propre fournisseur ou serveur de messagerie, avec son propre nom affiché et sa propre signature. Pour envoyer depuis une autre adresse sur une boîte IMAP, ajoutez-la dans les réglages de cette boîte dans le tableau de bord et vérifiez-la avec le code envoyé à cette adresse. Outlook envoie depuis l'adresse connectée, et une adresse From non vérifiée est refusée.

**Le courrier de tous ces comptes est-il stocké ?**
Pas le courrier que lit un assistant : il est récupéré en direct chez votre fournisseur à chaque requête, puis supprimé. L'identifiant chiffré de chaque boîte est conservé, ainsi que ce dont a besoin une fonction que vous activez, par exemple un message programmé. Voir [sécurité](/security).

## Étape suivante

[Commencez gratuitement](/signup) avec votre boîte la plus chargée, ajoutez le connecteur MCPEmails à Claude ou ChatGPT, et demandez ce qui attend une réponse aujourd'hui. Ajoutez les autres boîtes quand vous voudrez une seule réponse au lieu de plusieurs.`,
};

export default translation;
