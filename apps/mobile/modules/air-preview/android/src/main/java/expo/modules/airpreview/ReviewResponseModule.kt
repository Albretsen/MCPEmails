package expo.modules.airpreview

import android.Manifest
import android.app.Activity
import android.app.Notification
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

private object Reviews {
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
      NotificationChannel(channel, getString(R.string.mcp_approvals), NotificationManager.IMPORTANCE_HIGH)
    )
    // Its own channel, so the icon dot and number stand for approvals only.
    getSystemService(NotificationManager::class.java).createNotificationChannel(
      NotificationChannel(mailboxes, getString(R.string.mcp_mailboxes), NotificationManager.IMPORTANCE_HIGH)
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
    Constant("capabilities") { listOf("expiring", "connection", "badge") }
    // Android derives the icon dot or number from notifications still on
    // screen. An app can only take it away, never set a number of its own.
    Function("setBadge") { count: Int ->
      if (count <= 0) appContext.reactContext?.let { NotificationManagerCompat.from(it).cancel(channel, 0) }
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
            if (task.isSuccessful && !task.result.isNullOrBlank()) {
              context.getSharedPreferences(channel, 0).edit().putBoolean("enabled", true).apply()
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
    AsyncFunction("unregisterAsync") { promise: Promise ->
      Reviews.tap.set(null)
      Reviews.notice.set(null)
      val context = appContext.reactContext
      context?.let {
        it.getSharedPreferences(channel, 0).edit().remove("enabled").apply()
        NotificationManagerCompat.from(it).cancel(channel, 0)
        NotificationManagerCompat.from(it).cancel(mailboxes, 0)
      }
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
      NotificationManagerCompat.from(this).cancel(mailboxes, 0)
      launchApp()
      Reviews.module.get()?.noticeReady()
      return finish()
    }
    val ref = reference(intent.getStringExtra("review"))
    if (ref != null && savedInstanceState == null) {
      val choice = intent.getStringExtra("localChoice")
      val destination = if (choice == "APPROVE" || choice == "REJECT") ref + ("localChoice" to choice) else ref
      Reviews.tap.set(SystemClock.elapsedRealtime() + 120000L to destination)
      NotificationManagerCompat.from(this).cancel(channel, 0)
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

  override fun onMessageReceived(message: RemoteMessage) {
    if (!getSharedPreferences(channel, 0).getBoolean("enabled", false)) return
    message.data["notice"]?.let { return showNotice(it) }
    // The app shows its own banner for a new request, but none for a reminder.
    val expiring = message.data["expiring"]?.toIntOrNull() ?: 0
    if ((Reviews.foreground && expiring == 0) || !notificationsEnabled()) return
    val raw = message.data["review"]
    if (reference(raw) == null) return
    makeChannel()
    val title = when {
      expiring > 1 -> getString(R.string.mcp_expiring_many, expiring)
      expiring == 1 -> getString(R.string.mcp_expiring)
      else -> getString(R.string.mcp_request)
    }
    val body = getString(R.string.mcp_open)
    val icon = R.drawable.ic_approval
    fun alert() = NotificationCompat.Builder(this, channel)
      .setSmallIcon(icon).setContentTitle(title).setContentText(body)
    fun open(choice: String) = PendingIntent.getActivity(this, 0,
      Intent(this, ApprovalReviewActivity::class.java)
        .setAction(UUID.randomUUID().toString()).putExtra("review", raw).putExtra("localChoice", choice),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
    val tap = open("REVIEW")
    val notification = alert()
      .setAutoCancel(true).setContentIntent(tap)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(alert().build())
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .addAction(NotificationCompat.Action.Builder(icon, getString(R.string.mcp_review), tap)
        .setAuthenticationRequired(true).build())
      .addAction(NotificationCompat.Action.Builder(icon, getString(R.string.mcp_approve), open("APPROVE"))
        .setAuthenticationRequired(true).build())
      .addAction(NotificationCompat.Action.Builder(icon, getString(R.string.mcp_reject), open("REJECT"))
        .setAuthenticationRequired(true).build())
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      // Launchers that show numbers use this one. Others show a dot.
      .setNumber(message.data["badge"]?.toIntOrNull()?.coerceAtLeast(1) ?: 1).build()
    post(channel, notification)
  }

  private fun showNotice(raw: String) {
    // An unknown kind has no text here. Never show an empty or wrong one.
    if (reference(raw, noticeFields)?.get("kind") != "connection") return
    makeChannel()
    if (!notificationsEnabled(mailboxes)) return
    val body = getString(R.string.mcp_reconnect_open)
    fun alert() = NotificationCompat.Builder(this, mailboxes)
      .setSmallIcon(R.drawable.ic_approval).setContentTitle(getString(R.string.mcp_reconnect)).setContentText(body)
    val tap = PendingIntent.getActivity(this, 0,
      Intent(this, ApprovalReviewActivity::class.java)
        .setAction(UUID.randomUUID().toString()).putExtra("notice", raw),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
    post(mailboxes, alert().setAutoCancel(true).setContentIntent(tap)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(alert().build())
      .setPriority(NotificationCompat.PRIORITY_HIGH).build())
  }

  private fun post(tag: String, notification: Notification) {
    try {
      NotificationManagerCompat.from(this).notify(tag, 0, notification)
    } catch (_: SecurityException) {
      // Permission was revoked during delivery. The in-app queue remains authoritative.
    }
  }
}
