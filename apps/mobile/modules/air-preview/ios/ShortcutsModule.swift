import ExpoModulesCore
import UIKit

// What a person pressed outside the app: an action on the held icon, or the widget.
// It waits in memory for the screen behind the sign-in and the app lock.
private final class Press {
  static let shared = Press()
  private let lock = NSLock()
  private var pending: (expires: TimeInterval, press: [String: String])?
  weak var listener: ShortcutsModule?

  func keep(_ press: [String: String]) {
    lock.lock()
    pending = (ProcessInfo.processInfo.systemUptime + 120, press)
    lock.unlock()
    DispatchQueue.main.async { self.listener?.sendEvent("pressed", [:]) }
  }

  func take() -> [String: String]? {
    lock.lock()
    defer { pending = nil; lock.unlock() }
    guard let value = pending, value.expires > ProcessInfo.processInfo.systemUptime else { return nil }
    return value.press
  }
}

public final class ShortcutSubscriber: ExpoAppDelegateSubscriber {
  private weak var sky: UIView?

  // React Native is white or black until it has drawn its first page. The launch screen stays that long (plugins/withLaunchScreen.js).
  public func customizeRootView(_ rootView: UIView) {
    guard let name = Bundle.main.object(forInfoDictionaryKey: "UILaunchStoryboardName") as? String,
          let sky = UIStoryboard(name: name, bundle: nil).instantiateInitialViewController()?.view else { return }
    sky.frame = rootView.bounds
    sky.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    rootView.insertSubview(sky, at: 0)
    self.sky = sky
    NotificationCenter.default.addObserver(self, selector: #selector(firstPage),
                                           name: Notification.Name("RCTContentDidAppearNotification"), object: nil)
  }

  @objc private func firstPage() {
    NotificationCenter.default.removeObserver(self)
    sky?.removeFromSuperview()
  }

  public func application(_ application: UIApplication, performActionFor item: UIApplicationShortcutItem,
                          completionHandler complete: @escaping (Bool) -> Void) {
    Press.shared.keep(["to": item.type])
    complete(true)
  }

  // The widget's links (widget-extension/WaitingWidget.swift). Any app can open one, so it only ever says where to go.
  public func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
    if url.host == "attention" {
      let id = String(url.path.dropFirst())
      Press.shared.keep(UUID(uuidString: id) == nil ? ["to": "attention"] : ["to": "attention", "id": id])
    }
    // JavaScript still hears about every link.
    return false
  }
}

public final class ShortcutsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Shortcuts")
    Events("pressed")
    OnCreate { [weak self] in
      DispatchQueue.main.async { [weak self] in Press.shared.listener = self }
    }
    Function("set") { (items: [[String: String]]) in
      DispatchQueue.main.async {
        UIApplication.shared.shortcutItems = items.map { item in
          UIApplicationShortcutItem(type: item["id"] ?? "", localizedTitle: item["title"] ?? "", localizedSubtitle: item["subtitle"],
                                    icon: item["icon"].map { UIApplicationShortcutIcon(systemImageName: $0) })
        }
      }
    }
    Function("take") { () -> [String: String]? in Press.shared.take() }
  }
}
