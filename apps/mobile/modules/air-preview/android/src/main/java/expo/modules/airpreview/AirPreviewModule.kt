package expo.modules.airpreview

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.io.File

class PreviewProvider : FileProvider()

class ViewerFile : Record {
  @Field val name: String = ""
  @Field val uri: String? = null
  @Field val type: String = "page"
}

class AirPreviewModule : Module() {
  private var viewer: FileViewer? = null
  private var stays = false

  override fun definition() = ModuleDefinition {
    Name("AirPreview")
    Constant("preferredLanguages") {
      appContext.reactContext?.resources?.configuration?.locales?.toLanguageTags() ?: ""
    }

    // JavaScript keeps the system refresh spinner in builds without this view.
    Constant("pullView") { true }
    View(PullView::class) {
      Events("onPull")
      Prop("gap", 0f) { view: PullView, gap: Float -> view.gap = gap }
    }

    Events("onFilePage", "onFileShare", "onFilesClosed")
    // `stays`: whether it is still open after the app was left. It lies above the app lock, so never with one.
    AsyncFunction("openViewer") { files: List<ViewerFile>, index: Int, stays: Boolean, look: Map<String, String> ->
      close()
      val activity = appContext.currentActivity
      if (activity == null || activity.isFinishing || activity.isDestroyed || index !in files.indices) return@AsyncFunction false
      this@AirPreviewModule.stays = stays
      viewer = FileViewer(activity, files.map { ShownFile(it.name, it.type, it.uri?.let(::own)) }, index, look,
        turned = { sendEvent("onFilePage", mapOf("index" to it)) }, share = { sendEvent("onFileShare", mapOf("index" to it)) }).apply {
        setOnDismissListener {
          viewer = null
          sendEvent("onFilesClosed")
        }
        show()
      }
      true
    }.runOnQueue(Queues.MAIN)
    AsyncFunction("setViewerFile") { index: Int, uri: String -> own(uri)?.let { viewer?.set(index, it) } }.runOnQueue(Queues.MAIN)
    AsyncFunction("closeViewer") { close() }.runOnQueue(Queues.MAIN)
    OnActivityEntersBackground {
      if (viewer != null && !stays) {
        close()
        sendEvent("onFilesClosed")
      }
    }
    OnActivityDestroys { close() }

    // Other apps can only read the one file they are handed, and only for as long as they show it.
    AsyncFunction("openElsewhere") { uri: String, type: String ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val file = own(uri) ?: return@AsyncFunction false
      try {
        activity.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(address(activity, file), type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        true
      } catch (_: ActivityNotFoundException) {
        false
      }
    }
    AsyncFunction("shareFile") { uri: String, type: String, _: Boolean, _: Int? ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val content = address(activity, own(uri) ?: return@AsyncFunction false)
      val send = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, content).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      // The right to read goes through the system's list of apps to the one that is chosen.
      send.clipData = ClipData.newRawUri(null, content)
      activity.startActivity(Intent.createChooser(send, null))
      true
    }
  }

  /** Whoever calls this knows already, so nobody is told. */
  private fun close() {
    viewer?.setOnDismissListener(null)
    viewer?.leave()
    viewer = null
  }

  /** Only a file from the app's own folder for files of an email is shown or handed on. */
  private fun own(uri: String): File? {
    val source = Uri.parse(uri)
    val cache = appContext.reactContext?.cacheDir ?: return null
    if (source.scheme != "file") return null
    val file = File(source.path ?: return null).canonicalFile
    return file.takeIf { it.isFile && it.startsWith(File(cache, "Attachments").canonicalFile) }
  }

  private fun address(context: Context, file: File) = FileProvider.getUriForFile(context, context.packageName + ".airpreview", file)
}
