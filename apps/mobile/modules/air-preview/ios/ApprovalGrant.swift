import Foundation
import Security

// Shared only with the signed content extension. The server still
// authenticates every request. No refresh credential is shared with the extension.
struct ApprovalGrant: Codable, Equatable {
  let userId: String
  let workspaceId: String
  let token: String
  let expiresAt: Double

#if MCPEMAILS_PRODUCTION
  private static let host = "com.mcpemails.mobile"
#else
  private static let host = "com.mcpemails.staging"
#endif
  private static var query: [String: Any]? {
    guard let team = Bundle.main.object(forInfoDictionaryKey: "MCPReviewTeam") as? String,
          team.range(of: "^[A-Z0-9]{10}$", options: .regularExpression) != nil else { return nil }
    return [kSecClass as String: kSecClassGenericPassword,
            kSecAttrAccessGroup as String: team + "." + host + ".review",
            kSecAttrService as String: host + ".review",
            kSecAttrAccount as String: "active-v1"]
  }

  private static func expiration(_ token: String, _ user: String) -> Double? {
    let pieces = token.split(separator: ".", omittingEmptySubsequences: false)
    guard pieces.count == 3, token.utf8.count <= 16384 else { return nil }
    var payload = pieces[1].replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    payload += String(repeating: "=", count: (4 - payload.count % 4) % 4)
    guard let data = Data(base64Encoded: payload),
          let claims = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          claims["sub"] as? String == user, claims["role"] as? String == "authenticated",
          let expiry = claims["exp"] as? Double, expiry > Date().timeIntervalSince1970 + 10 else { return nil }
    return expiry - 10
  }

  static func read() -> ApprovalGrant? {
    guard Bundle.main.bundleIdentifier == host + ".review" else { return nil }
    guard var lookup = query else { return nil }
    lookup[kSecReturnData as String] = true
    var result: CFTypeRef?
    guard SecItemCopyMatching(lookup as CFDictionary, &result) == errSecSuccess,
          let data = result as? Data, let grant = try? JSONDecoder().decode(Self.self, from: data),
          grant.expiresAt > Date().timeIntervalSince1970,
          let expiry = expiration(grant.token, grant.userId), grant.expiresAt <= expiry else { return nil }
    return grant
  }

  @discardableResult static func clear() -> Bool {
    guard Bundle.main.bundleIdentifier == host, let query = Self.query else { return false }
    let status = SecItemDelete(query as CFDictionary)
    return status == errSecSuccess || status == errSecItemNotFound
  }

  static func save(_ user: String, _ workspace: String, _ token: String) -> Bool {
    guard Bundle.main.bundleIdentifier == host, let query = Self.query, UUID(uuidString: user) != nil,
          UUID(uuidString: workspace) != nil, let expiry = expiration(token, user),
          let value = try? JSONEncoder().encode(Self(userId: user, workspaceId: workspace,
            token: token, expiresAt: min(expiry, Date().timeIntervalSince1970 + 3600))) else {
      clear()
      return false
    }
    let attributes: [String: Any] = [kSecValueData as String: value,
      kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
    let status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    if status == errSecSuccess { return true }
    if status == errSecItemNotFound,
       SecItemAdd(query.merging(attributes) { _, new in new } as CFDictionary, nil) == errSecSuccess { return true }
    clear()
    return false
  }
}
