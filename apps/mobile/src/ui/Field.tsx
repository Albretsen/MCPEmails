import { type ComponentRef, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, TextInput, useWindowDimensions, type TextInputProps } from 'react-native';
import { lookOf, typing } from './typing.ts';

type Input = ComponentRef<typeof TextInput>;
type Props = Omit<TextInputProps, 'value' | 'defaultValue' | 'onChangeText'> & {
  value: string;
  onChangeText: (text: string) => void;
  /** Counts up when the app takes what was typed out of the field. `value` can then be the same as before. */
  taken?: number;
  ref?: Ref<Input>;
};

// A plain controlled TextInput gets its own text sent back on every render. A
// render that lands while someone types quickly, such as the one drawing the
// focus ring, then drops letters. Here the phone owns the text while typing,
// and only a change made by the app is written to the field.
//
// setNativeProps({ text }) is not used for that: React Native compares it with
// the text the field started with, so clearing a field that started empty did
// nothing. Other text starts a new field, and so does clearing one that nobody
// types in. A field in use keeps its focus: clear() empties it, and the text it
// started with goes too. Android would otherwise write that text back with the
// next layout when nothing was typed since (its count of typed text is still 0).
export function Field({ value, onChangeText, taken, ref, ...props }: Props) {
  const input = useRef<Input>(null);
  const [typed] = useState(() => typing(value));
  const [id, startOver] = useState(0);
  const [cleared, clear] = useState(0);
  const { fontScale } = useWindowDimensions();
  useImperativeHandle(ref, () => input.current!, [id]);
  useEffect(() => {
    if (!typed.changedByApp(value)) return;
    if (value || !input.current?.isFocused()) return startOver(last => last + 1);
    input.current.clear();
    clear(last => last + 1);
  }, [value, typed, taken]);
  // Without rejectResponderTermination={false} an iPhone field keeps the touch when the page
  // starts to scroll under the finger, takes the end of that scroll for a tap and opens the keyboard.
  return <TextInput rejectResponderTermination={false} {...props} key={id} ref={input}
    defaultValue={typed.startWith(lookOf(StyleSheet.flatten(props.style), props.allowFontScaling, fontScale, id, cleared))}
    // An emptied field must not take the focus back from the one it went to.
    autoFocus={props.autoFocus && !(id && !value)}
    onChangeText={text => { typed.add(text); onChangeText(text); }} />;
}
