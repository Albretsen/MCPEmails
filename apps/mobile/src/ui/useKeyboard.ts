import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/** How much of the screen's lower edge the keyboard covers. */
export function useKeyboard() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', event => {
      if (ios) Keyboard.scheduleLayoutAnimation(event);
      setHeight(event.endCoordinates.height);
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', event => {
      if (ios) Keyboard.scheduleLayoutAnimation(event);
      setHeight(0);
    });
    return () => { show.remove(); hide.remove(); };
  }, []);
  return height;
}
