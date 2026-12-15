const translation = {
  title: "Connecter plusieurs comptes Microsoft 365 à Claude",
  description: "Utilisez deux comptes professionnels dans Claude. Connectez chaque compte Microsoft 365 et vérifiez les autorisations et la boîte consultée avant de répondre.",
  coverAlt: "Boîtes Microsoft 365 connectées via MCPEmails",
  content: `Vous gérez les ventes et les renouvellements depuis deux comptes différents ? Connectez chaque boîte à MCPEmails avec ses propres identifiants Microsoft. Ajoutez MCPEmails une seule fois à Claude et précisez quelle adresse consulter.

## Vérifiez votre configuration dans Outlook

- **Deux comptes distincts.** Vérifiez que votre [abonnement](/pricing) couvre les deux boîtes et que votre entreprise autorise Claude.
- **Deux alias sur le même compte.** Connectez une seule fois la boîte de réception. Vérifiez le champ À sur un message test. Un transfert peut masquer le destinataire initial.
- **Une boîte partagée accessible depuis votre compte.** Elle peut ne pas avoir ses propres identifiants. Le [connecteur Microsoft 365 de Claude](https://support.claude.com/en/articles/15183774-connect-to-microsoft-365) permet de rechercher des messages avec vos droits Outlook. Consultez votre service informatique avant de la traiter comme un autre compte.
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
