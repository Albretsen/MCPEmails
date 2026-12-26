const translation = {
  title: "Connecter plusieurs comptes Microsoft 365 à Claude",
  description: "Utilisez deux comptes professionnels dans Claude. Connectez chaque compte Microsoft 365 et vérifiez les autorisations et la boîte consultée avant de répondre.",
  coverAlt: "Boîtes Microsoft 365 connectées via MCPEmails",
  content: `Vous gérez les ventes et les renouvellements depuis deux comptes différents ? Connectez chaque boîte à MCPEmails avec ses propres identifiants Microsoft. Ajoutez MCPEmails une seule fois à Claude et précisez quelle adresse consulter.

## Vérifiez votre configuration dans Outlook

Ouvrez Outlook et regardez comment vous passez d’une adresse à l’autre. La distinction compte avant de choisir une formule.

- **Deux comptes distincts.** Suivez les étapes ci-dessous. Vérifiez que votre [abonnement MCPEmails](/pricing) couvre les deux boîtes et que votre entreprise autorise l’accès via Claude.
- **Deux alias sur le même compte.** Connectez une seule fois la boîte de réception. Demandez à Claude d’examiner le champ À sur un message test. Si une règle de transfert réécrit cet en-tête, un filtre sur l’adresse d’origine peut manquer des messages.
- **Une boîte partagée accessible depuis votre compte.** Une boîte déléguée n’a pas ses propres identifiants. Dans **Connecter la boîte**, sélectionnez Outlook, cochez **Boîte partagée ou déléguée**, saisissez son adresse et connectez-vous avec votre propre compte professionnel. La lecture demande Full Access sur cette boîte, et l’envoi demande Send As ou Send on Behalf. Si votre service informatique a déjà approuvé MCPEmails, il approuve une fois de plus pour les boîtes partagées.
- **Des clients différents.** Prévoyez [un espace par client](/blog/ai-email-for-agencies-and-client-work) et une conversation par mission.

## Connectez les deux comptes professionnels

1. Dans MCPEmails, ouvrez la liste des boîtes, ajoutez une boîte et choisissez Outlook pour [Microsoft 365](/connect/office365).
2. Connectez-vous à Microsoft avec le premier compte et vérifiez son adresse dans le tableau de bord.
3. Lancez une nouvelle connexion et choisissez le second compte chez Microsoft. Vérifiez que les deux adresses sont distinctes.
4. Si Microsoft 365 exige l’approbation de l’administrateur, transmettez [ces instructions](/docs/microsoft-365-admin-consent) à votre administrateur informatique. Chaque organisation donne son propre accord. Reprenez ensuite la connexion.
5. Suivez le [guide de Claude](/docs/claude). Vérifiez l’espace de travail et limitez les droits à la lecture pour le test. Si votre organisation gère les connecteurs, consultez la personne responsable de Claude.

## Testez chaque adresse

Depuis Outlook, envoyez-vous deux messages. Utilisez « Vente 421 » pour ventes@example.com et « Renouvellement 872 » pour renouvellements@example.com. Remplacez les exemples par vos adresses.

> Affiche les adresses disponibles dans MCPEmails. Cherche « Vente 421 » uniquement dans ventes@example.com. Indique la boîte, l’objet et la date. Ne modifie rien.

Recommencez avec la seconde adresse et le second objet. Si une adresse manque, vérifiez l’espace et les droits. Si le message est introuvable, vérifiez les dossiers et les règles Outlook.

## Faites le point chaque matin

> Consulte séparément ventes@example.com et renouvellements@example.com depuis lundi. Liste les demandes à traiter cette semaine. Indique la boîte, l’expéditeur, l’objet et la phrase précisant l’échéance. Signale les dates ambiguës. Ne modifie rien.

Demandez une proposition de réponse dans la conversation. Vérifiez le fil et l’adresse d’expédition dans Outlook avant de l’utiliser. Si vous autorisez l’envoi, configurez la [validation humaine](/blog/approve-ai-agent-email-sends) pour chaque boîte.

Consultez aussi les guides sur les [comptes de différents fournisseurs dans Claude et ChatGPT](/blog/multiple-email-accounts-in-claude-and-chatgpt) et les [boîtes partagées en équipe](/for/teams).`,
};

export default translation;
