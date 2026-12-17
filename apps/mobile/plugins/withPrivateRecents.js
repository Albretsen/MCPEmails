const { withMainActivity } = require('expo/config-plugins');

// Android 13+ can omit the app-switcher preview without blocking intentional
// screenshots. Earlier Android versions use FLAG_SECURE in the app.
module.exports = function withPrivateRecents(config) {
  return withMainActivity(config, (mod) => {
    const activity = mod.modResults;
    if (activity.contents.includes('setRecentsScreenshotEnabled(false)')) return mod;
    const anchor = 'super.onCreate(null)';
    if (activity.language !== 'kt' || !activity.contents.includes(anchor)) {
      throw new Error('Check MainActivity.onCreate before enabling private app previews.');
    }
    activity.contents = activity.contents.replace(anchor, `${anchor}
    if (android.os.Build.VERSION.SDK_INT >= 33) {
      setRecentsScreenshotEnabled(false)
    }
  }

  // Android can keep the app RESUMED with a live surface inside Recents.
  // The snapshot setting alone protects only the stored task thumbnail.
  private var privacyCover: android.view.View? = null

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    val root = window.decorView as android.view.ViewGroup
    if (hasFocus) {
      privacyCover?.let { root.removeView(it) }
      privacyCover = null
    } else if (privacyCover == null) {
      privacyCover = android.view.View(this).apply {
        setBackgroundColor(android.graphics.Color.rgb(17, 29, 51))
        root.addView(this, android.view.ViewGroup.LayoutParams.MATCH_PARENT,
          android.view.ViewGroup.LayoutParams.MATCH_PARENT)
      }
    }`);
    return mod;
  });
};
