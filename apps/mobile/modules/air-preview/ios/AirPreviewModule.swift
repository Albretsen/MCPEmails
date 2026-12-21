import ExpoModulesCore
import QuickLook
import UIKit

// Only the temporary copy made by the system picker can be presented.
public final class AirPreviewModule: Module {
  private let settings = SettingsBrowser()

  public func definition() -> ModuleDefinition {
    Name("AirPreview")
    Constant("preferredLanguages") { Bundle.main.preferredLocalizations.joined(separator: ",") }

    OnAppEntersBackground { [weak self] in
      self?.settings.background()
    }
    AsyncFunction("openSettingsAsync") { (ticket: String, promise: Promise) in
      self.settings.open(ticket, from: self.appContext?.utilities?.currentViewController(), promise: promise)
    }.runOnQueue(.main)
    AsyncFunction("waitSettingsAsync") { (ticket: String, promise: Promise) in
      self.settings.wait(ticket, promise: promise)
    }.runOnQueue(.main)
    AsyncFunction("cancelSettingsAsync") { (ticket: String) in
      self.settings.cancel(ticket)
    }.runOnQueue(.main)

    AsyncFunction("previewAsync") { (uri: String, _: String) -> Bool in
      guard let presenter = self.appContext?.utilities?.currentViewController(),
            let file = URL(string: uri), file.isFileURL,
            let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first,
            file.resolvingSymlinksInPath().deletingLastPathComponent().path ==
              cache.appendingPathComponent("DocumentPicker").resolvingSymlinksInPath().path,
            FileManager.default.isReadableFile(atPath: file.path),
            QLPreviewController.canPreview(file as NSURL) else { return false }
      let host = PreviewHost()
      host.item = file as NSURL
      presenter.present(UINavigationController(rootViewController: host), animated: true)
      return true
    }.runOnQueue(.main)
  }
}

// Embed Quick Look without its share or markup toolbar.
private final class PreviewHost: UIViewController, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  var item: NSURL!

  override func viewDidLoad() {
    super.viewDidLoad()
    title = NSLocalizedString("Attachment", comment: "")
    navigationItem.rightBarButtonItem = UIBarButtonItem(
      barButtonSystemItem: .done, target: self, action: #selector(closePreview))
    let preview = QLPreviewController()
    preview.dataSource = self
    preview.delegate = self
    addChild(preview)
    preview.view.frame = view.bounds
    preview.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(preview.view)
    preview.didMove(toParent: self)
  }

  @objc private func closePreview() { dismiss(animated: true) }
  func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { item }
  func previewController(_ controller: QLPreviewController, shouldOpen url: URL, for item: QLPreviewItem) -> Bool { false }
}
