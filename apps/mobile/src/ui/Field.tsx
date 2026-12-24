import { type ComponentRef, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, TextInput, useWindowDimensions, type TextInputProps } from 'react-native';
import { lookOf, typing } from './typing.ts';

type Input = ComponentRef<typeof TextInput>;
type Props = Omit<TextInputProps, 'value' | 'defaultValue' | 'onChangeText'> & {
  value: string;
  onChangeText: (text: string) => void;
  ref?: Ref<Input>;
};

// A plain controlled TextInput gets its own text sent back on every render. A
// render that lands while someone types quickly, such as the one drawing the
// focus ring, then drops letters. Here the phone owns the text while typing,
// and only a change made by the app is written to the field.
//
// setNativeProps({ text }) is not used for that: React Native compares it with
// the text the field started with, so clearing a field that started empty did
// nothing. clear() is a direct command, and other text starts a new field.
export function Field({ value, onChangeText, ref, ...props }: Props) {
  const input = useRef<Input>(null);
  const [typed] = useState(() => typing(value));
  const [id, startOver] = useState(0);
  const { fontScale } = useWindowDimensions();
  useImperativeHandle(ref, () => input.current!, [id]);
  useEffect(() => {
    if (!typed.changedByApp(value)) return;
    if (value) startOver(last => last + 1);
    else input.current?.clear();
  }, [value, typed]);
  return <TextInput {...props} key={id} ref={input}
    defaultValue={typed.startWith(lookOf(StyleSheet.flatten(props.style), props.allowFontScaling, fontScale, id))}
    onChangeText={text => { typed.add(text); onChangeText(text); }} />;
}
