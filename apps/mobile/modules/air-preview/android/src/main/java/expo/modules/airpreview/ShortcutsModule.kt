package expo.modules.airpreview

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference

// What a person pressed outside the app: an action on the held icon, or the widget.
// It waits in memory for the screen behind the sign-in and the app lock.
private object Press {
  val kept = AtomicReference<Pair<Long, Map<String, String>>?>()
  @Volatile var module = WeakReference<ShortcutsModule>(null)
}

private val icons = mapOf("attention" to R.drawable.ic_shortcut_attention, "drafts" to R.drawable.ic_shortcut_drafts,
  "activity" to R.drawable.ic_shortcut_activity)

class ShortcutsModule : Module() {
  fun pressed() = sendEvent("pressed", Bundle.EMPTY)

  override fun definition() = ModuleDefinition {
    Name("Shortcuts")
    Events("pressed")
    OnCreate { Press.module = WeakReference(this@ShortcutsModule) }
    OnDestroy { if (Press.module.get() === this@ShortcutsModule) Press.module.clear() }
    Function("set") { items: List<Map<String, String>> ->
      val context = appContext.reactContext
      if (Build.VERSION.SDK_INT >= 25 && context != null) runCatching {
        context.getSystemService(ShortcutManager::class.java)?.dynamicShortcuts = items.mapIndexedNotNull { index, item ->
          val id = item["id"] ?: return@mapIndexedNotNull null
          val title = item["title"] ?: return@mapIndexedNotNull null
          ShortcutInfo.Builder(context, id).setRank(index).setShortLabel(title)
            .setLongLabel(item["subtitle"]?.let { "$title · $it" } ?: title)
            .setIcon(icons[id]?.let { Icon.createWithResource(context, it) })
            .setIntent(OpenActivity.intent(context, id)).build()
        }
      }
      Unit
    }
    Function("take") {
      Press.kept.getAndSet(null)?.takeIf { it.first > SystemClock.elapsedRealtime() }?.second
    }
  }
}

// Not reachable for other apps, like ApprovalReviewActivity. It only says where to go.
class OpenActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val to = intent.data?.host
    if (to != null && savedInstanceState == null) {
      val id = intent.data?.lastPathSegment?.takeIf { runCatching { UUID.fromString(it) }.isSuccess }
      Press.kept.set(SystemClock.elapsedRealtime() + 120000L to if (id == null) mapOf("to" to to) else mapOf("to" to to, "id" to id))
      packageManager.getLaunchIntentForPackage(packageName)?.let {
        startActivity(it.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
      }
      Press.module.get()?.pressed()
    }
    finish()
  }

  companion object {
    fun intent(context: Context, to: String, id: String = ""): Intent =
      Intent(Intent.ACTION_VIEW, Uri.parse("widget://$to/$id"), context, OpenActivity::class.java)
  }
}
