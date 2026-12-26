import { locale, t } from '../i18n/index.ts';
import { webOrigin } from '../auth/deployment.ts';
import type { SymbolViewProps } from '../ui/Symbol';
import type { Topic } from './form.ts';

// Labels are filled in from the same catalog the buttons use, so an article
// names a control exactly as it reads on screen in every language.
export type Shortcut = 'Notifications' | 'Approvals' | 'Mailboxes' | 'inbox' | 'assistant';
export type Article = {
  id: string; title: string; summary: string; steps: string[]; note?: string;
  icon: SymbolViewProps['name']; topic: Topic; shortcut?: Shortcut;
};
export type ArticleGroup = { label: string; articles: Article[] };

export const helpCenter = webOrigin + (locale === 'en' ? '' : '/' + locale) + '/help';

/** What a notification and the Home Screen can do differs between the platforms. */
export function helpArticles(ios: boolean): ArticleGroup[] {
  const settings = t('Settings');
  const attention = t('Attention');
  const activity = t('Activity');
  const notifications = t('Notifications');
  const approve = t('Approve & send');
  const reject = t('Reject');
  const edit = t('Edit');
  const renew = t('Ask for approval again');
  const subject = t('Show the subject');
  const connect = t('Connect an inbox');
  const showSubject = t('Turn on “{subject}” under “{notifications}” to see right away what each email is about.', { subject, notifications });
  return [
    { label: t('Requests'), articles: [
      {
        id: 'review', topic: 'other',
        icon: { ios: 'checkmark.seal', android: 'verified' },
        title: t('Approve or reject requests'),
        summary: t('Nothing is sent until you approve it.'),
        steps: [
          t('Open the request in “{attention}”. Check the recipients and the text, and tap a file to look at it.', { attention }),
          t('Tap “{approve}” or “{reject}”.', { approve, reject }),
          t('Tapped the wrong one? Tap “{undo}” on the card at the bottom. It’s there for a few seconds.', { undo: t('Undo') }),
          t('In the list, swipe a request right to approve it or left to reject it. Hold it for more.'),
          t('To decide several at once, tap “{select}”.', { select: t('Select') }),
        ],
        note: t('When the sender should be checked first, swiping right opens the request instead.'),
      },
      {
        id: 'edit', topic: 'other',
        icon: { ios: 'pencil', android: 'edit' },
        title: t('Change an email before it goes out'),
        summary: t('You can change what it says and who gets it, add files, or choose when it’s sent.'),
        steps: [
          t('Open the request in “{attention}” and tap “{edit}”.', { attention, edit }),
          t('Tap “{files}” to add a photo, take a new one or choose a file.', { files: t('Add files') }),
          t('To send it later, choose a time under “{send}”.', { send: t('Send') }),
          t('Tap “{save}” and look at the email once more.', { save: t('Save') }),
          t('Tap “{approve}”. For a later time, the button says “{schedule}”.', { approve, schedule: t('Approve schedule') }),
        ],
        note: t('Is “{edit}” gray? Tap it to see why.', { edit }),
      },
      {
        id: 'missing-requests', topic: 'client', shortcut: 'Approvals',
        icon: { ios: 'tray', android: 'inbox' },
        title: t('Requests don’t show up'),
        summary: t('Only inboxes that ask you before sending create requests.'),
        steps: [
          t('Open “{settings}”, then “{ask}”, and choose “{rule}” for the inbox.', { settings, ask: t('Ask me before sending'), rule: t('Asks you first') }),
          t('Check the account at the top of “{settings}”. Your assistant must use the same one.', { settings }),
          t('Several workspaces? You see the requests of the one chosen under “{workspace}” in “{settings}”.', { workspace: t('Workspace'), settings }),
          t('Go to “{attention}” and pull down to refresh.', { attention }),
          t('Look in “{activity}”. The request may already be handled or expired.', { activity }),
        ],
        note: t('Requests from a private inbox only reach the person who connected it.'),
      },
      {
        id: 'expired', topic: 'other',
        icon: { ios: 'hourglass', android: 'hourglass_empty' },
        title: t('A request expired'),
        summary: t('Each request says how long it waits for you. After that it’s never sent.'),
        steps: [
          t('Open “{activity}” and tap the request marked “{expired}”.', { activity, expired: t('Expired') }),
          t('Tap “{renew}”. If its send time has passed, choose a new one.', { renew }),
          t('Open the new request in “{attention}” and decide.', { attention }),
        ],
        note: t('No “{renew}” button? It’s there for 7 days after a request expires. After that, ask your assistant to write the email again.', { renew }),
      },
    ] },
    { label: t('On this phone'), articles: [
      {
        id: 'notifications', topic: 'bug', shortcut: 'Notifications',
        icon: { ios: 'bell', android: 'notifications' },
        title: t('Notifications don’t arrive'),
        summary: t('Notifications stay off until you turn them on. Do it on each phone, for each account.'),
        steps: [
          t('Open “{settings}”, then “{notifications}”, and turn on “{notify}”.', { settings, notifications, notify: t('Notify me on this phone') }),
          t('If it says “{denied}”, tap it and allow notifications for MCPEmails.', { denied: t('Allow notifications in your phone’s settings') }),
          t('Check “{quiet}”. During those hours, requests wait in “{attention}” without a notification.', { quiet: t('Quiet hours'), attention }),
          t('Several workspaces? Each of them has its own switch.'),
        ],
        note: t('New requests are always in “{attention}”, even with notifications off.', { attention }),
      },
      {
        id: 'quick', topic: 'other', shortcut: 'Notifications',
        icon: { ios: 'hand.tap', android: 'touch_app' },
        title: t('Approve or reject from a notification'),
        ...ios ? {
          summary: t('You can read the email and decide without opening the app.'),
          steps: [
            t('Hold a notification to read the email.'),
            t('Tap “{approve}” or “{reject}”.', { approve, reject }),
            t('The email doesn’t show? Turn on “{details}” for the inbox under “{notifications}”.', { details: t('Show email details'), notifications }),
            showSubject,
          ],
          note: t('Long emails and emails with files open in the app. So does everything while the app lock or “{verify}” is on.', { verify: t('Verify each decision') }),
        } : {
          summary: t('The buttons on a notification take you straight to the decision.'),
          steps: [
            t('Pull the notification open to see its buttons.'),
            t('Tap one of them. The app opens, and you confirm there.'),
            showSubject,
          ],
        },
      },
      {
        id: 'widget', topic: 'other',
        icon: { ios: 'square.grid.2x2', android: 'widgets' },
        title: t('Use the widget and shortcuts'),
        summary: t('See how many emails are waiting without opening the app.'),
        steps: [
          t('Hold an empty place on your Home Screen and add the MCPEmails widget.'),
          t('Tap the widget to open “{attention}”.', { attention }),
          t('The larger one also shows what the emails are about when “{subject}” is on under “{notifications}”.', { subject, notifications }),
          ...ios ? [t('There’s one for the Lock Screen too. It never shows what the emails are about.')] : [],
          t('Hold the app icon to go straight to “{attention}”, “{drafts}” or “{activity}”.', { attention, drafts: t('Drafts'), activity }),
        ],
      },
    ] },
    { label: t('Inboxes and assistants'), articles: [
      {
        id: 'connect-inbox', topic: 'connect', shortcut: 'inbox',
        icon: { ios: 'envelope.badge', android: 'mail' },
        title: t('Connect an inbox or use an app password'),
        summary: t('Signing in to the app doesn’t connect your email, even with Google or Apple. Connecting is a separate step.'),
        steps: [
          t('Open “{settings}” and tap “{connect}”. A page opens in your browser.', { settings, connect }),
          t('Enter your email address and follow the steps for your provider.'),
          t('Yahoo, iCloud and Gmail need an app password. Create one in your account with that provider.'),
          t('Paste the app password. Your normal password is refused.'),
          t('Return to the app when the page says the inbox is connected.'),
        ],
        note: t('Don’t see “{connect}”? You have read-only access. Ask a workspace owner or admin to connect the inbox.', { connect }),
      },
      {
        id: 'reconnect', topic: 'connect', shortcut: 'Mailboxes',
        icon: { ios: 'link', android: 'link' },
        title: t('An inbox needs to be reconnected'),
        summary: t('The usual cause is a changed password or a removed app password.'),
        steps: [
          t('Open “{settings}”, then “{inboxes}”, and choose the inbox.', { settings, inboxes: t('Inboxes') }),
          t('Tap “{reconnect}” and finish in your browser.', { reconnect: t('Reconnect') }),
          t('Return to the app. The inbox should say “{connected}”.', { connected: t('Connected') }),
        ],
        note: t('Does an inbox say “{unfinished}”? Tap it to go on where you stopped.', { unfinished: t('Not finished') }),
      },
      {
        id: 'connect-assistant', topic: 'client', shortcut: 'assistant',
        icon: { ios: 'sparkles', android: 'auto_awesome' },
        title: t('Connect Claude, ChatGPT or another assistant'),
        summary: t('Your assistant needs its own access to MCPEmails before it can use your inbox.'),
        steps: [
          t('Open “{settings}”, then “{assistants}”, and choose yours.', { settings, assistants: t('Assistants') }),
          t('Tap “{connect}”. For an assistant on your computer, tap “{share}” to send the steps there.', { connect: t('Connect {name}', { name: 'Claude' }), share: t('Share setup instructions') }),
          t('Sign in with the same MCPEmails account as in this app, and choose your inboxes.'),
          t('Start a new chat and ask the assistant which inboxes it can access.'),
        ],
      },
    ] },
    { label: t('Account'), articles: [
      {
        id: 'sign-in', topic: 'other',
        icon: { ios: 'key', android: 'key' },
        title: t('I can’t sign in'),
        summary: t('Use the same email address, Google or Apple account as when you signed up.'),
        steps: [
          t('Signed up with a password? Tap “{password}”.', { password: t('Sign in with password') }),
          t('Forgot it? Tap “{forgot}”, then “{request}”.', { forgot: t('Forgot password?'), request: t('Continue in your browser') }),
          t('Open the link from the email in that same browser, on this phone, and choose a new password.'),
          t('Return to the app and sign in with the new password.'),
        ],
        note: t('App empty after signing in with Apple? Hiding your email address can create a separate, empty account. Sign out and sign in the way you first did.'),
      },
      {
        id: 'account', topic: 'other',
        icon: { ios: 'person.crop.circle', android: 'account_circle' },
        title: t('Sign out or delete your account'),
        summary: t('Signing out only affects this phone. Deleting your account can’t be undone.'),
        steps: [
          t('To use another account, scroll down in “{settings}” and tap “{out}”.', { settings, out: t('Sign out') }),
          t('To delete your account, tap “{remove}” under “{web}” in “{settings}”.', { remove: t('Delete account'), web: t('On the web'), settings }),
          t('Read what will be removed, then confirm in the browser.'),
        ],
      },
    ] },
  ];
}

export function findArticle(groups: ArticleGroup[], id: string) {
  return groups.flatMap(group => group.articles).find(article => article.id === id);
}
