const translation = {
  title: 'Copilot peut-il lire Gmail ? Une réponse par Copilot',
  description:
    'Oui dans l\'application Copilot personnelle, qui a un connecteur Gmail. Outlook, Microsoft 365 Copilot, Copilot Studio et GitHub Copilot ont chacun leur règle.',
  coverAlt:
    'L\'application Copilot, Outlook, Microsoft 365 Copilot et GitHub Copilot à côté d\'une boîte Gmail',
  content: `**Oui, l'application Copilot personnelle peut lire Gmail.** Elle a un connecteur Gmail, avec Google Agenda et Contacts, sous votre profil, puis Connectors. Les autres Copilot diffèrent : Copilot dans le nouvel Outlook pour Windows fonctionne sur un compte Gmail avec un abonnement Microsoft 365 qui lui correspond, Microsoft 365 Copilot au travail dépend de ce que votre administrateur approuve, et GitHub Copilot lit Gmail par un serveur MCP comme MCPEmails.

**Aller à :** [Application Copilot](#lapplication-copilot) · [Copilot dans Outlook](#copilot-dans-outlook) · [Microsoft 365 Copilot](#microsoft-365-copilot-au-travail) · [Copilot Studio](#copilot-studio) · [GitHub Copilot](#github-copilot) · [Autres boîtes](#yahoo-icloud-et-les-autres-boîtes) · [FAQ](#faq)

## L'application Copilot

**En bref : oui, avec le connecteur Gmail de Microsoft.**

Il s'agit du Copilot de copilot.com, de Windows et des applications iPhone et Android, utilisé avec un compte Microsoft personnel. La [page de Microsoft sur la connexion de Copilot à d'autres services](https://support.microsoft.com/en-us/microsoft-copilot/connecting-microsoft-copilot-to-other-services) liste quatre connecteurs : OneDrive, Outlook.com, Google Drive, et Gmail avec Google Agenda et Contacts.

1. Cliquez sur votre profil, puis sur **Connectors**.
2. Cliquez sur **Connect** à côté de Gmail, puis sur **Continue to Gmail**, et connectez-vous à Google.
3. Dans une conversation, cliquez sur le bouton plus, puis sur **Use connectors**, et posez votre question sur vos e-mails.

Microsoft décrit la recherche et la récupération d'e-mails et de coordonnées. Sa page ne mentionne ni la rédaction ni l'envoi de messages Gmail depuis Copilot.

La liste est fixe. La page ne décrit aucun moyen d'ajouter un autre service de messagerie, une adresse de serveur ou un connecteur personnalisé : MCPEmails [ne peut donc pas être ajouté à l'application Copilot personnelle](/docs/copilot).

## Copilot dans Outlook

**En bref : oui, pour un compte Gmail dans le nouvel Outlook pour Windows, avec un abonnement Microsoft 365 sur un compte correspondant.**

La [page de Microsoft sur les comptes non Microsoft dans Outlook](https://support.microsoft.com/en-us/outlook/link-non-microsoft-email-accounts-to-your-existing-microsoft-subscription-for-premium-benefits) indique que les comptes Gmail, Yahoo et iCloud peuvent utiliser les fonctions Copilot dans le nouvel Outlook pour Windows. La condition : votre abonnement Microsoft 365 Personnel, Famille ou Premium est sur un compte Microsoft dont l'adresse e-mail est la même que celle de cette boîte.

Pour le configurer, ouvrez **View**, puis **View settings** (ou **File**, puis **Account info**), allez dans **Accounts**, **Your accounts**, choisissez le compte, cliquez sur **Manage**, puis sur **Add Account**.

## Microsoft 365 Copilot au travail

**En bref : seulement si votre organisation a approuvé un moyen d'y accéder.**

Microsoft 365 Copilot est le produit pour le travail et l'école. Il lit la boîte Outlook de votre compte professionnel. Pour Gmail, le catalogue de plugins de Microsoft pour Microsoft 365 Copilot comprend un plugin Gmail publié par Microsoft, et un administrateur décide quels plugins les membres de l'organisation peuvent utiliser. Demandez à votre administrateur informatique s'il est activé.

## Copilot Studio

**En bref : oui, quand la personne qui crée l'agent ajoute un serveur MCP.**

Copilot Studio est l'endroit où une entreprise crée ses propres agents. Un agent peut recevoir un serveur MCP sous **Tools**, **Add a tool**, **New tool**, **Model Context Protocol**, avec **OAuth 2.0** et **Dynamic discovery** pour la connexion. Avec MCPEmails comme serveur, l'agent atteint Gmail et toute autre boîte connectée, et il peut être publié dans Teams et Microsoft 365 Copilot. La [page de configuration de Copilot Studio](/docs/copilot-studio) détaille chaque étape.

## GitHub Copilot

**En bref : pas tout seul, et oui avec un serveur MCP.**

GitHub Copilot est l'assistant de programmation de VS Code, de Visual Studio, de l'application GitHub Copilot et du terminal. La liste des connecteurs vérifiés de GitHub n'en a aucun pour Gmail, Yahoo, iCloud ou les e-mails IMAP. Il accepte en revanche les serveurs MCP, et MCPEmails en est un :

1. [Créez un compte MCPEmails gratuit](/signup) et connectez votre Gmail sous **Inboxes**, puis **Connect Inbox**. Gmail se connecte avec un [mot de passe d'application Google](/connect/gmail).
2. Dans VS Code, ouvrez la Command Palette et lancez **Chat: Open Customizations**. Sélectionnez **MCP Servers**, puis **Add Server (+)**, choisissez **HTTP**, collez \`https://mcpemails.com/api/mcp\` et nommez-le \`mcpemails\`. Sélectionnez **Global**, puis **Copilot Global**.
3. Approuvez la demande de connexion et choisissez dans le navigateur ce que Copilot peut faire : **Lecture seule**, **Standard** (ajoute les brouillons et l'envoi) ou **Accès complet**.

Dans [Copilot CLI](/docs/copilot-cli), la même chose tient en deux lignes :

\`\`\`
copilot mcp add --transport http mcpemails https://mcpemails.com/api/mcp
/mcp auth mcpemails
\`\`\`

La première ligne s'exécute dans votre shell. La seconde s'exécute dans \`copilot\`, si \`/mcp\` indique que le serveur a besoin d'une connexion.

Deux choses à savoir. Dans Visual Studio, les outils d'un nouveau serveur sont désactivés au départ : activez-les. Sur Copilot Business et Enterprise, la stratégie **MCP servers in Copilot** est désactivée jusqu'à ce qu'un administrateur l'active. Les pages de configuration de [GitHub Copilot](/docs/github-copilot) et de [VS Code](/docs/vscode) détaillent chaque étape.

## Yahoo, iCloud et les autres boîtes

La même répartition vaut pour le courrier hors Gmail :

- **L'application Copilot** ne connecte qu'Outlook.com et Gmail.
- **Copilot dans le nouvel Outlook pour Windows** couvre aussi les comptes Yahoo et iCloud, avec la règle d'abonnement ci-dessus. La page de Microsoft nomme ces trois types de compte et aucune autre boîte IMAP.
- **GitHub Copilot et Copilot Studio** atteignent toute boîte que vous connectez à MCPEmails : [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com](/connect/outlook), [Microsoft 365 au travail](/connect/office365), [Fastmail](/connect/fastmail) et toute boîte qui parle [IMAP et SMTP](/connect/imap), plusieurs à la fois.

Avec MCPEmails, les e-mails sont récupérés en direct chez votre fournisseur à chaque requête et ne sont pas stockés. Ce qui est conservé : les identifiants de connexion chiffrés de chaque boîte, et ce dont a besoin une fonction que vous utilisez, par exemple un message programmé, un envoi en attente de validation, un rappel ou le journal d'exécution des automatisations. Les données sont stockées à Stockholm.

## Copilot peut-il envoyer depuis Gmail ?

Pour l'application Copilot, la page de Microsoft décrit la recherche et la récupération d'e-mails et ne mentionne pas l'envoi.

Avec MCPEmails, dans GitHub Copilot ou un agent Copilot Studio, Copilot peut envoyer depuis n'importe quelle boîte connectée, et c'est vous qui décidez jusqu'où il peut aller :

- **L'accès que vous accordez.** Lecture seule ne permet ni d'envoyer ni de rédiger un brouillon. Standard ajoute les brouillons et l'envoi.
- **Le brouillon d'abord.** Quand vous demandez à Copilot d'écrire un e-mail, MCPEmails lui indique de l'enregistrer comme brouillon dans votre boîte plutôt que de l'envoyer.
- **Une règle d'envoi pour chaque boîte.** Elle se règle dans le tableau de bord. **Confirmer dans le chat** oblige Copilot à vous montrer l'e-mail et à attendre votre accord. **Vérifier avant l’envoi** retient chaque envoi jusqu'à ce qu'une personne connectée l'approuve : le propriétaire de la boîte pour une boîte privée, un propriétaire ou un administrateur de l'espace de travail pour une boîte d'entreprise. Copilot ne peut pas l'approuver lui-même. Consultez [la validation humaine des e-mails envoyés par une IA](/blog/approve-ai-agent-email-sends).

## FAQ

**Copilot peut-il lire Gmail ?**
L'application Copilot personnelle le peut, par son connecteur Gmail, sous votre profil, puis Connectors. Copilot dans le nouvel Outlook pour Windows le peut, avec un abonnement Microsoft 365 sur un compte Microsoft à la même adresse. GitHub Copilot le peut par un serveur MCP comme MCPEmails.

**Comment connecter Gmail à Copilot ?**
Dans l'application Copilot, cliquez sur votre profil, puis sur Connectors, puis sur Connect à côté de Gmail, puis sur Continue to Gmail, et connectez-vous à Google.

**Copilot peut-il envoyer des e-mails depuis Gmail ?**
La page de Microsoft sur l'application Copilot décrit la recherche et la récupération d'e-mails et ne mentionne pas l'envoi. Avec MCPEmails, GitHub Copilot et les agents Copilot Studio peuvent rédiger et envoyer depuis un Gmail connecté si vous avez accordé l'accès à l'envoi.

**Puis-je ajouter un connecteur personnalisé ou un serveur MCP à l'application Copilot ?**
Non. L'application Copilot personnelle a une liste fixe de connecteurs. Les serveurs MCP s'ajoutent dans GitHub Copilot et dans Copilot Studio.

**Copilot peut-il lire les e-mails Yahoo ou iCloud ?**
Copilot dans le nouvel Outlook pour Windows le peut, avec la même règle d'abonnement que pour Gmail. L'application Copilot ne le peut pas. GitHub Copilot le peut avec MCPEmails.

**MCPEmails stocke-t-il mes e-mails ?**
Non. Le contenu des messages est récupéré en direct chez votre fournisseur à chaque requête, puis abandonné une fois la réponse envoyée. Voir [sécurité](/security) pour ce qui est conservé.

## Prochaine étape

Pour Gmail dans l'application Copilot, utilisez le connecteur de Microsoft. Pour Gmail aux côtés d'autres boîtes dans GitHub Copilot ou un agent Copilot Studio, [commencez gratuitement](/signup), connectez une boîte et ajoutez \`https://mcpemails.com/api/mcp\` comme serveur MCP.`,
};

export default translation;
