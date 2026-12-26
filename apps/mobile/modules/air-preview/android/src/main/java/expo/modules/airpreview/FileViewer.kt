package expo.modules.airpreview

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.RippleDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.TextUtils
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.viewpager.widget.PagerAdapter
import androidx.viewpager.widget.ViewPager
import java.io.File
import java.util.concurrent.Executors

/** `file`: missing until it is on the phone. `type`: picture, pdf or page. */
internal class ShownFile(val name: String, val type: String, var file: File?)

/**
 * The files of an email, over the whole app. It is a window of the app and not an activity: to the app,
 * another activity looks as if somebody left, and that locks it.
 * `look`: colors and words from JavaScript.
 */
internal class FileViewer(activity: Activity, private val files: List<ShownFile>, private val start: Int, private val look: Map<String, String>,
  private val turned: (Int) -> Unit, private val share: (Int) -> Unit) :
  Dialog(activity, if (look["dark"] == "true") android.R.style.Theme_Material_NoActionBar else android.R.style.Theme_Material_Light_NoActionBar) {
  private val ink = color("ink")
  private val density = activity.resources.displayMetrics.density
  private val worker = Executors.newSingleThreadExecutor()
  private lateinit var root: LinearLayout
  private lateinit var bar: LinearLayout
  private lateinit var name: TextView
  private lateinit var place: TextView
  private lateinit var pager: Pager

  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    name = label(17f, ink).apply {
      typeface = Typeface.DEFAULT_BOLD
      isSingleLine = true
      ellipsize = TextUtils.TruncateAt.MIDDLE
      accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
    }
    place = label(13f, color("muted"))
    bar = LinearLayout(context).apply {
      gravity = Gravity.CENTER_VERTICAL
      addView(button(R.drawable.ic_file_close, "close") { cancel() })
      addView(LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        addView(name)
        addView(place)
      }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f).apply { setMargins(dp(4), dp(8), dp(4), dp(8)) })
      addView(button(R.drawable.ic_file_share, "share") { share(pager.currentItem) })
    }
    pager = Pager(context).apply {
      pageMargin = dp(16)
      adapter = Pages()
      currentItem = start
      addOnPageChangeListener(object : ViewPager.SimpleOnPageChangeListener() {
        override fun onPageSelected(position: Int) {
          title()
          turned(position)
        }

        // Not earlier, because the file somebody leaves is still on its way out.
        override fun onPageScrollStateChanged(state: Int) {
          if (state != ViewPager.SCROLL_STATE_IDLE) return
          for (index in files.indices) if (index != currentItem) (page(index)?.getChildAt(0) as? ZoomView)?.rest()
        }
      })
    }
    root = LinearLayout(context).apply {
      orientation = LinearLayout.VERTICAL
      background = ColorDrawable(color("page"))
      addView(bar, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
      addView(pager, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
    }
    ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
      val edge = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      view.setPadding(edge.left, edge.top, edge.right, edge.bottom)
      insets
    }
    setContentView(root, ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT))
    title()
    val window = requireNotNull(window)
    WindowCompat.setDecorFitsSystemWindows(window, false)
    window.setLayout(MATCH_PARENT, MATCH_PARENT)
    // The page behind it shows while a picture is pulled away.
    window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
    window.setWindowAnimations(android.R.style.Animation_Dialog)
    window.statusBarColor = Color.TRANSPARENT
    if (Build.VERSION.SDK_INT >= 26) window.navigationBarColor = Color.TRANSPARENT
    if (Build.VERSION.SDK_INT >= 28) window.attributes = window.attributes.apply {
      layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= 30) WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        else WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
    }
    WindowCompat.getInsetsController(window, root).apply {
      isAppearanceLightStatusBars = look["dark"] != "true"
      isAppearanceLightNavigationBars = look["dark"] != "true"
    }
    // From 13 on the app hides itself in the list of recent apps, with all its windows. Before that each window does it.
    if (Build.VERSION.SDK_INT < 33) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
  }

  /** A file that has arrived. */
  fun set(index: Int, file: File) {
    if (!isShowing) return
    files.getOrNull(index)?.file = file
    page(index)?.let { fill(it, index) }
  }

  /** At once, so that nothing of it is left over what comes instead. */
  fun leave() {
    window?.setWindowAnimations(0)
    dismiss()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    worker.shutdown()
  }

  private fun title() {
    val index = pager.currentItem
    name.text = files[index].name
    setTitle(files[index].name)
    place.text = look.getValue("position").replace("{index}", (index + 1).toString()).replace("{count}", files.size.toString())
    place.visibility = if (files.size > 1) View.VISIBLE else View.GONE
  }

  private fun page(index: Int): FrameLayout? = pager.findViewWithTag(index)

  private fun fill(page: FrameLayout, index: Int) {
    page.removeAllViews()
    val shown = files[index]
    val file = shown.file
    val failed = {
      page.removeAllViews()
      page.addView(label(17f, ink).apply {
        text = look["failed"]
        gravity = Gravity.CENTER
        setPadding(dp(32), 0, dp(32), 0)
      })
    }
    if (file == null) {
      page.addView(ProgressBar(context).apply { indeterminateTintList = ColorStateList.valueOf(ink) },
        FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.CENTER))
      return
    }
    val view = when (shown.type) {
      "picture" -> PictureView(context, file, worker, failed).also { picture ->
        picture.close = { cancel() }
        picture.pulled = { part ->
          root.background.alpha = (255 * (1 - part)).toInt()
          bar.alpha = 1 - part
        }
      }
      "pdf" -> PdfView(context, file, failed)
      // The phone can be without the part of the system that shows pages, or in the middle of updating it.
      else -> runCatching { locked(file, failed) }.getOrNull() ?: return failed()
    }
    (view as? ZoomView)?.describe(shown.name, look.getValue("bigger"), look.getValue("smaller"))
    page.addView(view)
  }

  /** A page or a text. It runs nothing, loads nothing and leads nowhere: its only address is made up, and answered with the file. */
  private fun locked(file: File, failed: () -> Unit) = WebView(context).apply {
    val address = Uri.parse("https://file.invalid/")
    settings.apply {
      javaScriptEnabled = false
      allowFileAccess = false
      allowContentAccess = false
      blockNetworkLoads = true
      useWideViewPort = true
      loadWithOverviewMode = true
      builtInZoomControls = true
      displayZoomControls = false
    }
    visibility = View.INVISIBLE
    webViewClient = object : WebViewClient() {
      override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
        if (!request.isForMainFrame || request.url != address) return WebResourceResponse("text/plain", null, 403, "Forbidden", emptyMap(), "".byteInputStream())
        return WebResourceResponse("text/html", null, 200, "OK", mapOf("Content-Security-Policy" to
          "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'"), file.inputStream())
      }

      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
      override fun onPageCommitVisible(view: WebView, url: String) { view.visibility = View.VISIBLE }
      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (request.isForMainFrame) failed()
      }

      // Without this the whole app is closed when the page was too much for the phone.
      override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
        failed()
        return true
      }
    }
    // Two fingers are never a swipe to the next file.
    setOnTouchListener { view, event ->
      if (event.pointerCount > 1) view.parent?.requestDisallowInterceptTouchEvent(true)
      false
    }
    addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(view: View) {}
      override fun onViewDetachedFromWindow(view: View) { destroy() }
    })
    loadUrl(address.toString())
  }

  private fun dp(size: Int) = (size * density).toInt()
  private fun color(name: String) = Color.parseColor(look.getValue(name))

  private fun label(size: Float, color: Int) = TextView(context).apply {
    textSize = size
    setTextColor(color)
  }

  private fun button(icon: Int, word: String, press: () -> Unit) = ImageButton(context).apply {
    setImageResource(icon)
    imageTintList = ColorStateList.valueOf(ink)
    background = RippleDrawable(ColorStateList.valueOf(ink and 0x33ffffff), null, null)
    contentDescription = look[word]
    layoutParams = LinearLayout.LayoutParams(dp(56), dp(56))
    setOnClickListener { press() }
  }

  private inner class Pages : PagerAdapter() {
    override fun getCount() = files.size
    override fun isViewFromObject(view: View, item: Any) = view === item
    override fun instantiateItem(container: ViewGroup, position: Int): Any = FrameLayout(context).also {
      it.tag = position
      fill(it, position)
      container.addView(it)
    }

    override fun destroyItem(container: ViewGroup, position: Int, item: Any) = container.removeView(item as View)
  }
}

/** The library fails when a second finger is lifted in the middle of a swipe. */
private class Pager(context: Context) : ViewPager(context) {
  override fun onInterceptTouchEvent(event: MotionEvent) = try { super.onInterceptTouchEvent(event) } catch (_: IllegalArgumentException) { false }
  override fun onTouchEvent(event: MotionEvent) = try { super.onTouchEvent(event) } catch (_: IllegalArgumentException) { false }
}
