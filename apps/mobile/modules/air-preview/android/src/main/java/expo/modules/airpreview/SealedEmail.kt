package expo.modules.airpreview

import android.content.Context
import android.text.format.DateUtils
import android.util.Base64
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * What the server says about an email, sealed with a key only this phone has (docs/mobile/notifications.md). The rules
 * are those of notify-extension/NotifyService.swift: what isn't exactly as expected isn't shown, and nothing is logged.
 */
internal class SealedEmail private constructor(
  private val subject: String, private val to: String, private val others: Int,
  private val assistant: String?, private val sendAt: Long?,
) {
  fun asks(context: Context): String =
    if (assistant == null) context.getString(R.string.mcp_new) else context.getString(R.string.mcp_asks, assistant)

  fun subject(context: Context): String = subject.ifEmpty { context.getString(R.string.mcp_no_subject) }

  fun recipients(context: Context): String {
    val people = if (others == 0) context.getString(R.string.mcp_to, to) else context.getString(R.string.mcp_to_more, to, others)
    if (sendAt == null || sendAt <= System.currentTimeMillis()) return people
    // The day itself. "Tomorrow" is wrong once it has been on the screen overnight.
    return people + " · " + DateUtils.formatDateTime(context, sendAt,
      DateUtils.FORMAT_SHOW_WEEKDAY or DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_ABBREV_ALL)
  }

  companion object {
    fun open(sealed: String?, review: Map<String, String>, key: ByteArray?): SealedEmail? {
      if (sealed == null || sealed.length > 4096 || key == null || key.size != 32) return null
      return runCatching {
        val bytes = Base64.decode(sealed, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, bytes, 0, 12))
        // It opens for the request it was sealed for, in that version, and for no other.
        cipher.updateAAD(listOf("workspaceId", "id", "revision").joinToString(".") { review.getValue(it) }.encodeToByteArray())
        val value = JSONObject(cipher.doFinal(bytes, 12, bytes.size - 12).decodeToString())
        fun optional(name: String, limit: Int) = if (value.has(name)) line(value.get(name), limit) else null
        SealedEmail(
          line(value.get("s"), 500).trim(), line(value.get("t"), 320).also { require(it.isNotEmpty()) },
          (value.get("n") as Int).also { require(it >= 0) }, optional("a", 100)?.ifEmpty { null },
          optional("at", 64)?.let(::date),
        )
      }.getOrNull()
    }

    // One line of somebody else's text. Nothing in it breaks the line, or turns around what stands beside it.
    private fun line(value: Any, limit: Int): String {
      val text = value as String
      require(text.length <= limit && text.none { it.isISOControl() || it in '\u2028'..'\u202e' || it in '\u2066'..'\u2069' })
      return text
    }

    private fun date(text: String): Long = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
      .apply { timeZone = TimeZone.getTimeZone("UTC") }.parse(text)!!.time
  }
}
