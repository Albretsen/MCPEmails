// Offline only. What the widget makes of the value src/launch/widget.ts leaves for it:
// swiftc -swift-version 5 -parse-as-library widget-extension/Waiting.swift tests/WaitingTests.swift -o /tmp/waiting-tests && /tmp/waiting-tests
import Foundation

private let now = Date(timeIntervalSince1970: 1_798_300_800)
private func later(_ minutes: Double) -> Date { now.addingTimeInterval(minutes * 60) }
private func text(_ date: Date) -> String {
  let format = ISO8601DateFormatter()
  format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  return format.string(from: date)
}

private func stored(_ count: Int, _ ends: [Date?], subjects: Bool = true) -> Data {
  let items = ends.prefix(3).enumerated().map { index, end in
    ["id": "\(index)", "subject": "Subject \(index)", "to": "maya@example.com", "assistant": index == 0 ? "Claude" : "", "expiresAt": end.map(text) ?? NSNull()] as [String: Any]
  }
  return try! JSONSerialization.data(withJSONObject: ["v": 1, "at": now.timeIntervalSince1970 * 1000, "count": count,
    "items": subjects ? items : [], "expires": ends.map { $0.map(text) ?? NSNull() as Any }] as [String: Any])
}

private var failures = 0
private func check(_ name: String, _ passed: Bool) {
  print(passed ? "ok  " : "FAIL", name)
  if !passed { failures += 1 }
}

@main struct WaitingTests {
  static func main() {
    let ends = [later(30), later(90), nil, later(3000)]
    let all = Waiting(stored(4, ends), written: now, subjects: true)!
    check("nobody signed in", Waiting(nil, written: now, subjects: true) == nil && Waiting(Data("{}".utf8), written: now, subjects: true) == nil)
    check("three requests, by assistant or by recipient", all.requests.map(\.asker) == ["Claude", "maya@example.com", "maya@example.com"])
    check("no subjects without the choice", Waiting(stored(4, ends), written: now, subjects: false)!.requests.isEmpty)
    check("the soonest", all.soonest == later(30))

    let half = all.at(later(60))
    check("an expired request is gone", half.count == 3 && half.requests.map(\.id) == ["1", "2"] && half.soonest == later(90))
    check("one without an end stays", all.at(later(100_000)).count == 1)
    check("at the exact end it is over", all.at(later(30)).count == 3)

    // The push wrote another number over the same value.
    let more = Waiting(stored(6, ends), written: later(10), subjects: true)!
    check("more by push: the list stays, nothing is subtracted", more.requests.count == 3 && more.at(later(100)).count == 6)
    check("more by push: shown requests still expire", more.at(later(100)).requests.map(\.id) == ["2"])
    let less = Waiting(stored(1, ends), written: later(10), subjects: true)!
    check("less by push: a decided request may be among them", less.requests.isEmpty && less.count == 1)
    let same = Waiting(stored(4, ends), written: later(10), subjects: true)!
    check("same number by push: too many rather than too few", same.at(later(60)).count == 4)

    check("only the ends", all.moments(after: now, lines: false) == [later(30), later(90), later(3000)])
    let lines = Set(all.moments(after: now, lines: true))
    check("and each change of the words", lines.contains(later(30 - 25).addingTimeInterval(1)) && lines.contains(later(90 - 60).addingTimeInterval(1)))
    check("but not of a request that isn't in the list", !lines.contains(later(3000 - 1440).addingTimeInterval(1)))
    for moment in [now] + all.moments(after: now, lines: true) {
      for end in [later(30), later(90), later(3000)] where end > moment {
        let said = Expiry(end, now: moment), left = end.timeIntervalSince(moment)
        let promised = said.key.hasSuffix("min") ? said.count * 60 : said.key.hasSuffix(" h") ? said.count * 3600 : said.key.hasSuffix("days") ? said.count * 86400 : said.key.hasSuffix("1 day") ? 86400 : 0
        if Double(promised) > left { check("never more time than there is: \(said.key) \(said.count) at \(left)", false) }
      }
    }
    check("40 minutes and 59 seconds are 40", Expiry(later(41).addingTimeInterval(-1), now: now).count == 40)
    check("steps of five", Expiry(later(44), now: now).count == 40 && Expiry(later(4.5), now: now).count == 4)
    check("the last minute", Expiry(later(0.5), now: now).key == "Expires in less than a minute")
    check("one day", Expiry(later(1441), now: now).key == "Expires in 1 day" && Expiry(later(2881), now: now).count == 2)
    check("soon within the hour", Expiry(later(60), now: now).soon && !Expiry(later(61), now: now).soon)
    exit(failures == 0 ? 0 : 1)
  }
}
