// Offline only. Compile together with NotificationService.swift using
// swiftc -D NOTIFICATION_SERVICE_TESTS -swift-version 6 -parse-as-library ...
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
  func reset(_ next: String) {
    lock.withLock { scenario = next; count = 0 }
  }
  var calls: Int { lock.withLock { count } }
  func grant() -> ApprovalGrant? {
    lock.withLock {
      if scenario == "locked" || (scenario == "lockDuringRead" && count > 0) { return nil }
      // Written while another workspace was open in the app.
      return ApprovalGrant(userId: scenario == "otherUser" ? ref["id"]! : ref["userId"]!, workspaceId: "55555555-5555-4555-8555-555555555555",
                           token: "test", expiresAt: scenario == "expired" ? 0 : 4_102_444_800)
    }
  }

  func reply(_ request: URLRequest) -> (HTTPURLResponse, Data) {
    let mode = lock.withLock { count += 1; return scenario }
    let patch = request.httpMethod == "PATCH"
    let url = request.url!
    precondition(url.absoluteString == "https://staging.mcpemails.com/api/mobile/settings" + (patch ? "/approval" : ""))
    precondition(request.value(forHTTPHeaderField: "Authorization") == "Bearer test")
    precondition(request.value(forHTTPHeaderField: "X-MCPEmails-Workspace") == ref["workspaceId"])
    precondition(!request.httpShouldHandleCookies)
    let headers = ["Content-Type": "application/json", "x-mcpemails-mobile": mode == "header" ? "invalid" : "settings-v1"]
    let response = HTTPURLResponse(url: url, statusCode: mode == "redirect" ? 302 : mode == "removed" ? 412 : 200,
                                   httpVersion: "HTTP/1.1", headerFields: headers)!
    let boxID = mode == "wrongMailbox" ? ref["id"]! : mailbox
    let prefs: [String: Any] = ["enabled": mode != "disabled", "payloadMode": mode == "private" ? "private" : "rich"]
    let box: [String: Any] = ["id": boxID, "email": "from@fixture.invalid", "status": "active", "notifications": prefs]
    var draft: [String: Any] = ["subject": "Sample", "to": ["to@fixture.invalid"], "cc": ["copy@fixture.invalid"],
                                "bcc": ["blind@fixture.invalid"], "body": mode == "changed" ? "Edited" : "Ready",
                                "sendAt": mode == "past" ? "2020-01-01T00:00:00Z" : "2099-01-01T00:00:00Z",
                                "attachments": [["id": "a", "name": "a.png", "mime": "image/png", "size": 100]]]
    if mode == "missingTime" { draft.removeValue(forKey: "sendAt") }
    if mode == "immediate" { draft["sendAt"] = NSNull() }
    var item: [String: Any] = ["id": ref["id"]!, "kind": "approval", "mailboxId": boxID, "createdAt": ref["createdAt"]!,
                               "revision": mode == "edited" ? 3 : 2, "subject": "Sample", "recipients": ["to@fixture.invalid"],
                               "canDecide": mode != "readonly", "draft": draft]
    if mode == "redacted" { item.removeValue(forKey: "draft") }
    let outcome: [String: Any] = ["id": ref["id"]!, "kind": "approval", "mailboxId": boxID, "createdAt": ref["createdAt"]!,
                                  "version": mode == "staleOutcome" ? "1" : "2",
                                  "status": mode == "reject" ? "rejected" : "approved"]
    let result: [String: Any] = ["user": ["id": ref["userId"]!], "workspaceId": mode == "cross" ? "55555555-5555-4555-8555-555555555555" : ref["workspaceId"]!,
                                  "mailboxes": [box], "canWrite": true, "noDelivery": true,
                                  "attention": patch && mode != "pending" ? [] : [item],
                                  "activity": patch && mode != "absent" ? [outcome] : []]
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

@main enum RunTests {
  static func main() async throws {
    let fixture = Fixture.shared
    let preview = try await NotificationService.preview(ref)
    precondition(preview.to.count == 1 && preview.cc.count == 1 && preview.bcc.count == 1)
    precondition(preview.sender == "from@fixture.invalid" && preview.attachmentCount == 1 && preview.sendAt != nil)
    fixture.reset("immediate")
    let immediate = try await NotificationService.preview(ref)
    precondition(immediate.sendAt == nil)
    fixture.reset("disabled") // Browser subscription is independent of iPhone preview privacy.
    _ = try await NotificationService.preview(ref)
    for mode in ["locked", "expired", "lockDuringRead", "header", "redirect", "private",
                 "past", "missingTime", "redacted", "edited", "readonly", "cross", "removed", "otherUser"] {
      fixture.reset(mode)
      do { _ = try await NotificationService.preview(ref); fatalError(mode) } catch {}
      precondition(fixture.calls <= 1)
    }
    for mode in ["wrongMailbox", "changed", "private", "edited", "pending", "absent", "staleOutcome"] {
      fixture.reset(mode)
      do { try await NotificationService.decide(ref, preview: preview, approve: true); fatalError(mode) } catch {}
      precondition(fixture.calls == (["pending", "absent", "staleOutcome"].contains(mode) ? 2 : 1))
    }
    for approve in [true, false] {
      fixture.reset(approve ? "approve" : "reject")
      try await NotificationService.decide(ref, preview: preview, approve: approve)
      precondition(fixture.calls == 2)
    }
    print("Notification service offline checks passed")
  }
}
