import CryptoKit
import UserNotifications
import WidgetKit

// iOS hands an alert to this before it shows it. The server seals what the email is about with a key only this phone
// has (docs/mobile/notifications.md). Here it is opened and put in the place of the generic text. Whatever isn't exactly
// as expected leaves that text as it came. Nothing here waits for a network, and nothing is ever logged.
final class NotifyService: UNNotificationServiceExtension {
  override func didReceive(_ request: UNNotificationRequest,
                           withContentHandler deliver: @escaping (UNNotificationContent) -> Void) {
    if let count = request.content.badge?.intValue, SharedState.recount(count) { WidgetCenter.shared.reloadAllTimelines() }
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else { return deliver(request.content) }
    SealedEmail.show(in: content, key: SharedState.previewKey.read())
    deliver(content)
  }
}

/// What the server says about an email, for this phone alone.
struct SealedEmail {
  let subject: String
  let to: String
  let others: Int
  let assistant: String?
  let sendAt: Date?

  /// Changes the words and the group it lies in. The category and `userInfo` stay, so Approve and Reject work as before.
  static func show(in content: UNMutableNotificationContent, key: Data?, now: Date = Date()) {
    let groups = ["MCP_APPROVAL_REVIEW_V1": "requests", "MCP_NOTICE_V1": "inboxes"]
    if content.threadIdentifier.isEmpty { content.threadIdentifier = groups[content.categoryIdentifier] ?? "" }
    // A reminder about several requests is about none of their subjects.
    let reminder = content.userInfo["expiring"] as? String
    guard content.categoryIdentifier == "MCP_APPROVAL_REVIEW_V1", reminder == nil || reminder == "1",
          let email = SealedEmail(content.userInfo, key: key) else { return }
    content.title = reminder == nil ? email.asks : Self.text("Expires soon")
    content.body = email.about(now)
  }

  init?(_ push: [AnyHashable: Any], key: Data?) {
    guard let key, key.count == 32, let sealed = push["preview"] as? String, sealed.utf8.count <= 4096,
          let review = push["review"] as? [String: String],
          Set(review.keys) == ["userId", "workspaceId", "id", "createdAt", "revision"],
          review.values.allSatisfy({ (1...64).contains($0.utf8.count) }),
          let data = Self.bytes(sealed), let box = try? AES.GCM.SealedBox(combined: data) else { return nil }
    // It opens for the request it was sealed for, in that version, and for no other.
    let bound = ["workspaceId", "id", "revision"].compactMap { review[$0] }.joined(separator: ".")
    guard let opened = try? AES.GCM.open(box, using: SymmetricKey(data: key), authenticating: Data(bound.utf8)),
          let value = try? JSONSerialization.jsonObject(with: opened) as? [String: Any],
          let subject = Self.line(value["s"], 500), let to = Self.line(value["t"], 320), !to.isEmpty,
          let others = value["n"] as? Int, others >= 0 else { return nil }
    self.subject = subject.trimmingCharacters(in: .whitespaces)
    self.to = to
    self.others = others
    var assistant: String?, sendAt: Date?
    if let name = value["a"] {
      guard let name = Self.line(name, 100) else { return nil }
      assistant = name.isEmpty ? nil : name
    }
    if let time = value["at"] {
      guard let time = Self.line(time, 64), let date = Self.date(time) else { return nil }
      sendAt = date
    }
    self.assistant = assistant
    self.sendAt = sendAt
  }

  var asks: String {
    assistant.map { Self.text("{name} wants to send an email", ["name": $0]) } ?? Self.text("New request")
  }

  func about(_ now: Date) -> String {
    let title = subject.isEmpty ? Self.text("No subject") : subject.count > 180 ? subject.prefix(179) + "…" : subject
    var second = others == 0 ? Self.text("To {value}", ["value": to])
      : Self.text("To {first} and {count} more", ["count": others.formatted(), "first": to])
    if let sendAt, sendAt > now {
      let time = DateFormatter()
      time.dateStyle = .medium
      time.timeStyle = .short
      time.doesRelativeDateFormatting = true
      second += " · " + time.string(from: sendAt)
    }
    return title + "\n" + second
  }

  /// A text of src/i18n. Each value goes in once, so one that looks like a placeholder stays what it is.
  private static func text(_ key: String, _ values: KeyValuePairs<String, String> = [:]) -> String {
    var text = NSLocalizedString(key, comment: "")
    for (name, value) in values {
      if let place = text.range(of: "{" + name + "}") { text.replaceSubrange(place, with: value) }
    }
    return text
  }

  /// One line of somebody else's text. Nothing in it breaks the line, or turns around what stands beside it.
  private static func line(_ value: Any?, _ limit: Int) -> String? {
    guard let text = value as? String, text.utf16.count <= limit else { return nil }
    let plain = text.unicodeScalars.allSatisfy { scalar in
      switch scalar.value {
      case 0x202A...0x202E, 0x2066...0x2069, 0x2028, 0x2029: return false
      default: return scalar.properties.generalCategory != .control
      }
    }
    return plain ? text : nil
  }

  private static func bytes(_ text: String) -> Data? {
    let plain = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    return Data(base64Encoded: plain + String(repeating: "=", count: (4 - plain.utf8.count % 4) % 4))
  }

  private static func date(_ text: String) -> Date? {
    let format = ISO8601DateFormatter()
    if let date = format.date(from: text) { return date }
    format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return format.date(from: text)
  }
}
