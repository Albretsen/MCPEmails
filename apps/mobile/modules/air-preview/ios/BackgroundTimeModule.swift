import ExpoModulesCore
import UIKit

// Lets a decision that was just made reach the server when the app is left
// right after it. iOS stops the app a moment later otherwise.
public final class BackgroundTimeModule: Module {
  private var task = UIBackgroundTaskIdentifier.invalid

  public func definition() -> ModuleDefinition {
    Name("BackgroundTime")
    Function("begin") {
      DispatchQueue.main.async { self.end(); self.task = UIApplication.shared.beginBackgroundTask { self.end() } }
    }
    Function("end") { DispatchQueue.main.async { self.end() } }
    OnDestroy { DispatchQueue.main.async { self.end() } }
  }

  private func end() {
    guard task != .invalid else { return }
    UIApplication.shared.endBackgroundTask(task)
    task = .invalid
  }
}
