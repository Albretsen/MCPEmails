import Foundation
import UIKit
import ExpoModulesCore
import UserNotifications

// Only opaque references cross from an alert into the authenticated app.
// Keep one tap in memory during a cold launch. An alert is never a decision.
final class ApprovalNotifications: NSObject, UNUserNotificationCenterDelegate {
  static let shared = ApprovalNotifications()
  static let category = "MCP_APPROVAL_REVIEW_V1"
  private let lock = NSLock()
  private var pending: (expires: TimeInterval, reference: [String: String])?

  func register() {
    let center = UNUserNotificationCenter.current()
    guard center.delegate == nil || center.delegate === self else { return }
    center.delegate = self
    let review = UNNotificationAction(identifier: "REVIEW", title: NSLocalizedString("Review", comment: ""),
                                      options: [.foreground, .authenticationRequired])
    let category = UNNotificationCategory(identifier: Self.category, actions: [review],
      intentIdentifiers: [], hiddenPreviewsBodyPlaceholder: NSLocalizedString("Approval requested", comment: ""), options: [])
    center.getNotificationCategories { existing in
      var categories = Set(existing.filter { $0.identifier != Self.category })
      categories.insert(category)
      center.setNotificationCategories(categories)
    }
  }

  // The signed-in screen handles foreground arrivals, including when alerts are disabled.
  func userNotificationCenter(_ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler complete: @escaping (UNNotificationPresentationOptions) -> Void) {
    complete(notification.request.content.categoryIdentifier == Self.category ? [] : [.banner, .sound])
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse, withCompletionHandler complete: @escaping () -> Void) {
    defer { complete() }
    let content = response.notification.request.content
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
    center.requestAuthorization(options: [.alert, .sound]) { accepted, error in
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
    _ = take()
    UIApplication.shared.unregisterForRemoteNotifications()
    let center = UNUserNotificationCenter.current()
    center.getDeliveredNotifications { delivered in
      center.removeDeliveredNotifications(withIdentifiers: delivered.compactMap {
        $0.request.content.categoryIdentifier == Self.category ? $0.request.identifier : nil
      })
    }
  }

  func take() -> [String: String]? {
    lock.lock()
    defer { pending = nil; lock.unlock() }
    guard let value = pending, value.expires > ProcessInfo.processInfo.systemUptime else { return nil }
    return value.reference
  }
}
