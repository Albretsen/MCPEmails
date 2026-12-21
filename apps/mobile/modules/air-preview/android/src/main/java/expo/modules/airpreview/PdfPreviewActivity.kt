package expo.modules.airpreview

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.Build
import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File
import java.util.concurrent.Executors

// Internal, read-only preview. Render one bounded page at a time off the UI thread.
class PdfPreviewActivity : Activity() {
  private val worker = Executors.newSingleThreadExecutor()
  private lateinit var page: ImageView
  private lateinit var status: TextView
  private lateinit var previous: Button
  private lateinit var next: Button
  private var index = 0

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)
    else window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)

    val layout = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(Color.rgb(17, 29, 51))
    }
    ViewCompat.setOnApplyWindowInsetsListener(layout) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets
    }
    fun control(label: String, click: () -> Unit) = Button(this, null, android.R.attr.borderlessButtonStyle).apply {
      text = label
      isAllCaps = false
      setTextColor(Color.rgb(175, 213, 255))
      setOnClickListener { click() }
    }
    status = TextView(this).apply {
      gravity = Gravity.CENTER
      textSize = 17f
      accessibilityLiveRegion = android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    val header = LinearLayout(this).apply {
      gravity = Gravity.CENTER_VERTICAL
      addView(status, LinearLayout.LayoutParams(0, -2, 1f))
      addView(control(getString(R.string.mcp_done)) { finish() })
    }
    layout.addView(header)
    page = ImageView(this).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
    layout.addView(page, LinearLayout.LayoutParams(-1, 0, 1f))
    previous = control(getString(R.string.mcp_previous)) { render(index - 1) }
    next = control(getString(R.string.mcp_next)) { render(index + 1) }
    layout.addView(LinearLayout(this).apply {
      addView(previous, LinearLayout.LayoutParams(0, -2, 1f))
      addView(next, LinearLayout.LayoutParams(0, -2, 1f))
    })
    setContentView(layout)
    render(savedInstanceState?.getInt("page") ?: 0)
  }

  override fun onSaveInstanceState(outState: Bundle) {
    outState.putInt("page", index)
    super.onSaveInstanceState(outState)
  }

  private fun render(target: Int) {
    previous.isEnabled = false
    next.isEnabled = false
    index = target
    status.text = getString(R.string.mcp_loading)
    worker.execute {
      try {
        val file = File(requireNotNull(intent.data?.path)).canonicalFile
        require(file.parentFile == File(cacheDir, "DocumentPicker").canonicalFile && file.isFile)
        ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
          PdfRenderer(descriptor).use { pdf ->
            val count = pdf.pageCount
            pdf.openPage(target).use { source ->
              val scale = 2048.0 / maxOf(source.width, source.height).coerceAtLeast(1)
              val image = Bitmap.createBitmap(
                (source.width * scale).toInt().coerceAtLeast(1),
                (source.height * scale).toInt().coerceAtLeast(1),
                Bitmap.Config.ARGB_8888
              )
              image.eraseColor(Color.WHITE)
              source.render(image, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              runOnUiThread {
                if (isDestroyed || isFinishing) return@runOnUiThread
                status.text = getString(R.string.mcp_page, target + 1, count)
                page.setImageBitmap(image)
                previous.isEnabled = target > 0
                next.isEnabled = target + 1 < count
                previous.alpha = if (previous.isEnabled) 1f else .45f
                next.alpha = if (next.isEnabled) 1f else .45f
              }
            }
          }
        }
      } catch (_: Exception) {
        runOnUiThread {
          if (isDestroyed || isFinishing) return@runOnUiThread
          page.setImageDrawable(null)
          status.text = getString(R.string.mcp_unavailable)
        }
      }
    }
  }

  override fun onDestroy() {
    worker.shutdownNow()
    super.onDestroy()
  }
}
