package expo.modules.airpreview

import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class PreviewProvider : FileProvider()

class AirPreviewModule : Module() {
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

    AsyncFunction("previewAsync") { uri: String, mime: String ->
      val activity = appContext.currentActivity ?: return@AsyncFunction false
      val source = Uri.parse(uri)
      if (source.scheme != "file") return@AsyncFunction false
      val file = File(source.path ?: return@AsyncFunction false).canonicalFile
      if (file.parentFile != File(activity.cacheDir, "DocumentPicker").canonicalFile || !file.isFile) {
        return@AsyncFunction false
      }
      if (mime == "application/pdf" || file.extension.equals("pdf", ignoreCase = true)) {
        activity.startActivity(Intent(activity, PdfPreviewActivity::class.java).setData(source))
        return@AsyncFunction true
      }
      val content = FileProvider.getUriForFile(activity, activity.packageName + ".airpreview", file)
      val view = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(content, mime)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(view, activity.getString(R.string.mcp_chooser)))
      true
    }
  }
}
