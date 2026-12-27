import UIKit

/// A link in a message, for text and for formatted messages. The app does what is chosen.
struct MessageLink: Equatable {
  let range: NSRange
  /// Where it really goes.
  let title: String
  /// What the menu on a held link offers. Without `open` it can't be opened.
  let open: String
  let copy: String
  /// What VoiceOver calls a tap on it.
  let action: String

  func menu(choose: @escaping (String) -> Void) -> UIMenu {
    let open = UIAction(title: open, image: UIImage(systemName: "arrow.up.forward")) { _ in choose("open") }
    let copy = UIAction(title: copy, image: UIImage(systemName: "doc.on.doc")) { _ in choose("copy") }
    return UIMenu(title: title, children: self.open.isEmpty ? [copy] : [open, copy])
  }

  /// "link:3" is the fourth link. Nothing outside the app can be reached through it.
  static func index(_ url: URL?) -> Int? {
    guard let address = url?.absoluteString, address.hasPrefix("link:") else { return nil }
    return Int(address.dropFirst(5))
  }
}

/// A tap anywhere else ends a selection, as in Mail, and still does what a tap does there.
final class Elsewhere: UITapGestureRecognizer {
  private weak var around: UIView?
  private let leave: () -> Void

  init(_ around: UIView, leave: @escaping () -> Void) {
    self.around = around
    self.leave = leave
    super.init(target: nil, action: nil)
    addTarget(self, action: #selector(tapped))
    cancelsTouchesInView = false
  }

  /// To call when the view comes to a window or leaves it.
  func follow(_ window: UIWindow?) {
    view?.removeGestureRecognizer(self)
    window?.addGestureRecognizer(self)
  }

  @objc private func tapped() {
    if let around, !around.bounds.contains(location(in: around)) { leave() }
  }

  // React Native gives up its own touch for any other gesture on the window.
  override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
  override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }
}

/// The text of an email with the phone's own selection, menus and VoiceOver. React Native's
/// selectable text can only be copied as a whole, and draws a long one as a single huge picture.
final class MessageText: UITextView, UITextViewDelegate {
  struct Look: Equatable {
    var size: CGFloat = 18
    var line: CGFloat = 27
    var right = false
    /// Cut off after this many. 0: all of them.
    var lines = 0
    var ink = UIColor.label
    var blue = UIColor.link
  }

  var onLink: ((Int, String) -> Void)?
  private let words: NSTextStorage
  private var links: [MessageLink] = []
  private lazy var elsewhere = Elsewhere(self) { [weak self] in self?.selectedTextRange = nil }

  init() {
    let (storage, container) = Self.stack(width: 0)
    words = storage
    super.init(frame: .zero, textContainer: container)
    container.widthTracksTextView = true
    textContainerInset = .zero
    backgroundColor = .clear
    isEditable = false
    isScrollEnabled = false
    scrollsToTop = false
    adjustsFontForContentSizeCategory = false
    delegate = self
    // Dragged words would take the inner addresses of the links along.
    textDragInteraction?.isEnabled = false
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    elsewhere.follow(window)
  }

  func show(_ text: String, links: [MessageLink], look: Look) {
    let next = Self.styled(text, look: look)
    Self.cut(textContainer, after: look.lines)
    // An empty line at the end is as high as the others.
    typingAttributes = Self.attributes(look)
    for (index, link) in links.enumerated() where NSMaxRange(link.range) <= next.length {
      next.addAttribute(.link, value: URL(string: "link:\(index)")!, range: link.range)
    }
    self.links = links
    linkTextAttributes = [.foregroundColor: look.blue, .underlineStyle: NSUnderlineStyle.single.rawValue]
    tintColor = look.blue
    words.setAttributedString(next)
    // VoiceOver finds links with the rotor. These are for everyone who doesn't know it.
    accessibilityCustomActions = links.prefix(20).enumerated().map { index, link in
      UIAccessibilityCustomAction(name: link.action) { [weak self] _ in
        self?.onLink?(index, "tap")
        return true
      }
    }
  }

  /// How high the text is at its width, after it was laid out.
  var needed: CGFloat {
    layoutManager.ensureLayout(for: textContainer)
    return ceil(layoutManager.usedRect(for: textContainer).height)
  }

  /// The same, before there is a view. Safe on any thread: nothing in it is shared.
  static func height(of text: String, width: CGFloat, look: Look) -> CGFloat {
    let (storage, container) = stack(width: width)
    cut(container, after: look.lines)
    storage.setAttributedString(styled(text, look: look))
    guard let layout = container.layoutManager else { return 0 }
    layout.ensureLayout(for: container)
    return ceil(layout.usedRect(for: container).height)
  }

  private static func stack(width: CGFloat) -> (NSTextStorage, NSTextContainer) {
    let storage = NSTextStorage()
    let layout = NSLayoutManager()
    layout.usesFontLeading = false
    // Laid out from the top, so a line never moves while a long email is scrolled.
    layout.allowsNonContiguousLayout = false
    let container = NSTextContainer(size: CGSize(width: width, height: .greatestFiniteMagnitude))
    container.lineFragmentPadding = 0
    layout.addTextContainer(container)
    storage.addLayoutManager(layout)
    return (storage, container)
  }

  private static func cut(_ container: NSTextContainer, after lines: Int) {
    container.maximumNumberOfLines = lines
    container.lineBreakMode = lines > 0 ? .byTruncatingTail : .byWordWrapping
  }

  private static func styled(_ text: String, look: Look) -> NSMutableAttributedString {
    NSMutableAttributedString(string: text, attributes: attributes(look))
  }

  // As React Native draws the same style, so nothing changes size beside it.
  private static func attributes(_ look: Look) -> [NSAttributedString.Key: Any] {
    let font = UIFont.systemFont(ofSize: look.size)
    let paragraph = NSMutableParagraphStyle()
    paragraph.minimumLineHeight = look.line
    paragraph.maximumLineHeight = look.line
    paragraph.alignment = look.right ? .right : .natural
    paragraph.baseWritingDirection = look.right ? .rightToLeft : .natural
    return [.font: font, .foregroundColor: look.ink, .paragraphStyle: paragraph, .baselineOffset: (look.line - font.lineHeight) / 2]
  }

  // Only the words, without fonts, colors and inner addresses.
  override func copy(_ sender: Any?) {
    guard let selectedTextRange, let words = text(in: selectedTextRange), !words.isEmpty else { return }
    UIPasteboard.general.string = words
  }

  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, primaryActionFor textItem: UITextItem, defaultAction: UIAction) -> UIAction? {
    guard case .link(let url) = textItem.content, let index = MessageLink.index(url) else { return nil }
    return UIAction { [weak self] _ in self?.onLink?(index, "tap") }
  }

  @available(iOS 17.0, *)
  func textView(_ textView: UITextView, menuConfigurationFor textItem: UITextItem, defaultMenu: UIMenu) -> UITextItem.MenuConfiguration? {
    guard case .link(let url) = textItem.content, let index = MessageLink.index(url), links.indices.contains(index) else { return nil }
    return UITextItem.MenuConfiguration(preview: nil, menu: links[index].menu { [weak self] choice in self?.onLink?(index, choice) })
  }

  // iOS 16. It has no menu of its own for a link, so the app asks.
  func textView(_ textView: UITextView, shouldInteractWith url: URL, in range: NSRange, interaction: UITextItemInteraction) -> Bool {
    if let index = MessageLink.index(url), interaction != .preview { onLink?(index, interaction == .presentActions ? "hold" : "tap") }
    return false
  }
}
