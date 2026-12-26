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

  private static let team: String? = {
    if let team = Bundle.main.object(forInfoDictionaryKey: "MCPReviewTeam") as? String,
       team.range(of: "^[A-Z0-9]{10}$", options: .regularExpression) != nil { return team }
#if targetEnvironment(simulator)
    // A simulator build often states no team, but its groups still start with one.
    // An item saved without a group tells which.
    let probe: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: host + ".team", kSecAttrAccount as String: "team",
                                kSecReturnAttributes as String: true]
    var item: CFTypeRef?
    if SecItemCopyMatching(probe as CFDictionary, &item) == errSecItemNotFound {
      SecItemAdd(probe as CFDictionary, &item)
    }
    let group = (item as? [String: Any])?[kSecAttrAccessGroup as String] as? String
    return group?.split(separator: ".").first.map(String.init)
#else
    return nil
#endif
  }()

  struct Item {
    let account: String

    private var query: [String: Any]? {
      guard let team = SharedState.team else { return nil }
      return [kSecClass as String: kSecClassGenericPassword,
              kSecAttrAccessGroup as String: team + "." + host + ".shared",
              kSecAttrService as String: host + ".shared",
              kSecAttrAccount as String: account]
    }

    private func find() -> (status: OSStatus, item: [String: Any]?) {
      guard var lookup = query else { return (errSecItemNotFound, nil) }
      lookup[kSecReturnData as String] = true
      lookup[kSecReturnAttributes as String] = true
      var result: CFTypeRef?
      return (SecItemCopyMatching(lookup as CFDictionary, &result), result as? [String: Any])
    }

    func read() -> Data? { find().item?[kSecValueData as String] as? Data }
    /// The last time any of the three wrote it.
    var written: Date { find().item?[kSecAttrModificationDate as String] as? Date ?? .distantPast }
    /// False from a restart until the first unlock. Nothing can be read then, whatever is there.
    var readable: Bool { find().status != errSecInteractionNotAllowed }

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
