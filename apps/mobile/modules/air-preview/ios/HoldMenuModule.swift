import ExpoModulesCore
import UIKit

// The system's own menu on a held row. See src/ui/RowActions.tsx.
public final class HoldMenuModule: Module {
  public func definition() -> ModuleDefinition {
    Name("HoldMenu")

    // An older build has the module without the view.
    Constant("ready") { true }

    View(HoldMenuView.self) {
      Events("onPick")

      Prop("items") { (view: HoldMenuView, items: [HoldMenuItem]) in
        view.items = items
      }

      Prop("radius") { (view: HoldMenuView, radius: Double) in
        view.radius = radius
      }
    }
  }
}

struct HoldMenuItem: Record {
  @Field var id = ""
  @Field var label = ""
  @Field var icon = ""
  // Something is lost with it. Red, and always the last.
  @Field var red = false
  // It takes the row away. That waits until the menu has put the row back.
  @Field var moves = false
}

final class HoldMenuView: ExpoView, UIContextMenuInteractionDelegate {
  var items: [HoldMenuItem] = []
  var radius = 0.0
  let onPick = EventDispatcher()
  private var showing = false
  private var picked: String?

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addInteraction(UIContextMenuInteraction(delegate: self))
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction,
                              configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
    let items = items
    guard !items.isEmpty else { return nil }
    let configuration = UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
      let action = { (item: HoldMenuItem) in
        UIAction(title: item.label, image: UIImage(systemName: item.icon), attributes: item.red ? .destructive : []) { _ in
          self?.pick(item)
        }
      }
      let red = items.filter { $0.red }.map(action)
      return UIMenu(children: items.filter { !$0.red }.map(action)
        + (red.isEmpty ? [] : [UIMenu(options: .displayInline, children: red)]))
    }
    // Also when the menu opens above the finger.
    configuration.preferredMenuElementOrder = .fixed
    return configuration
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration,
                              highlightPreviewForItemWithIdentifier identifier: NSCopying) -> UITargetedPreview? {
    lifted()
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration,
                              dismissalPreviewForItemWithIdentifier identifier: NSCopying) -> UITargetedPreview? {
    lifted()
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction,
                              willDisplayMenuFor configuration: UIContextMenuConfiguration,
                              animator: UIContextMenuInteractionAnimating?) {
    showing = true
    cancelTouches()
  }

  func contextMenuInteraction(_ interaction: UIContextMenuInteraction,
                              willEndFor configuration: UIContextMenuConfiguration,
                              animator: UIContextMenuInteractionAnimating?) {
    guard let animator else { return closed() }
    animator.addCompletion { [weak self] in self?.closed() }
  }

  private func pick(_ item: HoldMenuItem) {
    if showing && item.moves {
      picked = item.id
    } else {
      onPick(["id": item.id])
    }
  }

  private func closed() {
    showing = false
    guard let id = picked else { return }
    picked = nil
    onPick(["id": id])
  }

  // The row itself, with the corners of a card also when it is one of many in a card.
  private func lifted() -> UITargetedPreview? {
    guard window != nil else { return nil }
    let look = UIPreviewParameters()
    look.backgroundColor = .clear
    look.visiblePath = UIBezierPath(roundedRect: bounds, cornerRadius: radius)
    return UITargetedPreview(view: self, parameters: look)
  }

  // React Native reads touches on its own and would press the row when the finger lifts.
  // Turning its recognizer off and on again is how it is told that the touch is over.
  private func cancelTouches() {
    var view = superview
    while let current = view {
      for recognizer in current.gestureRecognizers ?? []
      where NSStringFromClass(type(of: recognizer)) == "RCTSurfaceTouchHandler" {
        recognizer.isEnabled = false
        recognizer.isEnabled = true
      }
      view = current.superview
    }
  }
}
