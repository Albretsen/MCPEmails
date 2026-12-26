package expo.modules.airpreview

import android.annotation.SuppressLint
import android.content.Context
import android.view.MotionEvent
import android.view.View
import android.widget.TextView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

/**
 * Around the text of an email. A finger that rests on a link means the link: the text
 * under it would select the word as well. React Native itself tells about taps and holds.
 */
class MessageTextView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  var links = emptyList<MessageLink>()

  override fun onInterceptTouchEvent(event: MotionEvent) =
    event.actionMasked == MotionEvent.ACTION_DOWN && onLink(event.x, event.y)

  @SuppressLint("ClickableViewAccessibility")
  override fun onTouchEvent(event: MotionEvent) = true

  private fun onLink(x: Float, y: Float): Boolean {
    val text = getChildAt(0) as? TextView ?: return false
    val layout = text.layout ?: return false
    val line = layout.getLineForVertical((y - text.top - text.totalPaddingTop).toInt())
    val across = x - text.left - text.totalPaddingLeft
    if (across < layout.getLineLeft(line) || across > layout.getLineRight(line)) return false
    val at = layout.getOffsetForHorizontal(line, across)
    return links.any { at in it.start..it.end }
  }

  // Told which view it is, the page would jump to its start as soon as a finger is on it.
  override fun requestChildFocus(child: View, focused: View?) = super.requestChildFocus(child, null)

  // React Native measures and places the text.
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {}
}
