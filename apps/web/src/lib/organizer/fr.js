const fr = {
  calendar: {
    title: 'Serveur MCP pour les agendas dans Claude et ChatGPT',
    description: 'Consultez vos disponibilités sur plusieurs agendas dans Claude ou ChatGPT. Préparez une réponse sans révéler le titre de vos rendez-vous.',
    h1: 'Trouvez un créneau avant de répondre',
    intro: 'Un client vous propose de vous voir jeudi. Demandez à votre assistant de consulter les agendas de votre choix et de préparer une réponse avec deux créneaux possibles.',
    prompt: 'Consulte mes agendas Travail et Famille pour jeudi après-midi. Trouve deux créneaux de 30 minutes, heure de Londres, et prépare une réponse à Sam.',
    answer: 'Brouillon enregistré. « Bonjour Sam, je suis disponible jeudi à 14 h ou à 16 h, heure de Londres. Est-ce que l’un de ces créneaux vous convient ? »',
    steps: [
      'Ouvrez Agendas et sélectionnez la connexion de votre assistant. Choisissez un fournisseur disponible dans votre espace de travail et identifiez-vous.',
      'Sélectionnez les agendas à consulter. Pour masquer les titres et les descriptions, partagez uniquement vos disponibilités. Laissez les autres agendas désactivés.',
      'Actualisez les outils de votre assistant. Précisez la durée, la date et le fuseau horaire. Pour enregistrer une réponse, autorisez aussi les brouillons dans la boîte mail concernée.',
    ],
    caveat: 'La consultation des disponibilités ne réserve aucun créneau et n’envoie aucune invitation. Une autre personne peut encore réserver le même créneau.',
    faq: [
      ['Puis-je consulter mes agendas personnel et professionnel ensemble ?', 'Oui. Reliez-les à la même clé et sélectionnez les agendas à consulter. L’assistant pourra chercher des créneaux libres dans les deux.'],
      ['Que voit mon assistant si je partage uniquement mes disponibilités ?', 'Il voit quel agenda il consulte et vos plages occupées. Pour connaître le sujet d’une réunion, il lui faut aussi l’autorisation de lire les événements de cet agenda.'],
      ['La connexion de ma boîte mail donne-t-elle accès à mon agenda ?', 'Non. L’accès aux e-mails permet de lire un horaire proposé dans un message. Autorisez séparément l’accès à l’agenda pour vérifier votre disponibilité.'],
      ["Puis-je modifier des événements dans Google Agenda ?", "Oui, pour les événements sans invités. Autorisez les demandes de modification sur cet agenda, approuvez chaque proposition via son lien et demandez à l’assistant de l’appliquer."],
    ],
  },
  contacts: {
    title: 'Serveur MCP pour les contacts dans Claude et ChatGPT',
    description: 'Retrouvez vos contacts et vos correspondants récents dans le chat. Distinguez les homonymes et préparez un e-mail depuis la bonne boîte.',
    h1: 'Écrivez à un contact pour la première fois',
    intro: 'La semaine dernière, vous avez enregistré l’adresse de Priya sur votre téléphone. Demandez à votre assistant de la retrouver dans votre carnet d’adresses pendant que vous préparez votre présentation.',
    prompt: 'Cherche Priya dans mes contacts. Il me faut l’adresse de l’architecte pour lui présenter un projet.',
    answer: 'J’ai trouvé deux adresses. Laquelle dois-je utiliser, priya@studio.example ou priya@hill.example ?',
    steps: [
      'Ouvrez Contacts et choisissez la connexion utilisée dans le chat. Sélectionnez le fournisseur qui héberge vos contacts, même si vous utilisez un autre service pour vos e-mails.',
      'Connectez le carnet d’adresses en lecture seule. Actualisez les outils de votre assistant et cherchez un contact par nom ou adresse e-mail.',
      'Vérifiez l’adresse avant de demander un brouillon. En cas de doute, choisissez la bonne personne parmi les résultats et précisez la boîte mail à utiliser.',
    ],
    caveat: 'La recherche dans les e-mails retrouve vos correspondants récents. Le carnet d’adresses permet aussi de retrouver une personne à qui vous n’avez jamais écrit. La recherche ne modifie aucune fiche.',
    faq: [
      ['Et si plusieurs personnes portent le même nom ?', 'Demandez à voir les résultats. MCPEmails ne choisit automatiquement une adresse enregistrée que si la recherche est complète et donne une seule correspondance exacte.'],
      ['Pourquoi un contact de mon téléphone est-il introuvable ?', 'Vérifiez le compte associé à la fiche. Votre téléphone peut regrouper plusieurs comptes. Une fiche stockée uniquement sur l’appareil reste inaccessible depuis un carnet en ligne.'],
      ['Puis-je chercher sans autoriser les modifications ?', 'Google Contacts est en lecture seule. Vous pouvez rechercher des noms et adresses enregistrés. Pour modifier un contact, ouvrez Google Contacts.'],
    ],
  },
  labels: ['Agenda', 'Contacts', 'Exemple de conversation', 'Vous', 'Assistant', 'Configuration', 'Choisissez votre fournisseur', 'Questions fréquentes', 'Guide du fournisseur', 'Ouvrir les agendas', 'Ouvrir les contacts', 'Vous choisissez ce que vous partagez et pouvez déconnecter le compte à tout moment.', 'Guides associés'],
  providers: {
    'icloud/calendar': {
      title: 'Connecter Calendrier iCloud à une IA via MCP',
      description: 'Consultez vos disponibilités iCloud dans le chat. Créez un mot de passe pour application Apple et gardez les titres des événements privés.',
      h1: 'Consultez Calendrier iCloud avec votre assistant IA',
      intro: 'Sur l’iPhone, ouvrez Calendrier pour vérifier quels agendas figurent sous iCloud. Si votre espace propose Apple iCloud, vous pouvez partager uniquement les plages occupées de votre calendrier familial.',
      prompt: 'Vérifie mon calendrier Famille. Ai-je 45 minutes pour un appel demain entre 15 h et 17 h, heure de Londres ?',
      answer: 'Oui, votre calendrier Famille est occupé jusqu’à 15 h 30. Vous êtes libre de 15 h 30 à 16 h 15, heure de Londres.',
      steps: [
        'Sur account.apple.com, ouvrez Connexion et sécurité et créez un mot de passe pour application dédié à MCPEmails.',
        'Dans Agendas, sélectionnez votre clé MCP puis Apple iCloud. Saisissez l’adresse de votre compte Apple et le mot de passe pour application.',
        'Pour Famille, partagez uniquement vos disponibilités. Enregistrez les autorisations et actualisez les outils de votre assistant.',
      ],
      caveat: 'L’accès aux disponibilités révèle le compte et le nom du calendrier. Choisissez un nom neutre si ce dernier contient des informations sensibles.',
      faq: [
        ['Où est mon calendrier professionnel ?', 'Vérifiez sous quel compte il apparaît dans Calendrier. S’il dépend d’Outlook, connectez aussi ce compte avec la même clé.'],
        ['Pourquoi la connexion échoue-t-elle après une réinitialisation ?', 'Apple révoque les mots de passe pour application lorsque vous changez ou réinitialisez le mot de passe principal. Créez-en un nouveau et reconnectez-vous.'],
      ],
    },
    'icloud/contacts': {
      title: 'Rechercher des contacts iCloud par IA via CardDAV',
      description: 'Retrouvez les adresses e-mail de vos contacts iCloud dans le chat. Connectez le service CardDAV d’Apple et vérifiez où sont stockées vos fiches.',
      h1: 'Retrouvez une adresse dans Contacts iCloud',
      intro: 'L’iPhone regroupe les fiches de plusieurs comptes. Dans Contacts, ouvrez Listes puis Tous iCloud. L’option Apple iCloud des carnets d’adresses recherche les fiches hébergées par Apple.',
      prompt: 'Cherche Riley dans mon carnet iCloud et montre-moi tous les résultats avant que je choisisse le destinataire.',
      answer: 'J’ai trouvé Riley Hart (riley@example.org) et Riley Shah (shah@example.org). À qui souhaitez-vous écrire ?',
      steps: [
        'Si CardDAV est disponible, ouvrez Carnets d’adresses, choisissez votre clé MCP et donnez un nom unique à la connexion.',
        'Créez un mot de passe pour application sur account.apple.com. Apple exige l’identification à deux facteurs.',
        'Choisissez CardDAV puis Apple iCloud. Saisissez l’adresse de votre compte Apple et le mot de passe pour application. Connectez-vous et actualisez les outils.',
      ],
      caveat: 'CardDAV interroge tous les carnets accessibles au compte connecté. La liste affichée sur l’iPhone ne limite pas la recherche.',
      faq: [
        ['Dois-je indiquer le serveur iCloud ?', 'L’option Apple iCloud lance la détection depuis contacts.icloud.com. Choisissez cette option et saisissez vos identifiants dans le tableau de bord.'],
        ['Pourquoi une fiche manque-t-elle ?', 'Vérifiez qu’elle contient une adresse e-mail et figure dans iCloud. Une fiche stockée uniquement sur le téléphone reste inaccessible.'],
      ],
    },
    'outlook/calendar': {
      title: 'Connecter le calendrier Outlook à une IA via MCP',
      description: 'Consultez votre calendrier Outlook dans le chat via Microsoft Graph. Choisissez les calendriers et les détails accessibles avec votre clé MCP.',
      h1: 'Consultez votre calendrier Outlook dans le chat',
      intro: 'Si votre espace propose Microsoft Outlook, connectez le compte Microsoft associé au calendrier. MCPEmails utilise Microsoft Graph pour consulter les événements. Partagez les détails pour préparer une réunion ou uniquement vos disponibilités.',
      prompt: 'Liste mes réunions Outlook de jeudi avant midi, heure de New York. Signale les chevauchements.',
      answer: 'La revue de conception dure de 9 h à 10 h et la planification de 9 h 45 à 10 h 30. Elles se chevauchent de 15 minutes.',
      steps: [
        'Ouvrez Agendas, choisissez la clé MCP de votre assistant puis Microsoft Outlook.',
        'Sélectionnez la lecture seule, connectez-vous au compte Microsoft souhaité et vérifiez les autorisations demandées.',
        'Autorisez la lecture des événements du calendrier choisi. Enregistrez et actualisez les outils de votre assistant.',
      ],
      caveat: 'Après la connexion à Microsoft, chaque calendrier reste privé jusqu’à ce que vous en autorisiez l’accès.',
      faq: [
        ['Pourquoi l’assistant voit-il un conflit sans le nom des réunions ?', 'Les disponibilités montrent les plages occupées. Autorisez la lecture des événements du calendrier pour identifier les réunions.'],
        ['Ma boîte Outlook donne-t-elle accès au calendrier ?', 'L’accès au calendrier est distinct. Autorisez Microsoft Graph dans Agendas même si vous consultez déjà vos e-mails Outlook dans le chat.'],
      ],
    },
    'outlook/contacts': {
      title: 'Rechercher des contacts Outlook par IA via MCP',
      description: 'Recherchez vos contacts Outlook dans le chat. Incluez les sous-dossiers et vérifiez les autorisations requises pour consulter l’annuaire Microsoft.',
      h1: 'Recherchez vos contacts dans les dossiers Outlook',
      intro: 'Vos fournisseurs sont dans un dossier à part ? La recherche par défaut peut les manquer. Si Microsoft Outlook est disponible dans Carnets d’adresses, incluez les sous-dossiers et choisissez séparément si vous souhaitez interroger l’annuaire.',
      prompt: 'Cherche Marin dans mes contacts Outlook et les sous-dossiers connectés. Montre-moi les adresses.',
      answer: 'J’ai trouvé Marin Cole (cole@example.org) et Marin Bell (bell@example.org).',
      steps: [
        'Dans Carnets d’adresses, choisissez votre clé MCP et Microsoft Outlook. Donnez un nom unique à la connexion.',
        'Activez les sous-dossiers si vous y rangez des contacts. Pour un carnet personnel, laissez les options d’annuaire désactivées.',
        'Connectez-vous à Microsoft, vérifiez les autorisations et actualisez les outils. Testez avec un contact d’un sous-dossier.',
      ],
      caveat: 'La recherche dans les dossiers a des limites. Si vous avez beaucoup de sous-dossiers, vérifiez dans Outlook avant de recréer une fiche introuvable.',
      faq: [
        ['Comment trouver un collègue absent de mes contacts ?', 'Avec un compte professionnel ou scolaire, activez la recherche dans l’annuaire si vous y êtes autorisé. Microsoft reçoit votre requête.'],
        ['Qui autorise l’accès aux contacts de l’organisation ?', 'Un administrateur du locataire Microsoft doit donner son accord. Cet accès est distinct de la recherche dans les profils et dossiers personnels.'],
      ],
    },
    caldav: {
      title: 'Connecter un serveur CalDAV à une IA via MCP',
      description: 'Consultez vos disponibilités dans le chat avec CalDAV. Vérifiez l’adresse HTTPS de votre serveur et sélectionnez les agendas accessibles.',
      h1: 'Connectez votre propre serveur CalDAV',
      intro: 'CalDAV permet de découvrir les agendas hébergés sur un serveur. Si votre espace propose Autre serveur CalDAV, utilisez l’adresse de découverte de votre fournisseur même s’il ne figure pas dans la liste.',
      prompt: 'Trouve deux heures libres vendredi entre 9 h et 16 h, heure de Berlin, dans mon agenda Studio.',
      answer: 'Studio est libre vendredi de 11 h à 13 h, heure de Berlin.',
      steps: [
        'Demandez au fournisseur son adresse CalDAV publique en HTTPS et un mot de passe d’application. Vérifiez le nom d’hôte avant de saisir vos identifiants.',
        'Dans Agendas, choisissez votre clé puis Autre serveur CalDAV. Entrez l’URL, votre identifiant et le mot de passe d’application. Si votre identifiant est un nom court, ajoutez l’adresse e-mail associée à l’agenda.',
        'Connectez-vous et partagez les disponibilités d’un agenda. Enregistrez, actualisez les outils et vérifiez une journée dont vous connaissez les rendez-vous.',
      ],
      caveat: 'Le serveur doit être accessible publiquement en HTTPS sur le port standard. La détection échoue si le serveur exige un VPN ou une connexion au réseau local.',
      faq: [
        ['Que se passe-t-il si j’indique seulement https:// suivi du nom d’hôte ?', 'MCPEmails essaie /.well-known/caldav. Si votre fournisseur indique un autre chemin de découverte, saisissez son URL HTTPS complète.'],
        ['Puis-je utiliser un lien d’abonnement ICS ?', 'Un flux ICS fournit des événements. La configuration nécessite une adresse CalDAV permettant de découvrir les agendas du compte.'],
      ],
    },
    carddav: {
      title: 'Connecter un carnet CardDAV à une IA via MCP',
      description: 'Retrouvez des adresses e-mail sur votre serveur CardDAV depuis le chat. Vérifiez l’URL de découverte et testez une fiche connue.',
      h1: 'Consultez votre carnet d’adresses CardDAV',
      intro: 'CardDAV permet à votre assistant de chercher des adresses e-mail sur le serveur de votre fournisseur. Si votre espace propose CardDAV, choisissez un fournisseur ou saisissez votre URL de découverte.',
      prompt: 'Cherche lee@example.org uniquement dans la connexion CardDAV Club. Quel nom figure sur la fiche ?',
      answer: 'Le carnet Club associe lee@example.org à Sam Lee.',
      steps: [
        'Dans Carnets d’adresses, sélectionnez votre clé MCP, saisissez un nom unique et choisissez CardDAV.',
        'Pour un serveur personnalisé, choisissez Autre serveur CardDAV. Entrez l’URL HTTPS publique vérifiée, votre identifiant et un mot de passe d’application dédié.',
        'Connectez-vous, actualisez les outils et recherchez une adresse complète. Comparez le résultat avec la fiche du serveur.',
      ],
      caveat: 'La connexion vérifie que le serveur peut lister les carnets. Pour trouver des fiches, il doit aussi prendre en charge les requêtes de recherche.',
      faq: [
        ['Quelle URL de découverte utiliser ?', 'Avec https://dav.example.org, le chemin par défaut est /.well-known/carddav. Si votre administrateur indique un autre chemin, saisissez l’URL complète.'],
        ['Puis-je partager un seul carnet ?', 'La recherche couvre tous les carnets accessibles au compte. Pour la limiter, utilisez un compte qui ne voit que le carnet souhaité.'],
      ],
    },
    'yahoo/contacts': {
      title: 'Rechercher des contacts Yahoo par IA via CardDAV',
      description: 'Connectez vos contacts Yahoo avec un mot de passe d’application. Vérifiez la compatibilité CardDAV ou utilisez un fichier vCard en lecture seule.',
      h1: 'Retrouvez vos contacts Yahoo dans le chat',
      intro: 'MCPEmails utilise CardDAV pour Yahoo. Si cette option est disponible, vérifiez que Yahoo autorise les mots de passe d’application et CardDAV sur votre compte. L’accès à Yahoo Mail ne garantit ni l’un ni l’autre.',
      prompt: 'Cherche Kim dans mon carnet Yahoo. Affiche les noms et les adresses sans créer de brouillon.',
      answer: 'J’ai trouvé Kim Rey (kim@example.org) et Pat Kim (pat@example.org).',
      steps: [
        'Dans les paramètres de sécurité de votre compte Yahoo, créez un mot de passe dédié à cette application tierce.',
        'Dans Carnets d’adresses, choisissez une clé MCP et un nom unique. Sélectionnez CardDAV puis Yahoo. Saisissez votre adresse Yahoo complète et le mot de passe d’application.',
        'Connectez-vous, actualisez les outils et testez une adresse visible dans vos contacts Yahoo.',
      ],
      caveat: 'Si Yahoo bloque CardDAV et que votre espace autorise les imports, importez un fichier vCard compatible en lecture seule. Convertissez les fichiers CSV au préalable.',
      faq: [
        ['Pourquoi puis-je lire mes e-mails Yahoo sans voir mes contacts ?', 'Les connexions sont distinctes. Vérifiez que votre carnet Yahoo est associé à la clé de votre assistant.'],
        ['Les modifications dans Yahoo sont-elles reprises après import ?', 'L’import conserve les noms et adresses du fichier. Pour intégrer les changements, remplacez cette copie par un nouvel import.'],
      ],
    },
    "google/calendar": {
      "title": "Connecter Google Agenda à Claude et ChatGPT via MCP",
      "description": "Trouvez un créneau dans Google Agenda. Vérifiez chaque modification d’événement sans invités avant que votre assistant ne l’applique.",
      "h1": "Organisez votre journée avec Google Agenda",
      "intro": "Trouvez une demi-heure libre pour travailler au calme. Partagez uniquement vos disponibilités ou autorisez les propositions de modification pour les événements sans invités.",
      "prompt": "Trouve 30 minutes libres demain entre 13 h et 16 h, heure de Paris, dans mon agenda Google principal.",
      "answer": "Le premier créneau disponible va de 13 h 30 à 14 h, heure de Paris.",
      "steps": [
        "Dans Agendas, choisissez Google Agenda et une clé MCP ou Toutes mes clés. Par défaut, une nouvelle connexion permet de voir les détails et de demander des modifications. Vous pouvez choisir la lecture seule.",
        "Décidez si vous souhaitez partager votre agenda principal avant de vous connecter à Google. Les autres restent privés au départ. Réglez l’accès par agenda et actualisez les outils de votre assistant.",
        "Demandez une modification. Ouvrez le lien, vérifiez l’agenda, le fuseau horaire et les détails, puis approuvez une fois. Revenez dans la conversation et demandez à l’assistant d’appliquer le changement dans les 10 minutes suivant la proposition."
      ],
      "caveat": "L’approbation seule ne modifie rien. Vous pouvez créer, modifier, déplacer ou annuler des événements sans invités. L’envoi d’invitations et les réponses sont indisponibles.",
      "faq": [
        [
          "Gmail est-il aussi connecté ?",
          "Non. Google accorde l’accès aux événements au niveau du compte. Chaque clé MCP dispose uniquement des droits que vous lui accordez pour chaque agenda."
        ],
        [
          "Pourquoi mon assistant peut-il seulement lire les événements ?",
          "Les connexions existantes conservent leurs droits. Activez les modifications avec validation dans les paramètres du compte, autorisez l’accès chez Google si nécessaire et permettez les demandes de modification pour cet agenda sur votre clé."
        ]
      ]
    },
    "google/contacts": {
      "title": "Rechercher dans Google Contacts avec Claude et ChatGPT",
      "description": "Retrouvez les noms et adresses enregistrés dans Google Contacts. Connectez votre carnet en lecture seule indépendamment de Gmail.",
      "h1": "Retrouvez la bonne adresse dans Google Contacts",
      "intro": "Recherchez une personne enregistrée sur votre téléphone même si vous ne lui avez jamais écrit. L’assistant accède aux noms et adresses e-mail en lecture seule.",
      "prompt": "Cherche Alex dans Google Contacts. Montre-moi les résultats et laisse-moi choisir l’adresse.",
      "answer": "J’ai trouvé Alex Day (day@example.org) et Alex Park (park@example.org). Quelle adresse utiliser ?",
      "steps": [
        "Ouvrez Contacts, puis Carnets d’adresses. Ajoutez un carnet et choisissez Google Contacts.",
        "Choisissez une clé MCP ou Toutes mes clés. Le nom du compte est facultatif. Sélectionnez Connecter et ouvrez le compte Google qui contient vos contacts.",
        "Actualisez les outils de votre assistant. Demandez-lui de rechercher un nom ou une adresse e-mail dans vos contacts Google enregistrés et d’afficher les résultats."
      ],
      "caveat": "L’assistant ne peut ni ajouter, ni modifier, ni supprimer de contacts Google. Gmail et Google Agenda se connectent séparément.",
      "faq": [
        [
          "Pourquoi une adresse connue est-elle introuvable ?",
          "La recherche porte uniquement sur les contacts enregistrés. Elle exclut les autres contacts et l’annuaire Google Workspace. Enregistrez d’abord la personne dans Google Contacts."
        ],
        [
          "Les nouvelles clés héritent-elles de l’accès ?",
          "Non. Toutes mes clés couvre les clés personnelles éligibles actuelles. Partagez le carnet séparément avec les clés créées par la suite."
        ]
      ]
    },
    'fastmail/calendar': {
      title: 'Connecter un agenda Fastmail à une IA via CalDAV',
      description: 'Cherchez un créneau commun à vos agendas Fastmail depuis le chat. Créez un mot de passe d’application et réglez les accès par agenda.',
      h1: 'Comparez vos disponibilités sur plusieurs agendas Fastmail',
      intro: 'Si votre espace propose Fastmail, choisissez cette option pour vous connecter via CalDAV. Vous pouvez définir des autorisations différentes pour vos agendas professionnel et personnel et chercher un créneau commun.',
      prompt: 'Consulte mes agendas Fastmail Travail et Maison. Puis-je prendre un appel lundi de 14 h à 15 h, heure de Sydney ?',
      answer: 'Travail est libre, mais Maison est occupé jusqu’à 14 h 15. Les deux sont libres de 14 h 15 à 15 h.',
      steps: [
        'Créez un mot de passe d’application Fastmail avec accès aux agendas. Donnez-lui un nom reconnaissable.',
        'Dans Agendas, choisissez votre clé MCP puis Fastmail. Saisissez votre identifiant Fastmail complet et le nouveau mot de passe d’application.',
        'Partagez les disponibilités des deux agendas et enregistrez. Actualisez les outils avant de vérifier les conflits.',
      ],
      caveat: 'Fastmail Basic exclut CalDAV et les mots de passe d’application. Vérifiez votre abonnement si vous ne pouvez pas en créer.',
      faq: [
        ['Un mot de passe réservé aux e-mails suffit-il ?', 'La détection nécessite l’accès aux agendas. Créez un mot de passe d’application Fastmail avec cette autorisation.'],
        ['Pourquoi un événement de Maison a-t-il été ignoré ?', 'Vérifiez que Maison et Travail partagent au moins leurs disponibilités avec la même clé. Citez les deux agendas dans votre demande.'],
      ],
    },
    'fastmail/contacts': {
      title: 'Rechercher des contacts Fastmail par IA via CardDAV',
      description: 'Consultez vos contacts Fastmail depuis le chat. Créez un mot de passe d’application et nommez la connexion pour cibler le bon compte.',
      h1: 'Retrouvez une adresse dans vos contacts Fastmail',
      intro: 'Une personne peut avoir des adresses différentes selon le carnet. Si CardDAV est disponible, nommez votre connexion Fastmail pour indiquer à votre assistant où chercher.',
      prompt: 'Cherche Robin uniquement dans mon compte Fastmail nommé Freelance. Quelle adresse y figure ?',
      answer: 'Dans Freelance, l’adresse de Robin May est robin@example.org.',
      steps: [
        'Créez un mot de passe d’application Fastmail avec accès aux contacts. Saisissez-le uniquement dans le tableau de bord, jamais dans le chat.',
        'Ouvrez Carnets d’adresses, choisissez votre clé et donnez un nom unique à la connexion. Sélectionnez CardDAV puis Fastmail.',
        'Entrez votre identifiant Fastmail complet et le mot de passe d’application. Connectez-vous, actualisez les outils et cherchez un contact en précisant le nom de la connexion.',
      ],
      caveat: 'Fastmail Basic exclut CardDAV. Si votre abonnement le permet mais que la connexion échoue, vérifiez que le mot de passe d’application autorise l’accès aux contacts.',
      faq: [
        ['Quelle adresse Fastmail saisir ?', 'Utilisez votre identifiant de connexion complet avec son domaine. Un alias peut recevoir du courrier sans permettre la connexion.'],
        ['Le nom sélectionne-t-il un seul carnet Fastmail ?', 'Il désigne la connexion au compte. La recherche peut couvrir tous les carnets accessibles à ce compte.'],
      ],
    },
    'nextcloud/calendar': {
      title: 'Connecter un agenda Nextcloud à une IA via CalDAV',
      description: 'Consultez votre agenda Nextcloud dans le chat. Indiquez l’URL publique de votre installation et créez un mot de passe dédié.',
      h1: 'Consultez vos disponibilités Nextcloud dans le chat',
      intro: 'Si votre espace propose Nextcloud, MCPEmails peut construire le chemin CalDAV à partir de l’URL de votre installation. Incluez le sous-répertoire, par exemple /cloud, le cas échéant.',
      prompt: 'Trouve une heure libre dans mon agenda Nextcloud Atelier mardi entre 8 h et midi, heure d’Oslo.',
      answer: 'Atelier est libre mardi de 10 h à 11 h, heure d’Oslo.',
      steps: [
        'Dans les paramètres de sécurité Nextcloud, créez un mot de passe dédié à cet appareil. Copiez-le pendant qu’il est visible.',
        'Dans Agendas, choisissez votre clé puis Nextcloud. Saisissez l’URL de l’installation, votre identifiant et le mot de passe dédié. Si votre identifiant est un nom court, ajoutez l’e-mail associé à l’agenda.',
        'Connectez-vous, partagez les disponibilités d’Atelier et enregistrez. Actualisez les outils de votre assistant.',
      ],
      caveat: 'Une adresse privée échouera même si elle fonctionne dans votre navigateur. MCPEmails nécessite une URL HTTPS publique avec un certificat de confiance.',
      faq: [
        ['Quelle URL saisir pour une installation en sous-répertoire ?', 'Pour https://cloud.example.org/cloud/, MCPEmails utilise /cloud/remote.php/dav/. Omettez le chemin de l’application Agenda affiché dans le navigateur.'],
        ['Dois-je désactiver l’authentification à deux facteurs ?', 'Gardez-la activée. Nextcloud accepte les mots de passe dédiés aux appareils avec l’authentification à deux facteurs.'],
      ],
    },
    'nextcloud/contacts': {
      title: 'Rechercher des contacts Nextcloud par IA via CardDAV',
      description: 'Recherchez des adresses dans vos carnets Nextcloud personnels ou partagés. Vérifiez les droits du compte et configurez CardDAV.',
      h1: 'Consultez vos carnets d’adresses Nextcloud',
      intro: 'Nextcloud peut regrouper des carnets personnels et partagés. Si CardDAV est disponible, vérifiez les carnets visibles avant de connecter le compte. Pour isoler un annuaire d’équipe, utilisez un compte dédié.',
      prompt: 'Cherche Kai dans les contacts Nextcloud de mon équipe. Affiche les noms et les adresses.',
      answer: 'J’ai trouvé Kai Lin (lin@example.org) et Kai Fox (fox@example.org).',
      steps: [
        'Dans Nextcloud, vérifiez les carnets concernés et créez un mot de passe pour appareil dans Sécurité.',
        'Dans Carnets d’adresses, choisissez votre clé MCP, saisissez un nom unique et sélectionnez CardDAV puis Nextcloud.',
        'Saisissez l’URL HTTPS publique de l’installation, votre identifiant Nextcloud et le mot de passe dédié. Connectez-vous, actualisez les outils et testez une fiche connue.',
      ],
      caveat: 'MCPEmails ajoute remote.php/dav/ à l’URL de l’installation. Le lien vers l’interface web de Contacts utilise un autre chemin.',
      faq: [
        ['Pourquoi un carnet partagé est-il introuvable ?', 'Connectez-vous à Nextcloud avec le même identifiant. Vérifiez le partage et le champ e-mail de la fiche. La recherche se limite aux carnets accessibles à cet utilisateur.'],
        ['Comment révoquer cette connexion séparément ?', 'Utilisez un mot de passe dédié. Révoquez-le dans les paramètres de sécurité Nextcloud et déconnectez le compte correspondant dans MCPEmails.'],
      ],
    },
  },
};

export default fr;
