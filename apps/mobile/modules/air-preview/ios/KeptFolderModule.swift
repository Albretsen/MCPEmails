import ExpoModulesCore
import Foundation

// What the app keeps on this phone stays on it: iOS leaves the folder out of
// iCloud and out of every backup. The files in it are encrypted either way.
public final class KeptFolderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("KeptFolder")
    Function("exclude") { (folder: URL) in
      var place = folder
      var values = URLResourceValues()
      values.isExcludedFromBackup = true
      try place.setResourceValues(values)
    }
  }
}
