// Attachments use the system picker and app cache. Recents protection uses
// FLAG_SECURE or setRecentsScreenshotEnabled. On API 34+ expo-screen-capture
// registers its observer on startup and requires DETECT_SCREEN_CAPTURE.
const blocked = [
  'WRITE_CONTACTS', 'SYSTEM_ALERT_WINDOW',
  'READ_MEDIA_IMAGES', 'READ_MEDIA_VIDEO', 'READ_MEDIA_AUDIO',
  'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE', 'MANAGE_EXTERNAL_STORAGE',
].map(name => 'android.permission.' + name);

function verifyPermissions(manifest) {
  // bundletool dumps the merged manifest, including SDK-limited library entries.
  const present = blocked.filter(name => manifest.includes(name));
  if (present.length) throw Error('Unexpected release permissions: ' + present.join(', '));
  for (const name of ['INTERNET', 'READ_CONTACTS', 'POST_NOTIFICATIONS', 'USE_BIOMETRIC', 'DETECT_SCREEN_CAPTURE']) {
    if (!manifest.includes('android.permission.' + name + '"')) throw Error('Missing permission: ' + name);
  }
}

if (require.main === module) verifyPermissions(require('node:fs').readFileSync(0, 'utf8'));
module.exports = { blocked, verifyPermissions };
