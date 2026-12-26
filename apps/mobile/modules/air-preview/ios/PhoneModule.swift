import AVFoundation
import ExpoModulesCore

public final class PhoneModule: Module {
  // Only touched on the main thread.
  private let contacts = ContactPicker()

  public func definition() -> ModuleDefinition {
    Name("Phone")
    // None in the simulator, where the system's camera screen would crash.
    Constant("camera") { AVCaptureDevice.default(for: .video) != nil }
    // The switch in Settings, which a date written for a region doesn't know of.
    Constant("hour24") { DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: .current)?.contains { "Hk".contains($0) } ?? false }
    AsyncFunction("pickEmailAsync") { (promise: Promise) in
      guard let page = self.appContext?.utilities?.currentViewController() else {
        return promise.reject("ERR_PHONE", "There is no page to open the contacts from.")
      }
      self.contacts.open(over: page) { promise.resolve($0) }
    }.runOnQueue(.main)
  }
}
