package expo.modules.airpreview

import android.content.Context
import android.content.res.Configuration
import android.graphics.drawable.ColorDrawable
import android.os.SystemClock
import android.text.SpannableString
import android.text.style.ForegroundColorSpan
import android.view.ContextMenu
import android.view.MotionEvent
import android.view.ViewConfiguration
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.hypot

// The system's own menu on a held row. See src/ui/RowActions.tsx.
class HoldMenuModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("HoldMenu")

    // An older build has the module without the view.
    Constant("ready") { true }

    View(HoldMenuView::class) {
      Events("onPick")

      Prop("items") { view: HoldMenuView, items: List<HoldMenuItem> ->
        view.items = items
      }
    }
  }
}

class HoldMenuItem : Record {
  @Field
  val id: String = ""

  @Field
  val label: String = ""

  // Something is lost with it.
  @Field
  val red: Boolean = false
}

class HoldMenuView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onPick by EventDispatcher<Map<String, Any>>()
  private val slop = ViewConfiguration.get(context).scaledTouchSlop
  private val hold = Runnable { open() }

  // Where and when the finger came down, in this view and on the screen.
  private var downX = 0f
  private var downY = 0f
  private var screenX = 0f
  private var screenY = 0f
  private var began = 0L

  var items: List<HoldMenuItem> = emptyList()

  // The row under it takes the touch, so the time is kept here. A scroll, a swipe,
  // a second finger or letting go ends it.
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        removeCallbacks(hold)
        downX = event.x
        downY = event.y
        screenX = event.rawX
        screenY = event.rawY
        began = event.downTime
        if (items.isNotEmpty()) postDelayed(hold, ViewConfiguration.getLongPressTimeout().toLong())
      }
      MotionEvent.ACTION_MOVE -> if (hypot(event.x - downX, event.y - downY) > slop) removeCallbacks(hold)
      else -> removeCallbacks(hold)
    }
    return super.dispatchTouchEvent(event)
  }

  // A swipe that takes over says so here only.
  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (event.actionMasked == MotionEvent.ACTION_CANCEL) removeCallbacks(hold)
    return super.onTouchEvent(event)
  }

  private fun open() {
    if (items.isEmpty()) return
    // React Native reads touches at the top of the window and would press the row
    // when the finger lifts. This ends the touch for everything in the window.
    val cancel = MotionEvent.obtain(began, SystemClock.uptimeMillis(), MotionEvent.ACTION_CANCEL, screenX, screenY, 0)
    rootView.dispatchTouchEvent(cancel)
    cancel.recycle()
    // Opens the menu at the finger, with the system's own vibration.
    if (performLongClick(downX, downY)) foreground = ColorDrawable(if (night) HELD_NIGHT else HELD)
  }

  // The menu is a window of its own. Until it closes, the row it belongs to stands out.
  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (hasWindowFocus) foreground = null
  }

  private val night get() = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

  override fun onCreateContextMenu(menu: ContextMenu) {
    super.onCreateContextMenu(menu)
    for (item in items) {
      val label = SpannableString(item.label)
      if (item.red) label.setSpan(ForegroundColorSpan(if (night) RED_NIGHT else RED), 0, label.length, 0)
      menu.add(label).setOnMenuItemClickListener {
        onPick(mapOf("id" to item.id))
        true
      }
    }
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(hold)
    super.onDetachedFromWindow()
  }

  // React Native measures and places the child.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {}

  private companion object {
    // Material's own colors for this.
    const val RED = 0xFFB3261E.toInt()
    const val RED_NIGHT = 0xFFF2B8B5.toInt()
    const val HELD = 0x140B2445
    const val HELD_NIGHT = 0x1FFFFFFF
  }
}
