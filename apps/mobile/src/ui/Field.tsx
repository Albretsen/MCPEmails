import { type ComponentRef, type Ref, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { TextInput, type TextInputProps } from 'react-native';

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
export function Field({ value, onChangeText, ref, ...props }: Props) {
  const input = useRef<Input>(null);
  const shown = useRef(value);
  const [initial] = useState(value);
  useImperativeHandle(ref, () => input.current!, []);
  useEffect(() => {
    if (value === shown.current) return;
    shown.current = value;
    input.current?.setNativeProps({ text: value });
  }, [value]);
  return <TextInput {...props} ref={input} defaultValue={initial}
    onChangeText={text => { shown.current = text; onChangeText(text); }} />;
}
