import Foundation
import UIKit
import ExpoModulesCore
import UserNotifications

// Only opaque references cross from an alert into the authenticated app.
// Keep one tap in memory during a cold launch. An alert is never a decision.
final class ApprovalNotifications: NSObject, UNUserNotificationCenterDelegate {
  static let shared = ApprovalNotifications()
  static let category = "MCP_APPROVAL_REVIEW_V1"
  static let noticeCategory = "MCP_NOTICE_V1"
  private let lock = NSLock()
  private var pending: (expires: TimeInterval, reference: [String: String])?
  private var notice: (expires: TimeInterval, reference: [String: String])?

  func register() {
    let center = UNUserNotificationCenter.current()
    guard center.delegate == nil || center.delegate === self else { return }
    center.delegate = self
    let review = UNNotificationAction(identifier: "REVIEW", title: NSLocalizedString("Review", comment: ""),
                                      options: [.foreground, .authenticationRequired])
    let category = UNNotificationCategory(identifier: Self.category, actions: [review],
      intentIdentifiers: [], hiddenPreviewsBodyPlaceholder: NSLocalizedString("New request", comment: ""), options: [])
    center.getNotificationCategories { existing in
      var categories = Set(existing.filter { $0.identifier != Self.category })
      categories.insert(category)
      center.setNotificationCategories(categories)
    }
  }

  // The signed-in screen handles foreground arrivals, including when alerts are disabled.
  // It has no banner for a reminder, so the system shows that one.
  func userNotificationCenter(_ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler complete: @escaping (UNNotificationPresentationOptions) -> Void) {
    let content = notification.request.content
    complete(content.categoryIdentifier == Self.category && content.userInfo["expiring"] == nil ? [] : [.banner, .sound])
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse, withCompletionHandler complete: @escaping () -> Void) {
    defer { complete() }
    let content = response.notification.request.content
    if content.categoryIdentifier == Self.noticeCategory {
      guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
            let reference = content.userInfo["notice"] as? [String: String],
            Set(reference.keys) == ["kind", "userId", "workspaceId", "mailboxId"],
            reference.values.allSatisfy({ $0.utf8.count <= 64 }) else { return }
      lock.lock()
      notice = (ProcessInfo.processInfo.systemUptime + 120, reference)
      lock.unlock()
      DispatchQueue.main.async { self.listener?.sendEvent("noticeReady", [:]) }
      return
    }
    guard content.categoryIdentifier == Self.category,
          ["REVIEW", UNNotificationDefaultActionIdentifier].contains(response.actionIdentifier),
          let reference = content.userInfo["review"] as? [String: String],
          Set(reference.keys) == ["userId", "workspaceId", "id", "createdAt", "revision"],
          reference.values.allSatisfy({ $0.utf8.count <= 64 }) else { return }
    lock.lock()
    pending = (ProcessInfo.processInfo.systemUptime + 120, reference)
    lock.unlock()
    DispatchQueue.main.async { self.listener?.sendEvent("reviewReady", [:]) }
  }

  weak var listener: ReviewResponseModule?
  // Serialize permission and APNs callbacks on the main queue. Do not retain tokens.
  private var registration: (id: UUID, promise: Promise)?

  func request(_ promise: Promise) {
    let center = UNUserNotificationCenter.current()
    guard registration == nil, center.delegate === self else {
      promise.reject("ERR_UNAVAILABLE", "Notifications unavailable")
      return
    }
    let id = UUID()
    registration = (id, promise)
    center.requestAuthorization(options: [.alert, .sound, .badge]) { accepted, error in
      DispatchQueue.main.async {
        guard self.registration?.id == id else { return }
        guard accepted && error == nil else {
          self.finish(nil, denied: error == nil)
          return
        }
        UIApplication.shared.registerForRemoteNotifications()
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) {
          if self.registration?.id == id { self.finish(nil) }
        }
      }
    }
  }

  func finish(_ token: Data?, denied: Bool = false) {
    guard let request = registration else { return }
    registration = nil
    if let token, !token.isEmpty {
      request.promise.resolve(["platform": "ios", "token": token.map { String(format: "%02x", $0) }.joined()])
    } else {
      request.promise.reject(denied ? "ERR_DENIED" : "ERR_UNAVAILABLE", "Notifications unavailable")
    }
  }

  func disable() {
    finish(nil)
    UIApplication.shared.unregisterForRemoteNotifications()
    clearAlerts()
  }

  func clearAlerts() {
    _ = take()
    _ = takeNotice()
    UserDefaults.standard.removeObject(forKey: Self.counted)
    UNUserNotificationCenter.current().setBadgeCount(0, withCompletionHandler: nil)
    UNUserNotificationCenter.current().removeAllDeliveredNotifications()
  }

  // The account and workspace whose requests the icon counts: the ones that were open last.
  private static let counted = "mcpemails.counted"

  /// A notification leaves the lock screen when what it is about is no longer in `open` (delivered.ts): a request that
  /// was decided, changed or expired, or an inbox that works again. Other workspaces keep theirs.
  func keep(_ user: String, _ workspace: String, _ open: Set<String>) {
    UserDefaults.standard.set([user, workspace], forKey: Self.counted)
    clear { about in
      guard about["userId"] == user, about["workspaceId"] == workspace else { return false }
      let name = about["mailboxId"] ?? ["id", "createdAt", "revision"].map { about[$0] ?? "" }.joined(separator: "/")
      return !open.contains(name)
    }
  }

  /// The count fell to zero while the app was closed.
  func allDone(_ finished: @escaping () -> Void) {
    guard let counted = UserDefaults.standard.stringArray(forKey: Self.counted), counted.count == 2 else { return finished() }
    clear({ $0["id"] != nil && $0["userId"] == counted[0] && $0["workspaceId"] == counted[1] }, then: finished)
  }

  private func clear(_ done: @escaping ([String: String]) -> Bool, then finished: @escaping () -> Void = {}) {
    let center = UNUserNotificationCenter.current()
    center.getDeliveredNotifications { delivered in
      center.removeDeliveredNotifications(withIdentifiers: delivered.compactMap { item in
        let content = item.request.content
        guard let field = [Self.category: "review", Self.noticeCategory: "notice"][content.categoryIdentifier],
              done(content.userInfo[field] as? [String: String] ?? [:]) else { return nil }
        return item.request.identifier
      })
      finished()
    }
  }

  func takeNotice() -> [String: String]? {
    lock.lock()
    defer { notice = nil; lock.unlock() }
    guard let value = notice, value.expires > ProcessInfo.processInfo.systemUptime else { return nil }
    return value.reference
  }

  func take() -> [String: String]? {
    lock.lock()
    defer { pending = nil; lock.unlock() }
    guard let value = pending, value.expires > ProcessInfo.processInfo.systemUptime else { return nil }
    return value.reference
  }
}
