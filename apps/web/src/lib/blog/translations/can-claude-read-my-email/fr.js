const translation = {
  title: 'Claude peut-il envoyer et lire mes e-mails ?',
  description:
    'Claude peut lire et envoyer des e-mails dans Gmail et Outlook. Quand demande-t-il votre accord ? Comment connecter Yahoo ou iCloud ?',
  coverAlt:
    'Claude qui lit et envoie des e-mails depuis des boîtes Gmail, Microsoft 365, Yahoo, iCloud et IMAP',
  content: `**Oui. Claude peut lire et envoyer des e-mails avec ses connecteurs Gmail et Microsoft 365.** Avec Gmail, Claude demande généralement votre accord avant chaque envoi. Pour un compte Outlook professionnel ou scolaire, un administrateur doit activer les outils d’écriture pour que Claude puisse envoyer des e-mails.

Découvrez [quand Claude peut envoyer un e-mail sans votre accord préalable](#claude-peut-il-envoyer-des-e-mails-sans-demander) ou [connectez Yahoo, iCloud ou une autre boîte IMAP](/docs/claude) avec MCPEmails.

| Votre boîte | Comment Claude y accède | Claude peut-il envoyer ? |
| --- | --- | --- |
| Gmail | Le connecteur Gmail de Claude | Oui. Par défaut, Claude demande avant chaque envoi |
| Outlook.com, Hotmail, Live | Le connecteur Microsoft 365 de Claude, avec les formules Free, Pro, Max et Ultra | Oui, sauf les messages avec pièces jointes |
| Microsoft 365 au travail ou à l'école | Le connecteur Microsoft 365 de Claude, une fois approuvé par un administrateur | Seulement après activation des outils d'écriture par un administrateur, et sans pièces jointes |
| Yahoo, iCloud, IMAP, votre propre domaine | MCPEmails, ajouté à Claude comme connecteur personnalisé | Oui, avec l'accès que vous accordez |
| Plusieurs fournisseurs dans une même conversation | MCPEmails | Oui, chacun depuis sa propre adresse |

Cette page vous aide à savoir dans quel cas vous êtes. Les informations sur les produits d'Anthropic et de Google ont été relevées sur leurs propres pages en octobre 2026, puis vérifiées à nouveau en décembre 2026. Ces produits évoluent souvent : chaque section renvoie donc vers la page sur laquelle elle s'appuie.

**Aller à :** [Gmail](#gmail-le-connecteur-intégré-de-claude) · [Microsoft 365](#outlook-et-microsoft-365-comptes-professionnels-et-comptes-personnels-sur-les-formules-individuelles) · [Ce que les connecteurs intégrés ne couvrent pas](#ce-que-les-connecteurs-intégrés-ne-couvrent-pas) · [MCPEmails](#comment-mcpemails-comble-ces-lacunes) · [Envoi](#claude-peut-il-envoyer-des-e-mails) · [FAQ](#faq)

## Gmail : le connecteur intégré de Claude

Dans le répertoire des connecteurs de Claude, le connecteur Gmail est indiqué comme conçu par Google, et il s'appuie sur le serveur MCP Gmail de Google (\`gmailmcp.googleapis.com\`). Vous l'activez depuis les paramètres des connecteurs de Claude, puis vous vous connectez avec votre compte Google.

Ce qu'il sait faire, d'après [l'article d'aide d'Anthropic](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors) et [sa fiche dans le répertoire](https://claude.com/connectors/gmail) :

- **Lire et rechercher** vos e-mails à partir de questions en langage courant, et lire des fils de discussion entiers.
- **Rédiger, envoyer, répondre et transférer.** L'article d'Anthropic cite ces quatre actions.
- **Ranger** vos messages avec des libellés, et placer des messages ou des fils dans la corbeille.
- **Demander d'abord.** Par défaut, Claude demande votre accord avant chaque envoi, réponse ou transfert. En mode Auto, ces actions peuvent s'exécuter sans confirmation, sauf si un contrôle automatique en signale une comme risquée ou si votre organisation exige une validation. Avec les formules Team et Enterprise, un propriétaire doit d'abord activer le connecteur pour l'organisation, et c'est lui qui décide si les membres peuvent laisser ces actions s'exécuter sans confirmation.
- **Ouvrir les pièces jointes**, jusqu'à environ 12 Mo chacune. Dans une conversation, cela demande que l'exécution de code et la création de fichiers soient activées.

Ses limites :

- **Les grosses pièces jointes.** Claude ne peut pas ouvrir une pièce jointe Gmail de plus d'environ 12 Mo, et Anthropic précise que l'ouverture des pièces jointes n'est pas disponible dans toutes les organisations.
- **Plus d'un compte Google, en bêta.** Depuis le 16 décembre 2026, vous pouvez ouvrir Gmail dans **Customize**, choisir **Add another account** (ajouter un autre compte), et Claude cherche dans tous vos comptes au sein d'une même conversation. [Le journal des modifications d'Anthropic](https://claude.com/changelog/connect-multiple-google-accounts) l'indique pour les formules individuelles Free, Pro et Max.

Google [documente aussi ce même serveur MCP Gmail](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) pour d'autres clients MCP. Vous le configurez dans votre propre projet Google Cloud, avec votre propre client OAuth, et sa liste d'outils comprend désormais l'envoi, la réponse et le transfert. Il ne donne accès qu'à Gmail.

Si Gmail est votre seule boîte et Claude votre seule application d'IA, le connecteur intégré peut suffire.

## Outlook et Microsoft 365 : comptes professionnels, et comptes personnels sur les formules individuelles

Le connecteur Microsoft 365 de Claude lit les e-mails Outlook des comptes professionnels et scolaires rattachés au tenant Microsoft 365 d'une entreprise et, sur les formules Free, Pro, Max et Ultra, d'un compte Microsoft personnel.

- **La lecture et la recherche** couvrent votre boîte principale, son dossier Archive et les boîtes partagées auxquelles vous avez accès.
- **L'envoi.** Pour un compte professionnel ou scolaire, le connecteur démarre en lecture seule ; une fois les outils d'écriture activés, Claude peut envoyer et transférer des e-mails, et créer, modifier et supprimer des brouillons. Pour un compte personnel, les outils d'écriture sont inclus, et Claude demande votre accord avant d'envoyer. Dans les deux cas, les outils d'écriture refusent les messages avec pièces jointes.
- **Un administrateur doit approuver les comptes professionnels.** Un administrateur général Microsoft Entra de votre organisation doit donner son consentement avant que quiconque puisse s'y connecter, puis à nouveau pour que les outils d'écriture fonctionnent. Un compte personnel n'a besoin d'aucun administrateur.
- **Les comptes personnels fonctionnent sur les formules individuelles.** [L'article d'Anthropic](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) indique qu'un compte Outlook.com, Hotmail, Live ou MSN se connecte sur Free, Pro, Max et Ultra, et que les formules Team et Enterprise ne voient pas cette option.

Une adresse personnelle Outlook.com, Hotmail ou Live dispose donc d'un connecteur intégré dans Claude sur une formule individuelle, sans pièces jointes. Pour une formule Team ou Enterprise, les pièces jointes ou plusieurs boîtes, [Connecter Claude à Outlook.com et Hotmail](/blog/connect-claude-to-outlook-com-hotmail) présente la voie du connecteur personnalisé.

## Ce que les connecteurs intégrés ne couvrent pas

En combinant les deux, voici les boîtes qu'aucun des connecteurs intégrés n'atteint :

- **Yahoo Mail et AOL.**
- **iCloud Mail.**
- **Les adresses personnelles Outlook.com, Hotmail et Live** sur une formule Team ou Enterprise, qui ne voit pas l'option des comptes personnels.
- **Les boîtes d'entreprise chez un hébergeur IMAP** : Fastmail, Zoho Mail, IONOS, STRATO, un hébergeur cPanel ou votre propre serveur.
- **Plusieurs fournisseurs derrière une seule connexion**, pour qu'une même question cherche à la fois dans info@, dans votre propre adresse et dans un Gmail personnel.

Fastmail et Zoho Mail ont chacun leur propre serveur MCP, que vous pouvez ajouter à Claude comme connecteur personnalisé. Chacun n'accède qu'aux boîtes de son propre fournisseur. Aucun des deux articles d'aide de Claude ne mentionne la programmation d'un envoi. La [comparaison des connecteurs intégrés de Claude et de ChatGPT](/native-connectors-vs-mcp) détaille chaque fonction avec sa source et la date de vérification.

## Comment MCPEmails comble ces lacunes

MCPEmails est un serveur MCP hébergé. Vous y connectez chaque boîte une seule fois, puis vous ajoutez une seule URL de connecteur dans Claude, et Claude peut lire, rechercher et envoyer depuis toutes les boîtes connectées :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

- **N'importe quel fournisseur.** [Yahoo Mail](/connect/yahoo), [iCloud Mail](/connect/icloud), [Outlook.com personnel](/connect/outlook) et [Microsoft 365 professionnel](/connect/office365) (tous deux avec Se connecter avec Microsoft), [Gmail](/connect/gmail) avec un mot de passe d'application Google, [Fastmail](/connect/fastmail) via la connexion avec Fastmail ou avec un mot de passe d'application, [Zoho Mail](/connect/zoho), et toute boîte compatible [IMAP et SMTP](/connect/imap). La [liste complète des fournisseurs](/connect) propose une page de paramètres pour chaque hébergeur.
- **Plusieurs boîtes dans une même conversation.** Claude appelle \`inbox_list\` et voit chaque adresse connectée par son nom : « cherche dans sales@ et dans mon Gmail » fonctionne donc dans une seule conversation. [Plusieurs comptes e-mail dans Claude](/blog/multiple-email-accounts-in-claude-and-chatgpt) explique cette configuration.
- **Envoyer depuis la bonne adresse.** Chaque boîte envoie via son propre fournisseur, avec son propre nom d'expéditeur et sa propre signature.
- **Programmer et ranger.** Claude peut programmer un envoi, et déplacer, marquer d'un indicateur, archiver ou supprimer des e-mails dans toutes les boîtes connectées, une fois que vous lui avez accordé le niveau Accès complet.
- **Lire les pièces jointes.** Claude peut [lire une pièce jointe PDF, Word, Excel, PowerPoint ou autre](/blog/extract-email-attachments-for-ai) sans que le fichier soit conservé.
- **Les mêmes boîtes dans d'autres applications.** C'est un serveur MCP standard : la même configuration fonctionne aussi dans ChatGPT, Cursor, VS Code et d'autres clients MCP.

Les e-mails sont récupérés en direct chez votre fournisseur à chaque requête et ne sont pas stockés. Ce qui est conservé : les identifiants de connexion chiffrés de chaque boîte, et ce dont a besoin une fonction que vous utilisez, par exemple un message programmé, un envoi en attente de validation, un rappel ou le journal d'exécution des automatisations. Les données sont stockées à Stockholm.

### L'ajouter à Claude

1. [Créez un compte MCPEmails gratuit](/signup) et connectez une boîte sous **Boîtes**, puis **Connecter la boîte**.
2. Ouvrez [**Ajouter MCPEmails à Claude**](https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=MCPEmails&connectorUrl=https%3A%2F%2Fmcpemails.com%2Fapi%2Fmcp). Le formulaire **Add custom connector** de Claude s'ouvre avec l'URL déjà remplie, sur ordinateur comme sur téléphone. À la main, ouvrez **Customize → Connectors** dans claude.ai ou Claude Desktop, cliquez sur **+ Add**, puis sur **Add custom connector**, et saisissez \`https://mcpemails.com/api/mcp\`. Cliquez sur **Continue**, gardez les paramètres de connexion détectés et cliquez sur **Add**.
3. Connectez-vous à MCPEmails quand Claude vous le demande, et choisissez le niveau d'accès de Claude : **Lecture seule**, **Standard** (ajoute l'envoi et les brouillons) ou **Accès complet** (ajoute la programmation, les dossiers et la suppression).

Le [guide pas à pas pour configurer Claude](/blog/connect-claude-to-email) passe en revue chaque écran et chaque fournisseur, et la [page de configuration de Claude](/docs/claude) traite les erreurs de connecteur.

## Claude peut-il envoyer des e-mails ?

Oui. Beaucoup de pages affirment encore que Claude peut seulement lire vos e-mails, mais les articles d'aide actuels d'Anthropic disent le contraire. La possibilité d'envoyer dépend du connecteur, et de ce que vous avez autorisé au moment de le connecter.

### Le connecteur Gmail de Claude

D'après [l'article d'Anthropic sur Google Workspace](https://support.claude.com/en/articles/10166901-use-google-workspace-connectors), relu fin octobre 2026, le connecteur Gmail peut rédiger des e-mails, lister vos brouillons enregistrés, et envoyer, répondre et transférer. Par défaut, Claude demande votre accord avant chaque envoi, réponse ou transfert. Avec les formules Team et Enterprise, un propriétaire active le connecteur et décide si les membres peuvent laisser ces actions s'exécuter sans confirmation à chaque fois.

Il envoie depuis un compte Google que vous avez connecté. Claude peut ouvrir des pièces jointes jusqu'à environ 12 Mo chacune, à condition que l'exécution de code et la création de fichiers soient activées.

### Le connecteur Microsoft 365 de Claude

Pour un compte professionnel ou scolaire, il démarre en lecture seule ; une fois les outils d'écriture activés, ce qui exige qu'un administrateur général Microsoft Entra approuve les autorisations supplémentaires, Claude peut envoyer et transférer des e-mails, et créer, modifier et supprimer des brouillons. Pour un compte personnel sur Free, Pro, Max ou Ultra, les outils d'écriture sont inclus et Claude demande votre accord avant d'envoyer. Dans les deux cas, les outils d'écriture refusent tout message avec une pièce jointe.

### Comment MCPEmails envoie

Avec MCPEmails, Claude envoie depuis n'importe quelle boîte connectée : Gmail, Outlook, iCloud, Yahoo, une boîte IMAP d'entreprise et d'autres encore. C'est vous qui décidez jusqu'où il peut aller, à quatre endroits.

- **L'accès que vous accordez.** Quand vous ajoutez MCPEmails à Claude, vous choisissez **Lecture seule** (Claude ne peut ni envoyer ni rédiger de brouillon), **Standard** (ajoute les brouillons et l'envoi) ou **Accès complet** (ajoute la programmation, les dossiers et la suppression). Vous pouvez aussi limiter la connexion à certaines de vos boîtes.
- **Le brouillon d'abord.** Quand vous demandez à Claude d'écrire un e-mail, MCPEmails lui indique de l'enregistrer comme brouillon dans votre boîte plutôt que de l'envoyer. Dans Claude et ChatGPT, le brouillon s'ouvre dans une carte modifiable au sein de la conversation : vous pouvez y changer les destinataires, l'objet et le texte, l'enregistrer, ou l'envoyer avec quelques secondes pour annuler. Il se trouve aussi dans le dossier Brouillons de votre application de messagerie.
- **Une règle d'envoi pour chaque boîte.** Elle se règle dans le tableau de bord. **Confirmer dans le chat** oblige Claude à vous montrer l'e-mail dans la conversation et à attendre votre accord avant d'envoyer. **Vérifier avant l’envoi** retient chaque envoi, réponse, transfert et envoi de brouillon jusqu'à ce qu'une personne connectée l'approuve : le propriétaire de la boîte pour une boîte privée, un propriétaire ou un administrateur de l'espace de travail pour une boîte d'entreprise. Cette personne approuve dans le tableau de bord, depuis l'e-mail d'approbation ou dans l'application mobile MCPEmails ; Claude ne peut pas l'approuver lui-même. Consultez [la validation humaine des e-mails envoyés par une IA](/blog/approve-ai-agent-email-sends).
- **Un reçu après chaque envoi.** Claude affiche l'adresse d'envoi, les destinataires, l'objet et la présence ou non d'une copie dans votre dossier Envoyés, ou la raison de l'échec d'un envoi.

Chaque boîte envoie via son propre fournisseur : le message part donc de votre vraie adresse, avec votre nom d'expéditeur et votre signature, et la réponse arrive dans votre boîte habituelle. Claude peut aussi [programmer un e-mail pour plus tard](/blog/schedule-email-with-claude-and-chatgpt).

### Claude peut-il envoyer des e-mails sans demander ?

- **Le connecteur Gmail de Claude** demande par défaut votre accord avant chaque envoi, réponse ou transfert, hors mode Auto.
- **Le connecteur Microsoft 365 de Claude** ne peut rien envoyer tant que les outils d'écriture ne sont pas activés.
- **MCPEmails** n'envoie sans autre question que si vous avez accordé l'accès à l'envoi et réglé cette boîte sur **Envoyer automatiquement**. Les autorisations d'outils de Claude ajoutent une couche de plus : dans **Customize → Connectors**, vous pouvez régler chaque outil MCPEmails sur **Always allow**, **Needs approval**, **Always ask** ou **Blocked**. **Always ask** est le niveau qui demande avant chaque utilisation, dans tous les modes.

Quelle que soit la méthode, considérez le contenu d'un e-mail comme une donnée, pas comme une instruction. Un message peut contenir du texte écrit pour manipuler une IA, et une étape de validation l'intercepte avant que quoi que ce soit ne quitte votre boîte. Le [guide sur la sécurité de l'accès aux e-mails](/blog/is-it-safe-to-give-ai-agent-email-access) détaille les risques.

## FAQ

**Claude peut-il lire mes e-mails ?**
Oui, une fois une boîte connectée. Les comptes Gmail et Microsoft 365 se connectent via les connecteurs intégrés de Claude, de même qu'une adresse Outlook.com personnelle sur les formules Free, Pro, Max et Ultra. Les boîtes Yahoo, iCloud et IMAP se connectent via un serveur MCP comme MCPEmails, ajouté à Claude comme connecteur personnalisé.

**Claude peut-il envoyer des e-mails ?**
Oui. Le connecteur Gmail de Claude peut envoyer, répondre et transférer, et demande d'abord votre accord par défaut. Le connecteur Microsoft 365 peut envoyer une fois les outils d'écriture activés. Avec MCPEmails, Claude envoie depuis n'importe quelle boîte connectée si vous lui avez donné l'accès à l'envoi au moment de le connecter, et enregistre d'abord comme brouillon un e-mail que vous lui demandez d'écrire.

**Le connecteur Gmail de Claude peut-il envoyer des e-mails ?**
Oui. Anthropic indique que le connecteur Gmail peut envoyer, répondre et transférer, chaque action demandant par défaut votre accord. Il envoie depuis un compte Google que vous avez connecté.

**Claude peut-il lire mes e-mails Gmail ?**
Oui, avec le connecteur Gmail intégré à Claude. Depuis le 16 décembre 2026, il accepte plus d'un compte Google, une bêta qu'Anthropic indique pour les formules individuelles Free, Pro et Max. Pour utiliser Gmail avec d'autres fournisseurs dans la même conversation, connectez-les via MCPEmails avec un mot de passe d'application Google.

**Claude peut-il accéder à mes e-mails Outlook ou Hotmail ?**
Les comptes Microsoft 365 professionnels et scolaires peuvent utiliser le connecteur Microsoft 365 de Claude une fois qu'un administrateur l'a approuvé, et une adresse personnelle Outlook.com ou Hotmail s'y connecte sur les formules Free, Pro, Max et Ultra, sans pièces jointes. MCPEmails connecte les deux sur n'importe quelle formule Claude, avec les pièces jointes, même si, pour un compte professionnel, l'administrateur informatique doit parfois approuver l'application une fois pour toute l'organisation.

**Claude peut-il lire mes e-mails Yahoo ou iCloud ?**
Pas avec un connecteur intégré. Connectez la boîte à MCPEmails avec un mot de passe d'application Yahoo ou Apple, puis ajoutez MCPEmails à Claude. Le [guide Yahoo Mail pour ChatGPT et Claude](/blog/connect-yahoo-mail-to-chatgpt-and-claude) donne les étapes, et [le plugin iCloud Mail de ChatGPT expliqué](/blog/chatgpt-icloud-mail-plugin) compare la nouvelle option iCloud d'OpenAI.

**Claude peut-il lire plusieurs comptes e-mail à la fois ?**
Oui, via MCPEmails. Chaque boîte que vous connectez apparaît dans Claude via la même URL de connecteur, et Claude indique la boîte concernée à chaque appel.

**ChatGPT ou Grok peuvent-ils aussi lire mes e-mails ?**
Oui. ChatGPT a ses propres applications Gmail, Outlook et iCloud Mail, et Grok des connecteurs Gmail et Outlook. La même connexion MCPEmails fonctionne dans les deux pour toutes les autres boîtes. Voir [ChatGPT peut-il lire mes e-mails ?](/blog/can-chatgpt-read-my-email) et [Grok peut-il lire mes e-mails ?](/blog/can-grok-read-my-email)

**MCPEmails stocke-t-il mes e-mails ?**
Non. Le contenu des messages est récupéré en direct chez votre fournisseur à chaque requête, puis supprimé une fois la réponse envoyée. Consultez la page [sécurité](/security) pour savoir ce qui est conservé.

## Prochaine étape

Si tous vos e-mails sont dans Gmail, essayez d'abord le connecteur Gmail de Claude. Pour tout le reste, [commencez gratuitement](/signup), connectez une boîte, ajoutez \`https://mcpemails.com/api/mcp\` à Claude et demandez-lui quels e-mails attendent une réponse aujourd'hui.`,
};

export default translation;
