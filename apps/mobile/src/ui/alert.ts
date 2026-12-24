import { Alert, type AlertButton } from 'react-native';

/**
 * An alert that Android's Back and a tap outside also close. That counts as its
 * Cancel button, so whatever waits for an answer gets one.
 */
export function showAlert(title: string, message?: string, buttons?: AlertButton[]) {
  const cancel = buttons?.find(button => button.style === 'cancel');
  Alert.alert(title, message, buttons, { cancelable: true, onDismiss: () => cancel?.onPress?.() });
}
