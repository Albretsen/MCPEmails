import ExpoModulesCore
import UIKit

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

// iOS writes an answer that doesn't forbid it into a file of its own, not encrypted and together with its request. For a
// sign-in that is the password. The app needs no answer twice, so nothing is written, and what an earlier version left
// goes. Before React Native starts, because each connection takes the cache there is when it is made.
public final class AnswerSubscriber: ExpoAppDelegateSubscriber {
  public func application(_ application: UIApplication,
    willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
    URLCache.shared = URLCache(memoryCapacity: 0, diskCapacity: 0)
    if let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first, let id = Bundle.main.bundleIdentifier {
      let folder = caches.appendingPathComponent(id, isDirectory: true)
      for name in ["Cache.db", "Cache.db-wal", "Cache.db-shm", "fsCachedData"] {
        try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
      }
    }
    return true
  }
}
