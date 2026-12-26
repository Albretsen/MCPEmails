import Foundation
import Security

// What the app shares with its notification service and its widget, in one
// keychain group. The approval grant is not here: only the review extension
// gets that one (ApprovalGrant.swift). Compiled into all three processes.
enum SharedState {
#if MCPEMAILS_PRODUCTION
  static let host = "com.mcpemails.mobile"
#else
  static let host = "com.mcpemails.staging"
#endif

  /// Opens the subject the server sealed for this phone. Only there while the person has that turned on.
  static let previewKey = Item(account: "preview-key-v1")
  /// What the widget shows. No session, token or message text.
  static let widget = Item(account: "widget-v1")

  struct Item {
    let account: String

    private var query: [String: Any]? {
      guard let team = Bundle.main.object(forInfoDictionaryKey: "MCPReviewTeam") as? String,
            team.range(of: "^[A-Z0-9]{10}$", options: .regularExpression) != nil else { return nil }
      return [kSecClass as String: kSecClassGenericPassword,
              kSecAttrAccessGroup as String: team + "." + host + ".shared",
              kSecAttrService as String: host + ".shared",
              kSecAttrAccount as String: account]
    }

    func read() -> Data? {
      guard var lookup = query else { return nil }
      lookup[kSecReturnData as String] = true
      var result: CFTypeRef?
      guard SecItemCopyMatching(lookup as CFDictionary, &result) == errSecSuccess else { return nil }
      return result as? Data
    }

    /// Nil removes it. Readable after the first unlock, so it works while the phone is locked in a pocket.
    @discardableResult func write(_ value: Data?) -> Bool {
      guard let query else { return false }
      guard let value else {
        let status = SecItemDelete(query as CFDictionary)
        return status == errSecSuccess || status == errSecItemNotFound
      }
      let attributes: [String: Any] = [kSecValueData as String: value,
        kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
      let status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
      if status != errSecItemNotFound { return status == errSecSuccess }
      return SecItemAdd(query.merging(attributes) { _, new in new } as CFDictionary, nil) == errSecSuccess
    }
  }
}

extension SharedState {
  /// A push says how many requests wait, and nothing about which. False when nobody is signed in: there is no value then.
  static func recount(_ count: Int) -> Bool {
    guard let stored = widget.read(), let value = recounted(stored, count) else { return false }
    return widget.write(value)
  }

  static func recounted(_ stored: Data, _ count: Int) -> Data? {
    guard var value = try? JSONSerialization.jsonObject(with: stored) as? [String: Any],
          let before = value["count"] as? Int, count >= 0 else { return nil }
    // One of the listed requests may be among those that are done. A new one leaves the others as they are.
    if count < before { value["items"] = nil }
    value["count"] = count
    return try? JSONSerialization.data(withJSONObject: value)
  }
}
