import UIKit
import WebKit

/// An email with its formatting. It draws the one page that the app wrote for it and can do
/// nothing else: no scripts, no network, no files, nothing kept, and no page after this one.
final class MessageWeb: UIView, WKNavigationDelegate, WKUIDelegate, UIScrollViewDelegate {
  var onLink: ((Int, String) -> Void)?
  /// Drawn, at this height. Until then the page has nothing to show.
  var onReady: ((CGFloat) -> Void)?
  var onFail: (() -> Void)?
  var links: [MessageLink] = []

  private var web: WKWebView?
  private var started = false
  /// Empty while the email is still on its way.
  private var page = ""
  /// What the web view was given last, and whether it is still working on it.
  private var given = ""
  private var loading = false
  private var opening = false
  private var open = false
  private var width: CGFloat = 0
  private var round = 0
  private var crashes = 0
  private lazy var elsewhere = Elsewhere(self) { [weak self] in _ = self?.web?.endEditing(true) }

  /// The page has a rule against the network as well (src/message/document.ts). This one holds whatever a page says.
  private static let walls = ["https?:", "wss?:", "ftp:", "file:", "blob:"].map {
    "{\"trigger\":{\"url-filter\":\"^\($0)\"},\"action\":{\"type\":\"block\"}}"
  }.joined(separator: ",")

  private static var wall: WKContentRuleList?

  /// At once, except for the first time.
  private static func walled(_ then: @escaping (WKContentRuleList?) -> Void) {
    if let wall { return then(wall) }
    WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "message", encodedContentRuleList: "[\(walls)]") { rules, _ in
      wall = rules
      then(rules)
    }
  }

  /// The system takes a second to start what draws a page, and next to nothing to draw one. So one stands ready with an
  /// empty page: for the first email when a list has one with formatting, for the next when this one is on screen.
  /// Each email gets its own. What drew one is never used for another.
  private static var spare: WKWebView?

  static func ready() {
    guard spare == nil else { return }
    walled { rules in
      if spare == nil, let rules { spare = start(rules) }
    }
  }

  private static func start(_ rules: WKContentRuleList) -> WKWebView {
    let setup = WKWebViewConfiguration()
    setup.websiteDataStore = .nonPersistent()
    setup.defaultWebpagePreferences.allowsContentJavaScript = false
    // The smallest the server lets through. It stays that for somebody who chose smaller text on the phone.
    setup.preferences.minimumFontSize = 11
    setup.dataDetectorTypes = []
    setup.userContentController.add(rules)
    let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 1, height: 1), configuration: setup)
    web.isOpaque = false
    web.backgroundColor = .clear
    web.underPageBackgroundColor = .clear
    let scroll = web.scrollView
    scroll.backgroundColor = .clear
    scroll.bounces = false
    scroll.scrollsToTop = false
    // The page around it scrolls, until the email is made larger.
    scroll.isScrollEnabled = false
    scroll.contentInsetAdjustmentBehavior = .never
    web.loadHTMLString("", baseURL: nil)
    return web
  }

  func show(_ html: String) {
    guard html != page || !started else { return }
    page = html
    crashes = 0
    if started { return load() }
    started = true
    if let web = Self.spare {
      Self.spare = nil
      return take(web)
    }
    Self.walled { [weak self] rules in
      guard let self else { return }
      if let rules { self.take(Self.start(rules)) } else { self.onFail?() }
    }
  }

  private func take(_ web: WKWebView) {
    web.navigationDelegate = self
    web.uiDelegate = self
    web.scrollView.delegate = self
    addSubview(web)
    self.web = web
    // Still at its empty page. The email comes after that.
    loading = web.isLoading
    opening = loading
    load()
  }

  /// One page after the other. Each may be opened once, and nothing else ever.
  private func load() {
    guard let web, !loading, given != page else { return }
    loading = true
    given = page
    round += 1
    open = false
    opening = true
    web.frame = CGRect(x: 0, y: 0, width: bounds.width, height: 1)
    web.loadHTMLString(page, baseURL: nil)
  }

  /// True when it was the page that is wanted.
  private func ended() -> Bool {
    loading = false
    if given != page { load() }
    return !loading && !page.isEmpty
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.width != width, open { measure() }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    elsewhere.follow(window)
  }

  /// A page is never lower than its view. So the view is made as low as can be, asked, and then given that height.
  private func measure() {
    guard let web, bounds.width > 0 else { return }
    width = bounds.width
    round += 1
    let now = round
    web.scrollView.setZoomScale(web.scrollView.minimumZoomScale, animated: false)
    web.frame = CGRect(x: 0, y: 0, width: width, height: 1)
    drawn { [weak self] in
      guard let self, self.round == now else { return }
      let height = web.scrollView.contentSize.height
      web.frame.size.height = height
      self.drawn { [weak self] in
        guard let self, self.round == now else { return }
        self.scrollViewDidZoom(web.scrollView)
        self.onReady?(height)
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
          Self.ready()
          // It stays. Only a page that is gone again at once, three times in a row, can't be drawn.
          if self?.round == now { self?.crashes = 0 }
        }
      }
    }
  }

  /// The smallest picture of the page is there as soon as what it shows is up to date.
  private func drawn(_ then: @escaping () -> Void) {
    let corner = WKSnapshotConfiguration()
    corner.rect = CGRect(x: 0, y: 0, width: 1, height: 1)
    web?.takeSnapshot(with: corner) { _, _ in then() }
  }

  func scrollViewDidZoom(_ scroll: UIScrollView) {
    scroll.isScrollEnabled = scroll.zoomScale > scroll.minimumZoomScale * 1.01 || scroll.contentSize.width > scroll.bounds.width + 1
    // Text starts at the very edge. The handles of a selection there reach over it.
    scroll.clipsToBounds = scroll.isScrollEnabled
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    let itself = opening && action.navigationType == .other && action.targetFrame?.isMainFrame == true && action.request.url?.absoluteString == "about:blank"
    if itself { opening = false }
    decisionHandler(itself ? .allow : .cancel)
    if action.navigationType == .linkActivated, let index = MessageLink.index(action.request.url) { onLink?(index, "tap") }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard ended() else { return }
    open = true
    measure()
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { if ended() { onFail?() } }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { if ended() { onFail?() } }

  // iOS takes the memory of pages nobody sees. The same page at the same height comes back.
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    crashes += 1
    loading = false
    given = ""
    if crashes > 2 { onFail?() } else { load() }
  }

  func webView(_ webView: WKWebView, contextMenuConfigurationForElement element: WKContextMenuElementInfo, completionHandler: @escaping (UIContextMenuConfiguration?) -> Void) {
    guard let index = MessageLink.index(element.linkURL), links.indices.contains(index) else { return completionHandler(nil) }
    let link = links[index]
    completionHandler(UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { _ in
      link.menu { [weak self] choice in self?.onLink?(index, choice) }
    })
  }
}
