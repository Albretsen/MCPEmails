import ExpoModulesCore
import QuickLook
import UIKit

struct ViewerFile: Record {
  @Field var name = ""
  @Field var uri: String?
  /// The view it opens out of.
  @Field var tag: Int?
}

public final class AirPreviewModule: Module {
  private let settings = SettingsBrowser()
  private let files = FileViewer()

  public func definition() -> ModuleDefinition {
    Name("AirPreview")
    Constant("preferredLanguages") { Bundle.main.preferredLocalizations.joined(separator: ",") }
    Constant("region") { Locale.current.region?.identifier }

    OnAppEntersBackground { [weak self] in
      self?.settings.background()
      self?.files.background()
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
    AsyncFunction("forgetWebsitesAsync") { self.settings.forgetWebsites() }.runOnQueue(.main)

    Events("onFilePage", "onFilesClosed")
    OnCreate {
      self.files.turned = { [weak self] index in self?.sendEvent("onFilePage", ["index": index]) }
      self.files.closed = { [weak self] in self?.sendEvent("onFilesClosed") }
    }
    Function("keepPrivate") { (uri: String) in FilePlace.keepPrivate(uri) }
    AsyncFunction("canShow") { (uri: String) -> Bool in
      guard let file = FilePlace.file(uri) else { return false }
      return QLPreviewController.canPreview(file as NSURL)
    }.runOnQueue(.main)
    // Android gets its colors and words here. Quick Look has its own.
    AsyncFunction("openViewer") { (files: [ViewerFile], index: Int, stays: Bool, _: [String: String], promise: Promise) in
      self.files.open(files.map { file in
        ViewerItem(name: file.name, url: file.uri.flatMap(FilePlace.file), source: { [weak self] in self?.view(file.tag) })
      }, at: index, stays: stays, from: self.appContext?.utilities?.currentViewController()) { promise.resolve($0) }
    }.runOnQueue(.main)
    AsyncFunction("setViewerFile") { (index: Int, uri: String) in
      if let file = FilePlace.file(uri) { self.files.set(file, at: index) }
    }.runOnQueue(.main)
    AsyncFunction("closeViewer") { self.files.close() }.runOnQueue(.main)
    AsyncFunction("shareFile") { (uri: String, _: String, stays: Bool, tag: Int?) -> Bool in
      guard let file = FilePlace.file(uri) else { return false }
      return self.files.share(file, stays: stays, source: self.view(tag), from: self.appContext?.utilities?.currentViewController())
    }.runOnQueue(.main)
  }

  private func view(_ tag: Int?) -> UIView? {
    tag.flatMap { appContext?.findView(withTag: $0, ofType: UIView.self) }
  }
}
