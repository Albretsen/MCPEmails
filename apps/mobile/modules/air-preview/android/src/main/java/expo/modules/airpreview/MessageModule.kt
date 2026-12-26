package expo.modules.airpreview

import android.content.ClipData
import android.content.ClipboardManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

class MessageLink : Record {
  @Field val start = 0
  @Field val end = 0
}

/** The words of an email and its formatted version. See src/message. */
class MessageModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Message")

    Function("copy") { text: String ->
      appContext.reactContext?.getSystemService(ClipboardManager::class.java)
        ?.setPrimaryClip(ClipData.newPlainText("", text))
      Unit
    }

    View(MessageTextView::class) {
      Prop("links") { view: MessageTextView, links: List<MessageLink> -> view.links = links }
    }

    View(MessageWebView::class) {
      Events("onLink", "onReady", "onFail")
      Prop("html") { view: MessageWebView, html: String -> view.html = html }
      OnViewDidUpdateProps { view: MessageWebView -> view.show() }
      OnViewDestroys { view: MessageWebView -> view.close() }
    }
  }
}
