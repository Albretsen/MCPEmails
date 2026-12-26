import ExpoModulesCore

struct MessageLinkRecord: Record {
  @Field var start = 0
  @Field var end = 0
  @Field var title = ""
  @Field var open = ""
  @Field var copy = ""
  @Field var action = ""

  var link: MessageLink {
    MessageLink(range: NSRange(location: start, length: max(0, end - start)), title: title, open: open, copy: copy, action: action)
  }
}

/// The words of an email and its formatted version. See src/message.
public final class MessageModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Message")

    // Asked before the text is on screen, so its place is right from the first frame.
    Function("height") { (text: String, width: Double, size: Double, line: Double, right: Bool, lines: Int) -> Double in
      MessageText.height(of: text, width: width, look: MessageText.Look(size: size, line: line, right: right, lines: lines))
    }

    // A list has an email with formatting.
    Function("ready") {
      DispatchQueue.main.async { MessageWeb.ready() }
    }

    Function("copy") { (text: String) in
      DispatchQueue.main.async { UIPasteboard.general.string = text }
    }

    View(MessageTextView.self) {
      Events("onLink", "onHeight")
      Prop("text") { (view: MessageTextView, text: String) in view.text = text }
      Prop("label") { (view: MessageTextView, label: String?) in view.content.accessibilityLabel = label }
      Prop("links") { (view: MessageTextView, links: [MessageLinkRecord]) in view.links = links.map(\.link) }
      Prop("size") { (view: MessageTextView, size: Double) in view.look.size = size }
      Prop("line") { (view: MessageTextView, line: Double) in view.look.line = line }
      Prop("right") { (view: MessageTextView, right: Bool) in view.look.right = right }
      Prop("lines") { (view: MessageTextView, lines: Int) in view.look.lines = lines }
      Prop("ink") { (view: MessageTextView, ink: UIColor) in view.look.ink = ink }
      Prop("blue") { (view: MessageTextView, blue: UIColor) in view.look.blue = blue }
      OnViewDidUpdateProps { (view: MessageTextView) in view.update() }
    }

    View(MessageWebView.self) {
      Events("onLink", "onReady", "onFail")
      Prop("html") { (view: MessageWebView, html: String) in view.html = html }
      Prop("links") { (view: MessageWebView, links: [MessageLinkRecord]) in view.content.links = links.map(\.link) }
      OnViewDidUpdateProps { (view: MessageWebView) in view.content.show(view.html) }
    }
  }
}

final class MessageTextView: ExpoView {
  let onLink = EventDispatcher()
  let onHeight = EventDispatcher()
  var text = ""
  var links: [MessageLink] = []
  var look = MessageText.Look()
  let content = MessageText()
  private var shown: (String, [MessageLink], MessageText.Look)?
  private var told: CGFloat = 0

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    content.onLink = { [weak self] index, action in self?.onLink(["index": index, "action": action]) }
    addSubview(content)
  }

  func update() {
    // Written anew, the text loses what is selected in it.
    let next = (text, links, look)
    if let shown, shown == next { return }
    shown = next
    content.show(text, links: links, look: look)
    told = 0
    setNeedsLayout()
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    content.frame = bounds
    guard bounds.width > 0 else { return }
    // The page asked for this height already. Should it ever be another one, no line may be cut off.
    let needed = content.needed
    if abs(needed - bounds.height) > 1, needed != told {
      told = needed
      onHeight(["height": needed])
    }
  }
}

final class MessageWebView: ExpoView {
  let onLink = EventDispatcher()
  let onReady = EventDispatcher()
  let onFail = EventDispatcher()
  let content = MessageWeb()
  var html = ""

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    content.onLink = { [weak self] index, action in self?.onLink(["index": index, "action": action]) }
    content.onReady = { [weak self] height in self?.onReady(["height": height]) }
    content.onFail = { [weak self] in self?.onFail() }
    addSubview(content)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    content.frame = bounds
  }
}
