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
  /// "Today at 14:30", in the phone's own words.
  private static let moment: DateFormatter = {
    let format = DateFormatter()
    format.dateStyle = .medium
    format.timeStyle = .short
    format.doesRelativeDateFormatting = true
    format.formattingContext = .beginningOfSentence
    return format
  }()

  private let scroll = UIScrollView()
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

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .secondarySystemGroupedBackground
    scroll.translatesAutoresizingMaskIntoConstraints = false
    stack.translatesAutoresizingMaskIntoConstraints = false
    stack.axis = .vertical
    stack.spacing = 7
    view.addSubview(scroll)
    scroll.addSubview(stack)
    let layout = scroll.contentLayoutGuide
    NSLayoutConstraint.activate([
      scroll.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      scroll.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      scroll.topAnchor.constraint(equalTo: view.topAnchor),
      scroll.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      stack.leadingAnchor.constraint(equalTo: layout.leadingAnchor, constant: 18),
      stack.trailingAnchor.constraint(equalTo: layout.trailingAnchor, constant: -18),
      stack.widthAnchor.constraint(equalTo: scroll.frameLayoutGuide.widthAnchor, constant: -36),
      stack.topAnchor.constraint(equalTo: layout.topAnchor, constant: 14),
      stack.bottomAnchor.constraint(equalTo: layout.bottomAnchor, constant: -16),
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
    let fit = stack.systemLayoutSizeFitting(CGSize(width: width - 36, height: 0),
      withHorizontalFittingPriority: .required, verticalFittingPriority: .fittingSizeLevel)
    privateHeight = ceil(fit.height) + 30
    // The host may give us less room in landscape or at accessibility sizes.
    // Scrolling stays available, but decisions require a fully visible preview.
    let size = CGSize(width: width, height: min(privateHeight, 420))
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
    time = nil
    scroll.contentOffset = .zero
    privateHeight = 0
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

  private func message(_ text: String) {
    clear()
    stack.addArrangedSubview(label(text, style: .subheadline))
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
    title.maximumContentSizeCategory = .accessibilityExtraExtraLarge
    let words = UIStackView(arrangedSubviews: [title, label(reason == "sender_failed"
      ? NSLocalizedString("This email failed the checks that show who sent it, so it may not be from who it says. Check it carefully before you approve.", comment: "")
      : NSLocalizedString("The sender couldn’t be verified, so this email may not be from who it says. Check it before you approve.", comment: ""),
      style: .footnote)])
    words.axis = .vertical
    words.spacing = 3
    let box = UIStackView(arrangedSubviews: [symbol("exclamationmark.triangle", color: amber), words])
    box.alignment = .firstBaseline
    box.spacing = 9
    box.isLayoutMarginsRelativeArrangement = true
    box.directionalLayoutMargins = NSDirectionalEdgeInsets(top: 10, leading: 12, bottom: 12, trailing: 12)
    box.backgroundColor = amberWash
    box.layer.cornerRadius = 12
    return box
  }

  /// When it goes out, and how long it waits. Both can read differently while the view is open.
  private func showTime(of preview: NotificationPreview) {
    let text = NSMutableAttributedString(string: preview.sendAt.map { Self.moment.string(from: $0) } ?? NSLocalizedString("Send now", comment: ""),
      attributes: [.foregroundColor: blue])
    if let expiry = preview.expiry(Date()) {
      text.append(NSAttributedString(string: " · " + expiry.text,
        attributes: [.foregroundColor: expiry.soon ? amber : UIColor.secondaryLabel]))
    }
    guard let time, time.text != text.string else { return }
    time.attributedText = text
    view.setNeedsLayout()
  }

  private func render(_ preview: NotificationPreview) {
    clear()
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
    let info = UIStackView(arrangedSubviews: [symbol(preview.sendAt == nil ? "paperplane.fill" : "clock.fill", color: blue), time])
    info.alignment = .center
    info.spacing = 7
    stack.addArrangedSubview(info)
    if preview.noDelivery {
      stack.addArrangedSubview(label(NSLocalizedString("Staging · No email will be sent", comment: ""), style: .footnote, color: .secondaryLabel))
    }
    let subject = label(preview.subject.isEmpty ? NSLocalizedString("No subject", comment: "") : preview.subject, style: .headline)
    stack.addArrangedSubview(subject)
    let addresses = [(NSLocalizedString("From", comment: ""), [preview.sender]), (NSLocalizedString("To", comment: ""), preview.to), (NSLocalizedString("Cc", comment: ""), preview.cc), (NSLocalizedString("Bcc", comment: ""), preview.bcc)]
    for (title, values) in addresses where !values.isEmpty {
      let line = label(title + "  " + values.joined(separator: ", "), style: .footnote)
      let attributed = NSMutableAttributedString(string: line.text ?? "")
      attributed.addAttribute(.foregroundColor, value: UIColor.secondaryLabel,
        range: NSRange(location: 0, length: title.utf16.count))
      line.attributedText = attributed
      stack.addArrangedSubview(line)
    }
    if !preview.body.isEmpty {
      let divider = UIView()
      divider.backgroundColor = .separator
      divider.heightAnchor.constraint(equalToConstant: 0.5).isActive = true
      stack.addArrangedSubview(divider)
      let body = preview.body.trimmingCharacters(in: .whitespacesAndNewlines)
      stack.addArrangedSubview(label(body, style: .subheadline))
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
    let fits = display.preview.complete && view.bounds.height + 1 >= privateHeight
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
    message(NSLocalizedString("Open MCPEmails to review this request.", comment: ""))
    guard active, let ref = Self.reference(notification), let grant = ApprovalGrant.read(),
          ref["userId"] == grant.userId else { return }
    let ticket = generation
    request = Task { [weak self] in
      let settings = await UNUserNotificationCenter.current().notificationSettings()
      guard !Task.isCancelled, settings.authorizationStatus == .authorized,
            settings.showPreviewsSetting == .always || settings.showPreviewsSetting == .whenAuthenticated else { return }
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
        self.message(NSLocalizedString("Open MCPEmails to see what happened to it.", comment: ""))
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
        try await NotificationService.decide(state.reference, preview: state.preview, approve: approve)
        guard ticket == self.generation else { return }
        result = .dismiss
      } catch {
        guard ticket == self.generation else { return }
        self.extensionContext?.notificationActions = [self.review]
        self.refused(NSLocalizedString("Couldn’t confirm. Open MCPEmails to see what happened to it.", comment: ""))
      }
    }
  }
}
