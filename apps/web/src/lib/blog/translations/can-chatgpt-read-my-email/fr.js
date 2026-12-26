const translation = {
  title: 'ChatGPT peut-il lire et envoyer mes e-mails ?',
  description:
    "Oui. ChatGPT lit Gmail, Outlook et iCloud Mail via ses propres apps et envoie depuis Gmail et Outlook sur les offres payantes. Yahoo et IMAP passent par MCP.",
  coverAlt:
    'ChatGPT qui lit et envoie des e-mails depuis des boîtes Gmail, Outlook, iCloud, Yahoo et IMAP',
  content: `**Oui, ChatGPT peut lire vos e-mails, et sur une offre payante il peut aussi en envoyer.** ChatGPT a ses propres apps pour Gmail, Outlook et iCloud Mail, que vous connectez depuis l'annuaire de plugins. Depuis juin 2026, ChatGPT peut rédiger et envoyer un e-mail depuis la conversation via Gmail ou Outlook, sur le web, avec Plus, Pro, Business et Enterprise. Pour Yahoo, une boîte d'entreprise chez un hébergeur IMAP, une adresse Outlook.com personnelle ou plusieurs fournisseurs dans la même conversation, il faut un serveur MCP comme MCPEmails, installé comme plugin Any Mailbox ou ajouté comme serveur MCP personnalisé.

Cette page vous aide à savoir dans quel cas vous êtes. Chaque information sur les produits d'OpenAI a été relevée sur les pages d'aide d'OpenAI le 7 décembre 2026, et chaque section renvoie vers la page sur laquelle elle s'appuie.

**Aller à :** [Gmail et Outlook](#gmail-et-outlook-les-apps-intégrées-de-chatgpt) · [iCloud Mail](#icloud-mail) · [Ce qu'elles ne couvrent pas](#ce-que-les-apps-intégrées-ne-couvrent-pas) · [Apps, plugins et MCP](#apps-plugins-et-apps-sdk-ce-que-désignent-ces-noms) · [MCPEmails](#comment-mcpemails-comble-ces-lacunes) · [Envoi](#chatgpt-peut-il-envoyer-des-e-mails) · [FAQ](#faq)

## Gmail et Outlook : les apps intégrées de ChatGPT

ChatGPT se connecte à Gmail et à Outlook via des apps qu'OpenAI répertorie dans son annuaire de plugins. Vous installez le plugin, vous vous connectez avec votre compte Google ou Microsoft, et ChatGPT peut rechercher et lire votre courrier quand une question l'exige.

- **Lire et rechercher.** Les deux apps trouvent et lisent les messages. [L'article d'OpenAI sur Outlook](https://help.openai.com/en/articles/12512241-outlook-email-and-calendar-apps-in-chatgpt) indique que les résultats de recherche comprennent les métadonnées du message et son corps en texte brut.
- **Rédiger et envoyer.** Les [notes de version de ChatGPT](https://help.openai.com/en/articles/6825453-chatgpt-release-notes) du 8 juin 2026 indiquent qu'avec Gmail ou Outlook connecté, vous pouvez demander à ChatGPT de rédiger et d'envoyer un e-mail dans la même conversation. L'envoi fonctionne sur le web, avec Plus, Pro, Business et Enterprise.
- **Plusieurs comptes.** Depuis le 28 août 2026, les offres payantes peuvent connecter plusieurs comptes Google, et depuis le 17 septembre 2026, toutes les offres peuvent connecter plusieurs comptes à un plugin.

Leurs limites :

- **Outlook en entreprise demande des administrateurs.** Certaines actions Outlook exigent des autorisations Microsoft qu'un administrateur Microsoft Entra approuve pour l'organisation, puis un administrateur de l'espace de travail active chaque action. Pour l'heure, les pièces jointes des boîtes partagées ou déléguées ne sont pas récupérables.
- **Outlook.com personnel reste flou.** L'article d'OpenAI sur Outlook ne dit pas si une adresse Outlook.com ou Hotmail personnelle fonctionne, et les personnes qui essaient disent qu'on leur répond que seuls les comptes professionnels et scolaires peuvent se connecter. [Connecter ChatGPT à Hotmail et Outlook.com](/blog/connect-chatgpt-to-outlook-com-hotmail) traite ce cas.
- **Un fournisseur par app.** Gmail et Outlook sont deux apps distinctes. Chacune répond depuis ses propres boîtes.

Si tout votre courrier est dans Gmail et que vous êtes sur une offre payante, l'app Gmail intégrée peut suffire.

## iCloud Mail

Depuis le 27 octobre 2026, il existe aussi un plugin iCloud Mail, sur toutes les offres ChatGPT, sur le web, l'application de bureau et iOS. Il se connecte avec un mot de passe d'application Apple et accepte une adresse en @icloud.com, @me.com ou @mac.com. OpenAI le décrit comme un moyen de retrouver des e-mails et de se remettre à jour dans sa boîte de réception ; ses pages d'aide ne disent pas s'il peut envoyer. [Le plugin iCloud Mail de ChatGPT expliqué](/blog/chatgpt-icloud-mail-plugin) détaille ses limites, y compris pourquoi les autres comptes que vous lisez dans Apple Mail n'y apparaissent pas.

## Ce que les apps intégrées ne couvrent pas

- **Yahoo Mail et AOL.** Les pages d'OpenAI ne listent aucune app Yahoo.
- **Les boîtes d'entreprise chez un hébergeur IMAP** : Fastmail, Zoho Mail, IONOS, STRATO, un hébergeur cPanel ou votre propre serveur. Suivez le [guide du connecteur IMAP pour ChatGPT](/connect/imap/chatgpt) pour vérifier une boîte avant d'activer l'envoi.
- **Outlook.com, Hotmail et Live personnels**, d'après ce qu'OpenAI documente.
- **Plusieurs fournisseurs dans une même réponse**, pour qu'une seule question cherche à la fois dans info@, dans votre propre adresse et dans un compte Yahoo.
- **L'envoi sur Free et Go.** Les notes de version citent Plus, Pro, Business et Enterprise pour l'envoi.

## Apps, plugins et Apps SDK : ce que désignent ces noms

OpenAI a renommé ces éléments plus d'une fois : les anciens guides emploient donc d'autres mots pour la même chose.

- **Les apps** relient ChatGPT à un service extérieur, comme Gmail. Les pages plus anciennes les appellent connecteurs, ou apps ChatGPT.
- **Les plugins** regroupent une ou plusieurs apps, compétences et modèles d'app en un ensemble que vous installez. Le 9 juillet 2026, OpenAI a remplacé l'App Directory par le Plugin Directory : ce qui était l'annuaire d'apps est maintenant l'annuaire de plugins, sous **Plugins** dans la barre latérale.
- **L'Apps SDK** est ce que les développeurs utilisent pour créer des apps pour ChatGPT, et OpenAI indique qu'il [repose sur le Model Context Protocol (MCP)](https://help.openai.com/en/articles/12515353-building-with-the-apps-sdk). Une app est un serveur MCP, parfois avec une petite interface qui s'affiche dans la conversation.

C'est pourquoi un service d'e-mail tiers peut se trouver à côté des apps d'OpenAI : c'est aussi un serveur MCP.

## Comment MCPEmails comble ces lacunes

MCPEmails est un serveur MCP hébergé pour l'e-mail. Vous y connectez chaque boîte une seule fois, et ChatGPT les atteint toutes par une seule connexion : Gmail avec un mot de passe d'application Google, [Outlook.com et Microsoft 365](/connect/outlook) avec Se connecter avec Microsoft, [iCloud Mail](/connect/icloud), [Yahoo Mail](/connect/yahoo), Fastmail (ou en se connectant avec Fastmail), Zoho (ou en se connectant avec Zoho) et Yandex avec un mot de passe d'application, et toute boîte compatible [IMAP et SMTP](/connect/imap).

Il y a deux façons de l'ajouter :

- **Le plugin Any Mailbox.** MCPEmails figure dans l'annuaire de plugins de ChatGPT sous le nom Any Mailbox. Ouvrez **Plugins**, trouvez Any Mailbox, cliquez sur **Install plugin**, puis sur **Connect**, et connectez-vous à MCPEmails. Any Mailbox s'installe sur toutes les offres ChatGPT, y compris Free, Go et Plus. Dans un espace de travail Business ou Enterprise, un administrateur doit parfois l'autoriser d'abord.
- **Un serveur MCP personnalisé.** Sur chatgpt.com, ajoutez \`https://mcpemails.com/api/mcp\` avec OAuth. La [page d'aide d'OpenAI sur les serveurs MCP personnalisés](https://help.openai.com/en/articles/12584461) les propose pour Business et Enterprise/Edu sur le web, avec les outils de lecture et de récupération seulement sur Pro, et pas dans l'application mobile. Sur Business, un administrateur ou un propriétaire l'ajoute.

À la connexion, vous choisissez l'étendue des accès de ChatGPT : **Lecture seule**, **Standard** (ajoute les brouillons et l'envoi), **Accès complet** (ajoute la planification, les dossiers et la suppression) ou **Personnalisé**, ainsi que les boîtes qu'il peut atteindre. Tapez ensuite **@** dans une conversation et choisissez Any Mailbox, ou posez simplement votre question sur vos e-mails.

Ce que vous obtenez en plus des apps intégrées :

- **Plusieurs boîtes dans une même conversation.** ChatGPT appelle \`inbox_list\`, voit chaque adresse connectée et indique la boîte concernée à chaque appel. [Connecter plusieurs comptes Gmail à Claude et ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) explique cette configuration.
- **Planifier et ranger.** ChatGPT peut [planifier un e-mail pour plus tard](/blog/schedule-email-with-claude-and-chatgpt), et déplacer, marquer d'un indicateur, archiver ou supprimer des e-mails une fois que vous lui avez accordé l'Accès complet.
- **Lire les pièces jointes.** ChatGPT peut lire une pièce jointe PDF, Word, Excel ou autre, et télécharger le fichier lui-même, sans que MCPEmails le conserve.
- **Les mêmes boîtes ailleurs.** La connexion est un serveur MCP standard : les mêmes boîtes fonctionnent donc dans Claude, [Codex](/docs/codex), Cursor et d'autres clients MCP.

Les e-mails sont récupérés en direct chez votre fournisseur à chaque requête et ne sont pas stockés. La [page de configuration de ChatGPT](/docs/chatgpt) détaille chaque étape et les erreurs rencontrées, et [Connecter ChatGPT à votre e-mail](/blog/connect-chatgpt-to-email) passe en revue chaque fournisseur.

## ChatGPT peut-il envoyer des e-mails ?

Oui, par l'une ou l'autre voie, avec des contrôles différents.

### Les apps Gmail et Outlook de ChatGPT

Depuis le 8 juin 2026, ChatGPT peut rédiger et envoyer depuis la conversation avec Gmail ou Outlook connecté, sur le web, avec Plus, Pro, Business et Enterprise. Dans un compte Outlook professionnel, l'envoi fait partie des actions qu'un administrateur doit d'abord activer.

### Comment MCPEmails envoie

ChatGPT envoie depuis n'importe quelle boîte connectée, via le fournisseur de cette boîte : le message part donc de votre vraie adresse, avec votre nom d'expéditeur et votre signature. C'est vous qui décidez jusqu'où il peut aller :

- **L'accès que vous accordez.** Lecture seule ne permet ni d'envoyer ni de rédiger un brouillon. Standard ajoute les brouillons et l'envoi. Vous pouvez aussi limiter la connexion à certaines de vos boîtes.
- **Le brouillon d'abord.** Quand vous demandez à ChatGPT d'écrire un e-mail, MCPEmails lui indique de l'enregistrer comme brouillon dans votre boîte plutôt que de l'envoyer. Dans ChatGPT, le brouillon s'ouvre dans une carte modifiable au sein de la conversation, où vous pouvez le changer, l'enregistrer ou l'envoyer.
- **Une règle d'envoi pour chaque boîte.** Elle se règle dans le tableau de bord. **Confirmer dans le chat** oblige ChatGPT à vous montrer l'e-mail et à attendre votre accord. **Vérifier avant l’envoi** retient chaque envoi jusqu'à ce qu'une personne connectée l'approuve : le propriétaire de la boîte pour une boîte privée, un propriétaire ou un administrateur de l'espace de travail pour une boîte d'entreprise. ChatGPT ne peut pas l'approuver lui-même. Consultez [la validation humaine des e-mails envoyés par une IA](/blog/approve-ai-agent-email-sends).
- **Un reçu après chaque envoi**, indiquant l'adresse d'envoi, les destinataires et l'objet, ou la raison de l'échec d'un envoi.

Quelle que soit la méthode, considérez le texte d'un e-mail comme une donnée, pas comme une instruction : un message peut être écrit pour manipuler une IA. Le [guide sur la sécurité de l'accès aux e-mails](/blog/is-it-safe-to-give-ai-agent-email-access) détaille les risques.

## FAQ

**ChatGPT peut-il lire mes e-mails ?**
Oui, une fois une boîte connectée. Gmail, Outlook et iCloud Mail ont leurs propres apps ChatGPT dans l'annuaire de plugins. Yahoo, les boîtes IMAP et plusieurs fournisseurs à la fois se connectent via un serveur MCP comme MCPEmails.

**ChatGPT peut-il envoyer des e-mails ?**
Oui. Avec Gmail ou Outlook connecté, ChatGPT peut rédiger et envoyer sur le web avec Plus, Pro, Business et Enterprise. Avec MCPEmails, il envoie depuis n'importe quelle boîte connectée si vous lui avez donné l'accès à l'envoi, et enregistre d'abord un brouillon quand vous lui demandez d'en écrire un.

**ChatGPT peut-il lire mon Gmail ?**
Oui, avec l'app Gmail de l'annuaire de plugins, et depuis septembre 2026 vous pouvez connecter plusieurs comptes Google. Pour lire Gmail à côté de Yahoo, d'Outlook.com ou d'une boîte d'entreprise dans la même conversation, connectez-les via MCPEmails.

**ChatGPT peut-il lire mes e-mails Outlook ou Hotmail ?**
Les comptes professionnels et scolaires peuvent utiliser l'app Outlook de ChatGPT, avec les autorisations qu'un administrateur approuve. OpenAI ne documente pas les comptes Outlook.com ou Hotmail personnels ; MCPEmails les connecte avec Se connecter avec Microsoft.

**ChatGPT peut-il lire Yahoo Mail ?**
Pas avec une app intégrée. Connectez Yahoo à MCPEmails avec un mot de passe d'application Yahoo, puis installez Any Mailbox. Le [guide Yahoo Mail](/blog/connect-yahoo-mail-to-chatgpt-and-claude) détaille les étapes.

**Qu'est devenu l'annuaire d'apps de ChatGPT ?**
Le 9 juillet 2026, OpenAI a remplacé l'App Directory par le Plugin Directory. Les apps existent toujours ; elles s'installent désormais dans des plugins, depuis **Plugins** dans la barre latérale.

**Quelles offres ChatGPT peuvent ajouter un serveur MCP personnalisé ?**
OpenAI cite Business et Enterprise/Edu sur le web, et Pro avec les outils de lecture et de récupération seulement. Sa page ne mentionne ni Plus, ni Go, ni Free. L'autre voie est d'installer le plugin Any Mailbox. Il s'installe sur toutes les offres ChatGPT, et sur Business ou Enterprise un administrateur doit parfois l'autoriser.

**Claude ou Grok peuvent-ils aussi lire mes e-mails ?**
Oui. Voir [Claude peut-il lire mes e-mails ?](/blog/can-claude-read-my-email) et [Grok peut-il lire mes e-mails ?](/blog/can-grok-read-my-email)

## Prochaine étape

Si tout votre courrier est dans un seul compte Gmail et que vous êtes sur une offre payante, essayez d'abord l'app Gmail de ChatGPT. Pour tout le reste, [commencez gratuitement](/signup), connectez une boîte, installez Any Mailbox et demandez à ChatGPT quels e-mails attendent une réponse aujourd'hui.`,
};

export default translation;
