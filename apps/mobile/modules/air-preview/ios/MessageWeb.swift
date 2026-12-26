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
  private var page = ""
  private var opening = false
  private var open = false
  private var width: CGFloat = 0
  private var round = 0
  private var crashes = 0

  /// The page has a rule against the network as well (src/message/document.ts). This one holds whatever a page says.
  private static let walls = ["https?:", "wss?:", "ftp:", "file:", "blob:"].map {
    "{\"trigger\":{\"url-filter\":\"^\($0)\"},\"action\":{\"type\":\"block\"}}"
  }.joined(separator: ",")

  func show(_ html: String) {
    guard html != page else { return }
    page = html
    crashes = 0
    if web != nil { return load() }
    WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "message", encodedContentRuleList: "[\(Self.walls)]") { [weak self] rules, _ in
      guard let self, self.web == nil else { return }
      guard let rules else { self.onFail?(); return }
      self.build(rules)
      self.load()
    }
  }

  private func build(_ rules: WKContentRuleList) {
    let setup = WKWebViewConfiguration()
    setup.websiteDataStore = .nonPersistent()
    setup.defaultWebpagePreferences.allowsContentJavaScript = false
    setup.dataDetectorTypes = []
    setup.userContentController.add(rules)
    let web = WKWebView(frame: CGRect(x: 0, y: 0, width: bounds.width, height: 1), configuration: setup)
    web.navigationDelegate = self
    web.uiDelegate = self
    web.isOpaque = false
    web.backgroundColor = .clear
    web.underPageBackgroundColor = .clear
    let scroll = web.scrollView
    scroll.delegate = self
    scroll.backgroundColor = .clear
    scroll.bounces = false
    scroll.scrollsToTop = false
    // The page around it scrolls, until the email is made larger.
    scroll.isScrollEnabled = false
    scroll.contentInsetAdjustmentBehavior = .never
    addSubview(web)
    self.web = web
  }

  private func load() {
    round += 1
    open = false
    opening = true
    web?.loadHTMLString(page, baseURL: nil)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    if bounds.width != width, open { measure() }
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
    open = true
    measure()
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { onFail?() }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { onFail?() }

  // iOS takes the memory of pages nobody sees. The same page at the same height comes back.
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    crashes += 1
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
