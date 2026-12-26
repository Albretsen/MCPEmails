package expo.modules.airpreview

import android.animation.ValueAnimator
import android.content.Context
import android.os.Bundle
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.view.animation.DecelerateInterpolator
import android.widget.OverScroller
import androidx.core.view.ViewCompat
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Something that two fingers or a double tap enlarge, and one finger moves. At zoom 1 it is
 * `contentWidth` by `contentHeight`. `atX` and `atY` say where its corner is now.
 */
internal abstract class ZoomView(context: Context) : View(context) {
  protected var contentWidth = 0f
    private set
  protected var contentHeight = 0f
    private set
  protected var zoom = 1f
    private set
  protected var atX = 0f
    private set
  protected var atY = 0f
    private set
  /** How far it was pulled down. */
  protected var pull = 0f
    private set
  protected var most = 4f

  /** With these, pulling it down closes it, as in the phone's own gallery. How far goes from 0 to 1. */
  var close: (() -> Unit)? = null
  var pulled: (Float) -> Unit = {}

  private val scroller = OverScroller(context)
  private var animator: ValueAnimator? = null
  private var scaled = false
  /** The first movement settles what a drag does. */
  private var decided = false
  private var pulling = false
  private var thrown = false

  private val scales = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
    override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
      scaled = true
      decided = true
      return !pulling
    }

    override fun onScale(detector: ScaleGestureDetector): Boolean {
      // A little too far in both directions, and back when the fingers are gone.
      zoomAt((zoom * detector.scaleFactor).coerceIn(.8f, most * 1.25f), detector.focusX, detector.focusY)
      return true
    }
  })

  private val gestures = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
    override fun onDown(event: MotionEvent) = true

    override fun onScroll(start: MotionEvent?, event: MotionEvent, dx: Float, dy: Float): Boolean {
      if (!decided) {
        decided = true
        pulling = close != null && zoom < 1.01f && dy < 0 && abs(dy) > abs(dx)
        if (pulling) parent.requestDisallowInterceptTouchEvent(true)
      }
      if (pulling) pullTo(max(0f, pull - dy)) else place(zoom, atX - dx, atY - dy)
      return true
    }

    override fun onFling(start: MotionEvent?, event: MotionEvent, speedX: Float, speedY: Float): Boolean {
      if (pulling) thrown = speedY > 900 * resources.displayMetrics.density
      else if (!scaled) {
        val wide = contentWidth * zoom > width
        val tall = contentHeight * zoom > height
        val x = atX.toInt()
        val y = atY.toInt()
        scroller.fling(x, y, speedX.toInt(), speedY.toInt(),
          if (wide) (width - contentWidth * zoom).toInt() else x, if (wide) 0 else x,
          if (tall) (height - contentHeight * zoom).toInt() else y, if (tall) 0 else y)
        postInvalidateOnAnimation()
      }
      return true
    }

    override fun onDoubleTapEvent(event: MotionEvent): Boolean {
      // When the finger is lifted: a second tap that is dragged enlarges instead.
      if (event.actionMasked == MotionEvent.ACTION_UP && !scaled)
        zoomTo(if (zoom > 1.1f) 1f else min(most, 2.5f), event.x, event.y)
      return true
    }
  }).apply { setIsLongpressEnabled(false) }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        still()
        scaled = false
        decided = false
        thrown = false
      }
      // Two fingers are never a swipe to the next file.
      MotionEvent.ACTION_POINTER_DOWN -> parent.requestDisallowInterceptTouchEvent(true)
    }
    scales.onTouchEvent(event)
    gestures.onTouchEvent(event)
    if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) letGo()
    return true
  }

  private fun letGo() {
    if (pulling) {
      pulling = false
      if (thrown || pull > height * .18f) close?.invoke() else animate(pull, 0f, ::pullTo)
    } else if (zoom < 1 || zoom > most) zoomTo(zoom.coerceIn(1f, most), width / 2f, height / 2f)
  }

  private fun pullTo(distance: Float) {
    pull = distance
    pulled(min(1f, distance / max(1f, height * .5f)))
    postInvalidateOnAnimation()
  }

  private fun still() {
    scroller.forceFinished(true)
    animator?.cancel()
  }

  // With animations turned off on the phone these jump to their end.
  private fun animate(from: Float, to: Float, step: (Float) -> Unit) {
    animator?.cancel()
    animator = ValueAnimator.ofFloat(from, to).apply {
      duration = 220
      interpolator = DecelerateInterpolator()
      addUpdateListener { step(it.animatedValue as Float) }
      start()
    }
  }

  private fun zoomTo(target: Float, x: Float, y: Float) = animate(zoom, target) { zoomAt(it, x, y) }

  /** What is under the fingers stays under them. */
  private fun zoomAt(next: Float, x: Float, y: Float) = place(next, x - (x - atX) / zoom * next, y - (y - atY) / zoom * next)

  /** Moves it, but never away from the edges, and in the middle where it is smaller than the screen. */
  protected fun place(next: Float, x: Float, y: Float) {
    fun held(at: Float, size: Float, room: Int) = if (size <= room) (room - size) / 2 else at.coerceIn(room - size, 0f)
    zoom = next
    atX = held(x, contentWidth * next, width)
    atY = held(y, contentHeight * next, height)
    moved()
    postInvalidateOnAnimation()
  }

  /** For a new size of the content or of the screen. */
  protected fun lay(wide: Float, high: Float, y: Float = 0f) {
    still()
    contentWidth = wide
    contentHeight = high
    place(1f, 0f, y)
  }

  protected open fun moved() {}

  /** When somebody went on to another file. */
  fun rest() {
    if (zoom == 1f) return
    still()
    zoomAt(1f, width / 2f, height / 2f)
  }

  override fun computeScroll() {
    if (scroller.computeScrollOffset()) place(zoom, scroller.currX.toFloat(), scroller.currY.toFloat())
  }

  // With these the system knows that a drag is for this view, and not yet for the next file.
  override fun computeHorizontalScrollOffset() = (-atX).toInt()
  override fun computeHorizontalScrollRange() = (contentWidth * zoom).toInt()
  override fun computeVerticalScrollOffset() = (-atY).toInt()
  override fun computeVerticalScrollRange() = (contentHeight * zoom).toInt()

  /** The gestures for somebody who uses a screen reader. */
  fun describe(name: String, bigger: String, smaller: String) {
    contentDescription = name
    ViewCompat.addAccessibilityAction(this, bigger) { _, _ -> zoomTo(min(most, zoom * 1.6f), width / 2f, height / 2f); true }
    ViewCompat.addAccessibilityAction(this, smaller) { _, _ -> zoomTo(max(1f, zoom / 1.6f), width / 2f, height / 2f); true }
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    val down = canScrollVertically(1)
    val up = canScrollVertically(-1)
    info.isScrollable = down || up
    if (down) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD)
    if (up) info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)
  }

  override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
    val step = when (action) {
      AccessibilityNodeInfo.ACTION_SCROLL_FORWARD -> 1
      AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD -> -1
      else -> return super.performAccessibilityAction(action, arguments)
    }
    if (!canScrollVertically(step)) return false
    place(zoom, atX, atY - step * height * .8f)
    return true
  }

  override fun onDetachedFromWindow() {
    still()
    super.onDetachedFromWindow()
  }
}
