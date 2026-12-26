// Offline only. What the notification service makes of a push, with the sealed subject of tests/push-sealed.test.ts:
// swiftc -swift-version 5 -parse-as-library notify-extension/NotifyService.swift modules/air-preview/ios/SharedState.swift tests/NotifyServiceTests.swift -o /tmp/notify-tests && /tmp/notify-tests
import CryptoKit
import Foundation
import UserNotifications

private let key = Data(0..<32)
private let now = ISO8601DateFormatter().date(from: "2026-12-27T12:00:00Z")!
private let review = ["userId": "11111111-1111-4111-8111-111111111111", "workspaceId": "22222222-2222-4222-8222-222222222222",
                      "id": "33333333-3333-4333-8333-333333333333", "createdAt": "2026-12-26T09:00:00.000Z", "revision": "2"]
/// The one the server's tests and the app's own (push-sealed.test.ts) hold on to as well.
private let vector = "ICEiIyQlJicoKSorqRjVUla6U2BsEyutpDiSlqJpo__z7wGLHtRAMD2oZCsU4ItlzkBNu3mNAvd2anClwAbO4LgGH03sA10nbvFmvK1CqCm6tYTiqVDLFYtvD0zkpR42j6-2JvV_8hAqLLDsMmR0dLW6Pc8VX3aPg_Z8ZUmxdhOf"

private func seal(_ text: String, with key: Data = key, for bound: String? = nil) -> String {
  let bound = bound ?? [review["workspaceId"]!, review["id"]!, review["revision"]!].joined(separator: ".")
  let box = try! AES.GCM.seal(Data(text.utf8), using: SymmetricKey(data: key), authenticating: Data(bound.utf8))
  return box.combined!.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
    .replacingOccurrences(of: "=", with: "")
}
private func arrived(_ change: [String: Any] = [:], category: String = "MCP_APPROVAL_REVIEW_V1") -> UNMutableNotificationContent {
  let content = UNMutableNotificationContent()
  content.title = "MCPEmails"
  content.body = "An approval is ready for review."
  content.categoryIdentifier = category
  content.userInfo = (["review": review, "preview": vector] as [String: Any]).merging(change) { $1 }
  return content
}
/// What is shown in the end, or nothing when the words are as they came.
private func shown(_ change: [String: Any] = [:], key: Data? = key, category: String = "MCP_APPROVAL_REVIEW_V1", at time: Date = now) -> [String]? {
  let content = arrived(change, category: category)
  SealedEmail.show(in: content, key: key, now: time)
  let words = [content.title] + content.body.components(separatedBy: "\n")
  return words == ["MCPEmails", "An approval is ready for review."] ? nil : words
}

private var failures = 0
private func check(_ name: String, _ passed: Bool) {
  print(passed ? "ok  " : "FAIL", name)
  if !passed { failures += 1 }
}

@main struct NotifyServiceTests {
  static func main() {
    let words = shown()
    check("who asks, for what and who gets it", words?.count == 3 && words?[0] == "Claude wants to send an email" && words?[1] == "Invoice for October"
      && words?[2].hasPrefix("To anna@example.com and 2 more · ") == true && words?[2].contains("28") == true)
    check("a time that has passed says nothing", shown(at: now.addingTimeInterval(86400 * 7))?[2] == "To anna@example.com and 2 more")
    check("a reminder about one request", shown(["expiring": "1"])?[0] == "Expires soon" && shown(["expiring": "1"])?[1] == "Invoice for October")
    check("a reminder about several is about none of them", shown(["expiring": "3"]) == nil)

    let short = shown(["preview": seal(#"{"s":"  ","t":"anna@example.com","n":0,"later":{"a":1}}"#)])
    check("no assistant, no subject, one recipient, a field from a newer server", short == ["New request", "No subject", "To anna@example.com"])
    check("a name that looks like a placeholder", shown(["preview": seal(#"{"s":"Hi","t":"{count}","n":3,"a":"{name}"}"#)])
      == ["{name} wants to send an email", "Hi", "To {count} and 3 more"])
    let long = shown(["preview": seal(#"{"s":"\#(String(repeating: "é", count: 400))","t":"a@example.com","n":0}"#)])
    check("a long subject is shortened", long?[1].count == 90 && long?[1].hasSuffix("…") == true)
    check("emoji and another direction are text like any other", shown(["preview": seal(#"{"s":"👩‍💻 مرحبا","t":"a@example.com","n":0}"#)])?[1] == "👩‍💻 مرحبا")

    let content = arrived()
    content.badge = 3
    SealedEmail.show(in: content, key: key, now: now)
    check("holding it, Approve and Reject work as before", content.categoryIdentifier == "MCP_APPROVAL_REVIEW_V1"
      && content.userInfo["review"] as? [String: String] == review && content.badge == 3)
    check("requests lie together", content.threadIdentifier == "requests")
    let notice = arrived(["notice": ["kind": "connection"]], category: "MCP_NOTICE_V1")
    SealedEmail.show(in: notice, key: key, now: now)
    check("so do inboxes, and theirs is never about an email", notice.threadIdentifier == "inboxes" && notice.title == "MCPEmails")
    let other = arrived(category: "")
    other.threadIdentifier = "server"
    SealedEmail.show(in: other, key: key, now: now)
    check("any other push stays as it is", other.threadIdentifier == "server" && other.title == "MCPEmails")

    // Everything below leaves the words as they came.
    check("no key", shown(key: nil) == nil)
    check("another key", shown(key: Data(1..<33)) == nil && shown(key: Data(0..<16)) == nil)
    for field in ["id", "workspaceId", "revision"] {
      check("sealed for another \(field)", shown(["review": review.merging([field: "3"]) { $1 }]) == nil)
    }
    check("a review with something more in it", shown(["review": review.merging(["more": "1"]) { $1 }]) == nil)
    check("a byte that was changed", shown(["preview": String(vector.dropLast()) + (vector.hasSuffix("A") ? "B" : "A")]) == nil
      && shown(["preview": "A" + vector.dropFirst()]) == nil)
    check("not sealed at all", ["", "AAAA", "%%%", "{}"].allSatisfy { shown(["preview": $0]) == nil } && shown(["preview": 1]) == nil)
    check("too long", shown(["preview": seal(#"{"s":"\#(String(repeating: "a", count: 3100))","t":"a@example.com","n":0}"#)]) == nil
      && shown(["preview": seal(#"{"s":"\#(String(repeating: "a", count: 501))","t":"a@example.com","n":0}"#)]) == nil)
    for text in ["[]", "null", #"{"s":"Hi","n":0}"#, #"{"t":"a@example.com","n":0}"#, #"{"s":"Hi","t":"","n":0}"#, #"{"s":"Hi","t":"a@example.com"}"#,
                 #"{"s":"Hi","t":"a@example.com","n":-1}"#, #"{"s":"Hi","t":"a@example.com","n":"2"}"#, #"{"s":7,"t":"a@example.com","n":0}"#,
                 #"{"s":"Hi","t":"a@example.com","n":0,"a":7}"#, #"{"s":"Hi","t":"a@example.com","n":0,"at":"soon"}"#] {
      check("not what was agreed: \(text)", shown(["preview": seal(text)]) == nil)
    }
    for (name, mark) in ["a new line": "\\n", "a control character": "\\u0007", "a text turned around": "\\u202e", "an isolate": "\\u2066", "a line separator": "\\u2028"] {
      check("\(name) in the subject, the address or the name", [#"{"s":"Hi\#(mark)x","t":"a@example.com","n":0}"#,
        #"{"s":"Hi","t":"a\#(mark)@example.com","n":0}"#, #"{"s":"Hi","t":"a@example.com","n":0,"a":"Cl\#(mark)aude"}"#]
        .allSatisfy { shown(["preview": seal($0)]) == nil })
    }

    func widget(_ stored: String, _ count: Int) -> [String: Any]? {
      SharedState.recounted(Data(stored.utf8), count).flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    }
    let stored = #"{"v":1,"count":2,"at":5,"items":[{"id":"a"},{"id":"b"}]}"#
    check("one more: the listed ones still wait", widget(stored, 3)?["count"] as? Int == 3 && (widget(stored, 3)?["items"] as? [Any])?.count == 2)
    check("one less: it may be one of those", widget(stored, 1)?["count"] as? Int == 1 && widget(stored, 1)?["items"] == nil)
    check("what else is stored stays", widget(stored, 0)?["v"] as? Int == 1 && widget(stored, 0)?["at"] as? Int == 5)
    check("nothing to count with", widget("{}", 1) == nil && widget("", 1) == nil && widget(stored, -1) == nil)
    exit(failures == 0 ? 0 : 1)
  }
}
