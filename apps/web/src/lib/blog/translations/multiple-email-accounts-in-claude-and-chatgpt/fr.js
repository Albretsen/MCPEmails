const translation = {
  title: 'Plusieurs comptes e-mail dans Claude et ChatGPT',
  description:
    'Ajoutez plusieurs comptes e-mail à Claude et ChatGPT, y compris vos boîtes pro chez IONOS, Zoho ou Google Workspace, avec un seul connecteur MCP pour les deux.',
  coverAlt:
    'Plusieurs comptes e-mail professionnels et personnels connectés à Claude et ChatGPT via un seul connecteur MCP',
  content: `Vous voulez poser une seule question et obtenir la réponse sur toutes les boîtes que vous gérez : votre propre adresse, info@, ventes@, la boîte des factures, peut-être un Gmail personnel. Ce guide explique comment faire entrer plusieurs comptes e-mail dans Claude et ChatGPT en même temps, ce que couvrent déjà les connecteurs intégrés, et dans quels cas il vous faut plutôt un serveur MCP.

**Aller à :** [Connecteurs intégrés](#ce-que-font-les-connecteurs-intégrés) · [Un connecteur pour toutes les boîtes](#un-seul-connecteur-pour-toutes-les-boîtes) · [Configuration Claude](#lajouter-à-claude) · [Configuration ChatGPT](#lajouter-à-chatgpt) · [Offres](#combien-de-boîtes-chaque-offre-connecte)

## Ce que font les connecteurs intégrés

Les deux assistants proposent leurs propres connecteurs de messagerie, et ceux-ci évoluent vite. Voici où ils en étaient au moment de la rédaction (septembre 2026).

- **ChatGPT.** Depuis fin août 2026, ses propres plugins Gmail, Google Calendar et Google Contacts peuvent accueillir plus d'un compte sur Plus, Pro, Business et Enterprise, si bien qu'un Gmail personnel et un Gmail professionnel peuvent cohabiter dans la même conversation. En septembre, OpenAI a étendu les comptes multiples à d'autres plugins. Si toutes vos boîtes sont des comptes Google, le plugin de ChatGPT peut suffire.
- **Claude.** Le centre d'aide d'Anthropic décrit le connecteur Gmail comme accédant à "the Google account you've connected", c'est-à-dire le compte Google que vous avez connecté. Un compte Google par connexion.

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

Le courrier est récupéré en direct à chaque requête et n'est pas stocké. La seule exception est un message que vous planifiez pour plus tard, conservé jusqu'à son envoi.

## Connecter les boîtes

Dans le tableau de bord MCPEmails, ouvrez **Inboxes**, puis **Connect Inbox**, une fois par boîte :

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

**Le plus simple : l'annuaire de plugins.** Depuis le 16 novembre 2026, MCPEmails figure dans l'annuaire de plugins de ChatGPT sous le nom **Any Mailbox**. Dans ChatGPT, ouvrez **Plugins**, cherchez Any Mailbox, cliquez sur **Install plugin**, puis sur **Connect**, et connectez-vous à MCPEmails. La possibilité d'installer un plugin dépend de votre offre ChatGPT, de votre espace de travail, de votre rôle et de votre région. Si vous ne pouvez pas l'installer, ajoutez un serveur MCP personnalisé avec les étapes ci-dessous.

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

Un appel atteint une seule boîte : « cherche dans toutes les boîtes » revient donc à ce que l'agent lance la recherche une fois par boîte et fusionne les réponses. Demandez une seule liste combinée, sinon vous obtiendrez un rapport par compte. [Gérer plusieurs comptes e-mail avec l'IA](/blog/manage-multiple-email-accounts-with-ai) approfondit le cadrage des demandes, l'identité d'expéditeur et la validation boîte par boîte.

## Garder un humain sur le bouton d'envoi

Activez **Vérifier avant d'envoyer** (Review before sending) sur n'importe quelle boîte, et chaque envoi, réponse, transfert, envoi de brouillon et envoi planifié depuis cette boîte attend votre validation dans le tableau de bord. Le réglage se fait boîte par boîte : la boîte des factures peut être retenue pendant que la vôtre envoie librement. Il est inclus dans toutes les offres, y compris l'offre gratuite. Voir [la validation humaine des envois par un agent IA](/blog/approve-ai-agent-email-sends).

## Combien de boîtes chaque offre connecte

- **Offre gratuite :** une boîte.
- **Personal :** quelques boîtes, pour une seule personne.
- **Pro :** plus de boîtes, toujours avec un seul identifiant.
- **Business :** un lot de boîtes incluses avec un tarif par boîte au-delà, et quand une deuxième personne a besoin de son propre identifiant.

Une entreprise avec info@, ventes@ et factures@ plus votre propre adresse, cela fait quatre boîtes, ce qui vous place sur Pro. Le nombre de boîtes et les prix actuels figurent sur la [page des tarifs](/pricing), et [MCPEmails pour les entreprises](/for/business) montre comment une seule personne gère toutes les boîtes de l'entreprise depuis un seul agent.

Si deux personnes répondent depuis support@, [attribuez des droits à chacune sur cette boîte](/blog/shared-inbox-chatgpt-claude).

## FAQ

**Claude peut-il utiliser plusieurs comptes e-mail à la fois ?**
Oui, via un serveur MCP. Connectez chaque boîte à MCPEmails, ajoutez un seul connecteur personnalisé à Claude, et Claude les voit toutes et nomme la boîte à chaque appel.

**ChatGPT peut-il utiliser plusieurs comptes e-mail ?**
Son propre plugin Gmail peut désormais accueillir plusieurs comptes Google. Pour les boîtes qui ne sont pas chez Google, comme une adresse d'entreprise chez IONOS, Zoho ou un hébergeur cPanel, ajoutez MCPEmails comme connecteur personnalisé, et toutes les boîtes connectées sont disponibles.

**Faut-il un connecteur distinct par boîte ?**
Non. Une seule URL de connecteur couvre toutes les boîtes de votre espace de travail MCPEmails, et la même URL fonctionne dans Claude, ChatGPT et les autres clients MCP.

**Une réponse partira-t-elle de la bonne adresse ?**
Oui. Chaque boîte envoie via son propre fournisseur ou serveur de messagerie, avec son propre nom affiché et sa propre signature. Pour envoyer depuis une autre adresse sur une boîte IMAP, ajoutez-la dans les réglages de cette boîte dans le tableau de bord et vérifiez-la avec le code envoyé à cette adresse. Outlook envoie depuis l'adresse connectée, et une adresse From non vérifiée est refusée.

**Le courrier de tous ces comptes est-il stocké ?**
Non. Le contenu des messages est récupéré en direct chez votre fournisseur à chaque requête, puis supprimé. Ce qui est conservé, c'est l'identifiant chiffré de chaque boîte. Voir [sécurité](/security).

## Étape suivante

[Commencez gratuitement](/signup) avec votre boîte la plus chargée, ajoutez le connecteur MCPEmails à Claude ou ChatGPT, et demandez ce qui attend une réponse aujourd'hui. Ajoutez les autres boîtes quand vous voudrez une seule réponse au lieu de plusieurs.`,
};

export default translation;
