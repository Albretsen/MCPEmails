import ContactsUI
import UIKit

/// The phone's own list of people. It runs outside the app, which learns the one address that was chosen and nothing
/// else, so it needs no access to contacts.
final class ContactPicker: NSObject, CNContactPickerDelegate, UIAdaptivePresentationControllerDelegate {
  private var answer: ((String?) -> Void)?

  func open(over parent: UIViewController, answer: @escaping (String?) -> Void) {
    finish(nil)
    self.answer = answer
    let picker = CNContactPickerViewController()
    picker.delegate = self
    // Nobody without an address. One with a single address is chosen at once, and for more the phone asks which.
    picker.displayedPropertyKeys = [CNContactEmailAddressesKey]
    picker.predicateForEnablingContact = NSPredicate(format: "emailAddresses.@count > 0")
    picker.predicateForSelectionOfContact = NSPredicate(format: "emailAddresses.@count == 1")
    parent.present(picker, animated: true)
    picker.presentationController?.delegate = self
  }

  func contactPicker(_ picker: CNContactPickerViewController, didSelect contact: CNContact) {
    finish(contact.emailAddresses.first.map { $0.value as String })
  }

  func contactPicker(_ picker: CNContactPickerViewController, didSelect contactProperty: CNContactProperty) {
    finish(contactProperty.value as? String)
  }

  func contactPickerDidCancel(_ picker: CNContactPickerViewController) { finish(nil) }

  // Swiped away.
  func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { finish(nil) }

  private func finish(_ address: String?) {
    let last = answer
    answer = nil
    last?(address)
  }
}
