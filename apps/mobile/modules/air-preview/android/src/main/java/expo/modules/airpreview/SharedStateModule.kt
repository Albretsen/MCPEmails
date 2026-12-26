package expo.modules.airpreview

import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SharedStateModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SharedState")
    Function("setPreviewKey") { key: String? ->
      val context = appContext.reactContext ?: return@Function false
      if (key == null) return@Function SharedState.setPreviewKey(context, null)
      // 32 bytes as base64url, or nothing changes.
      if (!Regex("[A-Za-z0-9_-]{43}").matches(key)) return@Function false
      SharedState.setPreviewKey(context, Base64.decode(key, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP))
    }
    Function("hasPreviewKey") { appContext.reactContext?.let { SharedState.previewKey(it) } != null }
    Function("setWidget") { json: String? ->
      appContext.reactContext?.let { SharedState.setWidget(it, json) }
      Unit
    }
  }
}
