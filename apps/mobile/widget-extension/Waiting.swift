import Foundation

/// What the app left for its widget (src/launch/widget.ts), and what is left of it later on.
struct Waiting: Equatable {
  struct Request: Equatable {
    var id = ""
    var subject = ""
    /// Who asks: the assistant. Without a name, who the email is for.
    var asker = ""
    var expiresAt: Date?
  }

  var count = 0
  /// The first three, only while the person lets the phone show subjects.
  var requests: [Request] = []
  /// When each one counted expires. Empty when that isn't known for all of them.
  var expires: [Date?] = []
}

extension Waiting {
  /// Nil when nobody is signed in. `written` is when the value last changed, which a push does too.
  init?(_ data: Data?, written: Date, subjects: Bool) {
    guard let data, let value = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let number = value["count"] as? Int, number >= 0 else { return nil }
    count = number
    expires = (value["expires"] as? [Any] ?? []).map { Self.date($0) }
    if subjects {
      requests = (value["items"] as? [[String: Any]] ?? []).prefix(3).map { item in
        let text = { (key: String) in item[key] as? String ?? "" }
        return Request(id: text("id"), subject: text("subject"),
                       asker: text("assistant").isEmpty ? text("to") : text("assistant"), expiresAt: Self.date(item["expiresAt"]))
      }
    }
    // A push changes the number and nothing else. From then on nobody knows which requests it
    // counts: too many is better than hiding one, and a request that may be decided isn't shown.
    let listed = Date(timeIntervalSince1970: (value["at"] as? Double ?? 0) / 1000)
    if written.timeIntervalSince(listed) > 5 || expires.count != count {
      if count < expires.count { requests = [] }
      expires = []
    }
  }

  private static func date(_ value: Any?) -> Date? {
    let format = ISO8601DateFormatter()
    format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return (value as? String).flatMap(format.date)
  }

  /// What is left of it at that moment: a request that expired is gone.
  func at(_ now: Date) -> Waiting {
    let waits = { (end: Date?) in end.map { $0 > now } ?? true }
    var left = self
    left.expires = expires.filter(waits)
    left.count -= expires.count - left.expires.count
    left.requests = Array(requests.filter { waits($0.expiresAt) }.prefix(left.count))
    return left
  }

  /// The one to answer first.
  var soonest: Date? { expires.compactMap { $0 }.min() ?? requests.compactMap(\.expiresAt).min() }

  /// When it looks different without anyone writing it. `lines`: also when an "Expires in 3 h" does.
  func moments(after now: Date, lines: Bool) -> [Date] {
    var moments = Set((expires + requests.map(\.expiresAt)).compactMap { $0 })
    if lines {
      for end in Set(([soonest] + requests.map(\.expiresAt)).compactMap { $0 }) {
        // At the exact hour it still says the longer time.
        moments.formUnion(Expiry.steps.map { end.addingTimeInterval(1 - $0) })
      }
    }
    return moments.filter { $0 > now }.sorted()
  }
}

/// The words of `expiry()` in src/i18n/dates.ts.
struct Expiry {
  let key: String
  let count: Int
  /// Worth a color.
  let soon: Bool

  init(_ end: Date, now: Date) {
    let left = max(0, end.timeIntervalSince(now))
    let minutes = Int(left / 60), hours = minutes / 60, days = hours / 24
    soon = left <= 3600
    // A widget isn't drawn every minute. In steps of five it still never promises more time than there is.
    if minutes < 1 { (key, count) = ("Expires in less than a minute", 0) }
    else if hours < 1 { (key, count) = ("Expires in {count} min", minutes < 5 ? minutes : minutes - minutes % 5) }
    else if days < 1 { (key, count) = ("Expires in {count} h", hours) }
    else { (key, count) = (days == 1 ? "Expires in 1 day" : "Expires in {count} days", days) }
  }

  /// Seconds before the end at which the words change.
  static let steps: [TimeInterval] = {
    let hour = [1, 2, 3, 4] + Array(stride(from: 5, through: 60, by: 5))
    let minutes = hour + (2...24).map { $0 * 60 } + (2...14).map { $0 * 1440 }
    return minutes.map { TimeInterval($0 * 60) }
  }()
}
