const translation = {
  title: 'Agences : gérer les boîtes clients dans ChatGPT et Claude',
  description:
    'Gérez les boîtes de plusieurs clients dans ChatGPT ou Claude. Créez un espace par client, limitez les accès et validez les réponses avec MCPEmails Business.',
  coverAlt:
    'Un agent IA travaillant sur des boîtes clients séparées avec un accès limité, MCPEmails',
  content: `Si vous gérez le courrier de plusieurs clients, vous vivez avec une règle : rien du client A ne doit apparaître dans un fil du client B. Un agent IA ne change pas la règle, il rend simplement plus facile de l'enfreindre. Un seul agent avec un seul identifiant qui atteint toutes les boîtes que vous gérez est à une consigne maladroite de citer la mauvaise facture à la mauvaise personne.

Trois échecs méritent qu'on s'en protège dès la conception : la **fuite entre clients**, quand un identifiant trop large laisse une recherche tomber sur la mauvaise boîte ; le **prestataire qui s'en va**, dont le portable contient toujours une clé API valide ; et l'**envoi non relu**, quand un agent répond au client de votre client, poliment et à côté. Intégrez la séparation à l'accès lui-même et l'agent ne peut plus franchir une frontière, même si une consigne le lui demande.

**Aller à :** [Un espace de travail par client](#un-espace-de-travail-par-client) · [Des clés API limitées](#des-clés-api-limitées-par-mission) · [Le blocage avant envoi](#le-blocage-avant-envoi)

## Un espace de travail par client

L'espace de travail est l'unité de séparation. Les boîtes, les membres, les clés API et l'activité vivent à l'intérieur d'un seul, et la frontière est appliquée dans la base de données par la sécurité au niveau des lignes, pas par un filtrage soigneux dans le code applicatif. Une clé émise dans l'espace Acme ne peut pas lire une boîte de Bolt, quoi que dise la consigne.

Acme et Bolt ont chacun une adresse support@. Avant la réunion avec Acme, ouvrez une nouvelle conversation avec la seule connexion Acme active et demandez la liste des boîtes accessibles. Si Bolt apparaît, vérifiez la connexion et l’espace de travail avant de demander un résumé. Réservez une autre conversation à Bolt pour éviter de reprendre les réponses précédentes dans le compte rendu suivant.

Avoir plusieurs espaces de travail est une fonction **Business**. Les membres ne coûtent rien de plus. Un lot de boîtes est inclus, avec un tarif par boîte au-delà. L'abonnement est rattaché à votre compte et non à un espace, donc un seul abonnement Business couvre tous les espaces clients que vous créez. Nommez chacun d'après le client, n'y connectez que les boîtes de ce client, et passez de l'un à l'autre depuis la barre latérale du tableau de bord.

En dessous de Business, les formules sont pour une personne dans un seul espace : **Pro** pour qui gère une activité professionnelle sur plusieurs boîtes, **Personal** pour quelques-unes, **Free** pour une seule. C'est moins cher, et toutes les boîtes partagent le même rayon d'impact. Les tarifs et le nombre de boîtes à jour sont sur la page des [tarifs](/pricing), et la [matrice des fournisseurs](/docs/providers) détaille chaque fournisseur.

## Gérer les boîtes de plusieurs clients dans ChatGPT

En [agence](/for/agencies), faites un test pour chaque client.

1. Ouvrez son espace, connectez les boîtes convenues et envoyez depuis le webmail un message test avec un objet différent à chacune.
2. Suivez le [guide ChatGPT](/blog/connect-chatgpt-to-email). Vérifiez l’espace et limitez la lecture aux adresses convenues.
3. Dans une nouvelle conversation, demandez à ChatGPT de lister les adresses et de retrouver les messages tests. Arrêtez si un autre client apparaît.
4. Utilisez une autorisation distincte pour le client suivant. Si une seule connexion peut rester active, déconnectez la première avant de changer. Ouvrir une conversation ne change pas les autorisations.

> Cherche les questions sans réponse sur la commande 842 dans les boîtes du support et de la facturation. Regroupe par boîte, indique l’objet et le dernier expéditeur. Ne modifie rien.

## Membres et rôles

Trois rôles : **owner** (propriétaire), **admin** et **member**. Seul le propriétaire peut changer les rôles. Les admins peuvent inviter et retirer des membres, mais pas retirer un autre admin. L'accès se règle par boîte : les boîtes de chacun lui restent privées, et un propriétaire ou un admin partage une boîte d'entreprise avec des personnes choisies, en **peut lire** ou **peut envoyer**. C'est vérifié à chaque appel : une clé ou un client IA ne va jamais au-delà de l'accès de son propriétaire. Avec peut lire, il lit, cherche et rédige des brouillons, mais ne peut ni envoyer, ni déplacer, ni supprimer.

Ajouter des personnes est en soi une fonction Business, puisque Free, Personal et Pro sont des formules mono-utilisateur. Le montage qui fonctionne : le responsable d'un client est admin dans l'espace de ce client et membre d'aucun autre, un junior qui fait du tri a peut lire sur les boîtes clientes qu'il trie, et personne d'autre que vous ne détient un accès qui couvre tout votre portefeuille.

## Des clés API limitées par mission

La clé API est ce qu'utilise votre agent quand l'outil client ne parle pas OAuth. Deux réglages la resserrent. Utilisez les deux.

**Portées.** Une clé porte une liste explicite tirée de ce vocabulaire : \`read:email\`, \`search:email\`, \`send:email\`, \`manage:folders\`, \`delete:email\`, \`manage:drafts\`, \`manage:contacts\`, \`schedule:email\`, \`manage:automations\`. Une clé de tri n'a besoin que de \`read:email\`. Traitez \`manage:automations\` comme la plus puissante du lot : une automatisation continue d'agir quand personne ne regarde.

**Boîtes.** Une clé atteint soit toutes les boîtes de l'espace, y compris celles connectées plus tard, soit uniquement une liste explicite. Pour du travail client, restreignez-la.

Émettez une clé par mission ou par automatisation, nommée d'après la tâche, pour que la révoquer soit une décision sur cette tâche et non sur toute votre installation. La clé en clair n'est affichée qu'une fois, car seul un hachage SHA-256 est conservé.

Si l'outil client parle OAuth, comme Claude et la plupart des clients MCP, passez plutôt par là et ajoutez le point de terminaison :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

L'écran de consentement propose une autorisation en lecture seule, une standard et une complète, plus une option portée par portée. [OAuth ou clés API](/blog/oauth-vs-api-keys-ai-email-access) explique laquelle choisir.

## La lecture seule d'abord, l'envoi ensuite

Commencez chaque mission en lecture seule. Un agent qui sait lire, chercher et résumer couvre déjà le tri, le reporting et le "qu'est-ce qu'on leur a promis en mars", c'est-à-dire l'essentiel de la valeur.

> Résume les messages non lus de la boîte support d'Acme sur les deux derniers jours ouvrés. Range-les en : à répondre aujourd'hui, en attente du client, et bruit. N'envoie, ne déplace et ne supprime rien.

Ajoutez des capacités une portée à la fois, quand une tâche l'exige. Accorder trop peu se rattrape : un appel auquel il manque une portée renvoie une réponse claire de portée insuffisante, si bien que le client peut demander cette portée précise et réessayer.

## Le blocage avant envoi

Pour le courrier qui parvient au client d’un client, réglez la règle d’envoi de cette boîte sur **Vérifier avant l’envoi**. Ce réglage retient l’envoi d’un assistant jusqu’à la validation par une personne connectée, et **Afficher la carte de vérification dans le chat** ajoute une carte dans la conversation. **Confirmer dans le chat** seul laisse la décision d’envoi à l’assistant.

Pour une boîte d’entreprise, le propriétaire de l’espace ou un administrateur décide. Pour une boîte privée, seul son titulaire décide. Donnez à la personne chargée de relire un accès à la boîte d’entreprise pour qu’elle puisse examiner le contenu.

Pour un relecteur qui a accès à la boîte, l’écran de vérification affiche l’expéditeur, les destinataires À et Cc, le nombre d’éventuels destinataires Cci, l’objet, les pièces jointes et le texte, le HTML étant affiché sous forme de source et non rendu. Une demande en attente expire après 1 jour, sauf si un propriétaire ou un administrateur modifie ce délai sous **Réglages** sur la page **Approbations**. Le blocage fonctionne avec toutes les formules, y compris Gratuit. Pour en savoir plus, consultez la [validation avant envoi](/blog/approve-ai-agent-email-sends).

## Les boîtes partagées comme support@ et billing@

Si support@ ou billing@ dispose de ses propres identifiants IMAP, connectez la boîte dans l’espace du client avec le mot de passe ou le mot de passe d’application exigé par l’hébergeur. Pour un alias, vérifiez quelle boîte reçoit les messages avant tout partage. Le nom d'expéditeur affiché est un réglage par boîte, donc les réponses partent au nom d'"Acme Support" et non au vôtre.

Si deux collègues répondent à la même adresse, [configurez une boîte partagée dans ChatGPT ou Claude](/blog/shared-inbox-chatgpt-claude).

Précisez l’adresse complète dans chaque demande et vérifiez l’expéditeur avant de préparer une réponse.

Posez une attente dès le départ : MCPEmails fonctionne par interrogation. L'agent vérifie le courrier quand vous le lui demandez, ou quand une automatisation planifiée s'exécute. "Nous répondons en 60 secondes" n'est donc pas une promesse que cette architecture permet.

## Passation et fin de mission

Répétez-le avant d'en avoir besoin. Chaque point est une action dans le tableau de bord.

- **Révoquer une clé.** Elle cesse de fonctionner immédiatement, partout où elle avait été collée.
- **Retirer un membre.** Cela révoque aussi les clés API que cette personne avait créées dans l'espace, et le même démontage a lieu quand quelqu'un part de lui-même.
- **Le passer en peut lire.** Sur une boîte d'entreprise, peut lire retire tout de suite l'envoi, le déplacement et la suppression, pour toutes ses clés et tous ses clients IA, et laisse la lecture intacte.
- **Déconnecter la boîte.** Vérifiez les tâches en attente à la fin de la mission.
- **Révoquer aussi chez le fournisseur.** Demandez au client de supprimer le mot de passe d'application ou de retirer l'autorisation Microsoft. Ce chemin ne passe pas par vous, et c'est précisément ce qui rassure.

Vous pouvez remettre un espace de travail à la fin d'un projet. Sur la page **Membres**, choisissez la personne du client sous **Nouveau propriétaire** et cliquez sur **Nommer propriétaire**. Vous devenez administrateur et pouvez ensuite quitter l'espace. Mettez-vous d'abord d'accord sur qui paie la formule. Un client qui préfère repartir de zéro ouvre son propre compte et connecte ses propres boîtes.

## Ce que vous pouvez et ne pouvez pas promettre à un client

Montrez au client les adresses accessibles et qui valide les envois. L’application d’IA reçoit les messages consultés. Examinez ensemble le [traitement et la conservation des données](/security), y compris les envois programmés et en attente de validation. Demandez au client de vérifier les conditions de son fournisseur d’IA avant de connecter une boîte confidentielle.

## Questions fréquentes

**Faut-il un compte MCPEmails distinct par client ?**  
Non. Un compte, un abonnement Business, un espace de travail par client. L'abonnement suit votre utilisateur, donc chaque espace hérite de la formule.

**Un client peut-il voir le courrier d'un autre ?**  
Non, si les boîtes de chaque client vivent dans leur propre espace. La séparation est appliquée par la sécurité au niveau des lignes, et une clé émise dans un espace ne peut pas lire les boîtes d'un autre.

**Que se passe-t-il le jour où un prestataire s'en va ?**  
Retirez-le de l'espace de travail, ce qui révoque dans la même action les clés qu'il y avait créées. S'il reste mais ne doit plus envoyer, passez-le en peut lire sur les boîtes du client.

**Cela fonctionne-t-il pour un client sous Microsoft 365 ?**  
Oui. Une boîte Microsoft 365 se connecte avec la connexion Microsoft, sans mot de passe d'application. Beaucoup d'organisations exigent qu'un administrateur informatique approuve l'application une seule fois pour toute l'organisation avant que quiconque puisse se connecter ; le tableau de bord vous donne un lien à envoyer à l'administrateur informatique de votre client, et ensuite chaque boîte se connecte normalement.

## Étape suivante

[Créez un compte gratuit](/signup), connectez une boîte client en lecture seule et lancez une consigne de tri avant de toucher à quoi que ce soit d'autre. Quand la séparation compte, passez à Business depuis la [page des tarifs](/pricing). La [documentation](/docs) contient la référence complète des outils et des portées, et [/security](/security) est la page à remettre au responsable sécurité du client.`,
};

export default translation;
