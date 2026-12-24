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

export function helpArticles(rule = t('Review before sending')): ArticleGroup[] {
  const settings = t('Settings');
  const attention = t('Attention');
  return [
    { label: t('Approvals'), articles: [
      {
        id: 'missing-requests', topic: 'client', shortcut: 'Approvals',
        icon: { ios: 'tray', android: 'inbox' },
        title: t('Requests don’t show up'),
        summary: t('Only mailboxes that ask before sending create requests on your phone.'),
        steps: [
          t('In {settings}, open {approvals}. The mailbox should say {rule}.', { settings, approvals: t('Approvals'), rule }),
          t('Check the account at the top of {settings}. Your assistant must use the same one.', { settings }),
          t('Go to {attention} and pull down to refresh.', { attention }),
          t('Look in {activity}. The request may already be handled or expired.', { activity: t('Activity') }),
        ],
        note: t('Requests from a private mailbox only reach the person who connected it.'),
      },
      {
        id: 'notifications', topic: 'bug', shortcut: 'Notifications',
        icon: { ios: 'bell', android: 'notifications' },
        title: t('Notifications don’t arrive'),
        summary: t('Notifications stay off until you turn them on. Do it on each phone, for each account.'),
        steps: [
          t('Open {settings}, then {notifications}.', { settings, notifications: t('Notifications') }),
          t('Under {device}, look at {requests}. Tap it only if it says {off}.', { device: t('This device'), requests: t('Approval requests'), off: t('Turn on notifications') }),
          t('If it says {denied}, tap it and allow notifications for MCPEmails.', { denied: t('Allow notifications in device settings') }),
          t('Signed in to another account? Turn notifications on for that one too.'),
        ],
        note: t('The {web} setting is only for new mail in your browser. New requests always appear in {attention}, even with notifications off.', { web: t('Web notifications'), attention }),
      },
      {
        id: 'review', topic: 'other',
        icon: { ios: 'checkmark.seal', android: 'verified' },
        title: t('Edit, schedule or reject a request'),
        summary: t('Nothing is sent until you approve it.'),
        steps: [
          t('Open the request in {attention}. Check the recipients and the text.', { attention }),
          t('Tap {edit} to change the recipients, subject, message or files.', { edit: t('Edit') }),
          t('To send it later, choose {later} under {edit}, pick a time and tap {save}.', { later: t('Later'), edit: t('Edit'), save: t('Save') }),
          t('Tap {approve}. For a later time, the button says {schedule}.', { approve: t('Approve & send'), schedule: t('Approve schedule') }),
          t('Tap {reject} to stop it. Nothing is sent.', { reject: t('Reject') }),
        ],
        note: t('No {edit} button? That request can only be approved or rejected. Ask your assistant for a new version.', { edit: t('Edit') }),
      },
      {
        id: 'expired', topic: 'other',
        icon: { ios: 'hourglass', android: 'hourglass_empty' },
        title: t('A request expired'),
        summary: t('Requests wait 24 hours, unless your workspace chose a longer time. Expired requests are never sent.'),
        steps: [
          t('Open {activity} and find the request marked {expired}.', { activity: t('Activity'), expired: t('Expired') }),
          t('Tap {renew}. If its send time has passed, choose a new one.', { renew: t('Request approval again') }),
          t('Open the new request in {attention} and decide.', { attention }),
        ],
        note: t('No {renew} button? The email can no longer be renewed. You have 7 days after it expires. Ask your assistant to prepare it again.', { renew: t('Request approval again') }),
      },
    ] },
    { label: t('Mailboxes and assistants'), articles: [
      {
        id: 'connect-inbox', topic: 'connect', shortcut: 'inbox',
        icon: { ios: 'envelope.badge', android: 'mail' },
        title: t('Connect an inbox or use an app password'),
        summary: t('Signing in to the app doesn’t connect your email, even with Google or Apple. Connecting is a separate step.'),
        steps: [
          t('Open {settings} and tap {connect}. A page opens in your browser.', { settings, connect: t('Connect an inbox') }),
          t('Enter your email address and follow the steps for your provider.'),
          t('Yahoo, iCloud and Gmail need an app password. Create one in your account with that provider.'),
          t('Paste the app password. Your normal password is refused.'),
          t('Return to the app when the page says the inbox is connected.'),
        ],
        note: t('Don’t see {connect}? You have read-only access. Ask a workspace owner to connect the inbox.', { connect: t('Connect an inbox') }),
      },
      {
        id: 'reconnect', topic: 'connect', shortcut: 'Mailboxes',
        icon: { ios: 'link', android: 'link' },
        title: t('A mailbox needs reconnecting'),
        summary: t('The usual cause is a changed password or a removed app password.'),
        steps: [
          t('Open {settings}, then {mailboxes}, and choose the mailbox.', { settings, mailboxes: t('Mailboxes') }),
          t('Tap {check}. The problem may already be gone.', { check: t('Check connection') }),
          t('If not, tap {reconnect} and finish in your browser.', { reconnect: t('Reconnect mailbox') }),
          t('Return to the app. The mailbox should say {connected}.', { connected: t('Connected') }),
        ],
      },
      {
        id: 'connect-assistant', topic: 'client', shortcut: 'assistant',
        icon: { ios: 'sparkles', android: 'auto_awesome' },
        title: t('Connect Claude, ChatGPT or another AI'),
        summary: t('Your assistant needs its own access to MCPEmails before it can use your inbox.'),
        steps: [
          t('Open {settings}, tap {connect} and choose your assistant.', { settings, connect: t('Connect an AI assistant') }),
          t('Tap {open}. For an assistant on your computer, tap {share} to send the steps there.', { open: t('Open setup'), share: t('Share setup instructions') }),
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
          t('Signed up with a password? Tap {password}.', { password: t('Use password') }),
          t('Forgot it? Tap {forgot}, then {request}.', { forgot: t('Forgot password?'), request: t('Request link in browser') }),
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
          t('To use another account, scroll down in {settings} and tap {out}.', { settings, out: t('Sign out') }),
          t('To delete your account, tap {remove} under {web} in {settings}.', { remove: t('Delete account'), web: t('On the web'), settings }),
          t('Read what will be removed, then confirm in the browser.'),
        ],
      },
    ] },
  ];
}

export function findArticle(groups: ArticleGroup[], id: string) {
  return groups.flatMap(group => group.articles).find(article => article.id === id);
}
