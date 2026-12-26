import SwiftUI
import WidgetKit

#if MCPEMAILS_PRODUCTION
private let scheme = "mcpemails"
#else
private let scheme = "mcpemails-dev"
#endif

/// Attention, or one request there. ShortcutsModule.swift reads it. The app's lock comes first.
func link(to id: String = "") -> URL {
  URL(string: "\(scheme)://attention" + (UUID(uuidString: id) == nil ? "" : "/" + id))!
}

private struct WaitingEntry: TimelineEntry {
  let date: Date
  var state: Waiting?
  /// Nothing can be read between a restart and the first unlock.
  var hidden = false

  /// Brings the widget to the front of a Smart Stack while something waits, and sooner when it is about to expire.
  var relevance: TimelineEntryRelevance? {
    guard let state, state.count > 0 else { return TimelineEntryRelevance(score: 0) }
    return TimelineEntryRelevance(score: state.soonest.map { Expiry($0, now: date).soon } == true ? 100 : 50)
  }

  static func current(_ now: Date) -> WaitingEntry {
    let stored = SharedState.widget
    guard stored.readable else { return WaitingEntry(date: now, state: sample(now).state, hidden: true) }
    let state = Waiting(stored.read(), written: stored.written, subjects: SharedState.previewKey.read() != nil)
    return WaitingEntry(date: now, state: state?.at(now))
  }

  /// For the widget gallery.
  static func sample(_ now: Date) -> WaitingEntry {
    let ends = [now.addingTimeInterval(3 * 3600 + 60), now.addingTimeInterval(20 * 3600 + 60)]
    return WaitingEntry(date: now, state: Waiting(count: 2, requests: [
      .init(subject: t("Friday’s design review"), asker: "Claude", expiresAt: ends[0]),
      .init(subject: t("Paper samples"), asker: "ChatGPT", expiresAt: ends[1]),
    ], expires: ends))
  }
}

private struct WaitingTimeline: TimelineProvider {
  func placeholder(in context: Context) -> WaitingEntry { .sample(.now) }

  func getSnapshot(in context: Context, completion: @escaping (WaitingEntry) -> Void) {
    completion(context.isPreview ? .sample(.now) : .current(.now))
  }

  /// The app and its notifications reload it when something changes. By itself it only follows the clock.
  func getTimeline(in context: Context, completion: @escaping (Timeline<WaitingEntry>) -> Void) {
    let now = WaitingEntry.current(.now)
    if now.hidden { return completion(Timeline(entries: [now], policy: .after(now.date.addingTimeInterval(900)))) }
    let lines = context.family == .systemMedium || context.family == .accessoryRectangular
    let moments = now.state?.moments(after: now.date, lines: lines) ?? []
    let entries = [now] + moments.prefix(48).map { WaitingEntry(date: $0, state: now.state?.at($0)) }
    completion(Timeline(entries: entries, policy: moments.count > 48 ? .atEnd : .after(now.date.addingTimeInterval(4 * 3600))))
  }
}

private struct WaitingContent: View {
  let entry: WaitingEntry
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var scheme

  private var home: Bool { family == .systemSmall || family == .systemMedium }

  var body: some View {
    Group {
      if #available(iOS 17.0, *) {
        Framed(entry: entry, family: family)
          .containerBackground(for: .widget) { if home { Sky(air: scheme == .dark ? .night : .day) } }
      } else if home {
        WaitingView(state: entry.state, date: entry.date, family: family).padding(16)
          .background(Sky(air: scheme == .dark ? .night : .day))
      } else {
        WaitingView(state: entry.state, date: entry.date, family: family)
      }
    }
    .redacted(reason: entry.hidden ? .placeholder : [])
    .widgetURL(link())
  }
}

@available(iOS 17.0, *) private struct Framed: View {
  let entry: WaitingEntry
  let family: WidgetFamily
  @Environment(\.showsWidgetContainerBackground) private var sky

  var body: some View { WaitingView(state: entry.state, date: entry.date, family: family, bare: !sky) }
}

@main struct WaitingWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "Waiting", provider: WaitingTimeline()) { WaitingContent(entry: $0) }
      .configurationDisplayName(t("Attention"))
      .description(t("How many emails are waiting for your decision."))
      .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}
