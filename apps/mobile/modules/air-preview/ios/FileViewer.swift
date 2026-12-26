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

/// One file in the viewer. Quick Look shows a spinner while it has no address.
final class ViewerItem: NSObject, QLPreviewItem {
  let previewItemTitle: String?
  /// What the file opens out of, and closes back into.
  let source: () -> UIView?
  fileprivate var url: URL?
  /// Quick Look asked before the file was here, so the spinner is what it drew.
  fileprivate var spinning = false

  init(name: String, url: URL?, source: @escaping () -> UIView?) {
    previewItemTitle = name
    self.url = url
    self.source = source
  }

  var previewItemURL: URL? {
    spinning = url == nil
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
  private weak var controller: QLPreviewController?
  private weak var sheet: UIViewController?
  private var watch: Timer?

  /// `stays`: whether it is still open after the app was left. Both lie above the app lock, so never with one.
  func open(_ files: [ViewerItem], at start: Int, stays: Bool, from presenter: UIViewController?) -> Bool {
    close()
    guard files.indices.contains(start), let presenter = ready(presenter) else { return false }
    items = files
    index = start
    self.stays = stays
    let preview = QLPreviewController()
    preview.dataSource = self
    preview.delegate = self
    preview.currentPreviewItemIndex = start
    presenter.present(preview, animated: true)
    guard preview.presentingViewController != nil else { return false }
    controller = preview
    // Quick Look doesn't say when somebody swipes to another file.
    let timer = Timer(timeInterval: 0.2, repeats: true) { [weak self] _ in self?.look() }
    RunLoop.main.add(timer, forMode: .common)
    watch = timer
    return true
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
  }

  private func look() {
    guard let controller else { return }
    let now = controller.currentPreviewItemIndex
    guard items.indices.contains(now) else { return }
    if now != index {
      index = now
      turned(now)
    }
    guard items[now].spinning, items[now].url != nil else { return }
    items[now].spinning = false
    controller.refreshCurrentPreviewItem()
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { items.count }
  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { items[index] }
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
  /// The system ignores this while something is still opening, so then it is done again afterwards.
  func leave() {
    if isBeingPresented {
      transitionCoordinator?.animate(alongsideTransition: nil) { _ in self.presentingViewController?.dismiss(animated: false) }
    }
    presentingViewController?.dismiss(animated: false)
  }
}
