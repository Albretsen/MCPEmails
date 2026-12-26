package expo.modules.airpreview

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.util.SizeF
import android.util.TypedValue
import androidx.core.view.ViewCompat
import java.io.File
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * A PDF as one long sheet. Each page is drawn once at about the width of the screen. As soon
 * as it stands still, what is on screen is drawn again as sharp as the screen can show it.
 */
internal class PdfView(context: Context, private val file: File, private val failed: () -> Unit) : ZoomView(context) {
  // The system draws one page at a time, so all of that happens in one line of work.
  private val worker = Executors.newSingleThreadExecutor()
  private var pdf: PdfRenderer? = null
  private var busy = true

  private var sizes = emptyList<SizeF>()
  /** Where the pages are at zoom 1. */
  private var pages = emptyList<RectF>()
  private val drawn = HashMap<Int, Bitmap>()
  private var sharp: Bitmap? = null
  private var sharpAt = RectF()
  private val sharpen = Runnable { sharpen() }

  private val density = resources.displayMetrics.density
  private val paper = Paint().apply { color = Color.WHITE }
  private val smooth = Paint(Paint.FILTER_BITMAP_FLAG)
  private val label = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    textAlign = Paint.Align.CENTER
    textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, 14f, resources.displayMetrics)
  }
  private val badge = Paint(Paint.ANTI_ALIAS_FLAG)
  private var current = -1
  private var movedAt = 0L

  init {
    most = 6f
    work({
      val opened = PdfRenderer(ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY))
      pdf = opened
      List(opened.pageCount) { index -> opened.openPage(index).use { SizeF(max(1, it.width).toFloat(), max(1, it.height).toFloat()) } }
    }) { read ->
      // Damaged, or with a password.
      if (read.isNullOrEmpty()) return@work failed()
      sizes = read
      arrange()
    }
  }

  /** `then` gets null when it didn't work. Nothing comes back after the view is gone. */
  private fun <T> work(task: () -> T, then: (T?) -> Unit) {
    busy = true
    worker.execute {
      val result = runCatching(task).getOrNull()
      post {
        if (worker.isShutdown) return@post
        busy = false
        then(result)
      }
    }
  }

  private fun arrange() {
    if (width == 0 || height == 0 || sizes.isEmpty()) return
    // Turning the phone keeps the place.
    val part = if (contentHeight > 0) atY / (contentHeight * zoom) else 0f
    val gap = 8 * density
    var top = 0f
    pages = sizes.map { size ->
      RectF(0f, top, width.toFloat(), top + width * size.height / size.width).also { top = it.bottom + gap }
    }
    drawn.clear()
    sharp = null
    lay(width.toFloat(), top - gap, part * (top - gap))
  }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    arrange()
  }

  private fun visible(): IntRange {
    val top = -atY / zoom
    val bottom = (height - atY) / zoom
    return max(0, pages.indexOfFirst { it.bottom > top })..pages.indexOfLast { it.top < bottom }
  }

  override fun moved() {
    if (pages.isEmpty()) return
    movedAt = SystemClock.uptimeMillis()
    val middle = (height / 2 - atY) / zoom
    val page = max(0, pages.indexOfLast { it.top <= middle })
    if (page != current) {
      current = page
      ViewCompat.setStateDescription(this, position())
    }
    next()
    removeCallbacks(sharpen)
    postDelayed(sharpen, 120)
  }

  private fun position() = "${current + 1} / ${pages.size}"

  /** Draws the page that is missed most: one on screen, else one close to it. */
  private fun next() {
    if (busy || pages.isEmpty()) return
    val seen = visible()
    val near = seen.first - 2..seen.last + 2
    drawn.keys.removeAll { it !in near }
    val index = (seen + near).firstOrNull { it in pages.indices && it !in drawn } ?: return
    val size = sizes[index]
    val scale = min(min(width, 1200) / size.width, sqrt(4e6f / (size.width * size.height)))
    work({
      image((size.width * scale).toInt(), (size.height * scale).toInt()).also { paint(it, index, RectF(0f, 0f, it.width.toFloat(), it.height.toFloat())) }
    }) { page ->
      // One that can't be drawn stays white, and isn't tried again and again.
      drawn[index] = page ?: image(1, 1)
      postInvalidateOnAnimation()
      next()
    }
  }

  private fun sharpen() {
    if (busy) {
      postDelayed(sharpen, 60)
      return
    }
    val seen = visible()
    if (seen.all { (drawn[it]?.width ?: 0) >= pages[it].width() * zoom * .95f }) return
    val areas = seen.map { index -> pages[index].let { RectF(it.left * zoom + atX, it.top * zoom + atY, it.right * zoom + atX, it.bottom * zoom + atY) } }
    val at = RectF(-atX / zoom, -atY / zoom, (width - atX) / zoom, (height - atY) / zoom)
    val wide = width
    val high = height
    work({ image(wide, high).also { image -> seen.forEachIndexed { place, index -> paint(image, index, areas[place]) } } }) { image ->
      if (image != null) {
        sharp = image
        sharpAt = at
      }
      postInvalidateOnAnimation()
      next()
    }
  }

  private fun image(width: Int, height: Int) = Bitmap.createBitmap(max(1, width), max(1, height), Bitmap.Config.ARGB_8888)

  /** `area`: where the whole page would be on the image, which can hold only a part of it. */
  private fun paint(image: Bitmap, index: Int, area: RectF) {
    val part = Rect(0, 0, image.width, image.height)
    if (!part.intersect(area.left.toInt(), area.top.toInt(), area.right.toInt() + 1, area.bottom.toInt() + 1)) return
    Canvas(image).drawRect(area, paper)
    requireNotNull(pdf).openPage(index).use { page ->
      val fit = Matrix()
      fit.setScale(area.width() / page.width, area.height() / page.height)
      fit.postTranslate(area.left, area.top)
      page.render(image, part, fit, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
    }
  }

  override fun onDraw(canvas: Canvas) {
    if (pages.isEmpty()) return
    canvas.save()
    canvas.translate(atX, atY)
    canvas.scale(zoom, zoom)
    for (index in visible()) {
      canvas.drawRect(pages[index], paper)
      drawn[index]?.let { canvas.drawBitmap(it, null, pages[index], smooth) }
    }
    sharp?.let { canvas.drawBitmap(it, null, sharpAt, smooth) }
    canvas.restore()
    if (pages.size > 1) drawPosition(canvas)
  }

  /** "3 / 12", for as long as it moves and a moment after. */
  private fun drawPosition(canvas: Canvas) {
    val age = SystemClock.uptimeMillis() - movedAt
    if (age > 1500) return
    val shade = min(1f, (1500 - age) / 300f)
    val text = position()
    val y = height - 28 * density
    val halfWidth = label.measureText(text) / 2 + 12 * density
    val halfHeight = label.textSize / 2 + 7 * density
    badge.color = Color.argb((shade * 190).toInt(), 17, 29, 51)
    label.color = Color.argb((shade * 255).toInt(), 255, 255, 255)
    canvas.drawRoundRect(width / 2f - halfWidth, y - halfHeight, width / 2f + halfWidth, y + halfHeight, halfHeight, halfHeight, badge)
    canvas.drawText(text, width / 2f, y - (label.ascent() + label.descent()) / 2, label)
    postInvalidateDelayed(if (age < 1200) 1200 - age else 16)
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    removeCallbacks(sharpen)
    // Not before the page that is being drawn.
    busy = true
    worker.execute { pdf?.close() }
    worker.shutdown()
  }
}
