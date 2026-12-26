// The words of the Android widget, from the app's own texts:
//   node scripts/android-strings.cjs
// The files it writes are checked in, and a test fails while one of them says something else than the app.
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { languages, translate } = require('../src/i18n/index.ts');

const files = {
  'widget_strings.xml': {
    widget_label: 'Attention', widget_description: 'How many emails are waiting for your decision.',
    widget_waiting: 'waiting', widget_one: '1 email waiting', widget_many: '{count} emails waiting', widget_clear: 'All caught up',
    widget_sign_in: 'Open MCPEmails to sign in', widget_open: 'Open to decide what goes out',
    widget_ends_now: 'Expires in less than a minute', widget_ends_minutes: 'Expires in {count} min', widget_ends_hours: 'Expires in {count} h',
    widget_ends_day: 'Expires in 1 day', widget_ends_days: 'Expires in {count} days',
  },
};

const escaped = text => text.replaceAll('&', '&amp;').replaceAll("'", "\\'");
/** The files of one language. Android fills in %1$d where the app has {count}. */
const androidStrings = language => Object.fromEntries(Object.entries(files).map(([file, names]) => [file, '<resources>\n' +
  Object.entries(names).map(([name, key]) => `    <string name="${name}">${escaped(translate(language, key)).replace('{count}', '%1$d')}</string>\n`).join('') +
  '</resources>\n']));
const folder = language => join(__dirname, '../modules/air-preview/android/src/main/res/values' + (language === 'en' ? '' : '-' + language));

module.exports = { androidStrings, folder, files };
if (require.main === module) for (const language of languages)
  for (const [file, text] of Object.entries(androidStrings(language))) writeFileSync(join(folder(language), file), text);
