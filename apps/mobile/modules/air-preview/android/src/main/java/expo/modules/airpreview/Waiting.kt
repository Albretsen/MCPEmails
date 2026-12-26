package expo.modules.airpreview

import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

private const val minute = 60_000L
private const val hour = 60 * minute
private const val day = 24 * hour

/** What the app left for its widget (src/launch/widget.ts), and what is left of it later on. The rules of widget-extension/Waiting.swift. */
internal data class Waiting(val count: Int, val requests: List<Request>, val expires: List<Long?>) {
  /** [asker] is the assistant. Without a name, who the email is for. */
  data class Request(val id: String, val subject: String, val asker: String, val expiresAt: Long?)

  /** What is left of it at that moment: a request that expired is gone. */
  fun at(now: Long): Waiting {
    val left = expires.filter { it == null || it > now }
    val waiting = count - (expires.size - left.size)
    return Waiting(waiting, requests.filter { it.expiresAt == null || it.expiresAt > now }.take(waiting), left)
  }

  /** When it looks different without anyone writing it. */
  fun next(now: Long): Long? {
    val ends = requests.mapNotNull { it.expiresAt }
    // At the exact hour it still says the longer time.
    return (expires.filterNotNull() + ends + ends.flatMap { end -> Expiry.steps.map { end - it + 1000 } }).filter { it > now }.minOrNull()
  }

  companion object {
    /** Null when nobody is signed in. [written] is when the value last changed, which a push does too. */
    fun read(json: String?, written: Long, subjects: Boolean): Waiting? = runCatching {
      val value = JSONObject(json ?: return null)
      val count = value.getInt("count")
      var expires = value.optJSONArray("expires")?.let { ends -> List(ends.length()) { date(ends.optString(it)) } }.orEmpty()
      var requests = value.optJSONArray("items").takeIf { subjects }?.let { items ->
        List(minOf(items.length(), 3)) {
          val item = items.getJSONObject(it)
          Request(item.optString("id"), item.optString("subject"), item.optString("assistant").ifEmpty { item.optString("to") },
            date(item.optString("expiresAt")))
        }
      }.orEmpty()
      // A push changes the number and nothing else. From then on nobody knows which requests it
      // counts: too many is better than hiding one, and a request that may be decided isn't shown.
      if (written - value.optLong("at") > 5000 || expires.size != count) {
        if (count < expires.size) requests = emptyList()
        expires = emptyList()
      }
      if (count < 0) null else Waiting(count, requests, expires)
    }.getOrNull()

    private fun date(text: String): Long? = runCatching {
      SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.parse(text)?.time
    }.getOrNull()
  }
}

/** The words of expiry() in src/i18n/dates.ts. */
internal class Expiry(end: Long, now: Long) {
  private val left = maxOf(0, end - now)
  private val minutes = (left / minute).toInt()

  /** Worth a color. */
  val soon = left <= hour

  // Not drawn every minute. In steps of five it still never promises more time than there is.
  val count = when {
    minutes < 5 -> minutes
    minutes < 60 -> minutes - minutes % 5
    left < day -> (left / hour).toInt()
    else -> (left / day).toInt()
  }
  val text = when {
    minutes < 1 -> R.string.widget_ends_now
    minutes < 60 -> R.string.widget_ends_minutes
    left < day -> R.string.widget_ends_hours
    count == 1 -> R.string.widget_ends_day
    else -> R.string.widget_ends_days
  }

  companion object {
    /** How long before the end the words change. */
    val steps = listOf(1, 2, 3, 4).map { it * minute } + (5..60 step 5).map { it * minute } + (2..24).map { it * hour } + (2..14).map { it * day }
  }
}
