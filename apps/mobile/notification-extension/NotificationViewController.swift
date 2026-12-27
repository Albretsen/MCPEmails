import UIKit
import UserNotifications
import UserNotificationsUI

/// A color of the app (src/attention/theme.ts), light and dark.
private func color(_ light: Int, _ dark: Int) -> UIColor {
  UIColor { traits in
    let hex = traits.userInterfaceStyle == .dark ? dark : light
    return UIColor(red: CGFloat(hex >> 16 & 255) / 255, green: CGFloat(hex >> 8 & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: 1)
  }
}

// The APNs payload contains only a reference. No email content is copied to
// disk, notification userInfo, logs, or the host's default title.
final class NotificationViewController: UIViewController, UNNotificationContentExtension {
  private struct Display {
    let grant: ApprovalGrant
    let reference: [String: String]
    let preview: NotificationPreview
    let requestID: String
    let nonce: String

    func isCurrent(_ current: ApprovalGrant?, now: Date) -> Bool {
      current == grant && grant.expiresAt > now.timeIntervalSince1970 &&
        [preview.sendAt, preview.expiresAt].compactMap { $0 }.allSatisfy { $0 > now }
    }

    // Bind a response to the exact presentation, even when two pushes share
    // a thread or a later presentation reuses the same approval ID.
    func decision(action: String, request: String, ref: [String: String]?) -> Bool? {
      guard request == requestID, ref == reference else { return nil }
      switch action {
      case "approve." + nonce: return true
      case "reject." + nonce: return false
      default: return nil
      }
    }
  }

  private let blue = color(0x2142c7, 0xa6c4ff), amber = color(0x93490b, 0xffce85), amberWash = color(0xfff1d9, 0x432f20)
  private let stack = UIStackView()
  private var time: UILabel?
  private let review = UNNotificationAction(identifier: "REVIEW", title: NSLocalizedString("Review", comment: ""),
    options: [.foreground, .authenticationRequired])
  private var display: Display?
  private var generation = UUID()
  private var request: Task<Void, Never>?
  private var monitoring: Task<Void, Never>?
  private var appeared = false
  private var active = true
  private var actionsEnabled = false
  private var privateHeight: CGFloat = 0
  /// Nothing of the email's text was cut.
  private var whole = false
  /// The width the email was drawn for, and what of it is for words.
  private var drawn: CGFloat = 0
  private var room: CGFloat { max(200, view.bounds.width - 36) }
  /// How much of this view is surely in sight at once. iOS scrolls a higher one itself, and doesn't say how much of it
  /// shows. iOS 27 shows two thirds of the screen's height. Older versions put a line of their own above it.
  private var inSight: CGFloat {
    guard let screen = view.window?.screen.bounds, screen.height > screen.width else { return 0 }
    return min(420, screen.height / 2)
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .secondarySystemGroupedBackground
    view.clipsToBounds = true
    stack.translatesAutoresizingMaskIntoConstraints = false
    stack.axis = .vertical
    stack.spacing = 7
    stack.isLayoutMarginsRelativeArrangement = true
    stack.insetsLayoutMarginsFromSafeArea = false
    view.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 18),
      stack.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -18),
      stack.topAnchor.constraint(equalTo: view.topAnchor, constant: 14),
    ])
    let center = NotificationCenter.default
    for name in [Notification.Name.NSExtensionHostWillResignActive, .NSExtensionHostDidEnterBackground,
                 UIApplication.protectedDataWillBecomeUnavailableNotification] {
      center.addObserver(self, selector: #selector(conceal), name: name, object: nil)
    }
    center.addObserver(self, selector: #selector(resumeHost), name: .NSExtensionHostDidBecomeActive, object: nil)
    message(NSLocalizedString("Open MCPEmails to review this request.", comment: ""))
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    appeared = true
    enableIfVisible()
  }

  override func viewWillDisappear(_ animated: Bool) {
    appeared = false
    reset()
    super.viewWillDisappear(animated)
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    let width = view.bounds.width
    guard width > 36 else { return }
    // Turned on its side, with other lines.
    if let display, abs(drawn - width) > 1 { render(display.preview) }
    let fit = stack.systemLayoutSizeFitting(CGSize(width: width - 36, height: 0),
      withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel)
    privateHeight = ceil(fit.height) + 30
    let size = CGSize(width: width, height: privateHeight)
    if preferredContentSize != size { preferredContentSize = size }
    enableIfVisible()
  }

  @objc private func conceal() {
    active = false
    reset()
    message(NSLocalizedString("Unlock and open MCPEmails to review this request.", comment: ""))
  }

  @objc private func resumeHost() { active = true }

  private func clear() {
    stack.arrangedSubviews.forEach { $0.removeFromSuperview() }
    stack.directionalLayoutMargins = .zero
    time = nil
    privateHeight = 0
    whole = false
  }

  private func reset() {
    generation = UUID()
    request?.cancel()
    monitoring?.cancel()
    display = nil
    actionsEnabled = false
    extensionContext?.notificationActions = [review]
    clear()
  }

  private func message(_ text: String) { alone(label(text, style: .subheadline)) }

  /// The email takes a second. Words that are gone before they are read would look like a problem.
  private func loading() {
    let wheel = UIActivityIndicatorView(style: .medium)
    wheel.startAnimating()
    alone(wheel)
  }

  private func alone(_ content: UIView) {
    clear()
    // As high as a notification. The system's corners are rounder than one line alone is high, and it would get pointed ends.
    stack.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 9, leading: 0, bottom: 7, trailing: 0)
    stack.addArrangedSubview(content)
    view.setNeedsLayout()
  }

  /// A decision that didn't go through. The person may be looking away already. Review stays, and opens the app.
  private func refused(_ text: String) {
    message(text)
    UINotificationFeedbackGenerator().notificationOccurred(.error)
  }

  private func label(_ text: String, style: UIFont.TextStyle, color: UIColor = .label) -> UILabel {
    let label = UILabel()
    label.font = .preferredFont(forTextStyle: style)
    label.adjustsFontForContentSizeCategory = true
    label.textColor = color
    label.numberOfLines = 0
    label.text = text
    return label
  }

  /// Words of the email itself, and nothing that isn't in it (`fitted`).
  private func written(_ text: String, style: UIFont.TextStyle, lines: Int = .max) -> (label: UILabel, whole: Bool) {
    let label = label("", style: style)
    // The breaks are made for this size.
    label.adjustsFontForContentSizeCategory = false
    // A point less, so that no rounding makes a line too long for the label after all.
    let (words, whole) = fitted(text, font: label.font as CTFont, width: room - 1, lines: lines)
    let paragraph = NSMutableParagraphStyle()
    // Every line begins where it was measured.
    paragraph.lineBreakStrategy = []
    label.attributedText = NSAttributedString(string: words, attributes: [.paragraphStyle: paragraph])
    label.accessibilityLabel = words.replacingOccurrences(of: "\u{2028}", with: "")
    return (label, whole)
  }

  /// A sign beside the first line of some words.
  private func row(_ sign: UIImageView, _ words: UIView, first: UIFont, spacing: CGFloat) -> UIStackView {
    sign.contentMode = .center
    sign.heightAnchor.constraint(equalToConstant: ceil(first.lineHeight)).isActive = true
    let row = UIStackView(arrangedSubviews: [sign, words])
    row.alignment = .top
    row.spacing = spacing
    return row
  }

  private func symbol(_ name: String, color: UIColor) -> UIImageView {
    let symbol = UIImageView(image: UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(textStyle: .headline)))
    // An icon grows up to 1.6 times (docs/mobile/wording.md).
    symbol.maximumContentSizeCategory = .accessibilityMedium
    symbol.tintColor = color
    symbol.setContentHuggingPriority(.required, for: .horizontal)
    symbol.setContentCompressionResistancePriority(.required, for: .horizontal)
    return symbol
  }

  /// The words of src/approval/SenderWarning.tsx.
  private func warning(_ reason: String) -> UIView {
    let title = label(NSLocalizedString("Check the sender before you approve", comment: ""), style: .headline, color: amber)
    // One step larger and some of its words would break, in French for example.
    let most = UIContentSizeCategory.accessibilityExtraExtraLarge
    title.maximumContentSizeCategory = most
    let words = UIStackView(arrangedSubviews: [title, label(reason == "sender_failed"
      ? NSLocalizedString("This email failed the checks that show who sent it, so it may not be from who it says. Check it carefully before you approve.", comment: "")
      : NSLocalizedString("The sender couldn’t be verified, so this email may not be from who it says. Check it before you approve.", comment: ""),
      style: .footnote)])
    words.axis = .vertical
    words.spacing = 3
    let size = UITraitCollection(preferredContentSizeCategory: min(traitCollection.preferredContentSizeCategory, most))
    let box = row(symbol("exclamationmark.triangle", color: amber), words,
      first: .preferredFont(forTextStyle: .headline, compatibleWith: size), spacing: 9)
    box.isLayoutMarginsRelativeArrangement = true
    box.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 10, leading: 12, bottom: 12, trailing: 12)
    box.backgroundColor = amberWash
    box.layer.cornerRadius = 12
    return box
  }

  /// When it goes out, and how long it waits. Both can read differently while the view is open.
  private func showTime(of preview: NotificationPreview) {
    let text = NSMutableAttributedString(string: preview.sendAt.map { moment($0, now: Date()) } ?? NSLocalizedString("Send now", comment: ""),
      attributes: [.foregroundColor: blue])
    guard let time else { return }
    if let expiry = preview.expiry(Date()) {
      let more = NSMutableAttributedString(string: " · " + expiry.text,
        attributes: [.foregroundColor: expiry.soon ? amber : UIColor.secondaryLabel])
      // Beside the sign there is room for both, or each gets its own line.
      let both = NSMutableAttributedString(attributedString: text)
      both.append(more)
      both.addAttribute(.font, value: time.font!, range: NSRange(location: 0, length: both.length))
      if both.size().width > room - 36 { more.replaceCharacters(in: NSRange(location: 0, length: 3), with: "\n") }
      text.append(more)
    }
    guard time.text != text.string else { return }
    time.attributedText = text
    view.setNeedsLayout()
  }

  private func render(_ preview: NotificationPreview) {
    clear()
    drawn = view.bounds.width
    if let reason = preview.senderWarning {
      let box = warning(reason)
      stack.addArrangedSubview(box)
      stack.setCustomSpacing(12, after: box)
    }
    if let assistant = preview.assistant {
      stack.addArrangedSubview(label(NSLocalizedString("{name} wants to send an email", comment: "")
        .replacingOccurrences(of: "{name}", with: assistant), style: .subheadline))
    }
    let time = label("", style: .subheadline, color: blue)
    self.time = time
    showTime(of: preview)
    stack.addArrangedSubview(row(symbol(preview.sendAt == nil ? "paperplane.fill" : "clock.fill", color: blue), time,
      first: time.font, spacing: 7))
    if preview.noDelivery {
      stack.addArrangedSubview(label(NSLocalizedString("Staging · No email will be sent", comment: ""), style: .footnote, color: .secondaryLabel))
    }
    let subject = preview.subject.isEmpty ? label(NSLocalizedString("No subject", comment: ""), style: .headline) : written(preview.subject, style: .headline).label
    stack.addArrangedSubview(subject)
    let addresses = [(NSLocalizedString("From", comment: ""), [preview.sender]), (NSLocalizedString("To", comment: ""), preview.to), (NSLocalizedString("Cc", comment: ""), preview.cc), (NSLocalizedString("Bcc", comment: ""), preview.bcc)]
    for (title, values) in addresses where !values.isEmpty {
      let line = written(title + "  " + values.joined(separator: ", "), style: .footnote).label
      let attributed = NSMutableAttributedString(attributedString: line.attributedText!)
      attributed.addAttribute(.foregroundColor, value: UIColor.secondaryLabel,
        range: NSRange(location: 0, length: title.utf16.count))
      line.attributedText = attributed
      stack.addArrangedSubview(line)
    }
    whole = preview.body.isEmpty
    if !preview.body.isEmpty {
      let divider = UIView()
      divider.backgroundColor = .separator
      divider.heightAnchor.constraint(equalToConstant: 0.5).isActive = true
      stack.addArrangedSubview(divider)
      // Two screens or so. The app has the rest, and drawing pages of it takes more memory than there is.
      let body = written(preview.body.trimmingCharacters(in: .whitespacesAndNewlines), style: .subheadline,
        lines: Int(1200 / UIFont.preferredFont(forTextStyle: .subheadline).lineHeight))
      whole = body.whole
      stack.addArrangedSubview(body.label)
    }
    if preview.formatted {
      stack.addArrangedSubview(label(NSLocalizedString("The formatting can’t be shown here.", comment: ""), style: .footnote, color: .secondaryLabel))
    }
    if let count = preview.attachmentCount {
      let attachments = count == 0 ? NSLocalizedString("No attachments", comment: "") :
        NSLocalizedString("Attachments", comment: "") + " · " + count.formatted()
      stack.addArrangedSubview(label(attachments, style: .footnote, color: .secondaryLabel))
    }
    view.setNeedsLayout()
  }

  nonisolated private static func reference(_ notification: UNNotification) -> [String: String]? {
    let content = notification.request.content
    guard content.categoryIdentifier == "MCP_APPROVAL_REVIEW_V1",
          let ref = content.userInfo["review"] as? [String: String],
          Set(ref.keys) == ["userId", "workspaceId", "id", "createdAt", "revision"],
          ref.values.allSatisfy({ (1...64).contains($0.utf8.count) }) else { return nil }
    return ref
  }

  private func authorized(_ display: Display) -> Bool {
    active && display.isCurrent(ApprovalGrant.read(), now: Date())
  }

  private func enableIfVisible() {
    guard let display, appeared, view.window != nil, privateHeight > 0 else { return }
    // A decision requires the entire draft, in sight. Files, a forwarded email and a sender to check still need in-app review.
    let fits = display.preview.complete && whole && privateHeight <= inSight && view.bounds.height + 1 >= privateHeight
    guard fits != actionsEnabled else { return }
    guard fits, authorized(display) else {
      actionsEnabled = false
      extensionContext?.notificationActions = [review]
      return
    }
    let title = display.preview.sendAt != nil ? NSLocalizedString("Approve schedule", comment: "") :
      display.preview.noDelivery ? NSLocalizedString("Approve", comment: "") : NSLocalizedString("Approve & send", comment: "")
    let approve = UNNotificationAction(identifier: "approve." + display.nonce, title: title,
      options: [.authenticationRequired])
    let reject = UNNotificationAction(identifier: "reject." + display.nonce, title: NSLocalizedString("Reject", comment: ""),
      options: [.authenticationRequired, .destructive])
    actionsEnabled = true
    extensionContext?.notificationActions = [approve, reject, review]
  }

  func didReceive(_ notification: UNNotification) {
    loadViewIfNeeded()
    reset()
    let closed = NSLocalizedString("Open MCPEmails to review this request.", comment: "")
    guard active, let ref = Self.reference(notification), let grant = ApprovalGrant.read(),
          ref["userId"] == grant.userId else { return message(closed) }
    loading()
    let ticket = generation
    request = Task { [weak self] in
      let settings = await UNUserNotificationCenter.current().notificationSettings()
      guard !Task.isCancelled, settings.authorizationStatus == .authorized,
            settings.showPreviewsSetting == .always || settings.showPreviewsSetting == .whenAuthenticated else {
        if let self, ticket == self.generation { self.message(closed) }
        return
      }
      do {
        let preview = try await NotificationService.preview(ref)
        let state = Display(grant: grant, reference: ref, preview: preview,
          requestID: notification.request.identifier, nonce: ticket.uuidString)
        guard let self, !Task.isCancelled, ticket == self.generation, self.authorized(state) else { return }
        self.display = state
        self.render(preview)
        self.monitoring = Task { [weak self] in
          while !Task.isCancelled {
            do { try await Task.sleep(nanoseconds: 1_000_000_000) } catch { return }
            guard let self, let current = self.display, self.generation == ticket else { return }
            if !self.authorized(current) {
              self.reset()
              self.message(NSLocalizedString("Open MCPEmails to see what happened to it.", comment: ""))
              return
            }
            self.showTime(of: current.preview)
          }
        }
      } catch {
        guard let self, ticket == self.generation else { return }
        // Without an answer it is probably still waiting.
        self.message(error is URLError || error is Changed ? closed : NSLocalizedString("Open MCPEmails to see what happened to it.", comment: ""))
      }
    }
  }

  // The response delegate is not guaranteed to run on the UI actor. Hand
  // off only immutable strings and the system's single-use reply block.
  private struct Reply: @unchecked Sendable {
    let finish: (UNNotificationContentExtensionResponseOption) -> Void
  }

  nonisolated func didReceive(_ response: UNNotificationResponse,
    completionHandler completion: @escaping (UNNotificationContentExtensionResponseOption) -> Void) {
    let action = response.actionIdentifier
    let requestID = response.notification.request.identifier
    let ref = Self.reference(response.notification)
    let reply = Reply(finish: completion)
    Task { @MainActor [weak self] in
      guard let self else { reply.finish(.dismiss); return }
      self.handle(action: action, requestID: requestID, reference: ref, completion: reply.finish)
    }
  }

  private func handle(action: String, requestID: String, reference: [String: String]?,
    completion: @escaping (UNNotificationContentExtensionResponseOption) -> Void) {
    if action == "REVIEW" || action == UNNotificationDefaultActionIdentifier {
      reset()
      completion(.dismissAndForwardAction)
      return
    }
    guard let state = display, actionsEnabled, appeared, view.window != nil,
          let approve = state.decision(action: action, request: requestID, ref: reference),
          authorized(state) else {
      reset()
      refused(NSLocalizedString("Open MCPEmails to see what happened to it.", comment: ""))
      completion(.doNotDismiss)
      return
    }
    reset()
    message(NSLocalizedString("Confirming…", comment: ""))
    extensionContext?.notificationActions = []
    let ticket = generation
    request = Task { [weak self] in
      var result = UNNotificationContentExtensionResponseOption.doNotDismiss
      defer { completion(result) }
      guard let self, self.generation == ticket else { return }
      guard self.authorized(state) else {
        self.reset()
        self.refused(NSLocalizedString("Unlock and open MCPEmails to see what happened to it.", comment: ""))
        return
      }
      do {
        let waiting = try await NotificationService.decide(state.reference, preview: state.preview, approve: approve)
        // The server corrects the number too, but iOS takes its time with a push that shows nothing.
        if let waiting { try? await UNUserNotificationCenter.current().setBadgeCount(waiting) }
        guard ticket == self.generation else { return }
        result = .dismiss
      } catch {
        guard ticket == self.generation else { return }
        self.extensionContext?.notificationActions = [self.review]
        self.refused(error is Changed ? NSLocalizedString("This request changed. Open MCPEmails to read it again.", comment: "")
          : NSLocalizedString("Couldn’t confirm. Open MCPEmails to see what happened to it.", comment: ""))
      }
    }
  }
}
