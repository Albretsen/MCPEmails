import { type ComponentRef, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { findLinks, type Found } from './links.ts';
import { described, TextFrame, textHeight, TextView } from './native';
import { follow } from './open';

/** Arabic or Hebrew text starts from the right, whatever language the app is in. */
export const fromRight = (text: string) => /^[^A-Za-z\u00c0-\u058f\u1100-\ufb1c]*[\u0590-\u08ff\ufb1d-\ufefc]/.test(text)
  && { textAlign: 'right', writingDirection: 'rtl' } as const;

type Look = { text: string; size: number; line: number; ink: string; blue: string; lines: number; id?: string; label?: string; links: Found[] };

/**
 * The words of an email, wherever the app shows them. Any word can be selected,
 * and links, email addresses and phone numbers can be tapped or held.
 * `lines`: cut off after this many. `label`: said before the text by a screen reader.
 */
export function MessageText({ text, size = 18, line = 27, color, lines = 0, id, label }: {
  text: string; size?: number; line?: number; color?: string; lines?: number; id?: string; label?: string;
}) {
  const air = useAttention();
  const links = useMemo(() => findLinks(text), [text]);
  const Words = TextView ? NativeText : PlainText;
  return <Words text={text} size={size} line={line} ink={color ?? air.ink} blue={air.blue} lines={lines} id={id} label={label} links={links} />;
}

/** How wide the last text was. The next one mostly is too, and then it has its height at once: a page that is built
 * again in front of somebody, after a save, would show a gap that closes. */
let usual = 0;

// iOS can only copy all of a `<Text selectable>`, so this is a text view of its own.
// It is given the height of its text before the first frame, so nothing around it moves.
function NativeText({ text, size, line, ink, blue, lines, id, label, links }: Look) {
  const { fontScale } = useWindowDimensions();
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [width, setWidth] = useState(usual);
  const fit = (wide: number) => { setWidth(wide); usual = wide || usual; };
  useLayoutEffect(() => { fit(frame.current!.getBoundingClientRect().width); }, []);
  const look = { size: size * fontScale, line: line * fontScale, right: !!fromRight(text), lines };
  const room = useMemo(() => ({ height: width ? textHeight!(text, width, look.size, look.line, look.right, lines) : 0 }),
    [text, width, look.size, look.line, look.right, lines]);
  // What the view itself says it needs, should that ever be something else.
  const [real, setReal] = useState<{ room?: typeof room; height: number }>({ height: 0 });
  const places = useMemo(() => links.map(link => ({ start: link.start, end: link.end, ...described(link) })), [links]);
  return <View ref={frame} onLayout={({ nativeEvent }) => fit(nativeEvent.layout.width)}>
    {!!width && TextView && <TextView testID={id} style={{ height: real.room === room ? real.height : room.height }}
      text={text} label={label} links={places} {...look} ink={ink} blue={blue}
      onHeight={({ nativeEvent }) => setReal({ room, height: nativeEvent.height })}
      onLink={({ nativeEvent }) => { if (links[nativeEvent.index]) follow(links[nativeEvent.index], nativeEvent.action); }} />}
  </View>;
}

function PlainText({ text, size, line, ink, blue, lines, id, label, links }: Look) {
  // Each link is an element of its own here. Beyond this many the text is a list that nobody taps through.
  const tapped = useMemo(() => links.slice(0, 500), [links]);
  const parts: ReactNode[] = [];
  let at = 0;
  for (const link of tapped) {
    parts.push(text.slice(at, link.start), <Text key={link.start} accessibilityRole="link" style={{ color: blue, textDecorationLine: 'underline' }}
      onPress={() => follow(link, 'tap')} onLongPress={() => follow(link, 'hold')}>{text.slice(link.start, link.end)}</Text>);
    at = link.end;
  }
  const words = <Text testID={id} selectable numberOfLines={lines || undefined} accessibilityLabel={label && label + ', ' + text}
    style={[{ fontSize: size, lineHeight: line, color: ink }, fromRight(text)]}>{parts}{text.slice(at)}</Text>;
  return TextFrame ? <TextFrame links={tapped.map(({ start, end }) => ({ start, end }))}>{words}</TextFrame> : words;
}
