// The words that Android shows outside the app, in notifications and in the widget, from the app's own texts:
//   node scripts/android-strings.cjs
// The files it writes are checked in, and a test fails while one of them says something else than the app.
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { languages, translate } = require('../src/i18n/index.ts');
const notices = require('../src/i18n/notices.ts').default;

const text = key => language => translate(language, key);
/** A button that opens the request and asks there. */
const asks = key => language => translate(language, key) + '…';
/** What iOS shows as a sentence is the title here. */
const title = key => language => notices[key][languages.indexOf(language)].replace(/[.。]$/, '');

const files = {
  'approval_strings.xml': {
    // The two kinds of notifications, in the phone's own settings.
    mcp_requests: text('Requests'), mcp_inboxes: text('Disconnected inboxes'),
    mcp_new: text('New request'), mcp_asks: text('{name} wants to send an email'), mcp_expires: text('Expires soon'),
    mcp_no_subject: text('No subject'), mcp_to: text('To {value}'), mcp_to_more: text('To {first} and {count} more'),
    mcp_open: text('Open MCPEmails to review this request.'),
    mcp_expiring: title('An approval expires soon.'), mcp_expiring_many: title('%@ approvals expire soon.'), mcp_open_many: text('Open to decide what goes out'),
    mcp_review: text('Review'), mcp_approve: asks('Approve'), mcp_reject: asks('Reject'),
    mcp_reconnect: title('A mailbox needs to be reconnected.'), mcp_reconnect_open: text('Open MCPEmails to reconnect it.'),
  },
  'widget_strings.xml': {
    widget_label: text('Attention'), widget_description: text('How many emails are waiting for your decision.'),
    widget_waiting: text('waiting'), widget_one: text('1 email waiting'), widget_many: text('{count} emails waiting'), widget_clear: text('All caught up'),
    widget_sign_in: text('Open MCPEmails to sign in'), widget_open: text('Open to decide what goes out'),
    widget_ends_now: text('Expires in less than a minute'), widget_ends_minutes: text('Expires in {count} min'), widget_ends_hours: text('Expires in {count} h'),
    widget_ends_day: text('Expires in 1 day'), widget_ends_days: text('Expires in {count} days'),
  },
};

/** Android fills in %1$s and %1$d. {first} always comes before {count} in the call. */
const placeholders = value => value.replace(/%@|\{count\}/g, value.includes('{first}') ? '%2$d' : '%1$d').replace(/\{\w+\}/g, '%1$s');
const escaped = value => value.replaceAll('&', '&amp;').replaceAll("'", "\\'");
/** The files of one language. */
const androidStrings = language => Object.fromEntries(Object.entries(files).map(([file, names]) => [file, '<resources>\n' +
  Object.entries(names).map(([name, words]) => `    <string name="${name}">${escaped(placeholders(words(language)))}</string>\n`).join('') + '</resources>\n']));
const folder = language => join(__dirname, '../modules/air-preview/android/src/main/res/values' + (language === 'en' ? '' : '-' + language));

module.exports = { androidStrings, folder };
if (require.main === module) for (const language of languages)
  for (const [file, content] of Object.entries(androidStrings(language))) writeFileSync(join(folder(language), file), content);
