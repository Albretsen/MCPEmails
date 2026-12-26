import ExpoModulesCore
import UIKit

// The actions on a held app icon.
public final class ShortcutSubscriber: ExpoAppDelegateSubscriber {}

public final class ShortcutsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Shortcuts")
  }
}
