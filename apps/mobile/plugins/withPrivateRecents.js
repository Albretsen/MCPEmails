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
  private val privacyCover = android.graphics.drawable.ColorDrawable(android.graphics.Color.rgb(17, 29, 51))
    .apply { setBounds(0, 0, 20000, 20000) }
  private val watched = java.util.WeakHashMap<android.view.View, Boolean>()

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    coverUnlessInFront(window.decorView, hasFocus)
  }

  // Our own dialogs, sheets and menus are windows too. When one of them takes
  // the focus the app has not left, and from then on that window is the one to
  // watch. Before Android 10 the windows can't be listed, and the app would be
  // covered behind its own menu. FLAG_SECURE keeps it out of Recents there.
  private fun coverUnlessInFront(changed: android.view.View, hasFocus: Boolean) {
    if (android.os.Build.VERSION.SDK_INT < 29) return
    val windows = android.view.inspector.WindowInspector.getGlobalWindowViews().filter {
      val flags = (it.layoutParams as? android.view.WindowManager.LayoutParams)?.flags ?: 0
      flags and android.view.WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE == 0
    }
    windows.forEach { view ->
      if (view !== window.decorView && watched.put(view, true) == null) {
        view.viewTreeObserver.addOnWindowFocusChangeListener { coverUnlessInFront(view, it) }
      }
    }
    val left = !hasFocus && changed === windows.lastOrNull()
    windows.forEach { if (left) it.overlay.add(privacyCover) else it.overlay.remove(privacyCover) }`);
    return mod;
  });
};
