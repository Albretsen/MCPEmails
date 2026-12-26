import type { ComponentProps } from 'react';
import { StyleSheet, Text, useWindowDimensions } from 'react-native';
import { COLUMN } from './bars.ts';
import { breakable, growth } from './scale.ts';

/** A title, a label or a line of a row, whose words stay whole. It stops growing with the phone's text size once its longest
 * word is as wide as a line, and an address goes on below at its @ or after a dot. Text that can be copied is a plain `Text`.
 * `beside`: how much of the screen's width isn't there for it. `page`: how wide the page is at most, with its margins. */
export function Words({ children, beside, page = COLUMN + 40, ...props }: Omit<ComponentProps<typeof Text>, 'children' | 'selectable'> & {
  children: string; beside: number; page?: number;
}) {
  const { width } = useWindowDimensions();
  const text = breakable(children);
  const { fontSize = 17 } = StyleSheet.flatten(props.style) ?? {};
  return <Text maxFontSizeMultiplier={growth(text, fontSize, Math.min(width, page) - beside)}
    accessibilityLabel={text === children ? undefined : children} {...props}>{text}</Text>;
}
