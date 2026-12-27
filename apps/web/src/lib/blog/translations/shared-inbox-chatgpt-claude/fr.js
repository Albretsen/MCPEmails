const translation = {
  title: 'Utiliser une boîte partagée dans ChatGPT ou Claude',
  description:
    'Connectez la boîte du support en IMAP. Laissez vos collègues préparer des brouillons dans ChatGPT ou Claude et choisissez qui peut envoyer les réponses.',
  coverAlt: 'Un assistant IA trie les messages reçus avant leur vérification',
  content: `Deux personnes gèrent support@. Le matin, l’une trie les demandes de remboursement et prépare les réponses. L’après-midi, la responsable vérifie les commandes et envoie les réponses. Avec MCPEmails Business, chacune utilise ChatGPT ou Claude avec son propre compte. Seule la responsable a besoin du droit d’envoyer depuis support@.

Si une seule personne gère plusieurs adresses, consultez le guide sur les [comptes multiples dans Claude et ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt). Ici, deux personnes ont besoin de droits différents sur la même boîte.

## Où arrivent les messages adressés à support@ ?

Demandez à la personne qui administre votre messagerie de vérifier le type d’adresse.

- **Boîte avec ses propres identifiants.** Confirmez les [paramètres IMAP et SMTP](/connect/imap) auprès de votre hébergeur. Connectez la boîte une seule fois dans MCPEmails. Gardez le mot de passe hors de la conversation.
- **Alias ou transfert.** Si les messages arrivent dans la boîte de la direction, la partager risque d’exposer le reste de son courrier. Demandez une boîte dédiée avant de donner accès à l’équipe.
- **Boîte partagée Microsoft 365 avec accès délégué.** Dans **Connecter la boîte**, choisissez **Outlook**, cochez **Boîte partagée ou déléguée**, saisissez l’adresse de la boîte et connectez-vous avec votre propre compte professionnel Microsoft 365. Il vous faut Full Access pour la lire, et Send As ou Send on Behalf pour envoyer. Vérifiez d’abord les [conditions de connexion à Microsoft 365](/connect/office365) avec votre administrateur.

## Définir deux niveaux d’accès

1. [Essayez une boîte gratuitement](/signup). Connectez une boîte de test et suivez le guide pour [ChatGPT](/blog/connect-chatgpt-to-email) ou [Claude](/blog/connect-claude-to-email). Vérifiez que l’assistant retrouve un message de test sans données sensibles.
2. [Consultez le tarif Business](/pricing) avant d’inviter vos collègues. Si vous gérez plusieurs clients, créez [un espace de travail par client](/blog/ai-email-for-agencies-and-client-work) avant de connecter les boîtes.
3. Dans Boîtes, ouvrez support@. Sous **Qui peut l'utiliser**, choisissez **Toute l'entreprise**. Chaque membre de l’espace peut alors envoyer des messages depuis cette adresse. Commencez dans un espace vide si certains membres ne doivent jamais avoir ce droit.
4. Dans Membres, ouvrez **Boîtes d'entreprise**, sélectionnez support@ et réglez **Partagée avec** sur **Personnes choisies uniquement**. Enregistrez cette restriction avant d’inviter vos collègues. Accordez **Peut lire** à l’équipe du matin pour les recherches et les brouillons, et **Peut envoyer** à la responsable. Enregistrez et demandez à chacun de connecter son propre compte.
5. Si le propriétaire ou un administrateur doit vérifier les réponses, réglez la **Règle d’envoi** de support@ sur **Vérifier avant l’envoi** ([validation avant envoi](/blog/approve-ai-agent-email-sends)).

Au [service client](/for/customer-support), décidez qui traite les remboursements lors de la relève. Pour une [boutique en ligne](/for/ecommerce), recherchez le numéro de commande pour vérifier si un remboursement a déjà été promis.

## Tester le passage de relais

Placez un message intitulé « Remboursement 482 » dans support@ et un autre dans une boîte privée. Ouvrez une nouvelle conversation avec le compte du matin.

> Liste les boîtes auxquelles j’ai accès. Dans support@, retrouve Remboursement 482. Prépare un brouillon pour demander la date de commande. Montre-moi l’adresse d’expédition et laisse le message en attente sans l’envoyer.

Vérifiez que la boîte privée de l’autre personne ne figure pas dans la liste. Demandez à la responsable d’ouvrir le brouillon dans la boîte et de vérifier l’expéditeur. Convenez de qui répond avant d’envoyer. Si un collègue a déjà répondu au cours des dernières 24 heures, l’assistant en est informé avant d’envoyer, et la réponse peut quand même partir. Un propriétaire ou un administrateur peut donner à toutes les boîtes d’entreprise les mêmes consignes et la même signature sous **Paramètres**, **Boîtes de l'entreprise** : **Instructions pour toutes les IA** et **Signature de l'entreprise**.

Pour ajouter sales@ et billing@, [comparez les configurations individuelles et en équipe](/for/business) et répétez le test pour chaque boîte.`,
};

export default translation;
