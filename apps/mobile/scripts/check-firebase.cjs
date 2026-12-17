const { readFileSync } = require('node:fs');
const { productionFirebase } = require('./release-profile.cjs');

// bundletool dump resources --values. Reject alternative configurations
// that could switch the sender on a particular language or device.
const resources = readFileSync(0, 'utf8').split(/^0x[0-9a-f]+ - /m);
function value(name) {
  const entries = resources.filter(s => s.startsWith('string/' + name + '\n'));
  const match = entries.length === 1 && entries[0].trim().match(/^string\/\w+\n\s*\(default\) - \[STR\] "([^"]+)"$/);
  if (!match) throw new Error('Unexpected compiled resource: ' + name);
  return match[1];
}
if (!productionFirebase(value('project_id'), value('gcm_defaultSenderId'), value('google_app_id'))) {
  throw new Error('Unexpected production Firebase identity');
}
