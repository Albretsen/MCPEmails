import SwiftUI
import WidgetKit

/// A text of src/i18n, in the language the phone gives this app.
func t(_ key: String, _ count: Int = 0) -> String {
  NSLocalizedString(key, comment: "").replacingOccurrences(of: "{count}", with: "\(count)")
}

/// Every size of the widget. Without a `state` nobody is signed in.
struct WaitingView: View {
  let state: Waiting?
  let date: Date
  let family: WidgetFamily
  /// The phone took the sky away: beside a charging phone, in a car, or in a color of its own.
  var bare = false

  @ViewBuilder var body: some View {
    switch family {
    case .accessoryInline: Label(summary, systemImage: symbol)
    case .accessoryCircular: circular
    case .accessoryRectangular: rectangular
    default: HomeScreen(state: state, date: date, wide: family == .systemMedium, bare: bare, summary: summary)
    }
  }

  private var summary: String {
    guard let count = state?.count else { return t("Open MCPEmails to sign in") }
    return count == 0 ? t("All caught up") : count == 1 ? t("1 email waiting") : t("{count} emails waiting", count)
  }

  private var symbol: String {
    guard let count = state?.count else { return "envelope" }
    return count == 0 ? "checkmark" : "envelope.badge"
  }

  // On the Lock Screen only the number and the time are shown, never what a request is about. iOS
  // keeps a text marked as private readable there until the person changes a setting they rarely know.
  private var circular: some View {
    ZStack {
      AccessoryWidgetBackground()
      if let count = state?.count, count > 0 {
        VStack(spacing: 1) {
          Image(systemName: "envelope.fill").font(.system(size: 12))
          Text("\(count)").font(.system(size: 24, weight: .semibold, design: .rounded)).minimumScaleFactor(0.5).lineLimit(1)
        }
        .padding(6)
      } else {
        Image(systemName: symbol).font(.system(size: 22, weight: .semibold))
      }
    }
    .widgetAccentable()
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(summary)
  }

  private var rectangular: some View {
    VStack(alignment: .leading, spacing: 1) {
      Label(summary, systemImage: symbol).font(.headline).widgetAccentable().lineLimit(2)
      if let end = state?.soonest {
        let left = Expiry(end, now: date)
        Text(t(left.key, left.count)).foregroundStyle(.secondary).lineLimit(1)
      }
    }
    .minimumScaleFactor(0.7)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }
}

private struct HomeScreen: View {
  let state: Waiting?
  let date: Date
  let wide: Bool
  let bare: Bool
  let summary: String
  @Environment(\.colorScheme) private var scheme
  @Environment(\.widgetRenderingMode) private var mode
  @Environment(\.dynamicTypeSize) private var size

  /// The phone chooses the colors: everything is one tint, on glass or on a dark ground.
  private var tinted: Bool { mode != .fullColor }
  private var air: Air { scheme == .dark || bare || tinted ? .night : .day }

  var body: some View {
    let count = state?.count ?? 0
    let requests = state?.requests ?? []
    if count == 0 {
      quiet
    } else if wide {
      HStack(spacing: 12) {
        number(count).frame(width: size.isAccessibilitySize ? 64 : 84)
        if requests.isEmpty { invitation } else { list(requests) }
      }
    } else {
      number(count)
    }
  }

  private var mark: some View { Mark(width: 27, line: tinted ? .primary : air.mark) }

  private func number(_ count: Int) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      mark
      Spacer(minLength: 0)
      Text("\(count)")
        .font(.system(size: 56, weight: .semibold, design: .rounded))
        .contentTransition(.numericText())
        .widgetAccentable()
      Text(t("waiting")).font(.subheadline.weight(.semibold))
    }
    .lineLimit(1).minimumScaleFactor(0.3)
    .foregroundStyle(air.ink)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(summary)
  }

  /// Nothing to do, or nobody signed in.
  private var quiet: some View {
    VStack(alignment: .leading, spacing: 0) {
      mark
      Spacer(minLength: 0)
      Text(summary).font(.headline).minimumScaleFactor(0.3).lineLimit(size.isAccessibilitySize ? 4 : 3)
    }
    .foregroundStyle(air.ink)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    .background(alignment: .topTrailing) {
      if !size.isAccessibilitySize { Plane(air: air, width: wide ? 200 : 120).offset(x: 6, y: 10) }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(summary)
  }

  /// What the medium one says while the phone doesn't show subjects.
  private var invitation: some View {
    VStack(alignment: .trailing, spacing: 6) {
      Plane(air: air, width: 170).offset(x: 6, y: 4)
      Spacer(minLength: 0)
      Text(t("Open to decide what goes out")).font(.footnote.weight(.medium)).foregroundStyle(air.ink)
        .multilineTextAlignment(.trailing).lineLimit(3).minimumScaleFactor(0.4)
    }
    .frame(maxWidth: .infinity, alignment: .trailing)
  }

  /// The white panel of the app, a little into the margin so that its corners follow the widget's.
  private func list(_ requests: [Waiting.Request]) -> some View {
    ViewThatFits(in: .vertical) {
      if requests.count < 3 { rows(requests, lines: 2) }
      ForEach((1...requests.count).reversed(), id: \.self) { shown in rows(Array(requests.prefix(shown)), lines: 1) }
    }
    .padding(.horizontal, 12).padding(.vertical, 7)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(tinted ? AnyShapeStyle(.primary.opacity(0.12)) : AnyShapeStyle(air.paper.opacity(0.78)),
                in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    .padding([.vertical, .trailing], -8)
    // Any larger and not even one request would say when it expires.
    .dynamicTypeSize(...DynamicTypeSize.accessibility1)
  }

  private func rows(_ requests: [Waiting.Request], lines: Int) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(requests.indices, id: \.self) { index in
        if index > 0 { Divider().overlay(tinted ? .clear : air.line).padding(.vertical, lines == 1 ? 4 : 7) }
        Link(destination: link(to: requests[index].id)) { row(requests[index], lines: lines) }
      }
    }
  }

  private func row(_ request: Waiting.Request, lines: Int) -> some View {
    let left = request.expiresAt.map { Expiry($0, now: date) }
    let time = left.map { t($0.key, $0.count) } ?? ""
    return VStack(alignment: .leading, spacing: 1) {
      Text(request.subject).font(.footnote.weight(.semibold)).foregroundStyle(air.ink)
        .multilineTextAlignment(.leading).lineLimit(lines)
      detail(request.asker, time, soon: left?.soon == true).font(.caption2).foregroundStyle(air.body).lineLimit(1)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel([request.subject, request.asker, time].filter { !$0.isEmpty }.joined(separator: ", "))
    .privacySensitive()
  }

  /// "Claude · Expires in 3 h", or the time alone when there is no room for both.
  private func detail(_ asker: String, _ time: String, soon: Bool) -> some View {
    let end = Text(time).foregroundColor(soon ? air.amber : air.body)
    return ViewThatFits(in: .horizontal) {
      if !asker.isEmpty {
        HStack(spacing: 3) {
          Text(asker.count > 20 ? asker.prefix(19) + "…" : asker)
          if !time.isEmpty { Text(verbatim: "·"); end }
        }
      }
      end.minimumScaleFactor(0.6)
    }
  }
}
