const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');

function verifyApple(entitlements, team, component, production = false) {
  const host = team + (production ? '.com.mcpemails.mobile' : '.com.mcpemails.staging');
  const review = host + '.review', shared = host + '.shared';
  const app = component === 'app';
  // The host's first group is SecureStore. An extension must never inherit it, and only one gets the approval grant.
  const groups = { app: [host, review, shared], review: [review], notify: [shared], widget: [shared] };
  if (!/^[A-Z0-9]{10}$/.test(team) || !Object.hasOwn(groups, component) ||
      entitlements['com.apple.developer.team-identifier'] !== team ||
      entitlements['application-identifier'] !== (app ? host : host + '.' + component) ||
      entitlements['aps-environment'] !== (app ? (production ? 'production' : 'development') : undefined) ||
      (production && entitlements['get-task-allow'] !== false) ||
      (production && app && !entitlements['com.apple.developer.applesignin']?.includes('Default')) ||
      JSON.stringify(entitlements['keychain-access-groups']) !== JSON.stringify(groups[component])) {
    throw new Error('Unexpected staging signing entitlements');
  }
}

// Pin the staging Android app independently of the supplied Firebase file.
// Its app ID includes the numeric sender ID. Reject resource overrides too.
function verifyFirebase(dump) {
  const values = {};
  let current;
  for (const line of dump.split(/\r?\n/)) {
    if (/^\s*resource\s/.test(line)) {
      current = line.match(/^\s*resource \S+ string\/(google_app_id|project_id|gcm_defaultSenderId)\s*$/)?.[1];
    } else if (current && /^\s*\(/.test(line)) {
      const value = line.match(/^\s*\(\) "([^"]+)"\s*$/)?.[1];
      if (!value || values[current]) throw new Error('Unexpected Firebase resource variant');
      values[current] = value;
    }
  }
  if (values.project_id !== 'mcpemails-staging' ||
      !values.google_app_id?.startsWith('1:' + values.gcm_defaultSenderId + ':android:') ||
      createHash('sha256').update(values.google_app_id).digest('hex') !==
        '5bbedd9c8b4f46c69db9c07548c740b17d15d01879c3ad09da5a35483592a80f') {
    throw new Error('Unexpected staging Firebase identity');
  }
}

if (require.main === module) {
  const input = readFileSync(0, 'utf8');
  if (process.argv[2] === 'android') verifyFirebase(input);
  else verifyApple(JSON.parse(input), process.env.MOBILE_APPLE_TEAM, process.argv[2], process.env.MOBILE_BUILD_PROFILE === 'production-release');
}
module.exports = { verifyApple, verifyFirebase };
