package expo.modules.airpreview

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.abs

/**
 * An email with its formatting. It draws the one page that the app wrote for it and can do
 * nothing else: no scripts, no network, no files, nothing kept, and no page after this one.
 */
class MessageWebView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onLink by EventDispatcher<Map<String, Any>>()
  /** Drawn, at this height. Until then the page has nothing to show. */
  private val onReady by EventDispatcher<Map<String, Any>>()
  private val onFail by EventDispatcher<Map<String, Any>>()

  var html = ""
  private var page = ""
  private var web: WebView? = null
  private var open = false
  private var told = 0
  private var crashes = 0

  // The web view asks for a new layout when the email turns out to be higher or lower.
  override val shouldUseAndroidLayout = true

  fun show() {
    if (html == page) return
    page = html
    crashes = 0
    load()
  }

  fun close() {
    val gone = web ?: return
    web = null
    removeView(gone)
    gone.destroy()
  }

  private fun load() {
    open = false
    told = 0
    val web = web ?: build() ?: return
    web.loadDataWithBaseURL(null, page, "text/html", "utf-8", null)
  }

  // Android's web view is an app of its own. It can be missing, or just being updated.
  private fun build() = try {
    Page().also {
      web = it
      // This height makes the email as high as it is, whatever the height of the view.
      addView(it, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
    }
  } catch (_: Exception) {
    // Props arrive while React Native is changing views. Report after that.
    post { onFail(emptyMap()) }
    null
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
    // Made larger with two fingers, the email moves inside its place.
    if (measuredWidth > 0 && !larger()) web?.measure(MeasureSpec.makeMeasureSpec(measuredWidth, MeasureSpec.EXACTLY),
      MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    val web = web ?: return
    web.layout(0, 0, web.measuredWidth, web.measuredHeight)
    tell()
  }

  private fun tell() {
    val web = web ?: return
    val height = web.measuredHeight
    if (!open || height == 0 || height == told) return
    told = height
    web.postVisualStateCallback(height.toLong(), object : WebView.VisualStateCallback() {
      override fun onComplete(requestId: Long) {
        if (!open || told != height) return
        onReady(mapOf("height" to (height / resources.displayMetrics.density).toDouble()))
        // It stays. Only a page that is gone again at once, three times in a row, can't be drawn.
        postDelayed({ if (this@MessageWebView.web === web) crashes = 0 }, 1000)
      }
    })
  }

  // Told which view it is, the page would jump to its start as soon as a finger is on it.
  override fun requestChildFocus(child: View, focused: View?) = super.requestChildFocus(child, null)

  @Suppress("DEPRECATION")
  private fun larger() = open && web?.canZoomOut() == true

  /** "link:3" is the fourth link. Nothing outside the app can be reached through it. */
  private fun link(url: String?, action: String): Boolean {
    val index = url?.takeIf { it.startsWith("link:") }?.drop(5)?.toIntOrNull() ?: return false
    onLink(mapOf("index" to index, "action" to action))
    return true
  }

  @SuppressLint("ViewConstructor")
  private inner class Page : WebView(this@MessageWebView.context) {
    private var x = 0f
    private var y = 0f

    init {
      setBackgroundColor(Color.TRANSPARENT)
      overScrollMode = OVER_SCROLL_NEVER
      isVerticalScrollBarEnabled = false
      isHorizontalScrollBarEnabled = false
      webViewClient = Walls()
      settings.apply {
        javaScriptEnabled = false
        blockNetworkLoads = true
        allowFileAccess = false
        allowContentAccess = false
        domStorageEnabled = false
        cacheMode = WebSettings.LOAD_NO_CACHE
        // It would tell Google which addresses are looked at. Nothing is ever loaded here.
        if (Build.VERSION.SDK_INT >= 26) safeBrowsingEnabled = false
        // The page has the size of the phone's text already.
        textZoom = 100
        // The smallest the server lets through. It stays that for somebody who chose smaller text on the phone.
        minimumFontSize = 11
        useWideViewPort = true
        loadWithOverviewMode = true
        builtInZoomControls = true
        displayZoomControls = false
      }
      setOnLongClickListener {
        if (hitTestResult.type != HitTestResult.SRC_ANCHOR_TYPE && hitTestResult.type != HitTestResult.SRC_IMAGE_ANCHOR_TYPE) false
        else {
          requestFocusNodeHref(Handler(Looper.getMainLooper()) { link(it.data.getString("url"), "hold") }.obtainMessage())
          true
        }
      }
    }

    // One finger moves the page around the email, two make the email larger. After that one finger
    // moves the email, up to its edge.
    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          x = event.x
          y = event.y
          parent.requestDisallowInterceptTouchEvent(larger())
        }
        MotionEvent.ACTION_POINTER_DOWN -> parent.requestDisallowInterceptTouchEvent(true)
        MotionEvent.ACTION_MOVE -> {
          val down = y - event.y
          if (event.pointerCount == 1 && abs(down) > abs(x - event.x) && !canScrollVertically(if (down > 0) 1 else -1))
            parent.requestDisallowInterceptTouchEvent(false)
        }
      }
      return super.onTouchEvent(event)
    }
  }

  private inner class Walls : WebViewClient() {
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
      link(request.url.toString(), "tap")
      return true
    }

    // Pictures inside the email are part of the page. Everything else would have to come from somewhere.
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
      if (request.url.scheme == "data" || request.url == Uri.parse("about:blank")) null
      else WebResourceResponse("text/plain", "utf-8", "".byteInputStream())

    override fun onPageFinished(view: WebView, url: String?) {
      open = true
      requestLayout()
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
      if (request.isForMainFrame) onFail(emptyMap())
    }

    // Android takes the memory of pages nobody sees. Unanswered, this would end the app.
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
      close()
      if (++crashes > 2) onFail(emptyMap()) else load()
      return true
    }
  }
}
