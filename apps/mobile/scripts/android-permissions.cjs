// Files and photos come from the system's own pickers, which need no access,
// and wait in the app's cache. The camera takes photos, never video or sound.
// Recents protection uses FLAG_SECURE or setRecentsScreenshotEnabled. On API
// 34+ expo-screen-capture registers its observer on startup and requires
// DETECT_SCREEN_CAPTURE.
const blocked = [
  'WRITE_CONTACTS', 'SYSTEM_ALERT_WINDOW', 'RECORD_AUDIO',
  'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO', 'READ_MEDIA_VISUAL_USER_SELECTED',
  'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'MANAGE_EXTERNAL_STORAGE',
].map(name => 'android.permission.' + name);

function verifyPermissions(manifest) {
  // bundletool dumps the merged manifest, including SDK-limited library entries.
  const present = blocked.filter(name => manifest.includes(name));
  if (present.length) throw Error('Unexpected release permissions: ' + present.join(', '));
  for (const name of ['INTERNET', 'READ_CONTACTS', 'CAMERA', 'POST_NOTIFICATIONS', 'USE_BIOMETRIC', 'DETECT_SCREEN_CAPTURE']) {
    if (!manifest.includes('android.permission.' + name + '"')) throw Error('Missing permission: ' + name);
  }
  // Google Play takes a camera permission for a need, and hides the app from devices without a camera.
  const camera = manifest.match(/<uses-feature\b[^>]*"android\.hardware\.camera"[^>]*>/)?.[0];
  if (!camera?.includes('android:required="false"')) throw Error('The camera must be optional');
}

if (require.main === module) verifyPermissions(require('node:fs').readFileSync(0, 'utf8'));
module.exports = { blocked, verifyPermissions };
