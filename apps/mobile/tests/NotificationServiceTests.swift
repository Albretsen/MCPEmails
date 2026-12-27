// Offline only. Compile together with NotificationService.swift using
// swiftc -D NOTIFICATION_SERVICE_TESTS -swift-version 6 -parse-as-library ...
import CoreText
import Foundation

struct ApprovalGrant: Codable, Equatable {
  let userId, workspaceId, token: String
  let expiresAt: Double
  static func read() -> Self? { Fixture.shared.grant() }
}

private let ref = ["userId": "11111111-1111-4111-8111-111111111111",
                   "workspaceId": "22222222-2222-4222-8222-222222222222",
                   "id": "33333333-3333-4333-8333-333333333333",
                   "createdAt": "2026-12-16T00:00:00.111111+00:00", "revision": "2"]
private let mailbox = "44444444-4444-4444-8444-444444444444"

private final class Fixture: @unchecked Sendable {
  static let shared = Fixture()
  private let lock = NSLock()
  private var scenario = ""
  private var count = 0
  private var presented: [String: Any]?
  func reset(_ next: String, item: [String: Any]? = nil) {
    lock.withLock { scenario = next; count = 0; presented = item }
  }
  var calls: Int { lock.withLock { count } }
  func grant() -> ApprovalGrant? {
    lock.withLock {
      if scenario == "locked" || (scenario == "lockDuringRead" && count > 0) { return nil }
      // Written while another workspace was open in the app, or the alert's own.
      return ApprovalGrant(userId: scenario == "otherUser" ? ref["id"]! : ref["userId"]!,
                           workspaceId: scenario == "own" ? ref["workspaceId"]! : "55555555-5555-4555-8555-555555555555",
                           token: "test", expiresAt: scenario == "expired" ? 0 : 4_102_444_800)
    }
  }

  func reply(_ request: URLRequest) -> (HTTPURLResponse, Data) {
    let (mode, presented) = lock.withLock { count += 1; return (scenario, self.presented) }
    let patch = request.httpMethod == "PATCH"
    let url = request.url!
    precondition(url.absoluteString == "https://staging.mcpemails.com/api/mobile/settings" + (patch ? "/approval" : ""))
    precondition(request.value(forHTTPHeaderField: "Authorization") == "Bearer test")
    precondition(request.value(forHTTPHeaderField: "X-MCPEmails-Workspace") == ref["workspaceId"])
    precondition(request.value(forHTTPHeaderField: "X-MCPEmails-View") == "notification/2")
    precondition(!request.httpShouldHandleCookies)
    let headers = ["Content-Type": "application/json", "x-mcpemails-mobile": mode == "header" ? "invalid" : "settings-v1"]
    let response = HTTPURLResponse(url: url, statusCode: mode == "redirect" ? 302 : mode == "removed" ? 412 : 200,
                                   httpVersion: "HTTP/1.1", headerFields: headers)!
    let boxID = presented?["mailboxId"] as? String ?? (mode == "wrongMailbox" ? ref["id"]! : mailbox)
    let prefs: [String: Any] = ["enabled": mode != "disabled", "payloadMode": mode == "private" ? "private" : "rich"]
    let box: [String: Any] = ["id": boxID, "email": "from@fixture.invalid", "status": "active", "notifications": prefs]
    var draft: [String: Any] = ["subject": "Sample", "to": ["to@fixture.invalid"], "cc": ["copy@fixture.invalid"],
                                "bcc": ["blind@fixture.invalid"], "body": mode == "changed" ? "Edited" : "Ready",
                                "sendAt": mode == "past" ? "2020-01-01T00:00:00Z" : "2099-01-01T00:00:00Z",
                                "attachments": mode == "file" ? [["id": "a", "name": "a.png", "mime": "image/png", "size": 100]] : []]
    if mode == "missingTime" { draft.removeValue(forKey: "sendAt") }
    if mode == "immediate" { draft["sendAt"] = NSNull() }
    var item: [String: Any] = ["id": ref["id"]!, "kind": "approval", "mailboxId": boxID, "createdAt": ref["createdAt"]!,
                               "revision": mode == "edited" ? 3 : 2, "subject": "Sample", "recipients": ["to@fixture.invalid"],
                               "canDecide": mode != "readonly", "draft": draft]
    if mode == "redacted" { item.removeValue(forKey: "draft") }
    let beside: [String: [String: Any]] = [
      "named": ["files": [["name": "invoice.exe", "bytes": NSNull()]]], "forward": ["forward": true], "warning": ["senderWarning": "new_reason"],
      "untold": ["notes": ["Replies go to: other@fixture.invalid"]], "over": ["expiresAt": "2020-01-01T00:00:00Z"],
      "noTime": ["expiresAt": "soon"], "twoLines": ["assistant": "Claude\nClaude"], "badFiles": ["files": 2]]
    item.merge(beside[mode] ?? [:]) { $1 }
    item = presented ?? item
    let outcome: [String: Any] = ["id": item["id"]!, "kind": "approval", "mailboxId": boxID, "createdAt": item["createdAt"]!,
                                  "version": mode == "staleOutcome" ? "1" : String(item["revision"] as! Int),
                                  "status": mode == "reject" ? "rejected" : "approved"]
    // What waits after the decision: two to decide, one to look at, one with something else to do.
    let waiting = [("approval", true), ("approval", true), ("approval", false), ("reconnect", true)].map { kind, can -> [String: Any] in
      item.merging(["id": UUID().uuidString, "kind": kind, "canDecide": can]) { $1 }
    }
    var result: [String: Any] = ["user": ["id": ref["userId"]!], "workspaceId": mode == "cross" ? "55555555-5555-4555-8555-555555555555" : ref["workspaceId"]!,
                                  "mailboxes": [box], "canWrite": true, "noDelivery": true,
                                  "attention": patch && mode != "pending" ? waiting : [item],
                                  "activity": patch && mode != "absent" ? [outcome] : [], "view": "notification/2"]
    if mode == "olderServer" { result.removeValue(forKey: "view") }
    return (response, try! JSONSerialization.data(withJSONObject: result))
  }
}

final class StubTransport: URLProtocol, @unchecked Sendable {
  override class func canInit(with request: URLRequest) -> Bool { true }
  override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
  override func startLoading() {
    let (response, data) = Fixture.shared.reply(request)
    client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
    client?.urlProtocol(self, didLoad: data)
    client?.urlProtocolDidFinishLoading(self)
  }
  override func stopLoading() {}
}

/// It is shown with that many files, and neither answer to it leaves the phone.
private func refuses(_ ref: [String: String], _ preview: NotificationPreview, _ files: Int?, _ name: String) async throws {
  precondition(!preview.complete && preview.attachmentCount == files, name)
  let before = Fixture.shared.calls
  for approve in [true, false] {
    do { _ = try await NotificationService.decide(ref, preview: preview, approve: approve); fatalError(name) } catch {}
  }
  precondition(Fixture.shared.calls == before, name)
}

@main enum RunTests {
  static func main() async throws {
    let fixture = Fixture.shared
    let preview = try await NotificationService.preview(ref)
    precondition(preview.to.count == 1 && preview.cc.count == 1 && preview.bcc.count == 1)
    precondition(preview.sender == "from@fixture.invalid" && preview.attachmentCount == 0 && preview.sendAt != nil && preview.complete)
    fixture.reset("immediate")
    let immediate = try await NotificationService.preview(ref)
    precondition(immediate.sendAt == nil)
    fixture.reset("disabled") // Browser subscription is independent of iPhone preview privacy.
    _ = try await NotificationService.preview(ref)
    for mode in ["locked", "expired", "lockDuringRead", "header", "redirect", "private",
                 "past", "missingTime", "redacted", "edited", "readonly", "cross", "removed", "otherUser",
                 "over", "noTime", "twoLines", "badFiles"] {
      fixture.reset(mode)
      do { _ = try await NotificationService.preview(ref); fatalError(mode) } catch { precondition((error is Changed) == (mode == "edited"), mode) }
      precondition(fixture.calls <= 1)
    }
    for mode in ["wrongMailbox", "changed", "private", "edited", "pending", "absent", "staleOutcome",
                 "file", "named", "forward", "warning", "untold", "olderServer"] {
      fixture.reset(mode)
      do { _ = try await NotificationService.decide(ref, preview: preview, approve: true); fatalError(mode) } catch {
        // Nothing was sent, and the person is told so. After it was sent nobody knows.
        if ["changed", "edited"].contains(mode) { precondition(error is Changed, mode) }
        if ["pending", "absent", "staleOutcome"].contains(mode) { precondition(!(error is Changed), mode) }
      }
      precondition(fixture.calls == (["pending", "absent", "staleOutcome"].contains(mode) ? 2 : 1))
    }
    for approve in [true, false] {
      fixture.reset(approve ? "approve" : "reject")
      // The icon counts the open workspace only, and this alert came from another one.
      let number = try await NotificationService.decide(ref, preview: preview, approve: approve)
      precondition(fixture.calls == 2 && number == nil)
    }
    fixture.reset("own")
    let number = try await NotificationService.decide(ref, preview: preview, approve: true)
    precondition(number == 2)

    // Only Review, also for a server from before this view, which doesn't say what it leaves out. A number only when it is known.
    let only: [String: Int?] = ["file": 1, "named": 1, "forward": nil, "warning": 0, "untold": nil, "olderServer": nil]
    for (mode, files) in only {
      fixture.reset(mode)
      try await refuses(ref, NotificationService.preview(ref), files, mode)
    }
    // The same for everything the server presents. Its own test keeps the file right (apps/web/src/lib/mobile/released/released.test.ts).
    let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("notification-requests.json")
    let presented = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [String: [String: Any]]
    let whole: Set = ["plain", "signed", "HTML with controls", "reply-to and alias", "saved draft without files", "editable reply", "formatted"]
    precondition(whole.isSubset(of: presented.keys) && presented.count > whole.count)
    for (name, item) in presented {
      var pushed = ref
      for key in ["id", "createdAt"] { pushed[key] = item[key] as? String }
      pushed["revision"] = String(item["revision"] as! Int)
      fixture.reset("approve", item: item)
      let seen = try await NotificationService.preview(pushed)
      precondition(seen.senderWarning == item["senderWarning"] as? String && seen.formatted == (item["formatted"] != nil), name)
      precondition((item["notes"] as? [String] ?? []).allSatisfy { seen.body.contains($0) }, name)
      guard whole.contains(name) else {
        let files = (item["files"] as? [Any])?.count
        try await refuses(pushed, seen, files ?? (item["forward"] == nil ? 0 : nil), name)
        continue
      }
      precondition(seen.complete && seen.attachmentCount == 0, name)
      _ = try await NotificationService.decide(pushed, preview: seen, approve: true)
      precondition(fixture.calls == 3, name)
    }

    fixture.reset("plain", item: presented["plain"]!.merging(["id": ref["id"]!, "createdAt": ref["createdAt"]!, "revision": 2, "assistant": "Claude"]) { $1 })
    let plain = try await NotificationService.preview(ref), end = plain.expiresAt!
    precondition(plain.assistant == "Claude")
    let words: [(left: TimeInterval, text: String, soon: Bool)] = [
      (1, "Expires in less than a minute", true), (60, "Expires in 1 min", true), (3599, "Expires in 59 min", true),
      (3600, "Expires in 1 h", true), (3601, "Expires in 1 h", false), (86_399, "Expires in 23 h", false),
      (86_400, "Expires in 1 day", false), (172_800, "Expires in 2 days", false)]
    for (left, text, soon) in words {
      let said = plain.expiry(end.addingTimeInterval(-left))!
      precondition(said.text == text && said.soon == soon, text)
    }
    precondition(preview.expiry(end) == nil)

    var oslo = Calendar(identifier: .gregorian)
    oslo.timeZone = TimeZone(identifier: "Europe/Oslo")!
    func at(_ year: Int, _ month: Int, _ day: Int, _ hour: Int, _ minute: Int) -> Date {
      oslo.date(from: DateComponents(year: year, month: month, day: day, hour: hour, minute: minute))!
    }
    // The clocks change on 28 March 2027, so that day has 23 hours.
    let times: [(now: Date, at: Date, place: String, text: String)] = [
      (at(2026, 12, 27, 23, 59), at(2026, 12, 27, 23, 59), "en_GB", "Today, 23:59"),
      (at(2026, 12, 27, 23, 59), at(2026, 12, 28, 0, 5), "en_GB", "Tomorrow, 00:05"),
      (at(2026, 12, 27, 23, 59), at(2027, 1, 2, 14, 30), "en_GB", "Saturday, 14:30"),
      (at(2026, 12, 27, 0, 0), at(2027, 1, 3, 14, 30), "en_GB", "3 January 2027, 14:30"),
      (at(2026, 12, 1, 9, 0), at(2026, 12, 12, 14, 30), "en_GB", "12 December, 14:30"),
      (at(2027, 3, 28, 0, 30), at(2027, 3, 29, 0, 15), "en_GB", "Tomorrow, 00:15"),
      (at(2026, 12, 27, 9, 0), at(2026, 12, 30, 14, 30), "nb_NO", "Onsdag, 14:30"),
      (at(2026, 12, 27, 9, 0), at(2026, 12, 30, 14, 30), "ja_JP", "水曜日 14:30")]
    for time in times {
      let said = moment(time.at, now: time.now, locale: Locale(identifier: time.place), calendar: oslo)
      precondition(said == time.text, said)
    }
    let font = CTFontCreateWithName("Helvetica" as CFString, 15, nil)
    func fit(_ text: String, _ lines: Int = .max, _ width: CGFloat = 340) -> (text: String, whole: Bool) { fitted(text, font: font, width: width, lines: lines) }
    let points = (1...30).map { "\($0). Who does what, when it should be ready and what we need from you." }
    let plan = points.joined(separator: "\n\n")
    let short = fit("Hi Eve,\r\n\r\nAnn")
    precondition(short.whole && short.text == "Hi Eve,\n\nAnn")
    let everything = fit(plan)
    precondition(everything.whole && everything.text == plan)
    // Wherever it is cut, it says so.
    for lines in 1...60 {
      let (text, whole) = fit(plan, lines)
      precondition(!whole && text.hasSuffix("…") && !text.hasSuffix(" …"), text)
      let words = text.dropLast().trimmingCharacters(in: .whitespacesAndNewlines)
      precondition(plan.hasPrefix(words) && !words.isEmpty)
      precondition(text.hasSuffix("\n…") == points.contains { words.hasSuffix($0) }, text)
    }
    // Words behind pages of invisible characters: the view looks complete, and must not count as that.
    precondition(!fit("Hi" + String(repeating: "\u{2060}", count: 20_000) + "Send the money").whole)
    // Every word that is longer than a line, and nothing but a break is added to it.
    let long = "To  staging-a@mcpemails.com, donaudampfschifffahrtsgesellschaft@example.com or https://example.com/a/b?ref=ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789, 東京都千代田区丸の内一丁目九番一号東京駅日本橋口 👩‍👩‍👧‍👦👩‍👩‍👧‍👦👩‍👩‍👧‍👦👩‍👩‍👧‍👦"
    for width in stride(from: CGFloat(60), through: 400, by: 9) {
      let (text, whole) = fit(long, .max, width)
      precondition(whole && text.replacingOccurrences(of: "\u{2028}", with: "") == long, text)
    }
    // Between the parts of an address as long as they fit, and inside one only when it is longer than a line itself.
    for (width, text) in [(CGFloat(110), "a@mcpemails.|com"), (90, "a@|mcpemails.|com"), (40, "a@|mcpe|mails.|com")] {
      precondition(fit("a@mcpemails.com", .max, width).text == text.replacingOccurrences(of: "|", with: "\u{2028}"),
        fit("a@mcpemails.com", .max, width).text.replacingOccurrences(of: "\u{2028}", with: "|"))
    }
    print("Notification service offline checks passed")
  }
}
