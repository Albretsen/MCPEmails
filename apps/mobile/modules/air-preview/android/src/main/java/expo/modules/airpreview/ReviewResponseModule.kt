package expo.modules.airpreview

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.lang.ref.WeakReference
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference

private const val channel = "approvals"
private const val mailboxes = "mailboxes"
private val fields = setOf("userId", "workspaceId", "id", "createdAt", "revision")
private val noticeFields = setOf("kind", "userId", "workspaceId", "mailboxId")

private fun reference(raw: String?, expected: Set<String> = fields): Map<String, String>? {
  if (raw.isNullOrEmpty() || raw.length > 1024) return null
  return runCatching {
    val json = JSONObject(raw)
    if (json.keys().asSequence().toSet() != expected) return null
    expected.associateWith { name ->
      val value = json.get(name) as? String ?: return null
      if (value.length !in 1..64) return null
      value
    }
  }.getOrNull()
}

// One for each request and each inbox, under its id, so that one can go while the others stay. Android stacks them
// behind an entry of its own, which has the name of the channel.
private fun Context.show(stack: String, title: Int, id: String, alert: NotificationCompat.Builder) {
  fun NotificationCompat.Builder.stacked() =
    setGroup(stack).setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN).build()
  val app = packageManager.getLaunchIntentForPackage(packageName)
    ?.let { PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE) }
  val manager = NotificationManagerCompat.from(this)
  try {
    manager.notify(id, 0, alert.stacked())
    manager.notify(stack, 0, NotificationCompat.Builder(this, stack)
      .setSmallIcon(R.drawable.ic_approval).setContentTitle(getString(title)).setContentIntent(app)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC).setGroupSummary(true).stacked())
  } catch (_: SecurityException) {
    // Permission was revoked during delivery. The in-app queue remains authoritative.
  }
}

/** Takes away the ones that are handled, and a stack with nothing left in it. */
private fun Context.clear(handled: (Map<String, String>) -> Boolean) {
  val manager = NotificationManagerCompat.from(this)
  val left = mutableSetOf<String>()
  for (item in manager.activeNotifications) {
    val extras = item.notification.extras
    val about = reference(extras.getString("review")) ?: reference(extras.getString("notice"), noticeFields) ?: continue
    if (handled(about)) manager.cancel(item.tag, item.id) else left += item.notification.group
  }
  for (stack in listOf(channel, mailboxes)) if (stack !in left) manager.cancel(stack, 0)
}

// A push says how many requests wait, and nothing about which. There is no value when nobody is signed in.
private fun Context.recount(count: Int) {
  val value = SharedState.widget(this)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return
  // One of the listed requests may be among those that are done. A new one leaves the others as they are.
  if (count < value.optInt("count")) value.remove("items")
  SharedState.setWidget(this, value.put("count", count).toString())
}

private object Reviews {
  // A permission dialog or a Firebase callback may finish after sign-out.
  // Serialize delivery with cleanup so a message already in flight cannot
  // put an alert back after cancelAll.
  @Volatile var generation = 0L
    private set

  @Synchronized fun enable(context: Context, started: Long): Boolean {
    if (started != generation) return false
    context.getSharedPreferences(channel, 0).edit().putBoolean("enabled", true).apply()
    return true
  }

  @Synchronized fun stop(context: Context?, all: Boolean) {
    generation++
    tap.set(null)
    notice.set(null)
    if (context == null) return
    context.getSharedPreferences(channel, 0).edit().remove("enabled").apply()
    if (all) NotificationManagerCompat.from(context).cancelAll() else context.clear { true }
  }

  val tap = AtomicReference<Pair<Long, Map<String, String>>?>()
  val notice = AtomicReference<Pair<Long, Map<String, String>>?>()
  @Volatile var module = WeakReference<ReviewResponseModule>(null)
  @Volatile var foreground = false
}

private fun Context.messaging(): FirebaseMessaging? = runCatching {
  if (GoogleApiAvailabilityLight.getInstance().isGooglePlayServicesAvailable(this) != ConnectionResult.SUCCESS ||
    FirebaseApp.getApps(this).none { it.name == FirebaseApp.DEFAULT_APP_NAME }) return null
  FirebaseMessaging.getInstance()
}.getOrNull()

private fun Context.makeChannel() {
  if (Build.VERSION.SDK_INT >= 26) {
    getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(channel, getString(R.string.mcp_requests), NotificationManager.IMPORTANCE_HIGH)
    )
    // Its own channel, so the icon dot and number stand for requests only.
    getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(mailboxes, getString(R.string.mcp_inboxes), NotificationManager.IMPORTANCE_HIGH)
        .apply { setShowBadge(false) }
    )
  }
}

private fun Context.notificationsEnabled(id: String = channel): Boolean {
  if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return false
  return Build.VERSION.SDK_INT < 26 ||
    getSystemService(NotificationManager::class.java).getNotificationChannel(id)?.importance != NotificationManager.IMPORTANCE_NONE
}

class ReviewResponseModule : Module() {
  fun ready() = sendEvent("reviewReady", Bundle.EMPTY)
  fun noticeReady() = sendEvent("noticeReady", Bundle.EMPTY)
  fun refresh() = sendEvent("tokenChanged", Bundle.EMPTY)

  override fun definition() = ModuleDefinition {
    Name("ReviewResponse")
    Events("reviewReady", "tokenChanged", "noticeReady")
    // Sent with the registration, so the server only sends what this build shows.
    Constant("capabilities") { listOf("expiring", "connection", "badge", "preview") }
    // Leaves only the notifications of that workspace that are still about something (delivered.ts). The dot or number
    // on the icon follows: Android counts what is on the screen, and an app can't set it.
    Function("keepNotifications") { user: String, workspace: String, open: List<String> ->
      appContext.reactContext?.clear { about ->
        about["userId"] == user && about["workspaceId"] == workspace &&
          (about["mailboxId"] ?: listOf("id", "createdAt", "revision").joinToString("/") { about.getValue(it) }) !in open
      }
      Unit
    }
    AsyncFunction("takeNoticeAsync") {
      Reviews.notice.getAndSet(null)?.takeIf { it.first > SystemClock.elapsedRealtime() }?.second
    }
    OnCreate { Reviews.module = WeakReference(this@ReviewResponseModule) }
    OnActivityEntersForeground { Reviews.foreground = true }
    OnActivityEntersBackground { Reviews.foreground = false }
    OnDestroy {
      if (Reviews.module.get() === this@ReviewResponseModule) {
        Reviews.foreground = false
        Reviews.module.clear()
      }
    }
    AsyncFunction("takeAsync") {
      Reviews.tap.getAndSet(null)?.takeIf { it.first > SystemClock.elapsedRealtime() }?.second
    }
    AsyncFunction("statusAsync") {
      val context = appContext.reactContext
      when {
        context == null || context.messaging() == null -> "unavailable"
        context.notificationsEnabled() -> "authorized"
        Build.VERSION.SDK_INT >= 33 && !context.getSharedPreferences(channel, 0).getBoolean("asked", false) -> "undetermined"
        else -> "denied"
      }
    }
    AsyncFunction("registerAsync") { promise: Promise ->
      val started = Reviews.generation
      val context = appContext.reactContext
      val messaging = context?.messaging()
      val permissions = appContext.permissions
      if (context == null || messaging == null || permissions == null || appContext.currentActivity == null) {
        promise.reject("ERR_UNAVAILABLE", "Notifications unavailable", null)
        return@AsyncFunction
      }
      context.makeChannel()
      val register = {
        if (!context.notificationsEnabled()) {
          promise.reject("ERR_DENIED", "Notifications disabled", null)
        } else {
          messaging.token.addOnCompleteListener { task ->
            if (task.isSuccessful && !task.result.isNullOrBlank() && Reviews.enable(context, started)) {
              promise.resolve(mapOf("platform" to "android", "token" to task.result))
            } else promise.reject("ERR_UNAVAILABLE", "Registration failed", null)
          }
        }
        Unit
      }
      if (Build.VERSION.SDK_INT >= 33 && !context.notificationsEnabled()) {
        context.getSharedPreferences(channel, 0).edit().putBoolean("asked", true).apply()
        permissions.askForPermissions({ register() }, Manifest.permission.POST_NOTIFICATIONS)
      } else register()
    }
    AsyncFunction("clearAlertsAsync") {
      Reviews.stop(appContext.reactContext, all = true)
    }
    AsyncFunction("unregisterAsync") { promise: Promise ->
      val context = appContext.reactContext
      Reviews.stop(context, all = false)
      val messaging = context?.messaging()
      if (messaging == null) promise.resolve() else messaging.deleteToken().addOnCompleteListener {
        if (it.isSuccessful) promise.resolve() else promise.reject("ERR_UNAVAILABLE", "Unregistration failed", null)
      }
    }
  }
}

// An explicit, private activity handles a tap even on cold start. Keep all data
// out of the exported launcher intent and revalidate the reference in the app.
class ApprovalReviewActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val notice = reference(intent.getStringExtra("notice"), noticeFields)
    if (notice != null && savedInstanceState == null) {
      Reviews.notice.set(SystemClock.elapsedRealtime() + 120000L to notice)
      clear { it == notice }
      launchApp()
      Reviews.module.get()?.noticeReady()
      return finish()
    }
    val ref = reference(intent.getStringExtra("review"))
    if (ref != null && savedInstanceState == null) {
      val choice = intent.getStringExtra("localChoice")
      val destination = if (choice == "APPROVE" || choice == "REJECT") ref + ("localChoice" to choice) else ref
      Reviews.tap.set(SystemClock.elapsedRealtime() + 120000L to destination)
      // A button doesn't take it away, unlike a tap on the text.
      clear { it == ref }
      launchApp()
      Reviews.module.get()?.ready()
    }
    finish()
  }

  private fun launchApp() {
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      startActivity(it.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP))
    }
  }
}

class ApprovalMessagingService : FirebaseMessagingService() {
  // Reconcile via the signed-in registration path. A background or cold
  // app reconciles on its next foreground read. Never emit the token itself.
  override fun onNewToken(token: String) {
    if (Reviews.foreground && getSharedPreferences(channel, 0).getBoolean("enabled", false)) {
      Reviews.module.get()?.refresh()
    }
  }

  override fun onMessageReceived(message: RemoteMessage) = synchronized(Reviews) {
    deliver(message)
  }

  private fun deliver(message: RemoteMessage) {
    if (!getSharedPreferences(channel, 0).getBoolean("enabled", false)) return
    message.data["badge"]?.toIntOrNull()?.let { recount(it) }
    message.data["notice"]?.let { return showNotice(it) }
    // The app shows its own card for a new request, but none for a reminder.
    val expiring = message.data["expiring"]?.toIntOrNull() ?: 0
    if ((Reviews.foreground && expiring == 0) || !notificationsEnabled()) return
    val raw = message.data["review"]
    val ref = reference(raw) ?: return
    makeChannel()
    val title = when {
      expiring > 1 -> getString(R.string.mcp_expiring_many, expiring)
      expiring == 1 -> getString(R.string.mcp_expiring)
      else -> getString(R.string.mcp_new)
    }
    val body = getString(if (expiring > 1) R.string.mcp_open_many else R.string.mcp_open)
    val icon = R.drawable.ic_approval
    fun alert(title: String, text: String, opened: String = text) = NotificationCompat.Builder(this, channel)
      .setSmallIcon(icon).setContentTitle(title).setContentText(text)
      .setStyle(NotificationCompat.BigTextStyle().bigText(opened))
    fun open(choice: String) = PendingIntent.getActivity(this, 0,
      Intent(this, ApprovalReviewActivity::class.java)
        .setAction(UUID.randomUUID().toString()).putExtra("review", raw).putExtra("localChoice", choice),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
    val tap = open("REVIEW")
    // A reminder about several requests is about none of their subjects.
    val email = if (expiring > 1) null else SealedEmail.open(message.data["preview"], ref, SharedState.previewKey(this))
    val shown = if (email == null) alert(title, body) else alert(
      if (expiring == 1) getString(R.string.mcp_expires) else email.asks(this),
      email.subject(this), email.subject(this) + "\n" + email.recipients(this))
    show(channel, R.string.mcp_requests, ref.getValue("id"), shown
      .addExtras(Bundle().apply { putString("review", raw) })
      .setAutoCancel(true).setContentIntent(tap)
      // The lock screen says no more than this, unless the person lets it show private notifications.
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(alert(title, body).build())
      .addAction(NotificationCompat.Action.Builder(icon, getString(R.string.mcp_review), tap)
        .setAuthenticationRequired(true).build())
      .addAction(NotificationCompat.Action.Builder(icon, getString(R.string.mcp_approve), open("APPROVE"))
        .setAuthenticationRequired(true).build())
      .addAction(NotificationCompat.Action.Builder(icon, getString(R.string.mcp_reject), open("REJECT"))
        .setAuthenticationRequired(true).build())
      .setPriority(NotificationCompat.PRIORITY_HIGH))
  }

  private fun showNotice(raw: String) {
    // An unknown kind has no text here. Never show an empty or wrong one.
    val notice = reference(raw, noticeFields)?.takeIf { it["kind"] == "connection" } ?: return
    makeChannel()
    if (!notificationsEnabled(mailboxes)) return
    val body = getString(R.string.mcp_reconnect_open)
    fun alert() = NotificationCompat.Builder(this, mailboxes)
      .setSmallIcon(R.drawable.ic_approval).setContentTitle(getString(R.string.mcp_reconnect)).setContentText(body)
    val tap = PendingIntent.getActivity(this, 0,
      Intent(this, ApprovalReviewActivity::class.java)
        .setAction(UUID.randomUUID().toString()).putExtra("notice", raw),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
    show(mailboxes, R.string.mcp_inboxes, notice.getValue("mailboxId"), alert()
      .addExtras(Bundle().apply { putString("notice", raw) })
      .setAutoCancel(true).setContentIntent(tap)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(alert().build())
      .setPriority(NotificationCompat.PRIORITY_HIGH))
  }
}
