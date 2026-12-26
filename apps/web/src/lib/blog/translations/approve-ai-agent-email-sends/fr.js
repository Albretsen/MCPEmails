const translation = {
  title: "Valider les e-mails de l’IA avant leur envoi",
  description: "Exigez une validation avant tout envoi par ChatGPT ou Claude. Testez un refus et vérifiez qui peut relire les messages des boîtes privées ou partagées.",
  coverAlt: "Valider les e-mails de l’IA avant leur envoi",
  content: `Vous pouvez exiger une validation humaine des e-mails que ChatGPT ou Claude tentent d’envoyer via MCPEmails. Réglez la règle d’envoi de la boîte sur **Vérifier avant l’envoi**. Quand l’assistant demande un envoi, le message reste en attente dans **Approbations** jusqu’à ce qu’une personne connectée l’approuve ou le rejette.

## Les trois règles d’envoi

Chaque boîte a une règle d’envoi. Ouvrez **Boîtes**, cliquez sur la boîte et ouvrez l’onglet **Règle d’envoi** dans le panneau latéral. Seuls les propriétaires et les administrateurs de l’espace de travail peuvent la modifier.

- **Vérifier avant l’envoi.** Les envois, réponses, transferts, envois de brouillons et envois programmés faits par un assistant ou une clé API attendent qu’une personne connectée les approuve. Cochez **Afficher la carte de vérification dans le chat** pour recevoir aussi chaque envoi retenu sous forme de carte dans les conversations compatibles.
- **Confirmer dans le chat.** L’assistant vous montre le message et vous demande un oui dans la conversation, puis envoie exactement ce message. C’est une confirmation dans la conversation. Ce n’est pas une approbation par une personne connectée. Elle empêche un assistant bien intentionné d’envoyer trop tôt, rien de plus.
- **Envoyer automatiquement.** Pas de confirmation systématique. Les règles de l’espace de travail et les blocages de sécurité s’appliquent toujours.

Cliquez sur **Enregistrer le réglage de validation** pour enregistrer votre choix.

## Ce que change l’envoi soumis à approbation

Avec **Vérifier avant l’envoi**, une demande d’envoi devient une action proposée au lieu d’un envoi immédiat. MCPEmails stocke la demande chiffrée et l’affiche sur la page **Approbations**. La personne qui vérifie voit le message complet, la signature et chaque fichier joint avec son nom, puis approuve ou rejette la demande. Un assistant ou une clé API ne peut jamais approuver. La carte dans la conversation permet de rejeter une demande ; approuver ouvre mcpemails.com, où vous devez être connecté.

L’e-mail part juste après l’approbation. Un message programmé part à l’heure prévue, ou tout de suite si cette heure est passée. Une demande qui change après que vous l’avez ouverte doit être vérifiée de nouveau.

L’approbation est volontairement un réglage de la boîte, et non une convention de prompt de plus dont l’agent doit se souvenir. Dire à un agent « n’envoie pas encore » est utile, mais cela reste une consigne. Une exigence d’approbation est un contrôle du produit, qui s’applique même quand un workflow s’emballe ou qu’un prompt est imparfait.

## Configurez la validation humaine des e-mails professionnels

1. Ouvrez **Boîtes** dans MCPEmails et cliquez sur une boîte de test sous votre contrôle. Dans l’onglet **Règle d’envoi**, choisissez **Vérifier avant l’envoi** et cliquez sur **Enregistrer le réglage de validation**.
2. Utilisez une connexion d’assistant autorisée à envoyer depuis cette boîte. Demandez à votre assistant de vous écrire avec l’objet « Test de validation ». Enregistrer un brouillon ne déclenche aucune demande.
3. Ouvrez **Approbations** et cliquez sur **Vérifier et approuver** pour vérifier l’expéditeur, les destinataires et le texte. Rejetez l’envoi test, puis vérifiez son statut avant de configurer les autres boîtes.
4. Pour une [boîte partagée](/for/teams), demandez à la personne chargée de la relecture d’ouvrir elle aussi la demande de test. Pour une boîte d’entreprise, cette personne doit être propriétaire ou administrateur de l’espace de travail. Si elle n’a pas accès à cette boîte, elle peut décider, mais ne voit pas le texte du message.

Un [cabinet comptable](/for/accountants) peut faire ce test avant d’envoyer des relances. Vérifiez toujours le destinataire et le numéro de facture dans vos dossiers.

## Où approuver

Chaque voie se termine par la décision d’une personne connectée.

- **La page Approbations** du tableau de bord. Cliquez sur **Vérifier et approuver**, puis sur **Approuver et envoyer**, ou cliquez sur **Refuser**.
- **L’e-mail d’approbation.** Environ une minute après qu’un envoi a été retenu, les personnes qui peuvent en décider reçoivent un e-mail avec des boutons pour approuver ou refuser. Chaque bouton ouvre une page où vous confirmez en étant connecté. Les liens cessent de fonctionner une fois l’envoi décidé ou expiré. Les transferts d’une automatisation arrivent dans un seul e-mail par automatisation, avec un lien vers **Approbations** à la place des boutons.
- **Slack**, pour les boîtes d’entreprise partagées avec tout l’espace de travail. Un propriétaire ou un administrateur ouvre **Approbations**, puis **Réglages**, **Canal Slack** et **Connecter**, et colle une URL de webhook entrant Slack. Le canal reçoit un message par envoi retenu, avec des boutons qui ouvrent MCPEmails. Les envois des boîtes privées et des boîtes partagées avec des personnes choisies ne sont jamais publiés dans Slack.
- **L’application MCPEmails** pour iPhone et Android. Vérifiez, modifiez, approuvez ou rejetez un envoi retenu, un par un ou plusieurs à la fois, avec des notifications push facultatives. L’application est gratuite, et les liens figurent en bas de chaque page de mcpemails.com.

## Qui décide de l’envoi ?

Pour une boîte privée, seul son titulaire voit la demande et décide de l’envoi. Personne d’autre ne voit la demande, pas même le propriétaire de l’espace de travail ni les administrateurs. Pour une boîte d’entreprise, un propriétaire ou un administrateur de l’espace de travail décide. Les membres peuvent consulter la demande, mais ne peuvent pas en décider.

La validation devient aussi plus simple à suivre. Un message se trouve dans l’un de quelques états clairs : en attente, approuvé et en file d’envoi, rejeté, annulé ou expiré. Le but n’est pas de transformer chaque e-mail en réunion de comité. Il s’agit de placer un point de contrôle délibéré devant les envois où le jugement compte.

## Combien de temps un envoi retenu attend

Un envoi retenu attend 1 jour, sauf si vous modifiez ce délai. Un propriétaire ou un administrateur de l’espace de travail peut ouvrir **Approbations**, puis **Réglages**, et régler **Les envois retenus expirent après** sur 1, 3, 7 ou 14 jours. Le nouveau délai s’applique aux envois retenus après le changement. Une fois le délai écoulé, la demande expire et rien n’est envoyé. Demandez à l’assistant de préparer de nouveau l’e-mail si vous le voulez toujours.

## Les envois qui attendent quelle que soit la règle d’envoi

Trois choses peuvent retenir un envoi, même sur une boîte réglée sur **Envoyer automatiquement**.

- **Les transferts d’automatisation.** Un transfert fait par une [automatisation](/blog/automated-email-triage-rules) attend une approbation pendant au moins 7 jours. S’il expire ou échoue, utilisez **Transférer à nouveau** sous **Décidés récemment**. L’exception est une règle sans approbation : un propriétaire ou un administrateur de l’espace de travail clique sur **Ajouter une règle** sur la page **Automatisations** et indique jusqu’à 20 adresses exactes. Un transfert part alors sans approbation quand une règle couvre chaque adresse à laquelle il est destiné. Aucun assistant ni aucune clé API ne peut ajouter de règle. Le courrier qui a échoué au contrôle DKIM ou DMARC, le courrier arrivé avant l’activation de la règle et tout ce qui dépasse la limite quotidienne de la règle attendent toujours. Avec **Expéditeurs vérifiés uniquement** activé, ce qui est le réglage par défaut, le courrier dont l’expéditeur ne peut pas être vérifié attend aussi. Pour une boîte privée, seule une règle créée par son titulaire compte.
- **Les destinataires externes, avec la formule Business.** Sous **Paramètres**, **Espace de travail**, **Avancé**, un propriétaire ou un administrateur peut remplir **Domaines de destinataires autorisés**. Tout e-mail destiné à une adresse hors de ces domaines attend alors une approbation. Pour une boîte d’entreprise, un propriétaire ou un administrateur de l’espace de travail l’approuve ; pour une boîte privée, son titulaire.
- **Les blocages de sécurité.** Quand un même message part vers de nombreux destinataires en une heure, les copies suivantes attendent une approbation. Un message programmé en retard d’un jour ou plus va lui aussi dans **Approbations**.

## Une façon utile de répartir le travail

Le workflow le plus net est simple :

1. Laissez l’agent lire la boîte, y chercher et la résumer.
2. Demandez-lui de préparer une réponse ou une relance quand c’est utile.
3. Ne vérifiez que les messages prêts à quitter l’entreprise.
4. Approuvez ceux qui conviennent. Rejetez ceux qui demandent des changements et demandez une nouvelle version.

Par exemple, un responsable du support peut demander : « Rédige des réponses aux cinq clients qui attendent depuis le plus longtemps, dans notre ton concis habituel. » Dès qu’il demande à l’agent d’envoyer ces réponses depuis une boîte réglée sur **Vérifier avant l’envoi**, les demandes entrent dans la file. Il ouvre **Approbations**, vérifie le petit lot de messages finaux et les libère. Personne n’a à copier du texte d’un outil à l’autre ni à accorder un accès d’envoi sans surveillance.

## Quand l’activer

Choisissez **Vérifier avant l’envoi** pour une boîte dès que l’un de ces cas se présente :

- L’agent écrit à des clients, des prospects, des fournisseurs ou des candidats.
- Plusieurs personnes se partagent la responsabilité de l’adresse.
- La boîte représente une fonction réglementée ou sensible.
- Vous apprenez encore comment un agent se comporte avec vos vrais e-mails.

Pour des rappels personnels à faible risque, vous pouvez juger que **Envoyer automatiquement** convient. MCPEmails vous laisse prendre cette décision boîte par boîte, au lieu d’imposer la même posture de sécurité à tous les comptes.

## Approuver ne veut pas dire moins de capacités

Les meilleurs garde-fous ne rendent pas un agent inutile. Votre agent peut toujours repérer les messages urgents, suivre un [workflow de tri reproductible](/blog/ai-agent-email-workflows-and-prompts), préparer des réponses dans le bon fil et programmer un envoi pour plus tard. L’approbation sépare simplement la préparation de l’engagement.

Cette séparation aide surtout si vous débutez avec l’accès d’une IA à vos e-mails. Commencez par une clé API en lecture seule, puis autorisez les brouillons ou l’envoi avec l’approbation activée. Une fois que vous faites confiance au workflow, gardez l’étape d’approbation pour les boîtes à fort enjeu et choisissez un réglage plus léger ailleurs. Pour le modèle de sécurité dans son ensemble, lisez [Est-il sûr de donner à un agent IA l’accès à ses e-mails ?](/blog/is-it-safe-to-give-ai-agent-email-access). L’article [Claude peut-il envoyer des e-mails ?](/blog/can-claude-read-my-email#can-claude-send-emails) compare la façon dont les connecteurs Gmail et Microsoft 365 de Claude gèrent l’envoi.

## Gardez l’agent concentré, pas surchargé

L’approbation s’inscrit dans la conception d’ensemble de MCPEmails : une surface e-mail compacte avec des actions claires, pas un amas d’outils qui se chevauchent et de rituels de sécurité. L’agent dispose d’un petit jeu de verbes e-mail ; le produit applique la politique d’approbation là où elle compte. Vous obtenez une automatisation plus sûre sans rendre chaque workflow plus pénible.

Prêt à essayer ? Connectez une boîte, réglez sa règle d’envoi sur **Vérifier avant l’envoi**, puis laissez votre agent préparer le prochain lot de réponses à vérifier.`,
};

export default translation;
