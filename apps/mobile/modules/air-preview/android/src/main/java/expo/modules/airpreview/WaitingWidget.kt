package expo.modules.airpreview

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.appwidget.AppWidgetProviderInfo
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.text.TextPaint
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews

/** How many emails wait for a decision. It reads what the app left for it and nothing else: no network, no session. */
class WaitingWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = refresh(context)
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) = refresh(context)

  override fun onReceive(context: Context, intent: Intent) {
    // Another language, or a request that expires. Everything else comes from the system's own widget calls.
    if (intent.action == Intent.ACTION_LOCALE_CHANGED || intent.action == TICK) refresh(context) else super.onReceive(context, intent)
  }

  companion object {
    private const val TICK = "expo.modules.airpreview.WAITING"

    /** Draws every widget again, and once more when the next request expires. */
    fun refresh(context: Context) {
      val manager = context.getSystemService(AppWidgetManager::class.java) ?: return
      val ids = manager.getAppWidgetIds(ComponentName(context, WaitingWidget::class.java))
      val now = System.currentTimeMillis()
      val state = if (ids.isEmpty()) null else
        Waiting.read(SharedState.widget(context), SharedState.widgetWritten(context), SharedState.previewKey(context) != null)?.at(now)
      for (id in ids) manager.updateAppWidget(id, Drawing(context, state, now, manager.getAppWidgetOptions(id)).views())

      val tick = PendingIntent.getBroadcast(context, 0, Intent(context, WaitingWidget::class.java).setAction(TICK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      val alarms = context.getSystemService(AlarmManager::class.java) ?: return
      // Doesn't wake the phone. It is redrawn when somebody can look at it.
      state?.next(now)?.let { alarms.set(AlarmManager.RTC, it, tick) } ?: alarms.cancel(tick)
    }
  }
}

private class Drawing(private val context: Context, private val state: Waiting?, private val now: Long, private val options: Bundle) {
  private val density = context.resources.displayMetrics.density
  private val fontScale = context.resources.configuration.fontScale
  // Some phones show widgets on the lock screen. A subject never goes there.
  private val requests = if (options.getInt(AppWidgetManager.OPTION_APPWIDGET_HOST_CATEGORY) and
    AppWidgetProviderInfo.WIDGET_CATEGORY_KEYGUARD != 0) emptyList() else state?.requests.orEmpty()
  private val summary = when (state?.count) {
    null -> context.getString(R.string.widget_sign_in)
    0 -> context.getString(R.string.widget_clear)
    1 -> context.getString(R.string.widget_one)
    else -> context.getString(R.string.widget_many, state.count)
  }

  fun views(): RemoteViews {
    // The phone takes the largest one that fits.
    if (Build.VERSION.SDK_INT >= 31) return RemoteViews(
      listOf(SizeF(60f, 40f), SizeF(170f, 40f), SizeF(100f, 88f), SizeF(240f, 100f), SizeF(240f, 145f), SizeF(240f, 190f))
        .associateWith { draw(it.width, it.height) })
    fun size(name: String) = options.getInt(name).takeIf { it > 0 }?.toFloat() ?: 110f
    return RemoteViews(
      draw(size(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH), size(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)),
      draw(size(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH), size(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT)))
  }

  private fun draw(width: Float, height: Float): RemoteViews {
    val count = state?.count ?: 0
    return when {
      height < 88 -> line(count, width)
      count > 0 && width >= 240 -> wide(count, width, height)
      else -> layout(R.layout.widget_square).also { number(it, count, width) }
    }.apply {
      setOnClickPendingIntent(android.R.id.background, open("attention"))
      setContentDescription(android.R.id.background, summary)
    }
  }

  private fun layout(id: Int) = RemoteViews(context.packageName, id)
  private fun RemoteViews.show(id: Int, visible: Boolean) = setViewVisibility(id, if (visible) View.VISIBLE else View.GONE)

  private fun line(count: Int, width: Float) = layout(R.layout.widget_line).apply {
    show(R.id.widget_mark, width >= 170)
    show(R.id.widget_number, count > 0)
    setTextViewText(R.id.widget_number, count.toString())
    setTextViewText(R.id.widget_label, if (count > 0) context.getString(R.string.widget_waiting) else summary)
  }

  /** The number with "waiting" under it, or a sentence and the plane when there is nothing to do. */
  private fun number(views: RemoteViews, count: Int, width: Float) = views.apply {
    show(R.id.widget_number, count > 0)
    show(R.id.widget_label, count > 0)
    show(R.id.widget_message, count == 0)
    setTextViewText(R.id.widget_number, count.toString())
    // As large as the person reads, as long as the word still fits beside the edge.
    setTextViewTextSize(R.id.widget_label, TypedValue.COMPLEX_UNIT_DIP, minOf(15 * fontScale, (width - 24) / 6))
    setTextViewText(R.id.widget_message, summary)
    if (count == 0) show(R.id.widget_plane, fontScale < 1.5f)
  }

  private fun wide(count: Int, width: Float, height: Float) = number(layout(R.layout.widget_wide), count, 108f).apply {
    show(R.id.widget_requests, requests.isNotEmpty())
    show(R.id.widget_invitation, requests.isEmpty())
    removeAllViews(R.id.widget_requests)
    val fit = ((height - 15) / (33 * fontScale + 9)).toInt().coerceIn(1, 3)
    requests.take(fit).forEachIndexed { index, request -> addView(R.id.widget_requests, row(request, index, width - 132)) }
  }

  private fun row(request: Waiting.Request, index: Int, width: Float) = layout(R.layout.widget_request).apply {
    val left = request.expiresAt?.let { Expiry(it, now) }
    val time = left?.let { context.getString(it.text, it.count) }.orEmpty()
    val asker = if (request.asker.length > 20) request.asker.take(19) + "…" else request.asker
    // "Claude · Expires in 3 h", or the time alone when there is no room for both.
    val paint = TextPaint().apply { textSize = 11 * fontScale * density }
    val named = asker.isNotEmpty() && (time.isEmpty() || paint.measureText("$asker · $time") <= width * density)
    val before = if (!named) "" else if (time.isEmpty()) asker else "$asker · "
    show(R.id.widget_divider, index > 0)
    setTextViewText(R.id.widget_subject, request.subject)
    setTextViewText(R.id.widget_detail, if (left?.soon == true) before else before + time)
    setTextViewText(R.id.widget_soon, if (left?.soon == true) time else "")
    setContentDescription(R.id.widget_request, listOf(request.subject, request.asker, time).filter { it.isNotEmpty() }.joinToString(", "))
    setOnClickPendingIntent(R.id.widget_request, open("attention", request.id))
  }

  private fun open(to: String, id: String = "") = PendingIntent.getActivity(context, 0, OpenActivity.intent(context, to, id),
    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
}
