import ExpoModulesCore
import WidgetKit

// What the app leaves for its notification service and its widget (SharedState.swift).
public final class SharedStateModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SharedState")
    Function("setPreviewKey") { (key: String?) -> Bool in
      var value: Data?
      if let key {
        // 32 bytes as base64url, or nothing changes.
        guard key.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil else { return false }
        value = Data(base64Encoded: key.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/") + "=")
        guard value?.count == 32 else { return false }
      }
      let shown = SharedState.previewKey.read() != nil
      guard SharedState.previewKey.write(value) else { return false }
      // The widget shows subjects for as long as there is a key.
      if shown != (value != nil) { WidgetCenter.shared.reloadAllTimelines() }
      return true
    }
    Function("hasPreviewKey") { () -> Bool in SharedState.previewKey.read() != nil }
    Function("setWidget") { (json: String?) in
      SharedState.widget.write(json.map { Data($0.utf8) })
      WidgetCenter.shared.reloadAllTimelines()
    }
  }
}
