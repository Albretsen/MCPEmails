/**
 * Copy for the four short transactional emails, in every email language
 * (src/lib/email/email-locale.ts):
 *
 *   referral   the three referral reward emails      (referral-emails.ts)
 *   invite     the workspace invite                  (send-invite.ts)
 *   webhook    "we turned off your webhook"          (webhook-disabled.ts)
 *   sendAs     the Send As verification code         (send-as-code.ts)
 *
 * The invite wording follows messages/<locale>/auth.json (`invite`), the page
 * the link in that email opens, so the email and the page say the same thing.
 *
 * RULES. Plain and short. German Sie, French vous, Spanish and Italian tu, Korean
 * polite 합니다/하세요, Chinese 你. No em dashes,
 * no angle brackets: where a composer sets a name in bold it wraps the value
 * itself, the sentence here is plain text. Plan names arrive already resolved
 * (never a slug); no amounts, no durations other than the ones the English
 * already states.
 */

import type { EmailLocale } from '@/lib/email/email-locale';
import { al } from '@/lib/email/italian-dates';

export interface TransactionalCopy {
  lang: string;
  /** Between a label and its value or link, with its spacing. */
  colon: string;
  stop: string;
  referral: {
    subjectEarned: string;
    subjectFriend: string;
    friendIsCustomer: string;
    creditAdded: (plan: string) => string;
    thanksForJoining: string;
    friendCredit: (plan: string) => string;
    personalOn: (until: string) => string;
    cta: string;
    footer: (address: string) => string;
  };
  invite: {
    subject: (workspace: string) => string;
    titleTag: (workspace: string) => string;
    heading: string;
    body: (inviter: string, workspace: string, role: string) => string;
    textBody: (inviter: string, role: string) => string;
    acceptHere: string;
    cta: string;
    copyLink: string;
    expires: string;
    ignore: string;
    roles: { admin: string; member: string; viewer: string };
  };
  webhook: {
    subject: string;
    failed: (host: string, workspace: string) => string;
    /** No closing punctuation: the composer ends it with a colon (text) or a full stop (HTML). */
    check: string;
    link: string;
    /** Stands in for the host when the stored URL cannot be parsed. */
    yourEndpoint: string;
  };
  sendAs: {
    subject: (code: string) => string;
    asked: (alias: string, mailbox: string) => string;
    yourCode: string;
    enter: string;
    notYou: string;
  };
}

const en: TransactionalCopy = {
  lang: 'en',
  colon: ': ',
  stop: '.',
  referral: {
    subjectEarned: 'You earned a free month of MCPEmails',
    subjectFriend: 'Your second month of MCPEmails is on us',
    friendIsCustomer: 'A friend you invited is now an MCPEmails customer.',
    creditAdded: (plan) => `We added one month of ${plan} as credit to your account. It applies to your next invoice.`,
    thanksForJoining: "Thanks for joining through a friend's invite.",
    friendCredit: (plan) => `We added one month of ${plan} as credit; your next invoice uses it.`,
    personalOn: (until) => `We turned on a month of Personal for you, until ${until}.`,
    cta: 'Open your dashboard',
    footer: (address) => `Questions? Reply to this email or write to ${address}.`,
  },
  invite: {
    subject: (workspace) => `You've been invited to join ${workspace} on MCPEmails`,
    titleTag: (workspace) => `You've been invited to ${workspace}`,
    heading: "You've been invited",
    body: (inviter, workspace, role) => `${inviter} has invited you to join ${workspace} on MCPEmails as a ${role}.`,
    textBody: (inviter, role) => `${inviter} has invited you as a ${role}.`,
    acceptHere: 'Accept the invitation here:',
    cta: 'Accept invitation →',
    copyLink: 'Or copy this link into your browser:',
    expires: 'This invite expires in 7 days.',
    ignore: "If you weren't expecting this email, you can safely ignore it.",
    roles: { admin: 'Admin', member: 'Member', viewer: 'Viewer' },
  },
  webhook: {
    subject: 'A webhook in MCPEmails was turned off',
    failed: (host, workspace) =>
      `Deliveries to your webhook at ${host} in the workspace ${workspace} kept failing, so MCPEmails turned the webhook off.`,
    check:
      'New mail is not sent to it while it is off. Check that the endpoint answers with a 2xx status, send a test event from the dashboard, then turn the webhook back on',
    link: 'Open API keys and webhooks',
    yourEndpoint: 'your endpoint',
  },
  sendAs: {
    subject: (code) => `${code} is your MCPEmails verification code`,
    asked: (alias, mailbox) => `Someone asked to send email as ${alias} from the mailbox ${mailbox} on MCPEmails.`,
    yourCode: 'Your code',
    enter: 'Enter it in the dashboard to finish. It expires in 15 minutes.',
    notYou: "If this wasn't you, ignore this email. Nothing changes until the code is entered.",
  },
};

const de: TransactionalCopy = {
  lang: 'de',
  colon: ': ',
  stop: '.',
  referral: {
    subjectEarned: 'Sie haben einen Gratismonat MCPEmails verdient',
    subjectFriend: 'Ihr zweiter Monat MCPEmails geht auf uns',
    friendIsCustomer: 'Jemand, den Sie eingeladen haben, ist jetzt Kunde bei MCPEmails.',
    creditAdded: (plan) =>
      `Wir haben Ihrem Konto einen Monat ${plan} gutgeschrieben. Das Guthaben wird mit Ihrer nächsten Rechnung verrechnet.`,
    thanksForJoining: 'Danke, dass Sie über eine persönliche Einladung zu uns gekommen sind.',
    friendCredit: (plan) =>
      `Wir haben Ihnen einen Monat ${plan} gutgeschrieben. Das Guthaben wird mit Ihrer nächsten Rechnung verrechnet.`,
    personalOn: (until) => `Wir haben für Sie einen Monat Personal freigeschaltet, bis zum ${until}.`,
    cta: 'Dashboard öffnen',
    footer: (address) => `Fragen? Antworten Sie auf diese E-Mail oder schreiben Sie an ${address}.`,
  },
  invite: {
    subject: (workspace) => `Sie wurden eingeladen, ${workspace} auf MCPEmails beizutreten`,
    titleTag: (workspace) => `Sie wurden zu ${workspace} eingeladen`,
    heading: 'Sie wurden eingeladen',
    body: (inviter, workspace, role) =>
      `${inviter} hat Sie eingeladen, ${workspace} auf MCPEmails als ${role} beizutreten.`,
    textBody: (inviter, role) => `${inviter} hat Sie als ${role} eingeladen.`,
    acceptHere: 'Nehmen Sie die Einladung hier an:',
    cta: 'Einladung annehmen →',
    copyLink: 'Oder kopieren Sie diesen Link in Ihren Browser:',
    expires: 'Diese Einladung läuft in 7 Tagen ab.',
    ignore: 'Falls Sie diese E-Mail nicht erwartet haben, können Sie sie einfach ignorieren.',
    roles: { admin: 'Admin', member: 'Mitglied', viewer: 'Betrachter' },
  },
  webhook: {
    subject: 'Ein Webhook in MCPEmails wurde deaktiviert',
    failed: (host, workspace) =>
      `Zustellungen an Ihren Webhook unter ${host} im Workspace ${workspace} sind wiederholt fehlgeschlagen, deshalb hat MCPEmails den Webhook deaktiviert.`,
    check:
      'Solange er deaktiviert ist, werden keine neuen E-Mails an ihn gesendet. Prüfen Sie, ob der Endpunkt mit einem 2xx-Status antwortet, senden Sie ein Testereignis aus dem Dashboard und aktivieren Sie den Webhook dann wieder',
    link: 'API-Schlüssel und Webhooks öffnen',
    yourEndpoint: 'Ihrem Endpunkt',
  },
  sendAs: {
    subject: (code) => `${code} ist Ihr MCPEmails-Bestätigungscode`,
    asked: (alias, mailbox) => `Jemand möchte auf MCPEmails aus dem Postfach ${mailbox} E-Mails als ${alias} senden.`,
    yourCode: 'Ihr Code',
    enter: 'Geben Sie ihn im Dashboard ein, um den Vorgang abzuschließen. Er läuft in 15 Minuten ab.',
    notYou:
      'Falls Sie das nicht waren, ignorieren Sie diese E-Mail. Es ändert sich nichts, solange der Code nicht eingegeben wird.',
  },
};

const fr: TransactionalCopy = {
  lang: 'fr',
  colon: ' : ',
  stop: '.',
  referral: {
    subjectEarned: 'Vous avez gagné un mois gratuit de MCPEmails',
    subjectFriend: 'Votre deuxième mois de MCPEmails est offert',
    friendIsCustomer: 'Une personne que vous avez invitée est maintenant cliente de MCPEmails.',
    creditAdded: (plan) =>
      `Nous avons ajouté un mois de ${plan} en crédit sur votre compte. Il s'applique à votre prochaine facture.`,
    thanksForJoining: "Merci de nous avoir rejoints grâce à l'invitation d'un ami.",
    friendCredit: (plan) =>
      `Nous avons ajouté un mois de ${plan} en crédit ; il sera déduit de votre prochaine facture.`,
    personalOn: (until) => `Nous avons activé un mois de Personal pour vous, jusqu'au ${until}.`,
    cta: 'Ouvrir votre tableau de bord',
    footer: (address) => `Des questions ? Répondez à cet e-mail ou écrivez à ${address}.`,
  },
  invite: {
    subject: (workspace) => `Vous avez reçu une invitation à rejoindre ${workspace} sur MCPEmails`,
    titleTag: (workspace) => `Invitation à rejoindre ${workspace}`,
    heading: 'Vous avez reçu une invitation',
    body: (inviter, workspace, role) =>
      `${inviter} vous invite à rejoindre ${workspace} sur MCPEmails, avec le rôle ${role}.`,
    textBody: (inviter, role) => `${inviter} vous invite avec le rôle ${role}.`,
    acceptHere: "Acceptez l'invitation ici :",
    cta: "Accepter l'invitation →",
    copyLink: 'Ou copiez ce lien dans votre navigateur :',
    expires: 'Cette invitation expire dans 7 jours.',
    ignore: "Si vous n'attendiez pas cet e-mail, vous pouvez l'ignorer sans risque.",
    roles: { admin: 'Administrateur', member: 'Membre', viewer: 'Observateur' },
  },
  webhook: {
    subject: 'Un webhook MCPEmails a été désactivé',
    failed: (host, workspace) =>
      `Les livraisons vers votre webhook sur ${host}, dans l'espace de travail ${workspace}, échouaient sans cesse. MCPEmails a donc désactivé ce webhook.`,
    check:
      "Tant qu'il est désactivé, les nouveaux e-mails ne lui sont pas envoyés. Vérifiez que le point de terminaison répond avec un statut 2xx, envoyez un événement de test depuis le tableau de bord, puis réactivez le webhook",
    link: 'Ouvrir les clés API et les webhooks',
    yourEndpoint: 'votre point de terminaison',
  },
  sendAs: {
    subject: (code) => `${code} est votre code de vérification MCPEmails`,
    asked: (alias, mailbox) =>
      `Quelqu'un a demandé à envoyer des e-mails sous l'adresse ${alias} depuis la boîte ${mailbox} sur MCPEmails.`,
    yourCode: 'Votre code',
    enter: 'Saisissez-le dans le tableau de bord pour terminer. Il expire dans 15 minutes.',
    notYou: "Si ce n'était pas vous, ignorez cet e-mail. Rien ne change tant que le code n'est pas saisi.",
  },
};

const es: TransactionalCopy = {
  lang: 'es',
  colon: ': ',
  stop: '.',
  referral: {
    subjectEarned: 'Has ganado un mes gratis de MCPEmails',
    subjectFriend: 'Tu segundo mes de MCPEmails corre de nuestra cuenta',
    friendIsCustomer: 'Una persona a la que invitaste ya es cliente de MCPEmails.',
    creditAdded: (plan) =>
      `Hemos añadido un mes de ${plan} como crédito en tu cuenta. Se aplicará a tu próxima factura.`,
    thanksForJoining: 'Gracias por unirte con la invitación de un amigo.',
    friendCredit: (plan) => `Hemos añadido un mes de ${plan} como crédito; se aplicará a tu próxima factura.`,
    personalOn: (until) => `Te hemos activado un mes de Personal, hasta el ${until}.`,
    cta: 'Abrir tu panel',
    footer: (address) => `¿Tienes preguntas? Responde a este correo o escribe a ${address}.`,
  },
  invite: {
    subject: (workspace) => `Te han invitado a unirte a ${workspace} en MCPEmails`,
    titleTag: (workspace) => `Te han invitado a ${workspace}`,
    heading: 'Te han invitado',
    body: (inviter, workspace, role) =>
      `${inviter} te ha invitado a unirte a ${workspace} en MCPEmails como ${role}.`,
    textBody: (inviter, role) => `${inviter} te ha invitado como ${role}.`,
    acceptHere: 'Acepta la invitación aquí:',
    cta: 'Aceptar invitación →',
    copyLink: 'O copia este enlace en tu navegador:',
    expires: 'Esta invitación caduca en 7 días.',
    ignore: 'Si no esperabas este correo, puedes ignorarlo sin problema.',
    roles: { admin: 'Administrador', member: 'Miembro', viewer: 'Visualizador' },
  },
  webhook: {
    subject: 'Se ha desactivado un webhook en MCPEmails',
    failed: (host, workspace) =>
      `Las entregas a tu webhook en ${host}, del espacio de trabajo ${workspace}, fallaban una y otra vez, así que MCPEmails lo ha desactivado.`,
    check:
      'Mientras esté desactivado no se le envía el correo nuevo. Comprueba que el endpoint responde con un estado 2xx, envía un evento de prueba desde el panel y vuelve a activar el webhook',
    link: 'Abrir claves de API y webhooks',
    yourEndpoint: 'tu endpoint',
  },
  sendAs: {
    subject: (code) => `${code} es tu código de verificación de MCPEmails`,
    asked: (alias, mailbox) => `Alguien ha pedido enviar correo como ${alias} desde el buzón ${mailbox} en MCPEmails.`,
    yourCode: 'Tu código',
    enter: 'Introdúcelo en el panel para terminar. Caduca en 15 minutos.',
    notYou: 'Si no has sido tú, ignora este correo. No cambia nada hasta que se introduzca el código.',
  },
};

const pt: TransactionalCopy = {
  lang: 'pt-BR',
  colon: ': ',
  stop: '.',
  referral: {
    subjectEarned: 'Você ganhou um mês grátis do MCPEmails',
    subjectFriend: 'Seu segundo mês do MCPEmails é por nossa conta',
    friendIsCustomer: 'Uma pessoa que você convidou agora é cliente do MCPEmails.',
    creditAdded: (plan) =>
      `Adicionamos um mês do ${plan} como crédito na sua conta. Ele será aplicado na sua próxima fatura.`,
    thanksForJoining: 'Obrigado por chegar até nós pelo convite de um amigo.',
    friendCredit: (plan) => `Adicionamos um mês do ${plan} como crédito; ele será usado na sua próxima fatura.`,
    personalOn: (until) => `Ativamos um mês do Personal para você, até ${until}.`,
    cta: 'Abrir seu painel',
    footer: (address) => `Dúvidas? Responda a este e-mail ou escreva para ${address}.`,
  },
  invite: {
    subject: (workspace) => `Você recebeu um convite para entrar em ${workspace} no MCPEmails`,
    titleTag: (workspace) => `Você recebeu um convite para ${workspace}`,
    heading: 'Você recebeu um convite',
    body: (inviter, workspace, role) =>
      `${inviter} convidou você para entrar em ${workspace} no MCPEmails como ${role}.`,
    textBody: (inviter, role) => `${inviter} convidou você como ${role}.`,
    acceptHere: 'Aceite o convite aqui:',
    cta: 'Aceitar convite →',
    copyLink: 'Ou copie este link no seu navegador:',
    expires: 'Este convite expira em 7 dias.',
    ignore: 'Se você não esperava este e-mail, pode ignorá-lo com segurança.',
    roles: { admin: 'Administrador', member: 'Membro', viewer: 'Visualizador' },
  },
  webhook: {
    subject: 'Um webhook no MCPEmails foi desativado',
    failed: (host, workspace) =>
      `As entregas para o seu webhook em ${host}, no espaço de trabalho ${workspace}, continuaram falhando, então o MCPEmails desativou o webhook.`,
    check:
      'Enquanto ele estiver desativado, os e-mails novos não são enviados para ele. Verifique se o endpoint responde com um status 2xx, envie um evento de teste pelo painel e depois reative o webhook',
    link: 'Abrir chaves de API e webhooks',
    yourEndpoint: 'seu endpoint',
  },
  sendAs: {
    subject: (code) => `${code} é o seu código de verificação do MCPEmails`,
    asked: (alias, mailbox) =>
      `Alguém pediu para enviar e-mails como ${alias} a partir da caixa de correio ${mailbox} no MCPEmails.`,
    yourCode: 'Seu código',
    enter: 'Digite-o no painel para concluir. Ele expira em 15 minutos.',
    notYou: 'Se não foi você, ignore este e-mail. Nada muda até que o código seja digitado.',
  },
};

const nb: TransactionalCopy = {
  lang: 'nb',
  colon: ': ',
  stop: '.',
  referral: {
    subjectEarned: 'Du har fått en gratis måned med MCPEmails',
    subjectFriend: 'Den andre måneden din med MCPEmails spanderer vi',
    friendIsCustomer: 'En venn du inviterte, er nå MCPEmails-kunde.',
    creditAdded: (plan) =>
      `Vi har lagt til én måned med ${plan} som kreditt på kontoen din. Den brukes på neste faktura.`,
    thanksForJoining: 'Takk for at du ble med via invitasjonen fra en venn.',
    friendCredit: (plan) => `Vi har lagt til én måned med ${plan} som kreditt, og den brukes på neste faktura.`,
    personalOn: (until) => `Vi har slått på en måned med Personal for deg, til ${until}.`,
    cta: 'Åpne dashbordet ditt',
    footer: (address) => `Spørsmål? Svar på denne e-posten eller skriv til ${address}.`,
  },
  invite: {
    subject: (workspace) => `Du har blitt invitert til å bli med i ${workspace} på MCPEmails`,
    titleTag: (workspace) => `Du har blitt invitert til ${workspace}`,
    heading: 'Du har blitt invitert',
    body: (inviter, workspace, role) =>
      `${inviter} har invitert deg til å bli med i ${workspace} på MCPEmails som ${role}.`,
    textBody: (inviter, role) => `${inviter} har invitert deg som ${role}.`,
    acceptHere: 'Godta invitasjonen her:',
    cta: 'Godta invitasjon →',
    copyLink: 'Eller kopier denne lenken inn i nettleseren:',
    expires: 'Denne invitasjonen utløper om 7 dager.',
    ignore: 'Hvis du ikke ventet denne e-posten, kan du trygt se bort fra den.',
    roles: { admin: 'Administrator', member: 'Medlem', viewer: 'Leser' },
  },
  webhook: {
    subject: 'En webhook i MCPEmails ble slått av',
    failed: (host, workspace) =>
      `Leveringer til webhooken din på ${host} i arbeidsområdet ${workspace} feilet gjentatte ganger, så MCPEmails slo av webhooken.`,
    check:
      'Ny e-post sendes ikke til den mens den er av. Sjekk at endepunktet svarer med en 2xx-status, send en testhendelse fra dashbordet, og slå deretter webhooken på igjen',
    link: 'Åpne API-nøkler og webhooks',
    yourEndpoint: 'endepunktet ditt',
  },
  sendAs: {
    subject: (code) => `${code} er bekreftelseskoden din for MCPEmails`,
    asked: (alias, mailbox) => `Noen har bedt om å sende e-post som ${alias} fra postkassen ${mailbox} i MCPEmails.`,
    yourCode: 'Koden din',
    enter: 'Skriv den inn i dashbordet for å fullføre. Den utløper om 15 minutter.',
    notYou:
      'Hvis dette ikke var deg, kan du se bort fra denne e-posten. Ingenting endres før koden er skrevet inn.',
  },
};

const ja: TransactionalCopy = {
  lang: 'ja',
  colon: '：',
  stop: '。',
  referral: {
    subjectEarned: 'MCPEmailsの1か月分が無料になりました',
    subjectFriend: 'MCPEmailsの2か月目は無料です',
    friendIsCustomer: 'ご招待いただいた方が、MCPEmailsの有料プランに登録されました。',
    creditAdded: (plan) =>
      `${plan}の1か月分をクレジットとしてアカウントに追加しました。次回の請求に適用されます。`,
    thanksForJoining: 'ご友人からの招待でご登録いただき、ありがとうございます。',
    friendCredit: (plan) => `${plan}の1か月分をクレジットとして追加しました。次回の請求に適用されます。`,
    personalOn: (until) => `Personalを1か月分、${until}まで有効にしました。`,
    cta: 'ダッシュボードを開く',
    footer: (address) => `ご質問がある場合は、このメールに返信するか、${address} までご連絡ください。`,
  },
  invite: {
    subject: (workspace) => `MCPEmailsの${workspace}への招待が届いています`,
    titleTag: (workspace) => `${workspace}への招待`,
    heading: '招待が届いています',
    body: (inviter, workspace, role) =>
      `${inviter}さんから、MCPEmailsの${workspace}に${role}として招待されました。`,
    textBody: (inviter, role) => `${inviter}さんから${role}として招待されました。`,
    acceptHere: 'こちらから招待を受け入れてください：',
    cta: '招待を受け入れる →',
    copyLink: 'または、このリンクをブラウザにコピーしてください：',
    expires: 'この招待の有効期限は7日間です。',
    ignore: 'このメールに心当たりがない場合は、無視していただいて問題ありません。',
    roles: { admin: '管理者', member: 'メンバー', viewer: '閲覧者' },
  },
  webhook: {
    subject: 'MCPEmailsのWebhookが無効になりました',
    failed: (host, workspace) =>
      `ワークスペース ${workspace} のWebhook（${host}）への配信が繰り返し失敗したため、MCPEmailsがこのWebhookを無効にしました。`,
    check:
      '無効になっている間、新着メールはこのWebhookに送信されません。エンドポイントが2xxのステータスを返すことを確認し、ダッシュボードからテストイベントを送信してから、Webhookを再度有効にしてください',
    link: 'APIキーとWebhookを開く',
    yourEndpoint: 'エンドポイント',
  },
  sendAs: {
    subject: (code) => `${code}：MCPEmailsの確認コード`,
    asked: (alias, mailbox) =>
      `MCPEmailsで、メールボックス ${mailbox} から ${alias} としてメールを送信するリクエストがありました。`,
    yourCode: '確認コード',
    enter: 'ダッシュボードで入力すると完了します。有効期限は15分です。',
    notYou: '心当たりがない場合は、このメールを無視してください。コードが入力されるまで、何も変更されません。',
  },
};

const it: TransactionalCopy = {
  lang: 'it',
  colon: ': ',
  stop: '.',
  referral: {
    subjectEarned: 'Hai ottenuto un mese gratis di MCPEmails',
    subjectFriend: 'Il tuo secondo mese di MCPEmails lo offriamo noi',
    friendIsCustomer: 'Un amico che hai invitato ora è cliente di MCPEmails.',
    creditAdded: (plan) =>
      `Abbiamo aggiunto al tuo account un mese di ${plan} come credito. Verrà usato sulla tua prossima fattura.`,
    thanksForJoining: "Grazie per la tua iscrizione tramite l'invito di un amico.",
    friendCredit: (plan) =>
      `Abbiamo aggiunto un mese di ${plan} come credito, che verrà usato sulla tua prossima fattura.`,
    personalOn: (until) => `Abbiamo attivato per te un mese di Personal, fino ${al(until)}.`,
    cta: 'Apri la dashboard',
    footer: (address) => `Hai domande? Rispondi a questa email o scrivi a ${address}.`,
  },
  invite: {
    subject: (workspace) => `Hai ricevuto un invito a entrare in ${workspace} su MCPEmails`,
    titleTag: (workspace) => `Hai ricevuto un invito a ${workspace}`,
    heading: 'Hai ricevuto un invito',
    body: (inviter, workspace, role) =>
      `${inviter} ti ha invitato a entrare in ${workspace} su MCPEmails con il ruolo di ${role}.`,
    textBody: (inviter, role) => `${inviter} ti ha invitato con il ruolo di ${role}.`,
    acceptHere: "Accetta l'invito qui:",
    cta: "Accetta l'invito →",
    copyLink: 'Oppure copia questo link nel browser:',
    expires: 'Questo invito scade tra 7 giorni.',
    ignore: 'Se non ti aspettavi questa email, puoi ignorarla senza problemi.',
    roles: { admin: 'Amministratore', member: 'Membro', viewer: 'Visualizzatore' },
  },
  webhook: {
    subject: 'Un webhook di MCPEmails è stato disattivato',
    failed: (host, workspace) =>
      `Le consegne verso ${host}, per il tuo webhook nel workspace ${workspace}, continuavano a fallire, quindi MCPEmails ha disattivato il webhook.`,
    check:
      "Finché è disattivato, la nuova posta non gli viene inviata. Controlla che l'endpoint risponda con uno stato 2xx, invia un evento di prova dalla dashboard, poi riattiva il webhook",
    link: 'Apri Chiavi API e webhook',
    yourEndpoint: 'il tuo endpoint',
  },
  sendAs: {
    subject: (code) => `${code} è il tuo codice di verifica MCPEmails`,
    asked: (alias, mailbox) =>
      `Qualcuno ha chiesto di inviare email come ${alias} dalla casella ${mailbox} su MCPEmails.`,
    yourCode: 'Il tuo codice',
    enter: 'Inseriscilo nella dashboard per completare. Scade tra 15 minuti.',
    notYou: "Se non l'hai chiesto tu, ignora questa email. Non cambia nulla finché il codice non viene inserito.",
  },
};

const ko: TransactionalCopy = {
  lang: 'ko',
  colon: ': ',
  stop: '.',
  referral: {
    subjectEarned: 'MCPEmails 한 달 무료 혜택을 받으셨습니다',
    subjectFriend: 'MCPEmails 두 번째 달은 저희가 부담합니다',
    friendIsCustomer: '초대하신 친구가 MCPEmails 유료 고객이 되었습니다.',
    creditAdded: (plan) => `${plan} 요금제 한 달분을 크레딧으로 계정에 추가했습니다. 다음 청구서에 적용됩니다.`,
    thanksForJoining: '친구의 초대로 가입해 주셔서 감사합니다.',
    friendCredit: (plan) => `${plan} 요금제 한 달분을 크레딧으로 추가했으며, 다음 청구서에 적용됩니다.`,
    personalOn: (until) => `Personal 요금제 한 달을 ${until}까지 이용하실 수 있도록 활성화했습니다.`,
    cta: '대시보드 열기',
    footer: (address) => `궁금한 점이 있으시면 이 메일에 답장하시거나 ${address} 주소로 연락해 주세요.`,
  },
  invite: {
    subject: (workspace) => `MCPEmails의 ${workspace} 워크스페이스에 초대되었습니다`,
    titleTag: (workspace) => `${workspace} 초대`,
    heading: '초대를 받았습니다',
    body: (inviter, workspace, role) =>
      `${inviter} 님이 MCPEmails의 ${workspace} 워크스페이스에 ${role} 역할로 초대했습니다.`,
    textBody: (inviter, role) => `${inviter} 님이 ${role} 역할로 초대했습니다.`,
    acceptHere: '여기에서 초대를 수락하세요:',
    cta: '초대 수락 →',
    copyLink: '또는 이 링크를 브라우저에 복사해 붙여 넣으세요:',
    expires: '이 초대는 7일 후에 만료됩니다.',
    ignore: '예상하지 못한 메일이라면 무시하셔도 됩니다.',
    roles: { admin: '관리자', member: '멤버', viewer: '뷰어' },
  },
  webhook: {
    subject: 'MCPEmails 웹훅이 비활성화되었습니다',
    failed: (host, workspace) =>
      `${workspace} 워크스페이스의 웹훅(${host}) 전송이 계속 실패하여 MCPEmails가 이 웹훅을 비활성화했습니다.`,
    check:
      '비활성화된 동안에는 새 메일이 이 웹훅으로 전송되지 않습니다. 엔드포인트가 2xx 상태를 반환하는지 확인하고, 대시보드에서 테스트 이벤트를 보낸 다음 웹훅을 다시 활성화해 주세요',
    link: 'API 키 및 웹훅 열기',
    yourEndpoint: '엔드포인트',
  },
  sendAs: {
    subject: (code) => `${code}: MCPEmails 인증 코드`,
    asked: (alias, mailbox) =>
      `MCPEmails에서 ${mailbox} 메일함을 통해 ${alias} 주소로 메일을 보내도록 설정해 달라는 요청이 있었습니다.`,
    yourCode: '인증 코드',
    enter: '대시보드에 입력하면 완료됩니다. 코드는 15분 후에 만료됩니다.',
    notYou: '본인이 요청하지 않으셨다면 이 메일을 무시하세요. 코드를 입력하기 전에는 아무것도 변경되지 않습니다.',
  },
};

const zh: TransactionalCopy = {
  lang: 'zh-CN',
  colon: '：',
  stop: '。',
  referral: {
    subjectEarned: '你获得了一个月免费的 MCPEmails',
    subjectFriend: '你的 MCPEmails 第二个月由我们买单',
    friendIsCustomer: '你邀请的朋友已经成为 MCPEmails 的付费客户。',
    creditAdded: (plan) => `我们已在你的账户里存入相当于一个月 ${plan} 费用的余额，下一期账单会自动抵扣。`,
    thanksForJoining: '感谢你通过朋友的邀请加入。',
    friendCredit: (plan) => `我们已存入相当于一个月 ${plan} 费用的余额，下一期账单会自动抵扣。`,
    personalOn: (until) => `我们为你开通了一个月的 Personal，有效期到 ${until}。`,
    cta: '打开控制台',
    footer: (address) => `有疑问？请回复这封邮件，或写信至 ${address}。`,
  },
  invite: {
    subject: (workspace) => `你受邀加入 MCPEmails 上的 ${workspace}`,
    titleTag: (workspace) => `你受邀加入 ${workspace}`,
    heading: '你收到了邀请',
    // The role arrives in Chinese (管理员, 成员, 查看者), so it takes no spaces.
    body: (inviter, workspace, role) => `${inviter} 邀请你以${role}身份加入 MCPEmails 上的 ${workspace}。`,
    textBody: (inviter, role) => `${inviter} 邀请你以${role}身份加入。`,
    acceptHere: '在这里接受邀请：',
    cta: '接受邀请 →',
    copyLink: '也可以把这个链接复制到浏览器中打开：',
    expires: '这份邀请 7 天后过期。',
    ignore: '如果你不清楚这份邀请是怎么回事，忽略这封邮件就好。',
    roles: { admin: '管理员', member: '成员', viewer: '查看者' },
  },
  webhook: {
    subject: 'MCPEmails 中有一个 Webhook 已关闭',
    failed: (host, workspace) =>
      `工作区 ${workspace} 的 Webhook（${host}）多次投递失败，MCPEmails 已将它关闭。`,
    check:
      '关闭期间，新邮件不会发送到这个 Webhook。请确认 Webhook 地址能返回 2xx 状态码，在控制台发送一个测试事件，然后重新开启 Webhook',
    link: '打开 API 密钥和 Webhook',
    yourEndpoint: '你的 Webhook 地址',
  },
  sendAs: {
    subject: (code) => `${code} 是你的 MCPEmails 验证码`,
    asked: (alias, mailbox) => `有人在 MCPEmails 上申请让邮箱 ${mailbox} 用 ${alias} 这个地址发信。`,
    yourCode: '验证码',
    enter: '在控制台输入验证码，完成设置。验证码 15 分钟内有效。',
    notYou: '如果这不是你本人的操作，忽略这封邮件就好。输入验证码之前，不会有任何更改。',
  },
};

const COPY: Record<EmailLocale, TransactionalCopy> = { en, nb, de, pt, ja, es, fr, it, ko, zh };

export function transactionalCopy(locale: EmailLocale): TransactionalCopy {
  return COPY[locale] ?? en;
}

/**
 * A sentence with some of its values set in bold, for an HTML body.
 *
 * `render` builds the sentence from placeholder tokens; the result is escaped
 * and each token is then replaced by its escaped value inside a strong tag.
 * This keeps every copy string free of markup while the word order around the
 * names stays the language's own.
 */
export function boldValues(
  values: string[],
  render: (...tokens: string[]) => string,
  options: { escape: (text: string) => string; strongStyle?: string },
): string {
  const tokens = values.map((_, i) => `\u0000${i}\u0000`);
  const style = options.strongStyle ? ` style="${options.strongStyle}"` : '';
  let html = options.escape(render(...tokens));
  values.forEach((value, i) => {
    html = html.split(tokens[i]).join(`<strong${style}>${options.escape(value)}</strong>`);
  });
  return html;
}
