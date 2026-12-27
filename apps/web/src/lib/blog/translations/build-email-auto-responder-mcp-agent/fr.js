const translation = {
  title: 'Créer un répondeur automatique d’e-mails avec MCP',
  description: 'Créez un répondeur automatique d’e-mails avec un agent IA connecté en MCP : lire les non-lus, rédiger et répondre en sécurité avec scopes et garde-fous.',
  coverAlt: 'Créer un répondeur automatique d’e-mails avec un agent connecté en MCP, par MCPEmails',
  content: `Un répondeur automatique d’e-mails bâti sur MCPEmails est une boucle. Votre agent **interroge** (poll) les e-mails non lus selon une planification avec \`email_read\` (action \`list\`), ou se fait réveiller par un webhook de nouveau message sur Pro et Business, lit chaque message avec \`email_read\` (action \`read\`), rédige une réponse et appelle \`email_compose\` (action \`reply\`). Cet article déroule toute la construction : la boucle d’interrogation, les scopes dont vous avez besoin, comment encaisser les limites de débit, et les garde-fous qui empêchent un agent d’inonder vos contacts de réponses hallucinées.

C’est l’extrémité avancée de l’histoire racontée dans [donnez à votre agent IA un accès à l’e-mail](/blog/how-to-give-your-ai-agent-email-access). Si vous voulez simplement du tri et des résumés matinaux sans rien envoyer, lisez d’abord [tri et résumé de boîte de réception par un agent IA](/blog/ai-agent-triage-summarize-inbox) : c’est l’endroit le plus sûr pour commencer. Revenez ici quand vous voudrez vraiment que l’agent appuie sur envoyer.

## Interroger, ou laisser un webhook vous réveiller

La plupart des tutoriels de « répondeur automatique » supposent qu’un événement push se déclenche dès qu’un e-mail arrive. MCP lui-même ne fonctionne pas ainsi : c’est un protocole d’outils requête/réponse, et le serveur répond quand votre agent le sollicite. Le répondeur automatique de base, c’est donc un planificateur plus une interrogation. Vous lancez un tick toutes les N secondes ou minutes, vous demandez les messages non lus, et vous traitez ce qui est nouveau. C’est tout. C’est prévisible, et cela veut dire que *vous* contrôlez la cadence et le rayon d’action.

Si vous voulez du push, les espaces de travail Pro et Business peuvent ajouter un webhook sous **Clés API** dans le tableau de bord. MCPEmails envoie un POST signé à votre URL quand un nouveau message arrive dans une boîte, avec les identifiants des messages, et votre boucle les ouvre avec \`email_read\`. Chaque webhook dispose d’un bouton de test et d’un journal des livraisons. Tout ce qui suit reste valable : le webhook remplace seulement la minuterie, pas la lecture, la rédaction ni les garde-fous.

Choisissez un intervalle d’interrogation qui équilibre votre tolérance à la latence et votre budget de débit. Toutes les 60 secondes convient pour des réponses de type support. Toutes les 5 minutes suffit largement pour la plupart des boîtes et effleure à peine vos limites. N’interrogez pas chaque seconde : vous brûleriez du quota pour rien, et la boîte change rarement aussi vite.

## Ce qu’il vous faut : une clé API avec le scope d’envoi

Un répondeur automatique tourne presque toujours comme un script ou une tâche cron, pas à l’intérieur d’un client de chat. Cela signifie [la voie de la clé API, pas OAuth](/blog/oauth-vs-api-keys-ai-email-access).

Dans le tableau de bord, allez dans **Clés API**, créez une clé, et accordez-lui les scopes dont vous avez réellement besoin :

- \`read:email\` : pour interroger, lister et lire les messages avec \`email_read\`.
- \`send:email\` : pour appeler \`email_compose\` (action \`reply\`).
- \`manage:drafts\` : pour enregistrer les réponses avec \`draft\` tant que vous fonctionnez en mode brouillon.
- \`manage:folders\` : pour marquer un message comme lu une fois traité.

La clé n’est affichée qu’une seule fois. Copiez-la. Elle ressemble à \`mcpe_9f86d081...\` et vous la transmettez à chaque requête :

\`\`\`
Authorization: Bearer mcpe_9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08
\`\`\`

Le point de terminaison MCP est une URL unique :

\`\`\`
https://mcpemails.com/api/mcp
\`\`\`

N’accordez **que** les scopes utilisés par la tâche. Si une future version de votre répondeur doit programmer ou supprimer des e-mails, ajoutez ces capacités à ce moment-là. Une clé qui fuit ne peut faire que ce que ses scopes permettent. (Pour le tableau complet sur la gestion et la rotation des clés, voir [la documentation](/docs).)

## La boucle

Voici la forme d’un répondeur fonctionnel. Je l’ai écrit en pseudo-code sur les outils MCP afin qu’il soit clair quels appels se produisent et dans quel ordre. Le câblage exact du client MCP dépend de votre stack, mais c’est la séquence qui compte.

\`\`\`python
# Tools used: inbox_list, email_read, email_compose

inbox = inbox_list()[0]              # discover, never hardcode the UUID

while True:
    unread = email_read(
        action="list",
        inbox_id=inbox["inbox_id"],
        unread=True,
        limit=20,
    )

    for summary in unread["messages"]:
        if not should_handle(summary):   # allowlist + filters, see below
            continue

        msg = email_read(
            action="read",
            inbox_id=inbox["inbox_id"],
            message_id=summary["message_id"],
        )

        draft = generate_reply(msg)      # your LLM call

        if not passes_guardrails(draft, msg):
            queue_for_human(msg, draft)  # don't send; flag it
            continue

        send_with_backoff(
            inbox_id=inbox["inbox_id"],
            message_id=summary["message_id"],
            body=draft,
        )

    sleep(60)
\`\`\`

Trois choses à remarquer. D’abord, l’agent appelle \`inbox_list\` pour découvrir l’\`inbox_id\` au lieu de coller un UUID dans le code ; c’est le modèle « découverte d’abord », et il garde le script fonctionnel si vous reconnectez une boîte. Ensuite, \`unread: true\` est ce qui fait de ceci un répondeur aux *nouveaux e-mails* plutôt qu’une machine à re-répondre à tout le monde. Enfin, chaque message passe par les garde-fous avant tout envoi.

### Marquer les messages comme traités

Si vous voulez qu’un message cesse d’apparaître comme non lu une fois que vous y avez répondu, appelez \`email_organize\` avec l’action \`flag\` et \`flag_action: "read"\`. Cet appel exige le scope \`manage:folders\`. Soyez délibéré ici : si votre boucle répond mais ne marque jamais le message comme lu, le tick suivant répondra de nouveau. Le marquage « traité » est ce qui rend la boucle idempotente.

## Limites de débit, et pourquoi on ne réessaie jamais aveuglément un envoi

Votre espace de travail a un plafond par minute fixé par son forfait (voir [tarifs](/pricing)), et chaque clé API reçoit des fenêtres par minute, par heure et par jour dimensionnées selon ce forfait : une seule clé peut utiliser tout le plafond, et plusieurs clés le partagent. Une boucle polie d’interrogation et de réponse reste largement en dessous, mais une boucle mal réglée peut le déclencher.

Lorsque vous atteignez une limite de débit, le serveur renvoie une erreur réessayable (code \`-32003\`) portant \`data.retry_after\` en secondes. Respectez-la. Patientez ce temps, puis continuez.

Une limite d’utilisation du forfait est autre chose, et elle n’est pas réessayable. Quand un espace de travail en atteint une, l’appel revient sous forme de résultat d’outil normal avec \`isError: true\` et un bloc \`_meta["com.mcpemails/usage_limit"]\` au lieu d’une erreur JSON-RPC, sans \`retry_after\`. Réessayer ne fait que consommer des cycles jusqu’à \`reset_at\` ou un changement de formule : arrêtez la boucle et remontez l’information.

Voici la règle qui compte le plus : **ne réessayez jamais automatiquement et à l’aveugle un envoi ou une réponse \`email_compose\`.** Si un appel d’envoi expire ou renvoie un résultat ambigu, un réessai naïf peut livrer deux fois la même réponse. Passez une \`idempotency_key\` à chaque envoi : l’appel identique avec la même clé ne s’exécute qu’une fois en 24 heures. Après un résultat incertain, appelez \`email_read\` avec l’action \`send_status\` et cette clé pour voir si la réponse est partie, et ne renvoyez rien tant que vous ne le savez pas. Réessayez les *lectures* librement ; ne réessayez les *envois* que sur une erreur explicitement réessayable, avec la même clé, un backoff et un plafond strict.

\`\`\`python
def send_with_backoff(**kwargs):
    key = "reply-" + kwargs["message_id"]   # same key on every attempt
    delay = 2
    for attempt in range(3):
        try:
            return email_compose(action="reply", idempotency_key=key, **kwargs)
        except RateLimited as e:
            sleep(e.retry_after or delay)
            delay *= 2
        except RetryableError:
            sleep(delay)
            delay *= 2
        # any other error leaves the loop here: do NOT retry a send. log it, move on.
    raise SendFailed(kwargs)
\`\`\`

Remarquez qu’il ne réessaie que sur les erreurs de limite de débit ou explicitement réessayables, qu’il plafonne à trois tentatives, et qu’il ne boucle jamais indéfiniment. Un envoi qui échoue trois fois est le problème d’un humain, pas celui de la boucle.

## Garde-fous : la différence entre un outil et un risque

Un répondeur automatique qui envoie sans supervision n’est qu’à un mauvais prompt d’envoyer à votre PDG une réponse fausse avec aplomb. Construisez les freins avant le moteur.

### Listez en allowlist qui reçoit des réponses automatiques

Ne répondez pas à tout le monde. Commencez par une allowlist étroite : un alias de support, un domaine d’expéditeur précis, des messages correspondant à un motif d’objet. Tout le reste est mis en file pour un humain ou ignoré. Une allowlist est le garde-fou au plus fort effet de levier que vous puissiez ajouter, car il borne l’échec à une population que vous avez choisie.

### Gardez un humain dans la boucle, au moins au début

La version la plus sûre de tout cela n’est pas un répondeur automatique du tout, c’est un *rédacteur* automatique. L’agent lit, rédige et prépare la réponse, mais une personne approuve l’envoi. MCPEmails prend en charge les brouillons, vous pouvez donc faire en sorte que la boucle appelle \`draft\` (action \`create\`) au lieu d’\`email_compose\`, puis envoyer vous-même les bons. Fonctionnez en mode brouillon pendant une semaine. Lisez ce qu’il aurait envoyé. Ensuite seulement, basculez en envoi automatique ceux auxquels vous faites confiance.

La règle d’envoi de la boîte décide si la boucle peut envoyer ou non. Avec **Vérifier avant l’envoi**, chaque envoi fait par une clé API attend sur la page **Approbations** la décision d’une personne connectée, ce qui vous donne l’étape d’approbation sans avoir à l’écrire. Avec **Confirmer dans le chat**, le premier envoi est refusé et demande une confirmation. Les réponses sans surveillance exigent que la boîte soit réglée sur **Envoyer automatiquement**. Pour un brouillon au texte fixe, une automatisation avec l’action **Préparer un brouillon de réponse** fait le travail sans code.

### Stoppez les boucles et les auto-réponses à soi-même

Deux modes d’échec classiques :

- **Le ping-pong d’auto-réponses.** Si vous répondez à un message d’absence automatique et qu’il répond à votre réponse, vous avez construit une boucle infinie avec le bot de quelqu’un d’autre. Filtrez les messages qui semblent automatisés (vérifiez les en-têtes \`Auto-Submitted\`, les expéditeurs \`no-reply\`, ou les objets connus de répondeurs automatiques) et ne répondez jamais à votre propre adresse.
- **Re-répondre au même fil.** Marquez les messages comme lus après traitement, et conservez un petit registre des identifiants de messages auxquels vous avez déjà répondu. L’idempotence n’est pas optionnelle quand un envoi est en jeu.

### Contraignez ce que le modèle peut dire

Donnez au modèle de rédaction des instructions serrées et un plafond de longueur. Pour des réponses de support, un gabarit à emplacements vaut mieux qu’une génération libre. Et exécutez une vérification peu coûteuse avant l’envoi : le brouillon contient-il une promesse de remboursement, un prix, un engagement juridique, ou un lien que vous n’attendiez pas ? Si oui, acheminez-le vers un humain. C’est la vérification \`passes_guardrails\` dans la boucle ci-dessus, et c’est là que vous concentrez l’essentiel de votre effort d’ingénierie.

## Une première version réaliste

Si je devais déployer ceci pour une vraie boîte de réception demain, je commencerais petit et ennuyeux :

1. Une clé API avec \`read:email\`, \`manage:drafts\`, \`manage:folders\` et \`send:email\`, limitée à une seule boîte.
2. Interroger \`email_read(action: "list", unread: true)\` toutes les deux minutes.
3. Mettre exactement un alias de support en allowlist.
4. Mode brouillon uniquement : créer des brouillons, n’envoyer rien automatiquement.
5. Après une semaine de lecture des brouillons, activer l’envoi automatique pour les cas évidents et continuer à rédiger le reste.

C’est un système auquel vous pouvez réellement faire confiance, et il se généralise. La même boucle avec un prompt différent devient un bot de tri, un routeur de leads ou un notificateur. Pour le menu plus large de ce qu’un agent peut faire une fois branché, voir [7 choses qu’un agent IA peut faire avec un accès à la boîte de réception](/blog/7-things-ai-agent-can-do-with-inbox-access). Si vous hésitez encore à confier à un agent un accès d’envoi, [est-il sûr de donner à un agent IA un accès à l’e-mail](/blog/is-it-safe-to-give-ai-agent-email-access) mérite votre temps avant de déployer.

Prêt à le construire ? Créez une clé API à scope restreint et lisez la référence des outils dans [la documentation](/docs), ou [commencez gratuitement](/signup) : Gratuit connecte une boîte, et les forfaits payants en ajoutent (voir les [tarifs](/pricing)) ; ajoutez d’abord les garde-fous avant d’automatiser.`,
};

export default translation;
