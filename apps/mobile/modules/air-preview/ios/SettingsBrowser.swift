import ExpoModulesCore
import SafariServices

// The initial HTTPS redirect is observed directly on this Safari controller.
// No URL-scheme callback, WebView cookie access or shared sign-in session.
final class SettingsBrowser: NSObject, SFSafariViewControllerDelegate, UIAdaptivePresentationControllerDelegate {
#if MCPEMAILS_PRODUCTION
  private static let endpoint = "https://mcpemails.com/api/mobile/handoff"
#else
  private static let endpoint = "https://staging.mcpemails.com/api/mobile/handoff"
#endif
  private var controller: SFSafariViewController?
  private var challenge: Promise?
  private var dismissal: Promise?
  private var ticket: String?

  func open(_ value: String, from presenter: UIViewController?, promise: Promise) {
    guard controller == nil, let presenter, presenter.viewIfLoaded?.window != nil,
          presenter.presentedViewController == nil, !presenter.isBeingDismissed,
          UIApplication.shared.applicationState == .active,
          value.range(of: #"^[a-zA-Z]+\.\d{13}\.[\w-]{22}\.[\w-]{43}\.[\w-]{43}\z"#,
                      options: .regularExpression) != nil,
          let url = URL(string: Self.endpoint + "?launch=" + value) else {
      promise.resolve("")
      return
    }
    let safari = SFSafariViewController(url: url)
    safari.delegate = self
    controller = safari
    ticket = value
    challenge = promise
    presenter.present(safari, animated: true)
    safari.presentationController?.delegate = self
    DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self, weak safari] in
      guard let self, let safari, self.controller === safari, self.challenge != nil else { return }
      self.finish(dismiss: true)
    }
  }

  func wait(_ value: String, promise: Promise) {
    guard ticket == value, dismissal == nil else { promise.resolve(false); return }
    dismissal = promise
  }

  func background() {
    if controller != nil { finish(dismiss: true) }
  }

  func cancel(_ value: String) {
    if ticket == value { finish(dismiss: true) }
  }

  /// Cookies, storage and cache of every page the app has shown, here and elsewhere in the app. Safari has its own,
  /// which no app can clear. A page that is open here would write its cookies again, so it goes first.
  func forgetWebsites() {
    let clear = { SFSafariViewController.DataStore.default.clearWebsiteData(completionHandler: nil) }
    if controller == nil { clear() } else { finish(dismiss: true, then: clear) }
  }

  private func finish(dismiss: Bool, then: (() -> Void)? = nil) {
    let current = controller
    controller = nil
    ticket = nil
    current?.delegate = nil
    current?.presentationController?.delegate = nil
    if dismiss { current?.dismiss(animated: UIApplication.shared.applicationState == .active, completion: then) }
    challenge?.resolve("")
    challenge = nil
    dismissal?.resolve(!dismiss)
    dismissal = nil
  }

  func safariViewController(_ controller: SFSafariViewController, initialLoadDidRedirectTo url: URL) {
    guard self.controller === controller, let ticket, let challenge else { return }
    let prefix = Self.endpoint + "/challenge/" + ticket + "."
    guard UIApplication.shared.applicationState == .active, url.absoluteString.hasPrefix(prefix) else {
      finish(dismiss: true)
      return
    }
    let proof = String(url.absoluteString.dropFirst(prefix.count))
    guard proof.range(of: #"^[a-zA-Z0-9_-]{43}\z"#, options: .regularExpression) != nil else {
      finish(dismiss: true)
      return
    }
    self.challenge = nil
    challenge.resolve(proof)
  }

  func safariViewController(_ controller: SFSafariViewController, didCompleteInitialLoad success: Bool) {
    if self.controller === controller && !success { finish(dismiss: true) }
  }

  func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
    if self.controller === controller { finish(dismiss: false) }
  }

  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) {
    if presentationController.presentedViewController === controller { finish(dismiss: false) }
  }
}
