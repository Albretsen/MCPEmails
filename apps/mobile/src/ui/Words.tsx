import type { ComponentProps } from 'react';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';
import { PAGE } from './bars.ts';
import { breakable, growth, together } from './scale.ts';
import { SKY_PAGE } from './skyLayout.ts';

/** A title, a label or a line of a row, whose words stay whole. It stops growing with the phone's text size once its longest
 * word is as wide as a line, and an address goes on below at its @ or after a dot. Text that can be copied is a plain `Text`.
 * `beside`: how much of the screen's width isn't there for it. `page`: how wide the page is at most, with its margins.
 * `most`: how much it grows at most, where something beside it matters more. */
export function Words({ children, beside, page = PAGE, most = Infinity, ...props }: Omit<ComponentProps<typeof Text>, 'children' | 'selectable' | 'maxFontSizeMultiplier'> & {
  children: string; beside: number; page?: number; most?: number;
}) {
  const { width } = useWindowDimensions();
  const text = breakable(children);
  const { fontSize = 17 } = StyleSheet.flatten(props.style) ?? {};
  return <Text maxFontSizeMultiplier={Math.min(most, growth(text, fontSize, Math.min(width, page) - beside))}
    accessibilityLabel={text === children ? undefined : children} {...props}>{text}</Text>;
}

/** For a text of the app that can take more than one line: a short last word isn't left alone on the last one, as in the phone's own apps. */
export function useEvenLines() {
  const { width, fontScale } = useWindowDimensions();
  return (text: string, size: number) => together(text, Math.min(width, SKY_PAGE) / 2 / size / fontScale);
}

/** A sentence of the app: below a title, or a note. */
export function Sentence({ children, ...props }: Omit<ComponentProps<typeof Text>, 'children' | 'selectable'> & { children: string }) {
  const even = useEvenLines();
  return <Text {...props}>{even(children, StyleSheet.flatten(props.style)?.fontSize ?? 17)}</Text>;
}
