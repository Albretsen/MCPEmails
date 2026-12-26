/**
 * Copy for the two activation help emails, in every app locale.
 *
 *   E1 "connection help"  after an inbox connection failed and nothing worked
 *                         since. The body is chosen by what the failure was
 *                         (provider, auth reason, phase), from the same fix
 *                         table as the connect panel (activation rescue plan,
 *                         section 3).
 *   E2 "first call help"  after an inbox connected and no AI app has called a
 *                         tool yet. The body depends on whether an AI app was
 *                         linked (a credential exists) and which one was picked.
 *
 * SERVICE, NOT MARKETING. These are about a setup the reader started, carry no
 * offer, no price, no plan name and no upgrade link, so they go without the
 * marketing opt-in. They still honour the `lifecycle` unsubscribe category and
 * carry a one-click List-Unsubscribe header, a visible opt-out link built from
 * the reader's own token, and the legal entity and postal line. Composition
 * returns null without a token. Privacy policy section 3.10 names the purpose.
 *
 * DATA MINIMISATION. The body never prints a host name, an address or anything
 * from a mailbox. A provider appears only by its public name (Gmail, IONOS),
 * and only when the failure row or the connect error log already named it.
 *
 * LOCALES. en, nb, de, pt, ja, es, fr, zh, it, ko, chosen from workspaces.acquisition_locale
 * with en as the fallback. German uses formal Sie, French vous, Spanish and Italian tu, as
 * the rest of the site does. Every locale except en needs a native read before
 * the first send.
 *
 * STYLE. Plain, short, first person from Asgeir. No em dashes, no fake "Re:",
 * no urgency. Strings never contain an angle bracket.
 */

import { unsubscribeUrl } from '@/lib/email/lifecycle';
import { POSTAL_ADDRESS_LINE } from '@/lib/email/legal';
import { getInstallAction } from '@/lib/clients/install-links.mjs';
import { MCP_URL } from '@/lib/clients/mcp-url.mjs';

export const ACTIVATION_HELP_CATEGORY = 'lifecycle' as const;

export const ACTIVATION_HELP_LOCALES = ['en', 'nb', 'de', 'pt', 'ja', 'es', 'fr', 'zh', 'it', 'ko'] as const;
export type HelpLocale = (typeof ACTIVATION_HELP_LOCALES)[number];

/** Any stored locale (or junk, or a region tag like `fr-CA`) to one with copy. */
export function helpLocale(value: unknown): HelpLocale {
  if (typeof value !== 'string') return 'en';
  const base = value.trim().toLowerCase().split(/[-_]/)[0];
  if (base === 'no' || base === 'nn') return 'nb';
  return (ACTIVATION_HELP_LOCALES as readonly string[]).includes(base) ? (base as HelpLocale) : 'en';
}

/**
 * Every E1 body. The key is decided in activation-help.ts (connectionHelpKey)
 * from the latest failure; the label is the provider's public name.
 */
export const CONNECTION_HELP_KEYS = [
  'gmail_app_password',
  'yahoo_app_password',
  'icloud_app_password',
  'known_host',
  'imap_disabled',
  'consent_cancelled',
  'office365_basic_auth',
  'server_unreachable',
  'smtp_rejected',
  'generic_password',
  'generic',
] as const;
export type ConnectionHelpKey = (typeof CONNECTION_HELP_KEYS)[number];

export const FIRST_CALL_STATES = ['not_linked', 'linked_no_call'] as const;
export type FirstCallState = (typeof FIRST_CALL_STATES)[number];

export type HelpClient = 'chatgpt' | 'claude' | 'other';

/** App-password pages, by provider. Public URLs, the same in every locale. */
export const PROVIDER_LINKS = {
  googleTwoStep: 'https://myaccount.google.com/signinoptions/two-step-verification',
  googleAppPasswords: 'https://myaccount.google.com/apppasswords',
  yahooAppPasswords: 'https://login.yahoo.com/myaccount/security/app-password',
  aolAppPasswords: 'https://login.aol.com/myaccount/security/app-password',
  appleAccount: 'https://account.apple.com',
} as const;

const STARTER_PROMPT: Record<HelpLocale, string> = {
  en: 'Summarize my unread email from today.',
  nb: 'Oppsummer den uleste e-posten min fra i dag.',
  de: 'Fasse meine ungelesenen E-Mails von heute zusammen.',
  pt: 'Resuma meus e-mails não lidos de hoje.',
  ja: '今日の未読メールを要約してください。',
  es: 'Resume mi correo sin leer de hoy.',
  fr: "Résume mes e-mails non lus d'aujourd'hui.",
  zh: '总结一下我今天的未读邮件。',
  it: 'Riassumi le mie email non lette di oggi.',
  ko: '오늘 온 읽지 않은 메일을 요약해 줘.',
};

interface Copy {
  lang: string;
  greeting: string;
  replyLine: string;
  footerNote: string;
  unsubscribeReason: string;
  unsubscribeLink: string;
  notAffected: string;
  textUnsubscribe: string;
  /** Chinese only: the full-width colon in front of a link in the text part. Default ": ". */
  colon?: string;
  e1: {
    subject: (label: string | null) => string;
    title: string;
    cta: string;
    ctaMicrosoft: string;
    body: Record<ConnectionHelpKey, (label: string, link: string | null) => string[]>;
  };
  e2: {
    clientName: Record<HelpClient, string>;
    subject: Record<FirstCallState, (client: string) => string>;
    title: string;
    cta: string;
    notLinked: (client: string) => string[];
    /** Replaces notLinked's second line when the button installs the app itself (Claude). */
    notLinkedOneClick: (client: string) => string;
    linkedNoCall: (client: string) => string[];
    toggle: Record<HelpClient, string>;
    tryLine: (prompt: string) => string;
  };
}

/**
 * Chinese names for hosts whose public label is Latin elsewhere. The label is
 * decided in activation-help.ts, in English, for every language.
 */
const ZH_HOST: Record<string, string> = { 'QQ Mail': 'QQ邮箱' };
const zhHost = (label: string): string => ZH_HOST[label] ?? label;
/**
 * Fill {c} with the AI app's name. A Latin name keeps the spaces around it
 * ("在 ChatGPT 中"); the Chinese fallback "你的 AI 应用" joins the text ("在你的 AI 应用中").
 */
const zhClient = (template: string, client: string): string => {
  const cjk = /[\u4e00-\u9fff]/;
  return template
    .replace(/ ?\{c\} ?/g, (m) => `${m.startsWith(' ') && !cjk.test(client.charAt(0)) ? ' ' : ''}{c}${m.endsWith(' ') && !cjk.test(client.slice(-1)) ? ' ' : ''}`)
    .replace(/\{c\}/g, client);
};
/** "Yahoo 邮箱", and "QQ邮箱 " for a name that already says 邮箱. Chinese text follows directly. */
const zhBox = (label: string): string => {
  const name = zhHost(label);
  return name.endsWith('邮箱') ? `${name} ` : `${name} 邮箱`;
};

const COPY: Record<HelpLocale, Copy> = {
  en: {
    lang: 'en',
    greeting: 'Hi, Asgeir here.',
    replyLine: 'If it still does not work, reply to this email and I will look at it with you.',
    footerNote: 'Replies go to our support inbox, and I read them myself.',
    unsubscribeReason: 'You are getting this because you started setting up MCPEmails.',
    unsubscribeLink: 'Unsubscribe from these',
    notAffected: 'Account and billing notices are not affected.',
    textUnsubscribe: 'Unsubscribe',
    e1: {
      subject: (label) => (label ? `Your ${label} connection to MCPEmails` : 'Your inbox connection to MCPEmails'),
      title: 'Getting your inbox connected',
      cta: 'Open the connect step',
      ctaMicrosoft: 'Connect with Microsoft',
      body: {
        gmail_app_password: () => [
          'I saw your Gmail inbox did not connect earlier. Gmail does not accept your normal Google password from apps like this one. It wants an app password, and that needs 2-Step Verification turned on first.',
          `1. Turn on 2-Step Verification: ${PROVIDER_LINKS.googleTwoStep}`,
          `2. Create an app password: ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. Paste the 16 letters into MCPEmails. Spaces are fine.',
          'On a work Google account the app password page can be missing because an admin turned it off. Then your admin has to allow it.',
        ],
        yahoo_app_password: (label, link) => [
          `I saw your ${label} inbox did not connect earlier. ${label} rejects your normal password for apps like this one and wants an app password instead.`,
          `You can make one here: ${link}. Name it MCPEmails, then paste it into the connect step.`,
        ],
        icloud_app_password: () => [
          'I saw your iCloud inbox did not connect earlier. iCloud Mail does not accept your Apple Account password from other apps. It wants an app-specific password.',
          `Go to ${PROVIDER_LINKS.appleAccount}, open Sign-In and Security, then App-Specific Passwords, and create one named MCPEmails. Use your full iCloud address as the username.`,
        ],
        known_host: (label) => [
          `I saw your ${label} inbox did not connect earlier. ${label} often wants something other than the password you sign in with: a separate mailbox password, an app password, or IMAP switched on in its settings.`,
          `The button below opens the connect step with ${label} picked, and it lists what to check for ${label}.`,
        ],
        imap_disabled: (label) => [
          `I saw your ${label} inbox did not connect earlier. ${label} told us IMAP access is turned off for your mailbox, so no password can work until it is on.`,
          `Turn on IMAP (sometimes called access from other mail apps) in your ${label} mail settings, then try again. On a work or school account an admin may have to do this.`,
        ],
        consent_cancelled: (label) => [
          `I saw the ${label} sign-in page was closed before your inbox connected.`,
          `That page lists the access MCPEmails asks for, so your AI app can read, organise and send mail when you ask it to. You can remove that access again at any time. When you are ready, start again and accept on the ${label} page.`,
        ],
        office365_basic_auth: () => [
          'I saw your Microsoft 365 mailbox did not connect with a password. Microsoft 365 blocks password logins from apps like this one, so the password itself was not the problem.',
          'Use the Outlook option instead. It signs in with Microsoft directly, with no password to type. If your company has to approve new apps, the connect step gives you a link to send to your IT admin.',
        ],
        server_unreachable: () => [
          'I saw MCPEmails could not reach your mail server earlier. It never answered.',
          'Usually the server name has a typo, or the server only accepts connections from inside its own network. School, university and company servers often work that way.',
          "Check the server name on your provider's help pages and try again. If it is a school or work server that does not allow outside apps, connecting a different address is the quicker way.",
        ],
        smtp_rejected: () => [
          'I saw your inbox got halfway earlier: reading mail worked, but the login for sending was refused.',
          'Some providers use a different login for sending. If you only want to read and organise mail for now, open Advanced settings in the connect step and choose Receive only (IMAP).',
        ],
        generic_password: () => [
          'I saw your inbox did not connect earlier: the mail server turned down the login.',
          'With most providers that means one of two things. Either it wants an app password (one you create in its security settings) instead of the password you sign in with, or the login name is not your email address. You can enter a different login name under Advanced settings in the connect step.',
        ],
        generic: () => [
          'I saw your inbox did not connect to MCPEmails earlier.',
          'The connect step shows what went wrong on the last try. Most failures come down to the kind of password or one setting at the mail provider, and both are quick to fix.',
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: 'your AI app' },
      subject: {
        not_linked: (client) => `One step left to use your inbox in ${client}`,
        linked_no_call: (client) => `Try your first question in ${client}`,
      },
      title: 'Your inbox is ready',
      cta: 'Open the dashboard',
      notLinked: (client) => [
        `Your inbox is connected to MCPEmails, but ${client} is not linked to it yet.`,
        `It takes about a minute. The dashboard has the steps for ${client}.`,
      ],
      notLinkedOneClick: (client) => `It takes about a minute. The button below opens ${client} with MCPEmails already filled in. Add it, then sign in to MCPEmails when ${client} asks.`,
      linkedNoCall: (client) => [
        `Your inbox and ${client} are both connected to MCPEmails, but nothing has been asked yet.`,
      ],
      toggle: {
        chatgpt: 'In ChatGPT, MCPEmails has to be turned on in the chat you are using. Start a new chat, turn on MCPEmails from the + menu.',
        claude: "In Claude, MCPEmails has to be turned on in the chat you are using. Start a new chat, switch MCPEmails on in the chat's tools menu.",
        other: 'Check that MCPEmails is switched on in the chat you are using.',
      },
      tryLine: (prompt) => `Then try: "${prompt}"`,
    },
  },

  nb: {
    lang: 'nb',
    greeting: 'Hei, det er Asgeir.',
    replyLine: 'Hvis det fortsatt ikke virker, svar på denne e-posten, så ser jeg på det sammen med deg.',
    footerNote: 'Svar går til support-innboksen vår, og jeg leser dem selv.',
    unsubscribeReason: 'Du får denne fordi du begynte å sette opp MCPEmails.',
    unsubscribeLink: 'Meld deg av disse',
    notAffected: 'Konto- og faktureringsvarsler påvirkes ikke.',
    textUnsubscribe: 'Meld av',
    e1: {
      subject: (label) => (label ? `Tilkoblingen av ${label} til MCPEmails` : 'Tilkoblingen av innboksen din til MCPEmails'),
      title: 'Få innboksen din tilkoblet',
      cta: 'Åpne tilkoblingssteget',
      ctaMicrosoft: 'Koble til med Microsoft',
      body: {
        gmail_app_password: () => [
          'Jeg så at Gmail-innboksen din ikke ble koblet til tidligere. Gmail godtar ikke det vanlige Google-passordet ditt fra apper som denne. Den vil ha et app-passord, og det krever at totrinnsbekreftelse er slått på først.',
          `1. Slå på totrinnsbekreftelse: ${PROVIDER_LINKS.googleTwoStep}`,
          `2. Lag et app-passord: ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. Lim inn de 16 bokstavene i MCPEmails. Mellomrom går fint.',
          'På en Google-jobbkonto kan siden for app-passord mangle fordi en administrator har slått den av. Da må administratoren tillate det.',
        ],
        yahoo_app_password: (label, link) => [
          `Jeg så at ${label}-innboksen din ikke ble koblet til tidligere. ${label} avviser det vanlige passordet ditt fra apper som denne og vil ha et app-passord i stedet.`,
          `Du kan lage et her: ${link}. Kall det MCPEmails, og lim det inn i tilkoblingssteget.`,
        ],
        icloud_app_password: () => [
          'Jeg så at iCloud-innboksen din ikke ble koblet til tidligere. iCloud Mail godtar ikke Apple-konto-passordet ditt fra andre apper. Den vil ha et appspesifikt passord.',
          `Gå til ${PROVIDER_LINKS.appleAccount}, åpne Pålogging og sikkerhet, deretter Appspesifikke passord, og lag et som heter MCPEmails. Bruk hele iCloud-adressen din som brukernavn.`,
        ],
        known_host: (label) => [
          `Jeg så at ${label}-innboksen din ikke ble koblet til tidligere. ${label} vil ofte ha noe annet enn passordet du logger inn med: et eget passord for e-postkontoen, et app-passord, eller IMAP slått på i innstillingene.`,
          `Knappen under åpner tilkoblingssteget med ${label} valgt, og der står det hva du bør sjekke for ${label}.`,
        ],
        imap_disabled: (label) => [
          `Jeg så at ${label}-innboksen din ikke ble koblet til tidligere. ${label} sa at IMAP-tilgang er slått av for e-postkontoen din, så ingen passord virker før det er slått på.`,
          `Slå på IMAP (noen ganger kalt tilgang fra andre e-postprogrammer) i e-postinnstillingene hos ${label}, og prøv igjen. På en jobb- eller skolekonto kan det hende en administrator må gjøre det.`,
        ],
        consent_cancelled: (label) => [
          `Jeg så at påloggingssiden hos ${label} ble lukket før innboksen din ble koblet til.`,
          `Den siden viser tilgangen MCPEmails ber om, slik at AI-appen din kan lese, organisere og sende e-post når du ber den om det. Du kan fjerne tilgangen igjen når som helst. Når du er klar, start på nytt og godta på siden hos ${label}.`,
        ],
        office365_basic_auth: () => [
          'Jeg så at Microsoft 365-innboksen din ikke ble koblet til med passord. Microsoft 365 blokkerer passordinnlogging fra apper som denne, så det var ikke passordet som var problemet.',
          'Bruk Outlook-valget i stedet. Det logger inn direkte hos Microsoft, uten passord å skrive inn. Hvis firmaet ditt må godkjenne nye apper, gir tilkoblingssteget deg en lenke du kan sende til IT-administratoren.',
        ],
        server_unreachable: () => [
          'Jeg så at MCPEmails ikke nådde e-postserveren din tidligere. Den svarte aldri.',
          'Som regel er det en skrivefeil i servernavnet, eller serveren godtar bare tilkoblinger fra sitt eget nettverk. Servere hos skoler, universiteter og bedrifter fungerer ofte slik.',
          'Sjekk servernavnet på hjelpesidene til leverandøren din og prøv igjen. Hvis det er en skole- eller jobbserver som ikke slipper inn eksterne apper, er det raskere å koble til en annen adresse.',
        ],
        smtp_rejected: () => [
          'Jeg så at innboksen din kom halvveis tidligere: lesing av e-post virket, men innloggingen for sending ble avvist.',
          'Noen leverandører bruker en annen innlogging for sending. Hvis du bare vil lese og organisere e-post foreløpig, åpne Avanserte innstillinger i tilkoblingssteget og velg Kun motta (IMAP).',
        ],
        generic_password: () => [
          'Jeg så at innboksen din ikke ble koblet til tidligere: e-postserveren avviste innloggingen.',
          'Hos de fleste leverandører betyr det én av to ting. Enten vil den ha et app-passord (et du lager i sikkerhetsinnstillingene) i stedet for passordet du logger inn med, eller så er brukernavnet ikke e-postadressen din. Du kan skrive inn et annet brukernavn under Avanserte innstillinger i tilkoblingssteget.',
        ],
        generic: () => [
          'Jeg så at innboksen din ikke ble koblet til MCPEmails tidligere.',
          'Tilkoblingssteget viser hva som gikk galt sist. De fleste feil handler om hva slags passord som brukes, eller én innstilling hos e-postleverandøren, og begge er raske å fikse.',
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: 'AI-appen din' },
      subject: {
        not_linked: (client) => `Ett steg igjen før du kan bruke innboksen i ${client}`,
        linked_no_call: (client) => `Prøv det første spørsmålet ditt i ${client}`,
      },
      title: 'Innboksen din er klar',
      cta: 'Åpne dashbordet',
      notLinked: (client) => [
        `Innboksen din er koblet til MCPEmails, men ${client} er ikke koblet til ennå.`,
        `Det tar omtrent ett minutt. Dashbordet har stegene for ${client}.`,
      ],
      notLinkedOneClick: (client) => `Det tar omtrent ett minutt. Knappen under åpner ${client} med MCPEmails ferdig utfylt. Legg den til, og logg inn på MCPEmails når ${client} ber om det.`,
      linkedNoCall: (client) => [
        `Både innboksen din og ${client} er koblet til MCPEmails, men ingenting er spurt om ennå.`,
      ],
      toggle: {
        chatgpt: 'I ChatGPT må MCPEmails være slått på i chatten du bruker. Start en ny chat, slå på MCPEmails fra +-menyen.',
        claude: 'I Claude må MCPEmails være slått på i chatten du bruker. Start en ny chat, slå på MCPEmails i verktøymenyen i chatten.',
        other: 'Sjekk at MCPEmails er slått på i chatten du bruker.',
      },
      tryLine: (prompt) => `Prøv for eksempel: «${prompt}»`,
    },
  },

  de: {
    lang: 'de',
    greeting: 'Hallo, hier ist Asgeir.',
    replyLine: 'Wenn es weiterhin nicht klappt, antworten Sie einfach auf diese E-Mail, dann sehe ich es mir mit Ihnen an.',
    footerNote: 'Antworten gehen an unser Support-Postfach, und ich lese sie selbst.',
    unsubscribeReason: 'Sie erhalten diese E-Mail, weil Sie mit der Einrichtung von MCPEmails begonnen haben.',
    unsubscribeLink: 'Diese E-Mails abbestellen',
    notAffected: 'Konto- und Rechnungshinweise sind davon nicht betroffen.',
    textUnsubscribe: 'Abbestellen',
    e1: {
      subject: (label) => (label ? `Ihre ${label}-Verbindung zu MCPEmails` : 'Die Verbindung Ihres Postfachs zu MCPEmails'),
      title: 'Ihr Postfach verbinden',
      cta: 'Verbindungsschritt öffnen',
      ctaMicrosoft: 'Mit Microsoft verbinden',
      body: {
        gmail_app_password: () => [
          'Ich habe gesehen, dass sich Ihr Gmail-Postfach vorhin nicht verbinden ließ. Gmail akzeptiert Ihr normales Google-Passwort nicht von Apps wie dieser. Es braucht ein App-Passwort, und dafür muss zuerst die Bestätigung in zwei Schritten aktiviert sein.',
          `1. Bestätigung in zwei Schritten aktivieren: ${PROVIDER_LINKS.googleTwoStep}`,
          `2. App-Passwort erstellen: ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. Die 16 Buchstaben in MCPEmails einfügen. Leerzeichen sind kein Problem.',
          'Bei einem geschäftlichen Google-Konto kann die Seite für App-Passwörter fehlen, weil ein Administrator sie abgeschaltet hat. Dann muss Ihr Administrator sie freigeben.',
        ],
        yahoo_app_password: (label, link) => [
          `Ich habe gesehen, dass sich Ihr ${label}-Postfach vorhin nicht verbinden ließ. ${label} lehnt Ihr normales Passwort bei Apps wie dieser ab und verlangt stattdessen ein App-Passwort.`,
          `Sie können hier eines erstellen: ${link}. Nennen Sie es MCPEmails und fügen Sie es im Verbindungsschritt ein.`,
        ],
        icloud_app_password: () => [
          'Ich habe gesehen, dass sich Ihr iCloud-Postfach vorhin nicht verbinden ließ. iCloud Mail akzeptiert Ihr Apple-Account-Passwort nicht von anderen Apps. Es braucht ein app-spezifisches Passwort.',
          `Öffnen Sie ${PROVIDER_LINKS.appleAccount}, dann Anmeldung und Sicherheit und App-spezifische Passwörter, und erstellen Sie eines mit dem Namen MCPEmails. Verwenden Sie Ihre vollständige iCloud-Adresse als Benutzernamen.`,
        ],
        known_host: (label) => [
          `Ich habe gesehen, dass sich Ihr ${label}-Postfach vorhin nicht verbinden ließ. ${label} verlangt oft etwas anderes als das Passwort, mit dem Sie sich anmelden: ein eigenes Postfach-Passwort, ein App-Passwort oder ein in den Einstellungen aktiviertes IMAP.`,
          `Die Schaltfläche unten öffnet den Verbindungsschritt mit ${label} vorausgewählt, und dort steht, was Sie bei ${label} prüfen sollten.`,
        ],
        imap_disabled: (label) => [
          `Ich habe gesehen, dass sich Ihr ${label}-Postfach vorhin nicht verbinden ließ. ${label} hat uns gemeldet, dass der IMAP-Zugriff für Ihr Postfach ausgeschaltet ist. Solange er aus ist, funktioniert kein Passwort.`,
          `Aktivieren Sie IMAP (manchmal Zugriff durch andere Mailprogramme genannt) in den Mail-Einstellungen von ${label} und versuchen Sie es erneut. Bei einem Firmen- oder Schulkonto muss das unter Umständen ein Administrator tun.`,
        ],
        consent_cancelled: (label) => [
          `Ich habe gesehen, dass die Anmeldeseite von ${label} geschlossen wurde, bevor Ihr Postfach verbunden war.`,
          `Diese Seite zeigt den Zugriff, den MCPEmails anfragt, damit Ihre KI-App Mails lesen, ordnen und senden kann, wenn Sie sie darum bitten. Sie können diesen Zugriff jederzeit wieder entfernen. Wenn Sie so weit sind, starten Sie neu und stimmen Sie auf der Seite von ${label} zu.`,
        ],
        office365_basic_auth: () => [
          'Ich habe gesehen, dass sich Ihr Microsoft-365-Postfach nicht mit einem Passwort verbinden ließ. Microsoft 365 sperrt Passwort-Anmeldungen von Apps wie dieser, das Passwort selbst war also nicht das Problem.',
          'Nutzen Sie stattdessen die Option Outlook. Sie meldet sich direkt bei Microsoft an, ohne Passwort. Wenn Ihr Unternehmen neue Apps freigeben muss, erhalten Sie im Verbindungsschritt einen Link für Ihre IT-Administration.',
        ],
        server_unreachable: () => [
          'Ich habe gesehen, dass MCPEmails Ihren Mailserver vorhin nicht erreicht hat. Er hat nie geantwortet.',
          'Meist steckt ein Tippfehler im Servernamen, oder der Server nimmt nur Verbindungen aus dem eigenen Netz an. Server von Schulen, Hochschulen und Unternehmen sind oft so eingerichtet.',
          'Prüfen Sie den Servernamen auf den Hilfeseiten Ihres Anbieters und versuchen Sie es erneut. Wenn es ein Schul- oder Firmenserver ist, der keine externen Apps zulässt, geht es schneller mit einer anderen Adresse.',
        ],
        smtp_rejected: () => [
          'Ich habe gesehen, dass Ihr Postfach vorhin auf halbem Weg stehen geblieben ist: Das Lesen hat funktioniert, aber die Anmeldung zum Senden wurde abgelehnt.',
          'Manche Anbieter verwenden zum Senden eine andere Anmeldung. Wenn Sie vorerst nur lesen und ordnen möchten, öffnen Sie im Verbindungsschritt Erweiterte Einstellungen und wählen Sie Nur empfangen (IMAP).',
        ],
        generic_password: () => [
          'Ich habe gesehen, dass sich Ihr Postfach vorhin nicht verbinden ließ: Der Mailserver hat die Anmeldung abgelehnt.',
          'Bei den meisten Anbietern bedeutet das eines von zwei Dingen. Entweder verlangt er ein App-Passwort (das Sie in den Sicherheitseinstellungen erstellen) statt Ihres Anmeldepassworts, oder der Benutzername ist nicht Ihre E-Mail-Adresse. Einen anderen Benutzernamen können Sie im Verbindungsschritt unter Erweiterte Einstellungen eingeben.',
        ],
        generic: () => [
          'Ich habe gesehen, dass sich Ihr Postfach vorhin nicht mit MCPEmails verbinden ließ.',
          'Der Verbindungsschritt zeigt, was beim letzten Versuch schiefging. Meist liegt es an der Art des Passworts oder an einer Einstellung beim Mailanbieter, und beides ist schnell behoben.',
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: 'Ihre KI-App' },
      subject: {
        not_linked: (client) => `Noch ein Schritt: ${client} mit Ihrem Postfach verbinden`,
        linked_no_call: (client) => `Ihre erste Frage an ${client}`,
      },
      title: 'Ihr Postfach ist bereit',
      cta: 'Dashboard öffnen',
      notLinked: (client) => [
        `Ihr Postfach ist mit MCPEmails verbunden, aber ${client} ist noch nicht damit verknüpft.`,
        `Das dauert etwa eine Minute. Im Dashboard finden Sie die Schritte für ${client}.`,
      ],
      notLinkedOneClick: (client) => `Das dauert etwa eine Minute. Der Button unten öffnet ${client} mit MCPEmails bereits eingetragen. Fügen Sie es hinzu und melden Sie sich bei MCPEmails an, wenn ${client} danach fragt.`,
      linkedNoCall: (client) => [
        `Ihr Postfach und ${client} sind beide mit MCPEmails verbunden, aber es wurde noch nichts gefragt.`,
      ],
      toggle: {
        chatgpt: 'In ChatGPT muss MCPEmails in dem Chat aktiviert sein, den Sie gerade nutzen. Starten Sie einen neuen Chat, aktivieren Sie MCPEmails über das +-Menü.',
        claude: 'In Claude muss MCPEmails in dem Chat aktiviert sein, den Sie gerade nutzen. Starten Sie einen neuen Chat, schalten Sie MCPEmails im Tools-Menü des Chats ein.',
        other: 'Prüfen Sie, ob MCPEmails in dem Chat eingeschaltet ist, den Sie gerade nutzen.',
      },
      tryLine: (prompt) => `Versuchen Sie zum Beispiel: „${prompt}“`,
    },
  },

  pt: {
    lang: 'pt-BR',
    greeting: 'Olá, aqui é o Asgeir.',
    replyLine: 'Se ainda não funcionar, responda a este e-mail e eu vejo isso com você.',
    footerNote: 'As respostas chegam à nossa caixa de suporte, e eu mesmo leio.',
    unsubscribeReason: 'Você está recebendo este e-mail porque começou a configurar o MCPEmails.',
    unsubscribeLink: 'Cancelar a inscrição destes e-mails',
    notAffected: 'Os avisos de conta e de cobrança não são afetados.',
    textUnsubscribe: 'Cancelar inscrição',
    e1: {
      subject: (label) => (label ? `Sua conexão do ${label} com o MCPEmails` : 'A conexão da sua caixa de entrada com o MCPEmails'),
      title: 'Como conectar sua caixa de entrada',
      cta: 'Abrir a etapa de conexão',
      ctaMicrosoft: 'Conectar com a Microsoft',
      body: {
        gmail_app_password: () => [
          'Vi que sua caixa do Gmail não conectou há pouco. O Gmail não aceita sua senha normal do Google em apps como este. Ele pede uma senha de app, e para isso a verificação em duas etapas precisa estar ativada antes.',
          `1. Ative a verificação em duas etapas: ${PROVIDER_LINKS.googleTwoStep}`,
          `2. Crie uma senha de app: ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. Cole as 16 letras no MCPEmails. Pode deixar os espaços.',
          'Em uma conta do Google de trabalho, a página de senhas de app pode não aparecer porque um administrador a desativou. Nesse caso, o administrador precisa liberá-la.',
        ],
        yahoo_app_password: (label, link) => [
          `Vi que sua caixa do ${label} não conectou há pouco. O ${label} recusa sua senha normal em apps como este e pede uma senha de app.`,
          `Você pode criar uma aqui: ${link}. Dê a ela o nome MCPEmails e cole na etapa de conexão.`,
        ],
        icloud_app_password: () => [
          'Vi que sua caixa do iCloud não conectou há pouco. O Mail do iCloud não aceita a senha da sua Conta Apple em outros apps. Ele pede uma senha específica de app.',
          `Acesse ${PROVIDER_LINKS.appleAccount}, abra Sign-In and Security (início de sessão e segurança) e depois App-Specific Passwords (senhas específicas de app), e crie uma com o nome MCPEmails. Use seu endereço completo do iCloud como nome de usuário.`,
        ],
        known_host: (label) => [
          `Vi que sua caixa do ${label} não conectou há pouco. O ${label} muitas vezes pede algo diferente da senha que você usa para entrar: uma senha própria da caixa de correio, uma senha de app ou o IMAP ativado nas configurações.`,
          `O botão abaixo abre a etapa de conexão com o ${label} já selecionado, e lá aparece o que verificar no ${label}.`,
        ],
        imap_disabled: (label) => [
          `Vi que sua caixa do ${label} não conectou há pouco. O ${label} nos informou que o acesso IMAP está desativado na sua caixa de correio, então nenhuma senha vai funcionar até ele ser ativado.`,
          `Ative o IMAP (às vezes chamado de acesso por outros apps de e-mail) nas configurações de e-mail do ${label} e tente de novo. Em uma conta de trabalho ou de escola, talvez um administrador precise fazer isso.`,
        ],
        consent_cancelled: (label) => [
          `Vi que a página de login do ${label} foi fechada antes de sua caixa de entrada ser conectada.`,
          `Essa página mostra o acesso que o MCPEmails pede para que seu app de IA possa ler, organizar e enviar e-mails quando você pedir. Você pode remover esse acesso quando quiser. Quando estiver pronto, comece de novo e aceite na página do ${label}.`,
        ],
        office365_basic_auth: () => [
          'Vi que sua caixa de correio do Microsoft 365 não conectou com senha. O Microsoft 365 bloqueia logins com senha vindos de apps como este, então o problema não era a senha em si.',
          'Use a opção do Outlook. Ela faz login direto na Microsoft, sem precisar digitar senha. Se a sua empresa precisa aprovar apps novos, a etapa de conexão traz um link para você enviar ao administrador de TI.',
        ],
        server_unreachable: () => [
          'Vi que o MCPEmails não conseguiu alcançar seu servidor de e-mail há pouco. Ele nunca respondeu.',
          'Normalmente o nome do servidor tem um erro de digitação, ou o servidor só aceita conexões de dentro da própria rede. Servidores de escolas, universidades e empresas costumam funcionar assim.',
          'Confira o nome do servidor nas páginas de ajuda do seu provedor e tente de novo. Se for um servidor de escola ou de trabalho que não permite apps externos, conectar outro endereço é o caminho mais rápido.',
        ],
        smtp_rejected: () => [
          'Vi que sua caixa de entrada ficou pela metade há pouco: a leitura dos e-mails funcionou, mas o login para envio foi recusado.',
          'Alguns provedores usam um login diferente para envio. Se por enquanto você só quer ler e organizar e-mails, abra Configurações avançadas na etapa de conexão e escolha Somente recebimento (IMAP).',
        ],
        generic_password: () => [
          'Vi que sua caixa de entrada não conectou há pouco: o servidor de e-mail recusou o login.',
          'Na maioria dos provedores, isso significa uma de duas coisas. Ou ele pede uma senha de app (que você cria nas configurações de segurança) em vez da senha que você usa para entrar, ou o nome de usuário não é o seu endereço de e-mail. Você pode informar outro nome de usuário em Configurações avançadas, na etapa de conexão.',
        ],
        generic: () => [
          'Vi que sua caixa de entrada não conectou ao MCPEmails há pouco.',
          'A etapa de conexão mostra o que deu errado na última tentativa. A maioria das falhas vem do tipo de senha ou de uma configuração no provedor de e-mail, e as duas coisas se resolvem rápido.',
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: 'seu app de IA' },
      subject: {
        not_linked: (client) => `Falta um passo para usar sua caixa de entrada no ${client}`,
        linked_no_call: (client) => `Faça sua primeira pergunta no ${client}`,
      },
      title: 'Sua caixa de entrada está pronta',
      cta: 'Abrir o painel',
      notLinked: (client) => [
        `Sua caixa de entrada está conectada ao MCPEmails, mas o ${client} ainda não está vinculado a ela.`,
        `Leva cerca de um minuto. O painel tem os passos para o ${client}.`,
      ],
      notLinkedOneClick: (client) => `Leva cerca de um minuto. O botão abaixo abre o ${client} com o MCPEmails já preenchido. Adicione e depois entre no MCPEmails quando o ${client} pedir.`,
      linkedNoCall: (client) => [
        `Sua caixa de entrada e o ${client} já estão conectados ao MCPEmails, mas nada foi perguntado ainda.`,
      ],
      toggle: {
        chatgpt: 'No ChatGPT, o MCPEmails precisa estar ativado no chat que você está usando. Abra um chat novo e ative o MCPEmails pelo menu +.',
        claude: 'No Claude, o MCPEmails precisa estar ativado no chat que você está usando. Abra um chat novo e ative o MCPEmails no menu de ferramentas do chat.',
        other: 'Verifique se o MCPEmails está ativado no chat que você está usando.',
      },
      tryLine: (prompt) => `Depois experimente: "${prompt}"`,
    },
  },

  ja: {
    lang: 'ja',
    greeting: 'こんにちは、Asgeirです。',
    replyLine: 'それでもうまくいかない場合は、このメールに返信してください。一緒に確認します。',
    footerNote: '返信はサポート用の受信トレイに届き、私自身が読んでいます。',
    unsubscribeReason: 'このメールは、MCPEmailsの設定を始めた方にお送りしています。',
    unsubscribeLink: 'このメールの配信を停止する',
    notAffected: 'アカウントと請求に関するお知らせは引き続き届きます。',
    textUnsubscribe: '配信停止',
    e1: {
      subject: (label) => (label ? `${label}とMCPEmailsの接続について` : '受信トレイとMCPEmailsの接続について'),
      title: '受信トレイを接続するには',
      cta: '接続ステップを開く',
      ctaMicrosoft: 'Microsoftで接続する',
      body: {
        gmail_app_password: () => [
          '先ほど、Gmailの受信トレイが接続できなかったようです。Gmailでは、このようなアプリから通常のGoogleパスワードは使えません。アプリ パスワードが必要で、その前に2段階認証プロセスを有効にする必要があります。',
          `1. 2段階認証プロセスを有効にする: ${PROVIDER_LINKS.googleTwoStep}`,
          `2. アプリ パスワードを作成する: ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. 16文字をMCPEmailsに貼り付ける。スペースが入っていても問題ありません。',
          '仕事用のGoogleアカウントでは、管理者が無効にしているためにアプリ パスワードのページが表示されないことがあります。その場合は管理者に許可してもらう必要があります。',
        ],
        yahoo_app_password: (label, link) => [
          `先ほど、${label}の受信トレイが接続できなかったようです。${label}では、このようなアプリから通常のパスワードは使えず、アプリ パスワードが必要です。`,
          `こちらで作成できます: ${link}。名前をMCPEmailsにして、接続ステップに貼り付けてください。`,
        ],
        icloud_app_password: () => [
          '先ほど、iCloudの受信トレイが接続できなかったようです。iCloudメールでは、ほかのアプリからApple Accountのパスワードは使えません。App用パスワードが必要です。',
          `${PROVIDER_LINKS.appleAccount} にアクセスし、Sign-In and Security（サインインとセキュリティ）、App-Specific Passwords（App用パスワード）の順に開いて、MCPEmailsという名前で作成してください。ユーザー名にはiCloudのメールアドレスを省略せずに入力します。`,
        ],
        known_host: (label) => [
          `先ほど、${label}の受信トレイが接続できなかったようです。${label}では、ログインに使うパスワードとは別のものが必要なことがよくあります。メールボックス専用のパスワード、アプリ パスワード、または設定でIMAPを有効にすることです。`,
          `下のボタンから、${label}が選択された状態で接続ステップが開きます。${label}で確認すべき点もそこに載っています。`,
        ],
        imap_disabled: (label) => [
          `先ほど、${label}の受信トレイが接続できなかったようです。${label}から、このメールボックスではIMAPアクセスが無効になっているとの応答がありました。有効にするまでは、どのパスワードでも接続できません。`,
          `${label}のメール設定でIMAP（ほかのメールアプリからのアクセス、と呼ばれることもあります）を有効にしてから、もう一度お試しください。仕事用や学校のアカウントでは、管理者による設定が必要な場合があります。`,
        ],
        consent_cancelled: (label) => [
          `受信トレイの接続が終わる前に、${label}のログインページが閉じられたようです。`,
          `このページには、MCPEmailsが求めるアクセス権限が表示されます。これにより、AIアプリがあなたの指示でメールを読み、整理し、送信できるようになります。このアクセスはいつでも取り消せます。準備ができたら、もう一度始めて${label}のページで承認してください。`,
        ],
        office365_basic_auth: () => [
          'Microsoft 365のメールボックスがパスワードで接続できなかったようです。Microsoft 365は、このようなアプリからのパスワードによるログインをブロックしています。パスワード自体に問題があったわけではありません。',
          '代わりにOutlookのオプションを使ってください。Microsoftに直接ログインするので、パスワードの入力は不要です。会社で新しいアプリの承認が必要な場合は、IT管理者に送るリンクが接続ステップに表示されます。',
        ],
        server_unreachable: () => [
          '先ほど、MCPEmailsがメールサーバーに接続できなかったようです。サーバーから応答がありませんでした。',
          'よくある原因は、サーバー名の入力ミスか、サーバーが自身のネットワーク内からの接続しか受け付けていないことです。学校、大学、企業のサーバーはそうなっていることがよくあります。',
          'プロバイダーのヘルプページでサーバー名を確認して、もう一度お試しください。外部アプリを許可していない学校や職場のサーバーであれば、別のアドレスを接続するほうが早く済みます。',
        ],
        smtp_rejected: () => [
          '先ほど、受信トレイの接続が途中で止まったようです。メールの読み込みはできましたが、送信用のログインが拒否されました。',
          'プロバイダーによっては、送信に別のログイン情報を使います。当面はメールの閲覧と整理だけでよければ、接続ステップで詳細設定を開き、受信のみ（IMAP）を選んでください。',
        ],
        generic_password: () => [
          '先ほど、受信トレイが接続できなかったようです。メールサーバーがログインを拒否しました。',
          'ほとんどのプロバイダーでは、原因は次のどちらかです。ログイン用のパスワードではなくアプリ パスワード（セキュリティ設定で作成するもの）が必要か、ユーザー名がメールアドレスとは異なるかです。別のユーザー名は、接続ステップの詳細設定で入力できます。',
        ],
        generic: () => [
          '先ほど、受信トレイがMCPEmailsに接続できなかったようです。',
          '接続ステップには、前回の試行で何がうまくいかなかったかが表示されます。失敗の多くはパスワードの種類かメールプロバイダー側の設定が原因で、どちらもすぐに直せます。',
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: 'お使いのAIアプリ' },
      subject: {
        not_linked: (client) => `あと1ステップで${client}から受信トレイを使えます`,
        linked_no_call: (client) => `${client}で最初の質問をしてみましょう`,
      },
      title: '受信トレイの準備ができました',
      cta: 'ダッシュボードを開く',
      notLinked: (client) => [
        `受信トレイはMCPEmailsに接続されていますが、${client}はまだ連携されていません。`,
        `1分ほどで終わります。${client}の手順はダッシュボードにあります。`,
      ],
      notLinkedOneClick: (client) => `1分ほどで終わります。下のボタンを押すと、MCPEmailsが入力済みの状態で${client}が開きます。追加したら、${client}に求められたときにMCPEmailsにログインしてください。`,
      linkedNoCall: (client) => [
        `受信トレイと${client}はどちらもMCPEmailsに接続されていますが、まだ何も質問されていません。`,
      ],
      toggle: {
        chatgpt: 'ChatGPTでは、使用中のチャットでMCPEmailsをオンにする必要があります。新しいチャットを開き、+メニューからMCPEmailsをオンにしてください。',
        claude: 'Claudeでは、使用中のチャットでMCPEmailsをオンにする必要があります。新しいチャットを開き、チャットのツールメニューでMCPEmailsをオンにしてください。',
        other: '使用中のチャットでMCPEmailsがオンになっているか確認してください。',
      },
      tryLine: (prompt) => `次に、たとえばこう聞いてみてください:「${prompt}」`,
    },
  },

  es: {
    lang: 'es',
    greeting: 'Hola, soy Asgeir.',
    replyLine: 'Si sigue sin funcionar, responde a este correo y lo miro contigo.',
    footerNote: 'Las respuestas llegan a nuestro buzón de soporte y las leo yo mismo.',
    unsubscribeReason: 'Recibes esto porque empezaste a configurar MCPEmails.',
    unsubscribeLink: 'Darte de baja de estos correos',
    notAffected: 'Los avisos de cuenta y facturación no se ven afectados.',
    textUnsubscribe: 'Darte de baja',
    e1: {
      subject: (label) => (label ? `Tu conexión de ${label} con MCPEmails` : 'La conexión de tu buzón con MCPEmails'),
      title: 'Conectar tu buzón',
      cta: 'Abrir el paso de conexión',
      ctaMicrosoft: 'Conectar con Microsoft',
      body: {
        gmail_app_password: () => [
          'He visto que tu buzón de Gmail no se conectó hace un rato. Gmail no acepta tu contraseña normal de Google desde apps como esta. Necesita una contraseña de aplicación, y para eso primero hay que activar la verificación en dos pasos.',
          `1. Activa la verificación en dos pasos: ${PROVIDER_LINKS.googleTwoStep}`,
          `2. Crea una contraseña de aplicación: ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. Pega las 16 letras en MCPEmails. Los espacios no importan.',
          'En una cuenta de Google del trabajo, la página de contraseñas de aplicación puede no aparecer porque un administrador la desactivó. En ese caso tu administrador tiene que permitirla.',
        ],
        yahoo_app_password: (label, link) => [
          `He visto que tu buzón de ${label} no se conectó hace un rato. ${label} rechaza tu contraseña normal en apps como esta y pide una contraseña de aplicación.`,
          `Puedes crear una aquí: ${link}. Ponle de nombre MCPEmails y pégala en el paso de conexión.`,
        ],
        icloud_app_password: () => [
          'He visto que tu buzón de iCloud no se conectó hace un rato. iCloud Mail no acepta la contraseña de tu cuenta de Apple desde otras apps. Necesita una contraseña específica para apps.',
          `Entra en ${PROVIDER_LINKS.appleAccount}, abre Inicio de sesión y seguridad y luego Contraseñas específicas para apps, y crea una llamada MCPEmails. Usa tu dirección completa de iCloud como nombre de usuario.`,
        ],
        known_host: (label) => [
          `He visto que tu buzón de ${label} no se conectó hace un rato. ${label} suele pedir algo distinto de la contraseña con la que inicias sesión: una contraseña propia del buzón, una contraseña de aplicación o IMAP activado en su configuración.`,
          `El botón de abajo abre el paso de conexión con ${label} ya elegido, y ahí se indica qué revisar en ${label}.`,
        ],
        imap_disabled: (label) => [
          `He visto que tu buzón de ${label} no se conectó hace un rato. ${label} nos dijo que el acceso IMAP está desactivado en tu buzón, así que ninguna contraseña funcionará hasta que lo actives.`,
          `Activa IMAP (a veces se llama acceso desde otras apps de correo) en la configuración de correo de ${label} y vuelve a intentarlo. En una cuenta del trabajo o de un centro educativo, puede que tenga que hacerlo un administrador.`,
        ],
        consent_cancelled: (label) => [
          `He visto que la página de inicio de sesión de ${label} se cerró antes de que tu buzón quedara conectado.`,
          `Esa página muestra el acceso que pide MCPEmails para que tu app de IA pueda leer, organizar y enviar correo cuando se lo pidas. Puedes retirar ese acceso cuando quieras. Cuando estés listo, empieza de nuevo y acepta en la página de ${label}.`,
        ],
        office365_basic_auth: () => [
          'He visto que tu buzón de Microsoft 365 no se conectó con contraseña. Microsoft 365 bloquea el inicio de sesión con contraseña desde apps como esta, así que el problema no era la contraseña.',
          'Usa la opción de Outlook. Inicia sesión directamente con Microsoft, sin escribir ninguna contraseña. Si tu empresa tiene que aprobar las apps nuevas, el paso de conexión te da un enlace para enviar a tu administrador de TI.',
        ],
        server_unreachable: () => [
          'He visto que MCPEmails no pudo llegar a tu servidor de correo hace un rato. Nunca respondió.',
          'Normalmente hay una errata en el nombre del servidor, o el servidor solo acepta conexiones desde su propia red. Los servidores de colegios, universidades y empresas suelen funcionar así.',
          'Revisa el nombre del servidor en las páginas de ayuda de tu proveedor y vuelve a intentarlo. Si es un servidor de estudios o de trabajo que no admite apps externas, lo más rápido es conectar otra dirección.',
        ],
        smtp_rejected: () => [
          'He visto que tu buzón se quedó a medias hace un rato: la lectura del correo funcionó, pero se rechazó el inicio de sesión para enviar.',
          'Algunos proveedores usan un inicio de sesión distinto para enviar. Si por ahora solo quieres leer y organizar el correo, abre Configuración avanzada en el paso de conexión y elige Solo recibir (IMAP).',
        ],
        generic_password: () => [
          'He visto que tu buzón no se conectó hace un rato: el servidor de correo rechazó el inicio de sesión.',
          'Con la mayoría de los proveedores eso significa una de dos cosas. O pide una contraseña de aplicación (una que creas en su configuración de seguridad) en lugar de la contraseña con la que inicias sesión, o el nombre de usuario no es tu dirección de correo. Puedes escribir otro nombre de usuario en Configuración avanzada, en el paso de conexión.',
        ],
        generic: () => [
          'He visto que tu buzón no se conectó a MCPEmails hace un rato.',
          'El paso de conexión muestra qué falló en el último intento. La mayoría de los fallos se deben al tipo de contraseña o a un ajuste del proveedor de correo, y las dos cosas se arreglan rápido.',
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: 'tu app de IA' },
      subject: {
        not_linked: (client) => `Te queda un paso para usar tu buzón en ${client}`,
        linked_no_call: (client) => `Haz tu primera pregunta en ${client}`,
      },
      title: 'Tu buzón está listo',
      cta: 'Abrir el panel',
      notLinked: (client) => [
        `Tu buzón está conectado a MCPEmails, pero todavía no has vinculado ${client}.`,
        `Se tarda un minuto más o menos. En el panel están los pasos para ${client}.`,
      ],
      notLinkedOneClick: (client) => `Se tarda un minuto más o menos. El botón de abajo abre ${client} con MCPEmails ya rellenado. Añádelo e inicia sesión en MCPEmails cuando ${client} te lo pida.`,
      linkedNoCall: (client) => [
        `Tu buzón y ${client} ya están conectados a MCPEmails, pero todavía no se ha preguntado nada.`,
      ],
      toggle: {
        chatgpt: 'En ChatGPT, MCPEmails tiene que estar activado en el chat que usas. Abre un chat nuevo, activa MCPEmails desde el menú +.',
        claude: 'En Claude, MCPEmails tiene que estar activado en el chat que usas. Abre un chat nuevo, activa MCPEmails en el menú de herramientas del chat.',
        other: 'Comprueba que MCPEmails está activado en el chat que usas.',
      },
      tryLine: (prompt) => `Prueba por ejemplo: «${prompt}»`,
    },
  },

  fr: {
    lang: 'fr',
    greeting: "Bonjour, c'est Asgeir.",
    replyLine: 'Si ça ne fonctionne toujours pas, répondez à cet e-mail et je regarderai avec vous.',
    footerNote: 'Les réponses arrivent dans notre boîte de support, et je les lis moi-même.',
    unsubscribeReason: 'Vous recevez cet e-mail parce que vous avez commencé à configurer MCPEmails.',
    unsubscribeLink: 'Se désinscrire de ces e-mails',
    notAffected: 'Les avis liés au compte et à la facturation ne sont pas concernés.',
    textUnsubscribe: 'Se désinscrire',
    e1: {
      subject: (label) => (label ? `Votre connexion ${label} à MCPEmails` : 'La connexion de votre boîte mail à MCPEmails'),
      title: 'Connecter votre boîte mail',
      cta: "Ouvrir l'étape de connexion",
      ctaMicrosoft: 'Se connecter avec Microsoft',
      body: {
        gmail_app_password: () => [
          "J'ai vu que votre boîte Gmail ne s'est pas connectée tout à l'heure. Gmail n'accepte pas votre mot de passe Google habituel depuis des applications comme celle-ci. Il faut un mot de passe d'application, et pour cela la validation en deux étapes doit d'abord être activée.",
          `1. Activez la validation en deux étapes : ${PROVIDER_LINKS.googleTwoStep}`,
          `2. Créez un mot de passe d'application : ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. Collez les 16 lettres dans MCPEmails. Les espaces ne posent pas de problème.',
          "Sur un compte Google professionnel, la page des mots de passe d'application peut être absente parce qu'un administrateur l'a désactivée. Votre administrateur doit alors l'autoriser.",
        ],
        yahoo_app_password: (label, link) => [
          `J'ai vu que votre boîte ${label} ne s'est pas connectée tout à l'heure. ${label} refuse votre mot de passe habituel dans des applications comme celle-ci et demande un mot de passe d'application.`,
          `Vous pouvez en créer un ici : ${link}. Nommez-le MCPEmails, puis collez-le dans l'étape de connexion.`,
        ],
        icloud_app_password: () => [
          "J'ai vu que votre boîte iCloud ne s'est pas connectée tout à l'heure. iCloud Mail n'accepte pas le mot de passe de votre compte Apple depuis d'autres applications. Il faut un mot de passe pour app.",
          `Allez sur ${PROVIDER_LINKS.appleAccount}, ouvrez Connexion et sécurité, puis Mots de passe pour app, et créez-en un nommé MCPEmails. Utilisez votre adresse iCloud complète comme nom d'utilisateur.`,
        ],
        known_host: (label) => [
          `J'ai vu que votre boîte ${label} ne s'est pas connectée tout à l'heure. ${label} demande souvent autre chose que le mot de passe avec lequel vous vous connectez : un mot de passe propre à la boîte mail, un mot de passe d'application, ou IMAP activé dans ses réglages.`,
          `Le bouton ci-dessous ouvre l'étape de connexion avec ${label} déjà choisi, et indique quoi vérifier chez ${label}.`,
        ],
        imap_disabled: (label) => [
          `J'ai vu que votre boîte ${label} ne s'est pas connectée tout à l'heure. ${label} nous a indiqué que l'accès IMAP est désactivé pour votre boîte : aucun mot de passe ne fonctionnera tant qu'il ne sera pas activé.`,
          `Activez IMAP (parfois appelé accès depuis d'autres logiciels de messagerie) dans les réglages de messagerie de ${label}, puis réessayez. Sur un compte professionnel ou scolaire, un administrateur devra peut-être le faire.`,
        ],
        consent_cancelled: (label) => [
          `J'ai vu que la page de connexion ${label} a été fermée avant que votre boîte ne soit connectée.`,
          `Cette page indique l'accès que demande MCPEmails, pour que votre application d'IA puisse lire, classer et envoyer des e-mails quand vous le lui demandez. Vous pouvez retirer cet accès à tout moment. Quand vous êtes prêt, recommencez et acceptez sur la page ${label}.`,
        ],
        office365_basic_auth: () => [
          "J'ai vu que votre boîte Microsoft 365 ne s'est pas connectée avec un mot de passe. Microsoft 365 bloque les connexions par mot de passe depuis des applications comme celle-ci : le mot de passe lui-même n'était donc pas en cause.",
          "Utilisez plutôt l'option Outlook. Elle se connecte directement chez Microsoft, sans mot de passe à saisir. Si votre entreprise doit approuver les nouvelles applications, l'étape de connexion vous donne un lien à transmettre à votre service informatique.",
        ],
        server_unreachable: () => [
          "J'ai vu que MCPEmails n'a pas pu joindre votre serveur de messagerie tout à l'heure. Il n'a jamais répondu.",
          "Le plus souvent, le nom du serveur contient une faute de frappe, ou le serveur n'accepte que les connexions venant de son propre réseau. Les serveurs des établissements scolaires, des universités et des entreprises fonctionnent souvent ainsi.",
          "Vérifiez le nom du serveur dans l'aide de votre fournisseur et réessayez. S'il s'agit d'un serveur scolaire ou professionnel qui n'accepte pas les applications extérieures, le plus rapide est de connecter une autre adresse.",
        ],
        smtp_rejected: () => [
          "J'ai vu que votre boîte s'est arrêtée à mi-chemin tout à l'heure : la lecture des e-mails a fonctionné, mais la connexion pour l'envoi a été refusée.",
          "Certains fournisseurs utilisent un identifiant différent pour l'envoi. Si vous voulez seulement lire et classer vos e-mails pour l'instant, ouvrez Paramètres avancés dans l'étape de connexion et choisissez Réception uniquement (IMAP).",
        ],
        generic_password: () => [
          "J'ai vu que votre boîte ne s'est pas connectée tout à l'heure : le serveur de messagerie a refusé la connexion.",
          "Chez la plupart des fournisseurs, cela veut dire l'une de deux choses. Soit il demande un mot de passe d'application (que vous créez dans ses réglages de sécurité) au lieu du mot de passe avec lequel vous vous connectez, soit l'identifiant n'est pas votre adresse e-mail. Vous pouvez saisir un autre identifiant dans Paramètres avancés, à l'étape de connexion.",
        ],
        generic: () => [
          "J'ai vu que votre boîte ne s'est pas connectée à MCPEmails tout à l'heure.",
          "L'étape de connexion montre ce qui a échoué lors du dernier essai. La plupart des échecs viennent du type de mot de passe ou d'un réglage chez le fournisseur de messagerie, et les deux se corrigent vite.",
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: "votre application d'IA" },
      subject: {
        not_linked: (client) => `Plus qu'une étape pour utiliser votre boîte dans ${client}`,
        linked_no_call: (client) => `Posez votre première question dans ${client}`,
      },
      title: 'Votre boîte mail est prête',
      cta: 'Ouvrir le tableau de bord',
      notLinked: (client) => [
        `Votre boîte est connectée à MCPEmails, mais le lien avec ${client} n'est pas encore fait.`,
        `Cela prend environ une minute. Le tableau de bord indique les étapes pour ${client}.`,
      ],
      notLinkedOneClick: (client) => `Cela prend environ une minute. Le bouton ci-dessous ouvre ${client} avec MCPEmails déjà rempli. Ajoutez-le, puis connectez-vous à MCPEmails quand ${client} vous le demande.`,
      linkedNoCall: (client) => [
        `Votre boîte et ${client} sont tous les deux connectés à MCPEmails, mais aucune question n'a encore été posée.`,
      ],
      toggle: {
        chatgpt: "Dans ChatGPT, MCPEmails doit être activé dans la conversation que vous utilisez. Ouvrez une nouvelle conversation, activez MCPEmails depuis le menu +.",
        claude: "Dans Claude, MCPEmails doit être activé dans la conversation que vous utilisez. Ouvrez une nouvelle conversation, activez MCPEmails dans le menu des outils de la conversation.",
        other: 'Vérifiez que MCPEmails est activé dans la conversation que vous utilisez.',
      },
      tryLine: (prompt) => `Essayez par exemple : « ${prompt} »`,
    },
  },

  zh: {
    lang: 'zh',
    greeting: '你好，我是 Asgeir。',
    replyLine: '如果还是不行，直接回复这封邮件，我会和你一起看看。',
    footerNote: '回复会发到我们的客服邮箱，我会亲自看。',
    unsubscribeReason: '你收到这封邮件，是因为你开始设置 MCPEmails。',
    unsubscribeLink: '退订这类邮件',
    notAffected: '账户和账单通知不受影响。',
    textUnsubscribe: '退订',
    colon: '：',
    e1: {
      subject: (label) => (label ? `${zhHost(label)} 还没有连接到 MCPEmails` : '你的邮箱还没有连接到 MCPEmails'),
      title: '把邮箱连接上',
      cta: '打开连接步骤',
      ctaMicrosoft: '使用 Microsoft 连接',
      body: {
        gmail_app_password: () => [
          '我看到你的 Gmail 邮箱刚才没有连接上。Gmail 不接受这类应用用你平时的 Google 密码登录，需要应用专用密码，而创建它之前要先开启两步验证。',
          `1. 开启两步验证：${PROVIDER_LINKS.googleTwoStep}`,
          `2. 创建应用专用密码：${PROVIDER_LINKS.googleAppPasswords}`,
          '3. 把这 16 个字母粘贴到 MCPEmails。带空格也没关系。',
          '如果是公司的 Google 账户，可能找不到应用专用密码页面，因为管理员把它关闭了。这种情况需要管理员开启。',
        ],
        yahoo_app_password: (label, link) => [
          `我看到你的 ${zhBox(label)}刚才没有连接上。${zhHost(label)} 不接受这类应用用你平时的密码登录，需要应用专用密码。`,
          `可以在这里创建：${link}。把它命名为 MCPEmails，然后粘贴到连接步骤里。`,
        ],
        icloud_app_password: () => [
          '我看到你的 iCloud 邮箱刚才没有连接上。iCloud 邮件不接受其他应用用你的 Apple 账户密码登录，需要 App 专用密码。',
          `前往 ${PROVIDER_LINKS.appleAccount}，打开“登录与安全”，再打开“App 专用密码”，创建一个名为 MCPEmails 的密码。用户名请填写完整的 iCloud 邮箱地址。`,
        ],
        known_host: (label) => [
          `我看到你的 ${zhBox(label)}刚才没有连接上。${zhHost(label)} 要的往往不是你平时的登录密码，而是单独的邮箱密码、应用专用密码（有的邮箱叫授权码），或者要先在设置里开启 IMAP。`,
          `点击下面的按钮会打开连接步骤，并且已经选好 ${zhHost(label)}，里面列出了需要检查的几项。`,
        ],
        imap_disabled: (label) => [
          `我看到你的 ${zhBox(label)}刚才没有连接上。${zhHost(label)} 告诉我们，你的邮箱没有开启 IMAP，开启之前用什么密码都连不上。`,
          `请在 ${zhHost(label)} 的邮箱设置里开启 IMAP（有时叫“允许其他邮件客户端访问”），然后再试一次。如果是公司或学校的账户，可能需要管理员来开启。`,
        ],
        consent_cancelled: (label) => [
          `我看到 ${zhHost(label)} 的登录页面在邮箱连接完成之前就关闭了。`,
          `那个页面列出了 MCPEmails 申请的权限，有了这些权限，你的 AI 应用才能按你的要求读取、整理和发送邮件。这些权限可以随时撤销。准备好之后，请重新开始，并在 ${zhHost(label)} 的页面上同意。`,
        ],
        office365_basic_auth: () => [
          '我看到你的 Microsoft 365 邮箱没能用密码连接上。Microsoft 365 不允许这类应用用密码登录，所以问题不在密码本身。',
          '请改用 Outlook 选项。它直接通过 Microsoft 登录，不用输入密码。如果你的公司要求新应用先经过批准，连接步骤会给你一个链接，可以发给 IT 管理员。',
        ],
        server_unreachable: () => [
          '我看到 MCPEmails 刚才没能连上你的邮件服务器，服务器一直没有响应。',
          '常见的原因是服务器名称拼错了，或者服务器只接受内部网络的连接。学校和公司的服务器经常是这样。',
          '请到邮箱服务商的帮助页面核对服务器名称，然后再试一次。如果是不允许外部应用访问的学校或公司服务器，换一个邮箱地址连接会更快。',
        ],
        smtp_rejected: () => [
          '我看到你的邮箱刚才只连接了一半：读取邮件没问题，但发信用的登录被服务器拒绝了。',
          '有些邮箱服务商发信时用的是另一套登录信息。如果暂时只想读取和整理邮件，可以在连接步骤里打开“高级设置”，选择“只收信（IMAP）”。',
        ],
        generic_password: () => [
          '我看到你的邮箱刚才没有连接上：邮件服务器拒绝了登录。',
          '对大多数邮箱服务商来说，原因有两种：一是它要的是应用专用密码或授权码（在邮箱的安全设置里生成），而不是你平时的登录密码；二是登录名不是你的邮箱地址。登录名可以在连接步骤的“高级设置”里另外填写。',
        ],
        generic: () => [
          '我看到你的邮箱刚才没有连接到 MCPEmails。',
          '连接步骤里会显示上一次是哪里出了问题。大多数失败都和密码的类型或邮箱服务商那边的某项设置有关，两种情况都很快就能解决。',
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: '你的 AI 应用' },
      subject: {
        not_linked: (client) => zhClient('只差一步，就能在 {c} 中使用你的邮箱', client),
        linked_no_call: (client) => zhClient('在 {c} 中问第一个问题试试', client),
      },
      title: '邮箱已经准备好了',
      cta: '打开控制台',
      notLinked: (client) => [
        zhClient('你的邮箱已经连接到 MCPEmails，但 {c} 还没有连接上。', client),
        zhClient('大约一分钟就能完成。控制台里有 {c} 的操作步骤。', client),
      ],
      notLinkedOneClick: (client) =>
        zhClient('大约一分钟就能完成。点击下面的按钮会打开 {c}，MCPEmails 的信息已经填好。添加之后，{c} 提示时再登录 MCPEmails。', client),
      linkedNoCall: (client) => [
        zhClient('你的邮箱和 {c} 都已经连接到 MCPEmails，但还没有问过任何问题。', client),
      ],
      toggle: {
        chatgpt: '在 ChatGPT 里，MCPEmails 需要在你正在用的对话中开启。请新建对话，在 + 菜单里开启 MCPEmails。',
        claude: '在 Claude 里，MCPEmails 需要在你正在用的对话中开启。请新建对话，在对话的工具菜单里开启 MCPEmails。',
        other: '请确认你正在用的对话里已经开启 MCPEmails。',
      },
      tryLine: (prompt) => `然后试试：“${prompt}”`,
    },
  },

  it: {
    lang: 'it',
    greeting: 'Ciao, sono Asgeir.',
    replyLine: 'Se ancora non funziona, rispondi a questa email e lo guardiamo insieme.',
    footerNote: 'Le risposte arrivano alla nostra casella di assistenza, e le leggo io.',
    unsubscribeReason: 'Ricevi questa email perché hai iniziato a configurare MCPEmails.',
    unsubscribeLink: "Annulla l'iscrizione a queste email",
    notAffected: "Gli avvisi sull'account e sulla fatturazione non cambiano.",
    textUnsubscribe: "Annulla l'iscrizione",
    e1: {
      subject: (label) => (label ? `Il collegamento di ${label} a MCPEmails` : 'Il collegamento della tua casella a MCPEmails'),
      title: 'Colleghiamo la tua casella',
      cta: 'Apri il passaggio di collegamento',
      ctaMicrosoft: 'Collega con Microsoft',
      body: {
        gmail_app_password: () => [
          'Ho visto che prima la tua casella Gmail non si è collegata. Gmail non accetta la tua normale password di Google da app come questa. Vuole una password per le app, e per crearla deve essere attiva la verifica in due passaggi.',
          `1. Attiva la verifica in due passaggi: ${PROVIDER_LINKS.googleTwoStep}`,
          `2. Crea una password per le app: ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. Incolla le 16 lettere in MCPEmails. Gli spazi non danno problemi.',
          "Con un account Google di lavoro la pagina delle password per le app può mancare perché un amministratore l'ha disattivata. In quel caso deve consentirla il tuo amministratore.",
        ],
        yahoo_app_password: (label, link) => [
          `Ho visto che prima la tua casella ${label} non si è collegata. ${label} rifiuta la tua normale password da app come questa e vuole invece una password per le app.`,
          `Puoi crearne una qui: ${link}. Chiamala MCPEmails, poi incollala nel passaggio di collegamento.`,
        ],
        icloud_app_password: () => [
          "Ho visto che prima la tua casella iCloud non si è collegata. iCloud Mail non accetta la password del tuo Apple Account da altre app. Vuole una password specifica per l'app.",
          `Vai su ${PROVIDER_LINKS.appleAccount}, apri Accesso e sicurezza, poi Password specifiche per le app, e creane una chiamata MCPEmails. Come nome utente usa il tuo indirizzo iCloud completo.`,
        ],
        known_host: (label) => [
          `Ho visto che prima la tua casella ${label} non si è collegata. ${label} spesso vuole qualcosa di diverso dalla password con cui accedi: una password separata per la casella, una password per le app, oppure l'IMAP attivato nelle impostazioni.`,
          `Il pulsante qui sotto apre il passaggio di collegamento con ${label} già selezionato, e lì trovi che cosa controllare per ${label}.`,
        ],
        imap_disabled: (label) => [
          `Ho visto che prima la tua casella ${label} non si è collegata. ${label} ci ha risposto che l'accesso IMAP è disattivato per la tua casella, quindi nessuna password può funzionare finché non lo attivi.`,
          `Attiva l'IMAP (a volte si chiama accesso da altre app di posta) nelle impostazioni di posta di ${label}, poi riprova. Con un account di lavoro o scolastico potrebbe doverlo fare un amministratore.`,
        ],
        consent_cancelled: (label) => [
          `Ho visto che la pagina di accesso di ${label} è stata chiusa prima che la tua casella si collegasse.`,
          `Quella pagina elenca gli accessi che MCPEmails richiede, così la tua app AI può leggere, organizzare e inviare la posta quando glielo chiedi. Puoi revocare l'accesso in qualsiasi momento. Quando vuoi, ricomincia e accetta nella pagina di ${label}.`,
        ],
        office365_basic_auth: () => [
          'Ho visto che la tua casella Microsoft 365 non si è collegata con la password. Microsoft 365 blocca gli accessi con password da app come questa, quindi il problema non era la password.',
          "Usa invece l'opzione Outlook. Accede direttamente con Microsoft, senza password da digitare. Se la tua azienda deve approvare le nuove app, il passaggio di collegamento ti dà un link da inviare al tuo amministratore IT.",
        ],
        server_unreachable: () => [
          'Ho visto che prima MCPEmails non è riuscito a raggiungere il tuo server di posta. Non ha mai risposto.',
          "Di solito c'è un errore di battitura nel nome del server, oppure il server accetta solo connessioni dall'interno della propria rete. I server di scuole, università e aziende spesso funzionano così.",
          'Controlla il nome del server nelle pagine di aiuto del tuo provider e riprova. Se è un server scolastico o aziendale che non ammette app esterne, si fa prima a collegare un altro indirizzo.',
        ],
        smtp_rejected: () => [
          "Ho visto che prima la tua casella si è fermata a metà: la lettura della posta funzionava, ma l'accesso per l'invio è stato rifiutato.",
          "Alcuni provider usano credenziali diverse per l'invio. Se per ora vuoi solo leggere e organizzare la posta, apri Impostazioni avanzate nel passaggio di collegamento e scegli Solo ricezione (IMAP).",
        ],
        generic_password: () => [
          "Ho visto che prima la tua casella non si è collegata: il server di posta ha rifiutato l'accesso.",
          'Con la maggior parte dei provider i casi sono due. O vuole una password per le app (che crei nelle sue impostazioni di sicurezza) al posto della password con cui accedi, oppure il nome utente non è il tuo indirizzo email. Puoi inserire un nome utente diverso in Impostazioni avanzate, nel passaggio di collegamento.',
        ],
        generic: () => [
          'Ho visto che prima la tua casella non si è collegata a MCPEmails.',
          "Il passaggio di collegamento mostra che cosa è andato storto all'ultimo tentativo. Quasi sempre dipende dal tipo di password o da un'impostazione del provider di posta, e in entrambi i casi si risolve in fretta.",
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: 'la tua app AI' },
      subject: {
        not_linked: (client) => `Manca un passaggio per usare la tua casella con ${client}`,
        linked_no_call: (client) => `Prova la tua prima domanda con ${client}`,
      },
      title: 'La tua casella è pronta',
      cta: 'Apri la dashboard',
      notLinked: (client) => [
        `La tua casella è collegata a MCPEmails, ma manca ancora il collegamento con ${client}.`,
        `Ci vuole circa un minuto. Nella dashboard trovi i passaggi per ${client}.`,
      ],
      notLinkedOneClick: (client) => `Ci vuole circa un minuto. Il pulsante qui sotto apre ${client} con i dati di MCPEmails già inseriti. Aggiungilo, poi accedi a MCPEmails quando ${client} te lo chiede.`,
      linkedNoCall: (client) => [
        `MCPEmails è già collegato sia con la tua casella sia con ${client}, ma finora non è arrivata nessuna richiesta.`,
      ],
      toggle: {
        chatgpt: 'In ChatGPT, MCPEmails deve essere attivato nella chat che stai usando. Apri una nuova chat e attiva MCPEmails dal menu +.',
        claude: 'In Claude, MCPEmails deve essere attivato nella chat che stai usando. Apri una nuova chat e attiva MCPEmails nel menu degli strumenti della chat.',
        other: 'Controlla che MCPEmails sia attivato nella chat che stai usando.',
      },
      tryLine: (prompt) => `Poi prova: «${prompt}»`,
    },
  },

  ko: {
    lang: 'ko',
    greeting: '안녕하세요, Asgeir입니다.',
    replyLine: '그래도 해결되지 않으면 이 메일에 답장해 주세요. 함께 살펴보겠습니다.',
    footerNote: '답장은 고객 지원 메일함으로 전달되며, 제가 직접 읽습니다.',
    unsubscribeReason: 'MCPEmails 설정을 시작하셔서 이 메일을 보내드립니다.',
    unsubscribeLink: '이 메일 수신 거부',
    notAffected: '계정 및 결제 관련 안내에는 영향이 없습니다.',
    textUnsubscribe: '수신 거부',
    e1: {
      subject: (label) => (label ? `${label} 메일함을 MCPEmails에 연결하기` : '메일함을 MCPEmails에 연결하기'),
      title: '메일함을 연결해 볼까요',
      cta: '연결 단계 열기',
      ctaMicrosoft: 'Microsoft로 연결',
      body: {
        gmail_app_password: () => [
          '앞서 Gmail 메일함이 연결되지 않은 것을 확인했습니다. Gmail은 이런 앱에서 일반 Google 비밀번호를 받아 주지 않습니다. 대신 앱 비밀번호가 필요하며, 앱 비밀번호를 만들려면 2단계 인증이 켜져 있어야 합니다.',
          `1. 2단계 인증 켜기: ${PROVIDER_LINKS.googleTwoStep}`,
          `2. 앱 비밀번호 만들기: ${PROVIDER_LINKS.googleAppPasswords}`,
          '3. 16자리 문자를 MCPEmails에 붙여 넣으세요. 공백이 있어도 괜찮습니다.',
          '회사 Google 계정에서는 관리자가 기능을 꺼 두어 앱 비밀번호 페이지가 보이지 않을 수 있습니다. 그런 경우에는 관리자가 허용해 주어야 합니다.',
        ],
        yahoo_app_password: (label, link) => [
          `앞서 ${label} 메일함이 연결되지 않은 것을 확인했습니다. ${label}에서는 이런 앱에서 일반 비밀번호를 받아 주지 않으며, 대신 앱 비밀번호가 필요합니다.`,
          `여기에서 만들 수 있습니다: ${link}. 이름은 MCPEmails로 정한 다음 연결 단계에 붙여 넣으세요.`,
        ],
        icloud_app_password: () => [
          '앞서 iCloud 메일함이 연결되지 않은 것을 확인했습니다. iCloud Mail은 다른 앱에서 Apple 계정 암호를 받아 주지 않습니다. 대신 앱 암호가 필요합니다.',
          `${PROVIDER_LINKS.appleAccount}에 접속해 로그인 및 보안, 앱 암호 순서로 연 다음 MCPEmails라는 이름으로 하나 만드세요. 사용자 이름에는 iCloud 주소 전체를 입력하세요.`,
        ],
        known_host: (label) => [
          `앞서 ${label} 메일함이 연결되지 않은 것을 확인했습니다. ${label}에서는 로그인할 때 쓰는 비밀번호가 아닌 다른 것을 요구하는 경우가 많습니다. 메일함 전용 비밀번호나 앱 비밀번호가 필요하거나, 설정에서 IMAP을 켜야 할 수 있습니다.`,
          `아래 버튼을 누르면 ${label} 항목이 미리 선택된 연결 단계가 열리며, 무엇을 확인해야 하는지 그곳에 안내되어 있습니다.`,
        ],
        imap_disabled: (label) => [
          `앞서 ${label} 메일함이 연결되지 않은 것을 확인했습니다. ${label} 서버가 이 메일함의 IMAP 접근이 꺼져 있다고 응답했습니다. IMAP을 켜기 전에는 어떤 비밀번호로도 연결되지 않습니다.`,
          `${label} 메일 설정에서 IMAP(다른 메일 앱에서의 접근이라고 표시되기도 합니다)을 켠 다음 다시 시도해 주세요. 회사나 학교 계정이라면 관리자가 켜 주어야 할 수 있습니다.`,
        ],
        consent_cancelled: (label) => [
          `메일함이 연결되기 전에 ${label} 로그인 페이지가 닫힌 것을 확인했습니다.`,
          `그 페이지에는 MCPEmails가 요청하는 권한이 나열되어 있습니다. 요청하실 때 AI 앱이 메일을 읽고, 정리하고, 보낼 수 있도록 하기 위한 권한입니다. 접근 권한은 언제든지 철회하실 수 있습니다. 준비되시면 다시 시작해 ${label} 페이지에서 동의해 주세요.`,
        ],
        office365_basic_auth: () => [
          'Microsoft 365 메일함이 비밀번호로 연결되지 않은 것을 확인했습니다. Microsoft 365는 이런 앱의 비밀번호 로그인을 차단하므로, 비밀번호가 틀려서 생긴 문제가 아닙니다.',
          '대신 Outlook 옵션을 사용해 주세요. 비밀번호를 입력하지 않고 Microsoft로 바로 로그인합니다. 회사에서 새 앱을 승인해야 하는 경우에는 연결 단계에서 IT 관리자에게 보낼 링크를 받으실 수 있습니다.',
        ],
        server_unreachable: () => [
          '앞서 MCPEmails가 메일 서버에 연결하지 못한 것을 확인했습니다. 서버에서 응답이 전혀 없었습니다.',
          '대개 서버 이름에 오타가 있거나, 서버가 자체 네트워크 안에서 오는 연결만 받는 경우입니다. 학교, 대학, 회사 서버가 흔히 그렇습니다.',
          '이메일 서비스의 도움말에서 서버 이름을 확인한 뒤 다시 시도해 주세요. 외부 앱을 허용하지 않는 학교나 회사 서버라면 다른 주소를 연결하는 편이 빠릅니다.',
        ],
        smtp_rejected: () => [
          '앞서 메일함 연결이 중간에 멈춘 것을 확인했습니다. 메일 읽기는 작동했지만 발송용 로그인이 거부되었습니다.',
          '일부 이메일 서비스는 발송에 다른 로그인 정보를 사용합니다. 우선 메일을 읽고 정리하는 것만 필요하시면 연결 단계에서 고급 설정을 열고 수신 전용(IMAP)을 선택하세요.',
        ],
        generic_password: () => [
          '앞서 메일함이 연결되지 않은 것을 확인했습니다. 메일 서버가 로그인을 거부했습니다.',
          '대부분의 이메일 서비스에서는 둘 중 하나입니다. 로그인할 때 쓰는 비밀번호 대신 앱 비밀번호(보안 설정에서 만듭니다)가 필요하거나, 사용자 이름이 이메일 주소와 다른 경우입니다. 사용자 이름은 연결 단계의 고급 설정에서 따로 입력하실 수 있습니다.',
        ],
        generic: () => [
          '앞서 메일함이 MCPEmails에 연결되지 않은 것을 확인했습니다.',
          '연결 단계에서 마지막 시도에 무엇이 잘못되었는지 확인하실 수 있습니다. 대부분은 비밀번호 종류나 이메일 서비스의 설정 문제이며, 어느 쪽이든 금방 해결됩니다.',
        ],
      },
    },
    e2: {
      clientName: { chatgpt: 'ChatGPT', claude: 'Claude', other: '사용 중인 AI 앱' },
      subject: {
        not_linked: (client) => `${client}에서 메일함을 쓰려면 한 단계가 남았습니다`,
        linked_no_call: (client) => `${client}에서 첫 요청을 해 보세요`,
      },
      title: '메일함이 준비되었습니다',
      cta: '대시보드 열기',
      notLinked: (client) => [
        `메일함은 MCPEmails에 연결되었지만 ${client} 연결이 아직 남아 있습니다.`,
        `1분 정도면 됩니다. 대시보드에 ${client} 연결 방법이 안내되어 있습니다.`,
      ],
      notLinkedOneClick: (client) => `1분 정도면 됩니다. 아래 버튼을 누르면 MCPEmails 정보가 미리 입력된 상태로 ${client} 화면이 열립니다. 추가한 다음 ${client}에서 요청하면 MCPEmails에 로그인하세요.`,
      linkedNoCall: (client) => [
        `MCPEmails는 이미 메일함과 ${client} 양쪽에 연결되어 있지만, 아직 들어온 요청이 없습니다.`,
      ],
      toggle: {
        chatgpt: 'ChatGPT에서는 사용 중인 채팅에서 MCPEmails를 켜야 합니다. 새 채팅을 열고 + 메뉴에서 MCPEmails를 켜세요.',
        claude: 'Claude에서는 사용 중인 채팅에서 MCPEmails를 켜야 합니다. 새 채팅을 열고 채팅의 도구 메뉴에서 MCPEmails를 켜세요.',
        other: '사용 중인 채팅에서 MCPEmails가 켜져 있는지 확인하세요.',
      },
      tryLine: (prompt) => `그다음 이렇게 요청해 보세요: "${prompt}"`,
    },
  },
};

/** Exported for the tests, which check every locale for banned wording. */
export function helpCopy(locale: HelpLocale): Copy {
  return COPY[locale];
}

export function starterPrompt(locale: HelpLocale): string {
  return STARTER_PROMPT[locale];
}

// ---------------------------------------------------------------------------
// HTML shell: same markup and colours as abandoned-checkout-templates.ts
// ---------------------------------------------------------------------------

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Escape, then make bare https URLs clickable. Only our own fixed URLs appear. */
function linkify(text: string): string {
  return escapeHtml(text).replace(
    /https:\/\/[A-Za-z0-9./_-]+[A-Za-z0-9/]/g,
    (url) => `<a href="${url}" style="color:#2563eb;">${url}</a>`,
  );
}

function p(text: string): string {
  return `<p style="margin:0 0 16px;font-size:15px;color:#334155;line-height:1.6;">${linkify(text)}</p>`;
}

function shell(o: {
  lang: string;
  title: string;
  html: string;
  ctaUrl: string;
  ctaLabel: string;
  footerNote: string;
  unsubscribeUrl: string;
  unsubscribeReason: string;
  unsubscribeLink: string;
  notAffected: string;
  /** The full stop after the unsubscribe link: "." or "。". */
  stop: string;
}): string {
  return `<!DOCTYPE html>
<html lang="${escapeHtml(o.lang)}">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(o.title)}</title>
</head>
<body style="margin:0;padding:0;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.08);">
          <tr>
            <td style="background:#0f172a;padding:28px 40px;">
              <span style="color:#ffffff;font-size:18px;font-weight:700;letter-spacing:-0.3px;">MCPEmails</span>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 40px 8px;">
              <p style="margin:0 0 18px;font-size:22px;font-weight:700;color:#0f172a;letter-spacing:-0.3px;">
                ${escapeHtml(o.title)}
              </p>
              ${o.html}
              <table cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
                <tr>
                  <td style="background:#0f172a;border-radius:8px;">
                    <a href="${escapeHtml(o.ctaUrl)}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;">
                      ${escapeHtml(o.ctaLabel)}
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e2e8f0;">
              <p style="margin:0;font-size:13px;color:#64748b;line-height:1.6;">${escapeHtml(o.footerNote)}</p>
              <p style="margin:12px 0 0;font-size:12px;color:#94a3b8;line-height:1.6;">
                ${escapeHtml(o.unsubscribeReason)}
                <a href="${escapeHtml(o.unsubscribeUrl)}" style="color:#94a3b8;text-decoration:underline;">${escapeHtml(o.unsubscribeLink)}</a>${o.stop}
                ${escapeHtml(o.notAffected)}
              </p>
              <p style="margin:14px 0 0;font-size:11px;color:#94a3b8;line-height:1.6;">${escapeHtml(POSTAL_ADDRESS_LINE)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Composition
// ---------------------------------------------------------------------------

export type ActivationHelpContent =
  | {
      email: 'connection_help';
      key: ConnectionHelpKey;
      /** Provider's public name, or null when the failure did not name one. */
      label: string | null;
      /** The provider's own app-password page, for keys that need one. */
      providerLink: string | null;
    }
  | { email: 'first_call_help'; state: FirstCallState; client: HelpClient };

export interface ComposeInput {
  content: ActivationHelpContent;
  locale: HelpLocale;
  /** The one link back into the product (dashboard connect step or overview). The Claude not_linked email uses the claude.ai install link instead. */
  ctaUrl: string;
  /** The recipient's own users.unsubscribe_token. Required; null = no email. */
  unsubscribeToken: string | null | undefined;
}

export interface ComposedActivationHelp {
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
  headers: Record<string, string>;
}

function body(c: Copy, content: ActivationHelpContent, locale: HelpLocale): {
  subject: string;
  title: string;
  paragraphs: string[];
  cta: string;
  /** Set when the button leaves the product (an install link); else input.ctaUrl. */
  ctaUrl?: string;
} {
  if (content.email === 'connection_help') {
    const label = content.label ?? '';
    const paragraphs = c.e1.body[content.key](label, content.providerLink);
    return {
      subject: c.e1.subject(content.label),
      title: c.e1.title,
      paragraphs: [...paragraphs, c.replyLine],
      cta: content.key === 'office365_basic_auth' ? c.e1.ctaMicrosoft : c.e1.cta,
    };
  }
  const client = c.e2.clientName[content.client];
  // Claude not linked yet: the button is the prefilled claude.ai connector
  // dialog (install-links.mjs) instead of the dashboard. Only https links work
  // in mail, so cursor: and vscode: never appear here; ChatGPT has no link.
  const install = content.state === 'not_linked' ? oneClickInstall(content.client, locale) : null;
  if (install) {
    const [first] = c.e2.notLinked(client);
    return {
      subject: c.e2.subject.not_linked(client),
      title: c.e2.title,
      paragraphs: [first, c.e2.notLinkedOneClick(client), ...(install.note ? [install.note] : []), c.e2.tryLine(STARTER_PROMPT[locale]), c.replyLine],
      cta: install.label,
      ctaUrl: install.href,
    };
  }
  const intro = content.state === 'not_linked' ? c.e2.notLinked(client) : [
    ...c.e2.linkedNoCall(client),
    c.e2.toggle[content.client],
  ];
  return {
    subject: c.e2.subject[content.state](client),
    title: c.e2.title,
    paragraphs: [...intro, c.e2.tryLine(STARTER_PROMPT[locale]), c.replyLine],
    cta: c.e2.cta,
  };
}

/** The https install link for a help-email client, or null when it has none. */
function oneClickInstall(client: HelpClient, locale: HelpLocale): { href: string; label: string; note: string | null } | null {
  if (client !== 'claude') return null;
  const action = getInstallAction('claude', { locale, mcpUrl: MCP_URL });
  if (action?.kind !== 'link' || !action.href?.startsWith('https://')) return null;
  return { href: action.href, label: action.label, note: action.note ?? null };
}

export function composeActivationHelp(input: ComposeInput): ComposedActivationHelp | null {
  const token = typeof input.unsubscribeToken === 'string' ? input.unsubscribeToken.trim() : '';
  if (!token) return null;
  const c = COPY[input.locale] ?? COPY.en;
  const unsub = unsubscribeUrl(token, ACTIVATION_HELP_CATEGORY);
  const b = body(c, input.content, input.locale);
  const ctaUrl = b.ctaUrl ?? input.ctaUrl;

  const colon = c.colon ?? ': ';
  const text = [
    c.greeting,
    '',
    ...b.paragraphs.flatMap((para, i) => {
      // Numbered steps sit together without blank lines between them.
      const next = b.paragraphs[i + 1];
      const tight = /^\d\. /.test(para) && next !== undefined && /^\d\. /.test(next);
      return tight ? [para] : [para, ''];
    }),
    `${b.cta}${colon}${ctaUrl}`,
    '',
    'Asgeir',
    'MCPEmails',
    '',
    `${c.unsubscribeReason}${c.colon ? '' : ' '}${c.textUnsubscribe}${colon}${unsub}`,
    c.notAffected,
    '',
    POSTAL_ADDRESS_LINE,
  ].join('\n');

  const html = shell({
    lang: c.lang,
    title: b.title,
    html: p(c.greeting) + b.paragraphs.map((para) => p(para)).join('') + p('Asgeir'),
    ctaUrl,
    ctaLabel: b.cta,
    footerNote: c.footerNote,
    unsubscribeUrl: unsub,
    unsubscribeReason: c.unsubscribeReason,
    unsubscribeLink: c.unsubscribeLink,
    notAffected: c.notAffected,
    stop: c.colon ? '。' : '.',
  });

  return {
    subject: b.subject,
    text,
    html,
    unsubscribeUrl: unsub,
    headers: {
      'List-Unsubscribe': `<${unsub}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}
