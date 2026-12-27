import ExpoModulesCore
import UIKit
import UserNotifications
import WidgetKit

public final class ReviewNotificationSubscriber: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    ApprovalNotifications.shared.register()
    return true
  }

  public func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
    ApprovalNotifications.shared.finish(token)
  }

  public func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
    ApprovalNotifications.shared.finish(nil)
  }

  // The count alone: a request was decided somewhere else, or expired. iOS may have started the app for this, with
  // nobody looking and the phone locked, so nothing but the number is touched.
  public func application(_ application: UIApplication, didReceiveRemoteNotification push: [AnyHashable: Any],
    fetchCompletionHandler complete: @escaping (UIBackgroundFetchResult) -> Void) {
    guard let aps = push["aps"] as? [String: Any], aps["alert"] == nil, let count = aps["badge"] as? Int else {
      return complete(.noData)
    }
    if SharedState.recount(count) { WidgetCenter.shared.reloadAllTimelines() }
    if count > 0 { complete(.newData) } else { ApprovalNotifications.shared.allDone { complete(.newData) } }
  }
}

public final class ReviewResponseModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ReviewResponse")
    Events("reviewReady", "noticeReady")
    // Sent with the registration, so the server only sends what this build shows.
    Constant("capabilities") { () -> [String] in
      // The last two need the service that runs before an alert is shown (notify-extension).
      let service = Bundle.main.builtInPlugInsURL?.appendingPathComponent("MCPEmailsNotify.appex")
      let opens = service.map { FileManager.default.fileExists(atPath: $0.path) } ?? false
      return ["expiring", "connection", "badge"] + (opens ? ["preview", "widget"] : [])
    }
    Function("setBadge") { (count: Int) in
      UNUserNotificationCenter.current().setBadgeCount(max(0, count), withCompletionHandler: nil)
    }
    Function("keepNotifications") { (user: String, workspace: String, open: [String]) in
      ApprovalNotifications.shared.keep(user, workspace, Set(open))
    }
    Function("saveApprovalGrant") { (user: String, workspace: String, token: String) -> Bool in
      ApprovalGrant.save(user, workspace, token)
    }
    Function("clearApprovalGrant") { () -> Bool in ApprovalGrant.clear() }
    OnCreate { [weak self] in
      DispatchQueue.main.async { [weak self] in ApprovalNotifications.shared.listener = self }
    }
    AsyncFunction("statusAsync") { (promise: Promise) in
      let center = UNUserNotificationCenter.current()
      guard center.delegate === ApprovalNotifications.shared else {
        promise.resolve("unavailable")
        return
      }
      center.getNotificationSettings { settings in
        switch settings.authorizationStatus {
        case .authorized, .provisional, .ephemeral: promise.resolve("authorized")
        case .denied: promise.resolve("denied")
        case .notDetermined: promise.resolve("undetermined")
        @unknown default: promise.resolve("unavailable")
        }
      }
    }
    AsyncFunction("registerAsync") { (promise: Promise) in
      ApprovalNotifications.shared.request(promise)
    }.runOnQueue(.main)
    AsyncFunction("clearAlertsAsync") {
      ApprovalNotifications.shared.clearAlerts()
    }.runOnQueue(.main)
    AsyncFunction("unregisterAsync") {
      ApprovalGrant.clear()
      ApprovalNotifications.shared.disable()
    }.runOnQueue(.main)
    AsyncFunction("takeAsync") { () -> [String: String]? in
      ApprovalNotifications.shared.take()
    }
    AsyncFunction("takeNoticeAsync") { () -> [String: String]? in
      ApprovalNotifications.shared.takeNotice()
    }
  }
}
