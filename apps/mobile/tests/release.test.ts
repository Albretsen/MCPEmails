import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const load = createRequire(import.meta.url);
const { releaseProfile } = load('../scripts/release-profile.cjs');
const config = load('../app.json').expo;
const key = (role: string, ref = 'eustaging') => 'header.' + Buffer.from(JSON.stringify({ role, ref })).toString('base64url') + '.sig';
const valid = {
  MOBILE_BUILD_PROFILE: 'staging-release', EXPO_PUBLIC_MOBILE_PROFILE: 'staging-release',
  EXPO_PUBLIC_AUTH_ENV: 'staging', EXPO_PUBLIC_STAGING_PROJECT_REF: 'eustaging',
  EXPO_PUBLIC_SUPABASE_URL: 'https://staging.mcpemails.com', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('anon'),
  MOBILE_APNS_ENV: 'development', EXPO_PUBLIC_TEST_SIGN_IN: 'disabled', MOBILE_BUILD_NUMBER: '7',
  MOBILE_GOOGLE_SERVICES_FILE: 'private.json',
};
const firebase = (project = 'mcpemails-staging', pkg = config.android.package) => JSON.stringify({
  project_info: { project_id: project }, client: [{ client_info: { android_client_info: { package_name: pkg } } }],
});
test('staging release requires every pin and rejects mixed credentials and test shortcuts', () => {
  assert.equal(releaseProfile({}, config), null);
  assert.equal(releaseProfile(valid, config, () => firebase()), 7);
  for (const field of Object.keys(valid)) {
    assert.throws(() => releaseProfile({ ...valid, [field]: undefined }, config,
      (path: string) => { if (!path) throw Error(); return firebase(); }), /Invalid staging/, field);
  }
  for (const changes of [
    { MOBILE_BUILD_PROFILE: 'production' }, { EXPO_PUBLIC_AUTH_ENV: 'fixture' },
    { EXPO_PUBLIC_SUPABASE_URL: 'https://mcpemails.com' }, { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('service_role') },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('anon', 'other') }, { MOBILE_APNS_ENV: 'production' },
    { EXPO_PUBLIC_TEST_SIGN_IN: 'enabled' }, { EXPO_PUBLIC_PAIRED_FIXTURE: 'enabled' },
    { EXPO_PUBLIC_MOBILE_ATTENTION: 'enabled' }, { MOBILE_BUILD_NUMBER: '1.1' },
  ]) assert.throws(() => releaseProfile({ ...valid, ...changes }, config, () => firebase()), /Invalid staging/);
  for (const file of [firebase('other'), firebase(undefined, 'other'), '{}', 'invalid']) {
    assert.throws(() => releaseProfile(valid, config, () => file), /Invalid staging/);
  }
});

test('managed staging is an explicit, independently pinned profile', () => {
  const { STAGING_SUPABASE_REF: ref } = load('../../../scripts/staging-lib.mjs');
  const managed = { ...valid, MOBILE_BUILD_PROFILE: 'managed-staging-release',
    EXPO_PUBLIC_MOBILE_PROFILE: 'managed-staging-release', EXPO_PUBLIC_STAGING_PROJECT_REF: ref,
    EXPO_PUBLIC_SUPABASE_URL: 'https://' + ref + '.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('anon', ref) };
  assert.equal(releaseProfile(managed, config, () => firebase()), 7);
  assert.equal(releaseProfile({ ...managed, EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' },
    config, () => firebase()), 7);
  const other = 'a'.repeat(20);
  for (const changes of [
    { MOBILE_BUILD_PROFILE: 'staging-release' }, { EXPO_PUBLIC_MOBILE_PROFILE: 'staging-release' },
    { EXPO_PUBLIC_SUPABASE_URL: valid.EXPO_PUBLIC_SUPABASE_URL },
    { EXPO_PUBLIC_SUPABASE_URL: managed.EXPO_PUBLIC_SUPABASE_URL + '.invalid' },
    { EXPO_PUBLIC_STAGING_PROJECT_REF: other, EXPO_PUBLIC_SUPABASE_URL: 'https://' + other + '.supabase.co',
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('anon', other) },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('anon') },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key('service_role', ref) },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_test' },
    { EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test\nother' },
    { EXPO_PUBLIC_PAIRED_FIXTURE: 'enabled' },
  ]) assert.throws(() => releaseProfile({ ...managed, ...changes }, config, () => firebase()), /Invalid staging/);
});

const { verifyApple, verifyFirebase } = load('../scripts/signed-config.cjs');

test('signed staging identities isolate each extension from the host session', () => {
  const team = 'ABCDEFGHIJ';
  const host = team + '.com.mcpemails.staging';
  const review = host + '.review';
  const shared = host + '.shared';
  const extension = {
    'com.apple.developer.team-identifier': team,
    'application-identifier': review,
    'keychain-access-groups': [review],
  };
  const app = { ...extension, 'application-identifier': host,
    'aps-environment': 'development', 'keychain-access-groups': [host, review, shared] };
  verifyApple(app, team, 'app');
  verifyApple(extension, team, 'review');
  assert.throws(() => verifyApple(app, 'OTHERTEAM1', 'app'));
  assert.throws(() => verifyApple({ ...app, 'aps-environment': 'production' }, team, 'app'));
  assert.throws(() => verifyApple({ ...app, 'keychain-access-groups': [review, host, shared] }, team, 'app'));
  assert.throws(() => verifyApple({ ...app, 'keychain-access-groups': [host, review] }, team, 'app'));
  assert.throws(() => verifyApple({ ...app, 'keychain-access-groups': [host, review, shared, host + '.other'] }, team, 'app'));
  assert.throws(() => verifyApple({ ...extension, 'keychain-access-groups': [review, host] }, team, 'review'));
  assert.throws(() => verifyApple({ ...extension, 'application-identifier': host }, team, 'review'));
  // What the app shares with the other two stays out of the review, and the approval grant out of them.
  assert.throws(() => verifyApple({ ...extension, 'keychain-access-groups': [review, shared] }, team, 'review'));
  for (const name of ['notify', 'widget']) {
    const signed = { ...extension, 'application-identifier': host + '.' + name, 'keychain-access-groups': [shared] };
    verifyApple(signed, team, name);
    assert.throws(() => verifyApple({ ...signed, 'application-identifier': review }, team, name));
    for (const group of [host, review]) {
      assert.throws(() => verifyApple({ ...signed, 'keychain-access-groups': [shared, group] }, team, name));
    }
    assert.throws(() => verifyApple({ ...signed, 'keychain-access-groups': [team + '.com.mcpemails.mobile.shared'] }, team, name));
    assert.throws(() => verifyApple({ ...signed, 'aps-environment': 'development' }, team, name));
  }
  assert.throws(() => verifyApple({ ...extension, 'application-identifier': host + '.other' }, team, 'other'));
});

test('iOS starts the app in the background for the silent count and for nothing else', () => {
  const { ios } = load('../app.config.js')({ config: structuredClone(config) });
  assert.deepEqual(ios.infoPlist.UIBackgroundModes, ['remote-notification']);
});

test('verified setup links require an explicit staging build and register only the five setup paths', () => {
  // Use an isolated environment. In particular do not load a developer's .env or signing configuration.
  const generate = (environment: string, flag = '') => JSON.parse(execFileSync(process.execPath, ['-e',
    "console.log(JSON.stringify(require('./app.config.js')({config: require('./app.json').expo})))"], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8',
    env: { NODE_ENV: 'test', EXPO_PUBLIC_AUTH_ENV: environment, MOBILE_STAGING_APP_LINKS: flag },
  }));
  for (const app of [generate('staging'), generate('production', 'enabled'), generate('fixture', 'enabled')]) {
    assert.equal(app.ios.associatedDomains, undefined);
    assert.equal(app.android.intentFilters, undefined);
  }
  const app = generate('staging', 'enabled');
  const host = 'mcp-emails-web-staging.vercel.app';
  assert.equal(app.scheme, 'mcpemails-dev');
  assert.equal(app.ios.bundleIdentifier, 'com.mcpemails.staging');
  assert.equal(app.android.package, 'com.mcpemails.mobile.dev');
  assert.deepEqual(app.ios.associatedDomains, ['applinks:' + host]);
  assert.deepEqual(app.android.intentFilters, [{
    action: 'VIEW', autoVerify: true, category: ['DEFAULT', 'BROWSABLE'],
    data: ['inbox', 'assistant', 'assistant/claude', 'assistant/chatgpt', 'assistant/muse']
      .map(path => ({ scheme: 'https', host, path: '/continue-setup/' + path })),
  }]);
});

test('compiled Firebase resources reject lookalike apps and configuration overrides', () => {
  const dump = [
    'resource 0x1 string/google_app_id', '  () "1:123:android:abc"',
    'resource 0x2 string/project_id', '  () "mcpemails-staging"',
    'resource 0x3 string/gcm_defaultSenderId', '  () "123"',
  ].join('\n');
  assert.throws(() => verifyFirebase(''), /identity/);
  assert.throws(() => verifyFirebase(dump), /identity/);
  assert.throws(() => verifyFirebase(dump + '\n  (en) "456"'), /variant/);
  assert.throws(() => verifyFirebase(dump + '\n' + dump), /variant/);
});

test('production signing requires the production topic, distribution entitlements and isolated groups', () => {
  const team = 'ABCDEFGHIJ';
  const host = team + '.com.mcpemails.mobile';
  const review = host + '.review';
  const extension = {
    'com.apple.developer.team-identifier': team,
    'application-identifier': review,
    'keychain-access-groups': [review],
    'get-task-allow': false,
  };
  const app = { ...extension, 'application-identifier': host,
    'aps-environment': 'production', 'com.apple.developer.applesignin': ['Default'],
    'keychain-access-groups': [host, review, host + '.shared'] };
  verifyApple(app, team, 'app', true);
  verifyApple(extension, team, 'review', true);
  verifyApple({ ...extension, 'application-identifier': host + '.widget', 'keychain-access-groups': [host + '.shared'] }, team, 'widget', true);
  assert.throws(() => verifyApple(app, team, 'app'));
  assert.throws(() => verifyApple({ ...app, 'aps-environment': 'development' }, team, 'app', true));
  assert.throws(() => verifyApple({ ...extension, 'get-task-allow': true }, team, 'review', true));
  assert.throws(() => verifyApple({ ...extension, 'keychain-access-groups': [host, review] }, team, 'review', true));
});

test('production rejects a staging project, simulated sign-in and unpinned client credentials', () => {
  const { productionAuth, productionFirebase } = load('../scripts/release-profile.cjs');
  const env = { ...valid, MOBILE_BUILD_PROFILE: 'production-release', EXPO_PUBLIC_MOBILE_PROFILE: 'production-release',
    EXPO_PUBLIC_AUTH_ENV: 'production', MOBILE_APNS_ENV: 'production' };
  assert.throws(() => releaseProfile(env, config, () => firebase()), /Invalid production/);
  assert.equal(productionAuth({ ...env, EXPO_PUBLIC_STAGING_PROJECT_REF: undefined,
    EXPO_PUBLIC_SUPABASE_URL: 'https://swvaxorwumispmjaaszb.supabase.co' }), false);
  assert.equal(productionAuth({ ...env, EXPO_PUBLIC_TEST_SIGN_IN: 'enabled' }), false);
  assert.equal(productionFirebase('mcpemails-mobile-prod', '123', '1:123:android:abc'), false);
});

test('signed Android bundle rejects inherited media, storage, sound and overlay access even on one SDK', () => {
  const { verifyPermissions } = load('../scripts/android-permissions.cjs');
  const permission = (name: string) => '<uses-permission android:name="android.permission.' + name + '"/>';
  const manifest = ['INTERNET', 'READ_CONTACTS', 'CAMERA', 'POST_NOTIFICATIONS', 'USE_BIOMETRIC'].map(permission).join('\n')
    + '<uses-feature android:name="android.hardware.camera" android:required="false"/>';
  const observer = '<uses-permission android:minSdkVersion="34" android:name="android.permission.DETECT_SCREEN_CAPTURE"/>';
  assert.throws(() => verifyPermissions(manifest), /Missing permission: DETECT_SCREEN_CAPTURE/);
  const release = manifest + observer;
  verifyPermissions(release);
  assert.throws(() => verifyPermissions(''), /Missing permission/);
  // A phone or tablet without a camera can still install the app.
  assert.throws(() => verifyPermissions(release.replace('android:required="false"', 'android:required="true"')), /must be optional/);
  assert.throws(() => verifyPermissions(release.replace(' android:required="false"', '')), /must be optional/);
  assert.throws(() => verifyPermissions(release.replace(/<uses-feature[^>]*>/, '')), /must be optional/);
  assert.match(readFileSync('modules/air-preview/android/src/main/AndroidManifest.xml', 'utf8'), /"android\.hardware\.camera" android:required="false"/);
  for (const name of ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'SYSTEM_ALERT_WINDOW',
    'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_VISUAL_USER_SELECTED', 'RECORD_AUDIO', 'WRITE_CONTACTS']) {
    assert.throws(() => verifyPermissions(release + permission(name).replace('android:name',
      'android:maxSdkVersion="33" android:name')), /Unexpected release permissions/);
  }
});

test('the iPhone app has a text for the camera, contacts and photos in every language, and never asks for all photos or the microphone', () => {
  const { permissions } = load('../scripts/ios-strings.cjs') as { permissions: Record<string, string[]> };
  const options = (name: string) => config.plugins.find((entry: unknown[]) => entry[0] === name)[1];
  const { photosPermission, microphonePermission, cameraPermission } = options('expo-image-picker');
  assert.deepEqual([microphonePermission, options('expo-audio').microphonePermission], [false, false]);
  // Apple refuses a build without a text for what a library in it could ask for. The app itself never asks: the phone's picker needs no access.
  for (const file of globSync('src/**/*.{ts,tsx}')) assert.doesNotMatch(readFileSync(file, 'utf8'), /MediaLibraryPermission/, file);
  // The English text is written twice: here for the project, there beside its translations.
  const english = { NSCameraUsageDescription: cameraPermission, NSPhotoLibraryUsageDescription: photosPermission,
    NSContactsUsageDescription: options('expo-contacts').contactsPermission, NSFaceIDUsageDescription: options('expo-local-authentication').faceIDPermission };
  assert.equal(options('expo-secure-store').faceIDPermission, english.NSFaceIDUsageDescription);
  assert.deepEqual(Object.fromEntries(Object.entries(permissions).map(([key, values]) => [key, values[0]])), english);
  for (const [key, values] of Object.entries(permissions)) assert.equal(new Set(values).size, 10, key);
});
