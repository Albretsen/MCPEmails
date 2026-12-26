import { AccessibilityInfo, Linking, Platform } from 'react-native';
import { t } from '../i18n/index.ts';
import { present } from '../onboarding/browser';
import { showAlert } from '../ui/alert';
import { haptic } from '../ui/haptics';
import { after, linkCard, type Choice, type Link } from './links.ts';
import { copy } from './native';

function copied(text: string) {
  copy(text);
  haptic.success();
  AccessibilityInfo.announceForAccessibility(t('Copied'));
}

let opened = 0;
/** links.ts decides what may be opened, and when the real address is shown first. */
export function follow(link: Link, choice: Choice) {
  const card = linkCard(link);
  const save = { text: card.copyLabel, style: 'quiet', onPress: () => copied(card.copy) } as const;
  async function open() {
    // The second tap of a double tap.
    if (Date.now() - opened < 1000) return;
    opened = Date.now();
    try {
      await (card.web ? present(card.url, 'browser') : Linking.openURL(card.url));
    } catch {
      showAlert(t('Couldn’t open this link'), t('You can copy it and open it somewhere else.'), [save, { text: t('Close'), style: 'cancel' }]);
    }
  }
  if (choice === 'hold') haptic.lift();
  switch (after(choice, link)) {
    case 'copy': return copied(card.copy);
    case 'open': return void open();
    default: showAlert(card.title, card.text || undefined, [
      ...(card.opens ? [{ text: t('Open'), onPress: () => { void open(); } }] : []),
      save, { text: t('Cancel'), style: 'cancel' },
    ]);
  }
}

// Android hands the new contact to its own app. On an iPhone it takes access to all of them.
const contacts = Platform.OS === 'android';
async function addContact(address: string) {
  try {
    const { Contact } = await import('expo-contacts');
    await Contact.presentCreateForm({ emails: [{ address }] });
  } catch {
    showAlert(t('Couldn’t open your contacts'), t('You can copy the address instead.'));
  }
}

/** A tap on a sender or recipient. */
export function showAddress(address: string) {
  haptic.select();
  showAlert(address, undefined, [
    { text: t('Copy address'), onPress: () => copied(address) },
    ...(contacts ? [{ text: t('Add to contacts'), style: 'quiet', onPress: () => { void addContact(address); } } as const] : []),
    { text: t('Cancel'), style: 'cancel' },
  ]);
}
