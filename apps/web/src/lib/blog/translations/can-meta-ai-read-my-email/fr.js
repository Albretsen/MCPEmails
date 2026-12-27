const translation = {
  title: 'Meta AI peut-il lire mes e-mails ? Meta AI, Muse, WhatsApp',
  description:
    'Meta AI connecte des applications d\'une liste fixe. Muse, l\'application d\'agents de Meta, a des connecteurs Gmail et Outlook et en accepte un personnalisé.',
  coverAlt:
    'Meta AI, Muse et WhatsApp à côté de boîtes Gmail, Outlook, Yahoo, iCloud et IMAP',
  content: `**Meta AI, l'assistant de sa propre application et de WhatsApp, Instagram et Messenger, ne peut lire que les e-mails des applications de sa liste fixe, et il ne peut pas ajouter un autre service de messagerie.** Muse, l'application d'agents de Meta, qui est un produit distinct, a ses propres connecteurs pour Gmail et Outlook Mail et accepte aussi un connecteur personnalisé : c'est ainsi qu'il atteint Yahoo, iCloud ou toute boîte IMAP avec MCPEmails. Dans WhatsApp, vous pouvez discuter avec Muse, mais un connecteur personnalisé ne se connecte que dans l'application Muse.

**Aller à :** [Meta AI](#meta-ai-une-liste-fixe-dapplications) · [Muse](#muse-gmail-outlook-mail-et-connecteurs-personnalisés) · [WhatsApp](#whatsapp-instagram-et-messenger) · [Autres boîtes](#connecter-nimporte-quelle-boîte-à-muse) · [Envoi](#muse-peut-il-envoyer-des-e-mails) · [FAQ](#faq)

## Meta AI : une liste fixe d'applications

Meta AI est l'assistant de meta.ai, de l'application Meta AI et de WhatsApp, Instagram, Messenger et Facebook. La [page d'aide de Meta sur la connexion d'applications à Meta AI](https://www.meta.com/help/artificial-intelligence/1066348732357744/) couvre les agendas, la messagerie et d'autres applications tierces. Toutes viennent de la liste que Meta vous montre :

- **Dans l'application :** ouvrez le menu, puis **Settings**, **Apps**, choisissez une application, touchez **Connect**, puis **Yes, connect**.
- **Sur le web :** cliquez sur votre photo de profil, puis sur **Settings**, **Apps**, et connectez de la même façon.

La page ne décrit aucun moyen d'ajouter un service absent de cette liste : pas d'adresse de serveur à saisir, pas de connecteur personnalisé. Si votre fournisseur de messagerie n'est pas dans la liste de votre compte, Meta AI ne peut pas lire cette boîte, et MCPEmails ne peut pas être ajouté à Meta AI.

## Muse : Gmail, Outlook Mail et connecteurs personnalisés

Muse est un produit différent de Meta AI. C'est l'application d'agents de Meta, sur muse.ai et sur téléphone. Les deux gardent des connexions séparées : un service connecté dans Meta AI n'est pas connecté dans Muse, et inversement.

Muse affiche ses connecteurs intégrés sous **Settings**, puis **Connectors**. Pour la messagerie, ce sont **Gmail** et **Outlook Mail**. Si tout votre courrier est dans l'un des deux, connectez-le d'abord là.

Muse accepte aussi les **connecteurs personnalisés**. La [page d'aide de Meta sur les connecteurs de Muse](https://www.meta.com/help/superintelligence/1687253048996149/) indique qu'on en crée un en le demandant à Muse dans une conversation, et que Meta ne vérifie pas les connecteurs personnalisés. C'est la voie pour le courrier pour lequel Muse n'a pas de connecteur :

- **Yahoo Mail et AOL.**
- **iCloud Mail.**
- **Les boîtes d'entreprise chez un hébergeur IMAP** : Fastmail, IONOS, STRATO, GMX, un hébergeur cPanel ou votre propre serveur.
- **Plusieurs boîtes de fournisseurs différents dans une même conversation.**

Meta propose Muse aux adultes aux États-Unis, au Canada, au Royaume-Uni, dans l'UE, en Norvège, en Suisse, au Japon, en Corée, au Brésil, au Mexique, en Australie et sur d'autres marchés. Meta précise que les connecteurs affichés varient selon le marché et le compte.

## WhatsApp, Instagram et Messenger

Deux assistants différents peuvent apparaître dans WhatsApp, et on les confond facilement.

- **Meta AI dans WhatsApp** est l'assistant à la liste fixe d'applications décrit plus haut.
- **Muse dans WhatsApp** est une conversation avec votre agent Muse. La [page d'aide de WhatsApp](https://faq.whatsapp.com/1135041965850388/) indique que les connecteurs personnalisés ne peuvent pour l'instant être connectés que dans l'application Muse, et que Muse dans WhatsApp est encore testé dans un nombre limité de pays.

La configuration ci-dessous commence donc dans l'application Muse ou sur muse.ai, jamais dans WhatsApp. Meta indique que Muse peut aussi être utilisé depuis les messages de Messenger et d'Instagram. Dans tous les cas, faites la configuration dans l'application Muse.

## Connecter n'importe quelle boîte à Muse

MCPEmails est un serveur MCP hébergé pour l'e-mail. Vous y connectez chaque boîte une fois, et Muse les atteint toutes par un seul connecteur personnalisé. Voici le message dont Muse a besoin :

\`\`\`
Crée un connecteur personnalisé nommé MCPEmails pour le serveur MCP distant à l'adresse https://mcpemails.com/api/mcp avec Streamable HTTP et OAuth. Affiche le lien de connexion.
\`\`\`

1. [Créez un compte MCPEmails gratuit](/signup) et connectez une boîte sous **Inboxes**, puis **Connect Inbox**.
2. Ouvrez une nouvelle conversation dans l'application Muse ou sur muse.ai et collez le message ci-dessus.
3. Muse publie une carte pour le connecteur. Cliquez sur **Connect**. Meta affiche un avis indiquant qu'il ne vérifie pas les connecteurs personnalisés.
4. Vérifiez que la page de connexion est bien sur mcpemails.com, connectez-vous et choisissez le niveau d'accès de Muse : **Lecture seule**, **Standard** (ajoute les brouillons et l'envoi) ou **Accès complet** (ajoute la planification, les dossiers et la suppression). Choisissez des boîtes précises pour ne partager qu'une partie de vos boîtes.
5. De retour dans Muse, demandez-lui quelles boîtes il voit. Pour chaque demande d'outil, Muse vous demande de choisir **Allow once**, **Always allow** ou **Deny**.

Gardez les mots de passe des boîtes hors de la conversation. Si Muse demande un mot de passe ou une clé, demandez-lui le lien de connexion OAuth. Pour supprimer la connexion, ouvrez **Settings**, puis **Connectors** dans Muse.

Il existe un guide par boîte : [Yahoo Mail dans Muse](/connect/yahoo/muse), [iCloud Mail dans Muse](/connect/icloud/muse) et [toute boîte IMAP dans Muse](/connect/imap/muse). La [page de configuration de Muse](/docs/muse) couvre aussi Muse Code dans le terminal.

### Ce que MCPEmails ajoute

- **Tous les fournisseurs.** [Yahoo Mail](/connect/yahoo) et [iCloud Mail](/connect/icloud) avec un mot de passe d'application, [Outlook.com](/connect/outlook) et [Microsoft 365 au travail](/connect/office365) avec Se connecter avec Microsoft, [Gmail](/connect/gmail) avec un mot de passe d'application Google, et toute boîte qui parle [IMAP et SMTP](/connect/imap).
- **Plusieurs boîtes dans une même conversation.** Chaque adresse connectée est disponible par le même connecteur, et Muse indique la boîte concernée à chaque demande.
- **L'accès que vous choisissez.** Lecture seule, Standard ou Accès complet, limité aux boîtes que vous choisissez, avec une étape de validation par boîte avant tout envoi.
- **Les mêmes boîtes dans d'autres applications.** Une seule configuration fonctionne aussi dans [Claude](/docs/claude), [ChatGPT](/docs/chatgpt), [Gemini](/docs/gemini) et [Grok](/docs/grok).

Les e-mails sont récupérés en direct chez votre fournisseur à chaque requête et ne sont pas stockés. Ce qui est conservé : les identifiants de connexion chiffrés de chaque boîte, et ce dont a besoin une fonction que vous utilisez, par exemple un message programmé, un envoi en attente de validation, un rappel ou le journal d'exécution des automatisations. Les données sont stockées à Stockholm.

## Muse peut-il envoyer des e-mails ?

Avec MCPEmails, oui, depuis n'importe quelle boîte connectée, via le fournisseur de cette boîte. C'est vous qui décidez jusqu'où il peut aller :

- **L'accès que vous accordez.** Lecture seule ne permet ni d'envoyer ni de rédiger un brouillon. Standard ajoute les brouillons et l'envoi.
- **Le brouillon d'abord.** Quand vous demandez à Muse d'écrire un e-mail, MCPEmails lui indique de l'enregistrer comme brouillon dans votre boîte plutôt que de l'envoyer.
- **Une règle d'envoi pour chaque boîte.** Elle se règle dans le tableau de bord. **Confirmer dans le chat** oblige Muse à vous montrer l'e-mail et à attendre votre accord. **Vérifier avant l’envoi** retient chaque envoi jusqu'à ce qu'une personne connectée l'approuve : le propriétaire de la boîte pour une boîte privée, un propriétaire ou un administrateur de l'espace de travail pour une boîte d'entreprise. Muse ne peut pas l'approuver lui-même. Consultez [la validation humaine des e-mails envoyés par une IA](/blog/approve-ai-agent-email-sends).
- **La question de Muse.** Muse vous demande d'autoriser chaque demande d'outil, sauf si vous avez choisi Always allow.

Pour savoir ce que les connecteurs Gmail et Outlook Mail de Muse peuvent faire, ouvrez le connecteur dans Muse, sous **Settings**, **Connectors**.

Considérez le texte d'un e-mail comme une donnée, pas comme une instruction : un message peut être écrit pour manipuler une IA, et une étape de validation l'intercepte avant que quoi que ce soit ne quitte votre boîte. Le [guide de sécurité sur l'accès aux e-mails](/blog/is-it-safe-to-give-ai-agent-email-access) explique les risques.

## FAQ

**Meta AI peut-il lire mes e-mails ?**
Seulement ceux d'une application de la liste de Meta AI, connectée sous Settings, Apps. Meta AI n'a aucun moyen d'ajouter un autre service de messagerie. Muse, l'application d'agents de Meta, qui est un produit distinct, a des connecteurs Gmail et Outlook Mail et accepte des connecteurs personnalisés pour les autres boîtes.

**Muse, est-ce la même chose que Meta AI ?**
Non. Ce sont des produits distincts, avec des connexions distinctes. Connecter un service dans l'un ne le connecte pas dans l'autre.

**Puis-je connecter ma messagerie à Meta AI dans WhatsApp ?**
Meta AI dans WhatsApp utilise la même liste fixe d'applications que l'application Meta AI. Muse dans WhatsApp est une conversation à part, et la page d'aide de WhatsApp indique qu'un connecteur personnalisé ne peut pour l'instant être connecté que dans l'application Muse.

**Muse peut-il lire Gmail et Outlook ?**
Oui. Gmail et Outlook Mail sont des connecteurs intégrés de Muse, sous Settings, Connectors.

**Muse peut-il lire les e-mails Yahoo ou iCloud ?**
Pas tout seul. Connectez la boîte à MCPEmails avec un mot de passe d'application Yahoo ou Apple, puis demandez à Muse de créer un connecteur personnalisé pour MCPEmails.

**Où Muse est-il disponible ?**
Meta propose Muse aux adultes aux États-Unis, au Canada, au Royaume-Uni, dans l'UE, en Norvège, en Suisse, au Japon, en Corée, au Brésil, au Mexique, en Australie et sur d'autres marchés. Les connecteurs varient selon le marché et le compte.

**MCPEmails stocke-t-il mes e-mails ?**
Non. Le contenu des messages est récupéré en direct chez votre fournisseur à chaque requête, puis abandonné une fois la réponse envoyée. Voir [sécurité](/security) pour ce qui est conservé.

## Prochaine étape

Si tout votre courrier est dans Gmail ou Outlook, essayez d'abord le connecteur de Muse. Pour tout le reste, [commencez gratuitement](/signup), connectez une boîte, collez le message dans Muse et demandez-lui quels e-mails attendent une réponse aujourd'hui.`,
};

export default translation;
