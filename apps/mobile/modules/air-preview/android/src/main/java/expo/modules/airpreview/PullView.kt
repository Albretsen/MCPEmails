package expo.modules.airpreview

import android.content.Context
import android.view.Choreographer
import android.view.MotionEvent
import android.view.View
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min

// A vertical ScrollView on Android stops at its top and keeps the rest of the
// drag to itself. This parent takes that rest through nested scrolling and
// reports it the way iOS does: a rubber-banded distance, then a return to zero.
// It moves nothing. JavaScript draws from the reported distance.
class PullView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onPull by EventDispatcher<Map<String, Any>>()
  private val density = resources.displayMetrics.density

  // Finger travel in pixels past the top. Below zero while a page held open
  // for a check is being pushed back up.
  private var travel = 0f
  private var speed = 0f
  private var cancelled = false
  private var returning = false
  private var last = 0L

  /** Points of open space above the page that an upward drag closes first. */
  var gap = 0f
    set(value) {
      field = value
      if (value == 0f && travel < 0) {
        travel = 0f
        // Props arrive while React Native is changing views. Report after that.
        post { report("move") }
      }
    }

  private val frame = object : Choreographer.FrameCallback {
    override fun doFrame(now: Long) {
      if (!returning) return
      val t = if (last == 0L) 0f else min(.05f, (now - last) / 1e9f)
      last = now
      // Critically damped, in the same time as the rest of the animation.
      val x = band(travel)
      val c = speed + STIFF * x
      val e = exp(-STIFF * t)
      val next = (x + c * t) * e
      speed = (speed - STIFF * c * t) * e
      if (next < density * .3f) {
        stop()
        travel = 0f
      } else {
        travel = unband(next)
        Choreographer.getInstance().postFrameCallback(this)
      }
      report("move")
    }
  }

  // The iOS rubber band and its inverse, so a new grab never jumps.
  private fun band(d: Float): Float {
    val h = max(1, height).toFloat()
    return if (d <= 0) d else (1 - 1 / (d * .55f / h + 1)) * h
  }

  private fun unband(y: Float): Float {
    val h = max(1, height).toFloat()
    return if (y <= 0) y else (1 / (1 - min(y / h, .99f)) - 1) * h / .55f
  }

  private fun report(phase: String) {
    onPull(mapOf("phase" to phase, "pull" to (band(travel) / density).toDouble()))
  }

  private fun stop() {
    returning = false
    speed = 0f
    last = 0L
    Choreographer.getInstance().removeFrameCallback(frame)
  }

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_DOWN) cancelled = false
    if (event.actionMasked == MotionEvent.ACTION_CANCEL) cancelled = true
    return super.dispatchTouchEvent(event)
  }

  override fun onStartNestedScroll(child: View, target: View, axes: Int) =
    isEnabled && axes and View.SCROLL_AXIS_VERTICAL != 0

  override fun onNestedScrollAccepted(child: View, target: View, axes: Int) {
    super.onNestedScrollAccepted(child, target, axes)
    stop()
    report("begin")
  }

  override fun onNestedPreScroll(target: View, dx: Int, dy: Int, consumed: IntArray) {
    if (dy <= 0) return
    val use = min(dy.toFloat(), travel + gap * density).toInt()
    if (use <= 0) return
    travel -= use
    consumed[1] = use
    report("move")
  }

  override fun onNestedScroll(target: View, dxConsumed: Int, dyConsumed: Int, dxUnconsumed: Int, dyUnconsumed: Int) {
    if (dyUnconsumed >= 0) return
    travel -= dyUnconsumed
    report("move")
  }

  // Letting go of a pull is never also a fling of the list.
  override fun onNestedPreFling(target: View, velocityX: Float, velocityY: Float) = travel > 0

  override fun onStopNestedScroll(child: View) {
    super.onStopNestedScroll(child)
    report(if (cancelled) "cancel" else "end")
    if (travel > 0 && !returning) {
      returning = true
      Choreographer.getInstance().postFrameCallback(frame)
    }
  }

  override fun onDetachedFromWindow() {
    stop()
    travel = 0f
    super.onDetachedFromWindow()
  }

  // React Native measures and places the child.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {}

  private companion object {
    const val STIFF = 13f
  }
}
