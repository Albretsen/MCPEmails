package expo.modules.airpreview

import android.animation.ValueAnimator
import android.app.ActivityManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.media.ExifInterface
import android.os.Build
import java.io.File
import java.util.concurrent.Executor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/** A picture, with as much of its detail as fits in memory. */
internal class PictureView(context: Context, private val file: File, worker: Executor, failed: () -> Unit) : ZoomView(context) {
  private var picture: Drawable? = null
  // Three of them can be open at once: the one on screen and the ones beside it.
  private val room = if ((context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager).isLowRamDevice) 4e6 else 12e6

  init {
    worker.execute {
      val read = runCatching { decode() }.getOrNull()
      post {
        if (read == null) return@post failed()
        picture = read
        read.setBounds(0, 0, read.intrinsicWidth, read.intrinsicHeight)
        read.callback = this
        if (Build.VERSION.SDK_INT >= 28 && read is AnimatedImageDrawable && ValueAnimator.areAnimatorsEnabled()) read.start()
        fit()
      }
    }
  }

  /** How much of its width and height is kept. */
  private fun part(width: Int, height: Int) = min(1.0, min(sqrt(room / (width.toDouble() * height)), 8192.0 / max(width, height)))

  private fun decode(): Drawable {
    if (Build.VERSION.SDK_INT >= 28) return ImageDecoder.decodeDrawable(ImageDecoder.createSource(file)) { decoder, info, _ ->
      val part = part(info.size.width, info.size.height)
      if (part < 1) decoder.setTargetSize(max(1, (info.size.width * part).toInt()), max(1, (info.size.height * part).toInt()))
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    options.inJustDecodeBounds = false
    options.inSampleSize = 1
    while (part(options.outWidth / options.inSampleSize, options.outHeight / options.inSampleSize) < 1) options.inSampleSize *= 2
    val image = requireNotNull(BitmapFactory.decodeFile(file.path, options))
    // The old way of reading a picture forgets how the camera was held.
    val turn = when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 0)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> 90f
      ExifInterface.ORIENTATION_ROTATE_180 -> 180f
      ExifInterface.ORIENTATION_ROTATE_270 -> 270f
      else -> return BitmapDrawable(resources, image)
    }
    return BitmapDrawable(resources, Bitmap.createBitmap(image, 0, 0, image.width, image.height, Matrix().apply { setRotate(turn) }, true))
  }

  private fun fit() {
    val picture = picture ?: return
    if (width == 0 || height == 0) return
    val wide = picture.intrinsicWidth.toFloat()
    val high = picture.intrinsicHeight.toFloat()
    // A small one isn't blown up to the edges.
    val scale = min(min(width / wide, height / high), resources.displayMetrics.density)
    most = max(4f, 2 / scale)
    lay(wide * scale, high * scale)
  }

  override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
    super.onSizeChanged(width, height, oldWidth, oldHeight)
    fit()
  }

  override fun onDraw(canvas: Canvas) {
    val picture = picture ?: return
    val scale = contentWidth * zoom / picture.intrinsicWidth
    canvas.translate(atX, atY + pull)
    canvas.scale(scale, scale)
    picture.draw(canvas)
  }

  override fun verifyDrawable(who: Drawable) = who === picture || super.verifyDrawable(who)
}
