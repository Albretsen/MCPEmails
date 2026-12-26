import { type ComponentRef, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useInlineControls } from '../approval/ReviewControls';
import { feedback, useAttention } from '../attention/theme';
import { useReducedMotion } from '../ui/Motion';
import { iconScale } from '../ui/scale.ts';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import { Sentence, Words } from '../ui/Words';
import { leftOut, page } from './document.ts';
import { exchange, offer, start } from './exchange.ts';
import type { Formatted, LoadFormatted } from './formatted.ts';
import { MessageText } from './MessageText';
import { described, WebView } from './native';
import { follow } from './open';

/** What an email says, and how it looks to who gets it when it has formatting.
 * `formatted`: true while the page can't ask for that yet. Its place is kept.
 * `version`: of an email that can get another one while it is on screen. */
export function MessageBody({ text, formatted, version }: { text: string; formatted?: LoadFormatted | true; version?: string }) {
  if (!formatted || !WebView) return <MessageText text={text} />;
  // Other words are another email. They never stand beside the look of the one before.
  return <Both key={text} text={text} load={formatted === true ? undefined : formatted} version={version} />;
}

/** Longer than this after it opened, somebody is reading. */
const early = 2000;
/** The email is on the phone by then. A page that takes this long to be drawn never will be. */
const drawing = 10_000;

function Both({ text, load, version }: { text: string; load?: LoadFormatted; version?: string }) {
  const air = useAttention();
  const { fontScale } = useWindowDimensions();
  const inline = useInlineControls();
  const reduced = useReducedMotion();
  const [now, step] = useReducer(exchange, start);
  const [formatted, setFormatted] = useState<Formatted>();
  const [height, setHeight] = useState(0);
  const latest = useRef(load);
  useLayoutEffect(() => { latest.current = load; });
  const waits = now.look === 'waiting';

  // Another version with the same words is asked for behind the one on screen. Mostly only
  // its recipients were changed, and then nothing is drawn again.
  useEffect(() => {
    if (!latest.current) return;
    const controller = new AbortController();
    void latest.current(controller.signal).then(
      answer => { if (!controller.signal.aborted) { setFormatted(answer ?? undefined); if (!answer) step('none'); } },
      () => { if (!controller.signal.aborted) step('failed'); });
    return () => controller.abort();
  }, [now.tries, !load, version]);
  function press() {
    feedback();
    // A page that couldn't be drawn is not tried a second time.
    if (now.look === 'failed') { setFormatted(undefined); setHeight(0); }
    step('press');
  }
  useEffect(() => {
    if (!formatted || !waits) return;
    const timer = setTimeout(() => step('failed'), drawing);
    return () => clearTimeout(timer);
  }, [formatted, waits]);
  const line = offer(now);
  useEffect(() => { if (now.look === 'failed' && now.asked) AccessibilityInfo.announceForAccessibility(line); }, [now.look, now.asked, line]);

  // Whether an exchange could take words away from somebody, or move something under a finger.
  const frame = useRef<ComponentRef<typeof View>>(null);
  const opened = useRef({ at: 0, top: 0, touched: false, read: true });
  const top = () => frame.current?.getBoundingClientRect().top ?? 0;
  useLayoutEffect(() => { opened.current = { ...opened.current, at: Date.now(), top: top() }; }, []);
  useEffect(() => { void AccessibilityInfo.isScreenReaderEnabled().then(on => { opened.current.read = on; }, () => {}); }, []);
  const calm = () => {
    const { at, top: first, touched, read } = opened.current;
    // With buttons in the page, they lie below the message and would move with it.
    return !inline && !touched && !read && Date.now() - at < early && first > 0 && Math.abs(top() - first) < 1;
  };

  const drawn = useMemo(() => formatted && page(formatted, { ...air, scale: fontScale }), [formatted, air.dark, fontScale]);
  const said = useMemo(() => drawn?.links.map(described), [drawn]);
  const looks = now.shows === 'look';
  // Android draws a web view at once or not at all.
  const fades = Platform.OS === 'ios' && !reduced;
  const depth = useSharedValue(0);
  useEffect(() => { depth.value = looks ? withTiming(1, { duration: 180 }) : 0; }, [looks, depth]);
  const fade = useAnimatedStyle(() => ({ opacity: depth.value }));

  return <View ref={frame} onTouchStart={() => { opened.current.touched = true; }}>
    <Touch testID="show-formatting" accessibilityRole={now.look === 'none' ? 'text' : 'button'} accessibilityState={{ busy: waits && now.asked }}
      disabled={!load || now.look === 'none'} onPress={press} style={s.offer}>
      <View style={{ width: 20 * iconScale(fontScale), alignItems: 'center' }}>{waits && now.asked ? <ActivityIndicator size="small" color={air.blue} />
        : <SymbolView name={looks ? { ios: 'text.alignleft', android: 'notes' } : { ios: 'textformat', android: 'match_case' }}
          size={18} tintColor={now.look === 'none' ? air.muted : air.blue} />}</View>
      <Words beside={80} style={[s.label, { color: now.look === 'none' ? air.muted : air.blue }]}>{line}</Words>
    </Touch>
    {!looks && <MessageText text={text} />}
    {/* Drawn out of sight first, and kept: going back and forth takes no time. On the iPhone it is here from the
        beginning, still empty: what draws it takes as long to start as the server to answer. */}
    {WebView && (drawn || Platform.OS === 'ios' && waits) && now.look !== 'failed' && <Animated.View pointerEvents={looks ? 'auto' : 'none'} accessibilityElementsHidden={!looks}
      importantForAccessibility={looks ? 'auto' : 'no-hide-descendants'} style={[looks ? s.look : s.behind, fades && fade]}>
      {looks && !!formatted?.before && <MessageText text={formatted.before} />}
      <WebView testID={looks ? 'formatted-message' : undefined} html={drawn ? drawn.html : ''} {...Platform.OS === 'ios' ? { links: said ?? [] } : {}}
        style={{ height: looks ? height : 1 }}
        onLink={({ nativeEvent }) => { const link = drawn?.links[nativeEvent.index]; if (link) follow(link, nativeEvent.action); }}
        onReady={({ nativeEvent }) => { setHeight(nativeEvent.height); step(calm() ? 'early' : 'late'); }}
        onFail={() => step('failed')} />
      {looks && formatted && leftOut(formatted).map(line => <Sentence key={line} style={[s.note, { color: air.muted }]}>{line}</Sentence>)}
      {looks && !!formatted?.after && <MessageText text={formatted.after} />}
    </Animated.View>}
  </View>;
}

const s = StyleSheet.create({
  offer: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space[8], marginTop: -space[12], marginBottom: space[4] },
  label: { flexShrink: 1, fontSize: 16, fontWeight: '500' },
  look: { gap: space[16] },
  // As wide as it will be, so it is drawn at the right size.
  behind: { position: 'absolute', left: 0, right: 0, top: 0, height: 1, overflow: 'hidden', opacity: 0 },
  note: { fontSize: 14, lineHeight: 20 },
});
