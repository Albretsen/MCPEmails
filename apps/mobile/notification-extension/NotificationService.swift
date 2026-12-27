import CoreText
import Foundation

// The push carries only a reference. All display fields come from the currently
// authorized snapshot. Keep the exact version and attachment metadata in memory
// for equality checks, never in delivered notification content.
struct NotificationPreview: Equatable, Sendable {
  let sender: String
  let to, cc, bcc: [String]
  let subject, body: String
  /// Every file that goes out with it. Nil when that isn't known here: a forwarded email brings its own.
  let attachmentCount: Int?
  let sendAt, expiresAt: Date?
  let noDelivery: Bool
  /// The assistant or the automation that asks.
  let assistant: String?
  /// Why a person has to look at the sender (src/approval/SenderWarning.tsx).
  let senderWarning: String?
  /// It has a look of its own, with the same words. Only the app shows that.
  let formatted: Bool
  /// All that matters for a decision is in this view. Otherwise there is only Review.
  let complete: Bool
  fileprivate let reference: [String: String]
  fileprivate let mailboxId: String
  fileprivate let draft: Message
}

extension NotificationPreview {
  /// The words of `expiry()` in src/i18n/dates.ts. `soon`: they are worth a color.
  func expiry(_ now: Date) -> (text: String, soon: Bool)? {
    guard let left = expiresAt?.timeIntervalSince(now) else { return nil }
    let minutes = Int(left / 60), hours = minutes / 60, days = hours / 24
    let (key, count) = minutes < 1 ? ("Expires in less than a minute", 0) : hours < 1 ? ("Expires in {count} min", minutes)
      : days < 1 ? ("Expires in {count} h", hours) : (days == 1 ? "Expires in 1 day" : "Expires in {count} days", days)
    return (NSLocalizedString(key, comment: "").replacingOccurrences(of: "{count}", with: count.formatted()), left <= 3600)
  }
}

/// `moment()` in src/i18n/dates.ts: "Today, 14:30", "Monday, 14:30" within a week, otherwise "12 December, 14:30".
func moment(_ at: Date, now: Date, locale: Locale = .current, calendar: Calendar = .current) -> String {
  func written(_ parts: String) -> String {
    let format = DateFormatter()
    format.locale = locale
    format.calendar = calendar
    format.timeZone = calendar.timeZone
    format.setLocalizedDateFormatFromTemplate(parts)
    return format.string(from: at)
  }
  let away = calendar.dateComponents([.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: at)).day ?? 0
  let day = away == 0 ? NSLocalizedString("Today", comment: "") : away == 1 ? NSLocalizedString("Tomorrow", comment: "")
    : written(away < 7 ? "EEEE" : calendar.isDate(at, equalTo: now, toGranularity: .year) ? "MMMMd" : "yMMMMd")
  let between = ["zh", "ja", "ko"].contains(locale.language.languageCode?.identifier ?? "") ? " " : ", "
  return day.prefix(1).uppercased(with: locale) + day.dropFirst() + between + written("jmm")
}

/// Words of an email as they go into `width`, at most `lines` of them, and whether that is all.
///
/// A label puts a hyphen into every word that is longer than a line, and an address with one more hyphen is another
/// address. So such words get a line break of ours (U+2028), after an "@" or a "." of their own where there is one.
/// What is cut ends in "…", also between two paragraphs, where a label would stop without a sign that more follows.
func fitted(_ text: String, font: CTFont, width: CGFloat, lines: Int = .max) -> (text: String, whole: Bool) {
  // Enough for some screens, and little enough to measure at once.
  let part = text.prefix(10_000)
  var out = "", count = 0
  func cut(_ sign: String) -> (text: String, whole: Bool) {
    (String(out.reversed().drop { $0.isWhitespace }.reversed()) + sign, false)
  }
  for (number, paragraph) in part.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).enumerated() {
    if count >= lines { return cut("\n\n…") }
    if number > 0 { out += "\n" }
    if paragraph.isEmpty { count += 1 }
    let words = NSAttributedString(string: String(paragraph), attributes: [NSAttributedString.Key(kCTFontAttributeName as String): font])
    let all = words.string as NSString, typesetter = CTTypesetterCreateWithAttributedString(words)
    var at = 0
    while at < all.length {
      if count >= lines { return cut("…") }
      var end = min(all.length, at + max(1, CTTypesetterSuggestLineBreak(typesetter, at, Double(width))))
      var line = all.substring(with: NSRange(location: at, length: end - at))
      if end < all.length, let last = line.last, !last.isWhitespace, all.character(at: end) != 32 {
        // Inside a word. Not inside a name or a number in it, if that can be helped.
        let rest = line.reversed().prefix { $0.isASCII && ($0.isLetter || $0.isNumber) }.count
        if rest < line.count, !line.dropLast(rest).last!.isWhitespace {
          line = String(line.dropLast(rest))
          end -= rest
        }
        line += "\u{2028}"
      }
      out += line
      at = end
      count += 1
    }
  }
  return part.endIndex == text.endIndex ? (out, true) : cut("…")
}

fileprivate struct Message: Decodable, Equatable, Sendable {
  struct Attachment: Decodable, Equatable, Sendable {
    let id, name, mime: String
    let size: Int
  }
  let subject, body: String
  let to, cc, bcc: [String]
  let attachments: [Attachment]
  let sendAt: String?

  // A missing sendAt must never be interpreted as explicit "send now".
  enum Keys: String, CodingKey { case sendAt }
  struct Wire: Decodable {
    let value: Message
    init(from decoder: Decoder) throws {
      let keys = try decoder.container(keyedBy: Keys.self)
      guard keys.contains(.sendAt) else { throw Unavailable() }
      value = try Message(from: decoder)
    }
  }
}

private struct Unavailable: Error {}
/// The request still waits, but it isn't the email that was shown. Nothing was decided.
struct Changed: Error {}
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask,
                  willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                  completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}

private struct Snapshot: Decodable {
  struct User: Decodable { let id: String }
  struct Box: Decodable {
    struct Preferences: Decodable { let payloadMode: String }
    let id, email, status: String
    let notifications: Preferences
  }
  struct Item: Decodable {
    struct File: Decodable { let name: String }
    let id, kind, mailboxId, createdAt, subject: String
    let recipients: [String]
    let revision: Int
    let canDecide: Bool?
    let draft: Message.Wire?
    // Beside the draft, because older builds refuse a key they don't know inside it.
    let files: [File]?
    let forward, formatted: Bool?
    let senderWarning, expiresAt, assistant: String?
    let notes: [String]?
  }
  struct Outcome: Decodable {
    let kind, id, status, mailboxId, createdAt, version: String
  }
  let user: User
  let workspaceId: String
  let mailboxes: [Box]
  let attention: [Item]
  let activity: [Outcome]?
  let noDelivery, canWrite: Bool
  let view: String?
}

enum NotificationService {
  /// Tells the server what this view knows, so that it leaves out nothing without a word (notification-view.ts there).
  /// A server that knows this view repeats it. Raise the number when the view learns to show something new.
  private static let view = "notification/2"

  private static func instant(_ raw: String) -> Date? {
    let parser = ISO8601DateFormatter()
    parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let result = parser.date(from: raw) { return result }
    parser.formatOptions = [.withInternetDateTime]
    return parser.date(from: raw)
  }

  // The grant proves the account. Alerts can come from any of its workspaces, so
  // each request names the alert's own one and the server checks membership.
  private static func authorized(_ ref: [String: String]) throws -> ApprovalGrant {
    try Task.checkCancellation()
    guard ref.count == 5, let grant = ApprovalGrant.read(), grant.expiresAt > Date().timeIntervalSince1970,
          ref["userId"] == grant.userId, UUID(uuidString: grant.userId) != nil,
          let workspace = ref["workspaceId"], UUID(uuidString: workspace) != nil,
          let id = ref["id"], UUID(uuidString: id) != nil,
          let created = ref["createdAt"], instant(created) != nil,
          let raw = ref["revision"], let revision = Int(raw), revision > 0, String(revision) == raw,
          !grant.token.isEmpty, !grant.token.contains(where: { $0.isWhitespace || $0.isNewline })
    else { throw Unavailable() }
    return grant
  }

  private struct Decision: Encodable {
    let id, mailboxId, createdAt, action: String
    let revision: Int
  }

  private static func request(_ ref: [String: String], grant: ApprovalGrant,
                              decision: Decision? = nil) async throws -> Snapshot {
#if MCPEMAILS_PRODUCTION
    let base = "https://mcpemails.com/api/mobile/settings"
#else
    let base = "https://staging.mcpemails.com/api/mobile/settings"
#endif
    let url = URL(string: decision == nil ? base : base + "/approval")!
    let config = URLSessionConfiguration.ephemeral
    config.urlCache = nil
    config.httpCookieStorage = nil
    config.httpShouldSetCookies = false
    config.urlCredentialStorage = nil
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    config.timeoutIntervalForRequest = 4
    config.timeoutIntervalForResource = 5
    config.waitsForConnectivity = false
    #if NOTIFICATION_SERVICE_TESTS
    config.protocolClasses = [StubTransport.self]
    #endif
    let session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
    defer { session.invalidateAndCancel() }
    var request = URLRequest(url: url)
    request.httpShouldHandleCookies = false
    request.setValue("Bearer " + grant.token, forHTTPHeaderField: "Authorization")
    request.setValue(ref["workspaceId"], forHTTPHeaderField: "X-MCPEmails-Workspace")
    request.setValue(view, forHTTPHeaderField: "X-MCPEmails-View")
    request.setValue("no-store", forHTTPHeaderField: "Cache-Control")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    if let decision {
      request.httpMethod = "PATCH"
      request.httpBody = try JSONEncoder().encode(decision)
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    }
    guard try authorized(ref) == grant else { throw Unavailable() }
    let (bytes, response) = try await session.bytes(for: request)
    guard let http = response as? HTTPURLResponse, http.url == url, http.statusCode == 200,
          http.mimeType == "application/json",
          http.value(forHTTPHeaderField: "x-mcpemails-mobile") == "settings-v1",
          http.expectedContentLength <= 4_194_304 else { throw Unavailable() }
    var body = Data()
    for try await byte in bytes {
      guard body.count < 4_194_304 else { throw Unavailable() }
      body.append(byte)
    }
    let snapshot = try JSONDecoder().decode(Snapshot.self, from: body)
    guard snapshot.user.id == grant.userId, snapshot.workspaceId == ref["workspaceId"],
          snapshot.canWrite, try authorized(ref) == grant else { throw Unavailable() }
    return snapshot
  }

  private static func line(_ s: String) -> Bool {
    !s.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && s.utf16.count <= 1000 &&
      s.rangeOfCharacter(from: .controlCharacters.union(.newlines)) == nil
  }

  private static func load(_ ref: [String: String], grant: ApprovalGrant) async throws -> NotificationPreview {
    let snapshot = try await request(ref, grant: grant)
    let items = snapshot.attention.filter { $0.id == ref["id"] }
    guard items.count == 1, let item = items.first, item.kind == "approval", item.canDecide == true,
          item.createdAt == ref["createdAt"] else { throw Unavailable() }
    guard String(item.revision) == ref["revision"] else { throw Changed() }
    guard UUID(uuidString: item.mailboxId) != nil, let draft = item.draft?.value else { throw Unavailable() }
    let boxes = snapshot.mailboxes.filter { $0.id == item.mailboxId }
    let addresses = draft.to + draft.cc + draft.bcc
    guard boxes.count == 1, let box = boxes.first, box.status == "active", line(box.email),
          box.notifications.payloadMode == "rich",
          line(draft.subject), item.subject == draft.subject, item.recipients == draft.to,
          !draft.to.isEmpty, addresses.count <= 50,
          addresses.allSatisfy({ line($0) && $0.contains("@") && !$0.contains(where: { $0.isWhitespace }) }),
          !draft.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          draft.body.utf16.count <= 20000, !draft.body.contains("\0"),
          draft.attachments.count <= 10, draft.attachments.allSatisfy({
            line($0.id) && line($0.name) && line($0.mime) && (1...5_242_880).contains($0.size)
          }), Set(draft.attachments.map(\.id)).count == draft.attachments.count,
          draft.attachments.reduce(0, { $0 + $1.size }) <= 5_242_880 else { throw Unavailable() }
    let sendAt = draft.sendAt.flatMap(instant), expiresAt = item.expiresAt.flatMap(instant)
    guard draft.sendAt == nil || (sendAt.map { $0 > Date() } ?? false),
          item.expiresAt == nil || (expiresAt.map { $0 > Date() } ?? false), item.assistant.map(line) ?? true,
          try authorized(ref) == grant else { throw Unavailable() }
    // A file that older builds refuse in a draft is only named beside it.
    let files = max(draft.attachments.count, item.files?.count ?? 0)
    // Whatever else goes out is in the text, such as where replies go. A forwarded email is not.
    let told = snapshot.view == view && item.forward != true && (item.notes ?? []).allSatisfy { draft.body.contains($0) }
    return NotificationPreview(sender: box.email, to: draft.to, cc: draft.cc, bcc: draft.bcc,
      subject: draft.subject, body: draft.body, attachmentCount: files > 0 || told ? files : nil,
      sendAt: sendAt, expiresAt: expiresAt, noDelivery: snapshot.noDelivery, assistant: item.assistant,
      senderWarning: item.senderWarning, formatted: item.formatted == true,
      complete: told && files == 0 && item.senderWarning == nil, reference: ref, mailboxId: box.id, draft: draft)
  }

  static func preview(_ reference: [String: String]) async throws -> NotificationPreview {
    try await load(reference, grant: authorized(reference))
  }

  /// Returns how many requests still wait, for the number on the icon: the rows that badgeCount() counts on the server
  /// (notices.ts). Nil when the alert is from another workspace than the one the icon stands for.
  static func decide(_ reference: [String: String], preview: NotificationPreview, approve: Bool) async throws -> Int? {
    let grant = try authorized(reference)
    guard preview.complete, preview.reference == reference, let id = reference["id"], let created = reference["createdAt"],
          let revision = Int(reference["revision"] ?? "") else { throw Unavailable() }
    guard try await load(reference, grant: grant) == preview else { throw Changed() }
    let decision = Decision(id: id, mailboxId: preview.mailboxId, createdAt: created,
                            action: approve ? "approve" : "reject", revision: revision)
    let result = try await request(reference, grant: grant, decision: decision)
    let matches = result.activity?.filter { $0.kind == "approval" && $0.id == id }
    guard result.noDelivery == preview.noDelivery, !result.attention.contains(where: { $0.id == id }),
          matches?.count == 1, let outcome = matches?.first, outcome.createdAt == created,
          outcome.mailboxId == preview.mailboxId, outcome.version == reference["revision"],
          outcome.status == (approve ? "approved" : "rejected"),
          try authorized(reference) == grant else { throw Unavailable() }
    guard grant.workspaceId == reference["workspaceId"] else { return nil }
    return result.attention.filter { $0.kind == "approval" && $0.canDecide == true }.count
  }
}
