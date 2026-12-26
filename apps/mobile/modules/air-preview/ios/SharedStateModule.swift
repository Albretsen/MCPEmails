import ExpoModulesCore
import WidgetKit

// What the app leaves for its notification service and its widget (SharedState.swift).
public final class SharedStateModule: Module {
  public func definition() -> ModuleDefinition {
    Name("SharedState")
    Function("setPreviewKey") { (key: String?) -> Bool in
      guard let key else { return SharedState.previewKey.write(nil) }
      // 32 bytes as base64url, or nothing changes.
      guard key.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression) != nil,
            let value = Data(base64Encoded: key.replacingOccurrences(of: "-", with: "+")
              .replacingOccurrences(of: "_", with: "/") + "="), value.count == 32 else { return false }
      return SharedState.previewKey.write(value)
    }
    Function("setWidget") { (json: String?) in
      SharedState.widget.write(json.map { Data($0.utf8) })
      WidgetCenter.shared.reloadAllTimelines()
    }
  }
}
