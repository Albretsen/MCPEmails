import QuickLook
import UIKit

/// The app's own folder for files of an email. Nothing outside it is ever shown or shared.
enum FilePlace {
  static func file(_ uri: String) -> URL? {
    guard let file = inside(uri), (try? file.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true else { return nil }
    return file
  }

  /// For the folder and everything in it: nobody can read it while the phone is locked.
  /// A file that is being written when the phone locks can still be finished.
  static func keepPrivate(_ uri: String) {
    guard let place = inside(uri) else { return }
    try? FileManager.default.setAttributes([.protectionKey: FileProtectionType.completeUnlessOpen], ofItemAtPath: place.path)
  }

  private static func inside(_ uri: String) -> URL? {
    guard let url = URL(string: uri), url.isFileURL,
          let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first else { return nil }
    let home = cache.appendingPathComponent("Attachments").resolvingSymlinksInPath().path
    let place = url.resolvingSymlinksInPath()
    return (place.path + "/").hasPrefix(home + "/") ? place : nil
  }
}

/// One file in the viewer. Quick Look shows only its name while it has no address.
final class ViewerItem: NSObject, QLPreviewItem {
  let previewItemTitle: String?
  /// What the file opens out of, and closes back into.
  let source: () -> UIView?
  fileprivate var url: URL?
  /// Quick Look asked before the file was here, so the name is all it drew.
  fileprivate var missing = false

  init(name: String, url: URL?, source: @escaping () -> UIView?) {
    previewItemTitle = name
    self.url = url
    self.source = source
  }

  var previewItemURL: URL? {
    missing = url == nil
    return url
  }
}

/// The system's own viewer and share sheet, over the whole app. All of it runs on the main thread.
final class FileViewer: NSObject, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  var turned: (Int) -> Void = { _ in }
  /// Somebody closed it, or the app was left. Not when `close` was called.
  var closed: () -> Void = {}
  private var items: [ViewerItem] = []
  private var index = 0
  private var stays = false
  private var controller: QLPreviewController?
  private weak var sheet: UIViewController?
  private var watch: Timer?
  /// Quick Look reads the file before it comes up, so right after `present` nothing is there yet.
  private var came: ((Bool) -> Void)?
  private var looks = 0
  private lazy var wheel = UIActivityIndicatorView(style: .medium)

  /// `stays`: whether it is still open after the app was left. Both lie above the app lock, so never with one.
  /// `came`: whether it is on screen. Also true when it was closed before it got there.
  func open(_ files: [ViewerItem], at start: Int, stays: Bool, from presenter: UIViewController?, came: @escaping (Bool) -> Void) {
    close()
    guard files.indices.contains(start), let presenter = ready(presenter) else { return came(false) }
    items = files
    index = start
    self.stays = stays
    let preview = QLPreviewController()
    preview.dataSource = self
    preview.delegate = self
    preview.currentPreviewItemIndex = start
    controller = preview
    self.came = came
    looks = 0
    presenter.present(preview, animated: true)
    // Quick Look doesn't say when it is there, nor when somebody swipes to another file.
    let timer = Timer(timeInterval: 0.2, repeats: true) { [weak self] _ in self?.look() }
    RunLoop.main.add(timer, forMode: .common)
    watch = timer
  }

  func set(_ url: URL, at place: Int) {
    guard let controller, items.indices.contains(place) else { return }
    items[place].url = url
    look()
    // Leaves the one on screen alone.
    if place != index { controller.reloadData() }
  }

  /// At once, so that nothing of it is left over what comes instead.
  func close() {
    let open = controller
    end()
    open?.leave()
    sheet?.leave()
  }

  func background() {
    guard !stays, controller != nil || sheet != nil else { return }
    let told = controller != nil
    close()
    if told { closed() }
  }

  func share(_ file: URL, stays: Bool, source: UIView?, from presenter: UIViewController?) -> Bool {
    guard let presenter = ready(presenter) else { return false }
    let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
    // An iPad has to know what it belongs to.
    let view: UIView = source ?? presenter.view
    sheet.popoverPresentationController?.sourceView = view
    sheet.popoverPresentationController?.sourceRect = view.bounds
    self.sheet = sheet
    self.stays = stays
    presenter.present(sheet, animated: true)
    return true
  }

  private func ready(_ presenter: UIViewController?) -> UIViewController? {
    guard let presenter, presenter.viewIfLoaded?.window != nil, presenter.presentedViewController == nil,
          !presenter.isBeingDismissed, UIApplication.shared.applicationState != .background else { return nil }
    return presenter
  }

  private func end() {
    watch?.invalidate()
    watch = nil
    controller = nil
    items = []
    wheel.stopAnimating()
    wheel.removeFromSuperview()
    let waiting = came
    came = nil
    waiting?(true)
  }

  private func look() {
    guard let controller else { return }
    if let came {
      looks += 1
      let up = controller.presentingViewController != nil
      // The system can refuse without a word. After ten seconds it isn't coming, and must not come later either.
      guard up || looks > 50 else { return }
      self.came = nil
      if !up { close() }
      came(up)
    }
    guard self.controller != nil else { return }
    let now = controller.currentPreviewItemIndex
    guard items.indices.contains(now) else { return }
    if now != index {
      index = now
      turned(now)
    }
    spin(items[now].url == nil, in: controller.view)
    guard items[now].missing, items[now].url != nil else { return }
    items[now].missing = false
    controller.refreshCurrentPreviewItem()
  }

  /// Under the name of a file that is still on its way.
  private func spin(_ on: Bool, in view: UIView) {
    guard on else { return wheel.stopAnimating() }
    guard !wheel.isAnimating else { return }
    wheel.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(wheel)
    NSLayoutConstraint.activate([
      wheel.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      wheel.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: 56),
    ])
    wheel.startAnimating()
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { items.count }
  /// One that is closed before it came up still asks.
  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    items.indices.contains(index) ? items[index] : ViewerItem(name: "", url: nil, source: { nil })
  }
  /// A file never takes anybody out of the app.
  func previewController(_ controller: QLPreviewController, shouldOpen url: URL, for item: QLPreviewItem) -> Bool { false }
  func previewController(_ controller: QLPreviewController, editingModeFor item: QLPreviewItem) -> QLPreviewItemEditingMode { .disabled }
  func previewController(_ controller: QLPreviewController, transitionViewFor item: QLPreviewItem) -> UIView? {
    let view = (item as? ViewerItem)?.source()
    return view?.window == nil ? nil : view
  }

  func previewControllerDidDismiss(_ controller: QLPreviewController) {
    guard controller === self.controller else { return }
    end()
    closed()
  }
}

private extension UIViewController {
  /// The system can't close what is still opening, and Quick Look may not even be up yet. Then it is out of sight until it can.
  func leave(_ tries: Int = 100) {
    if !isBeingPresented, let presenter = presentingViewController { return presenter.dismiss(animated: false) }
    view.isHidden = true
    guard tries > 0 else { return }
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in self?.leave(tries - 1) }
  }
}
