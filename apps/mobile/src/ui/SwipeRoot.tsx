import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';

/** Belongs once in the app's root. A swipe ends the press under it through something that the library puts on the root,
 * and on the iPhone it does that only for a gesture that is on screen when it is made. After a start on another page,
 * or from a notification, the rows are made behind that page: a swipe would then open the row as well. */
export function SwipeRoot() {
  const none = usePanGesture({ enabled: false });
  return <GestureDetector gesture={none}><View collapsable={false} pointerEvents="none" accessible={false} style={s.none} /></GestureDetector>;
}

const s = StyleSheet.create({ none: { position: 'absolute', width: 0, height: 0 } });
