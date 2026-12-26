import { type ComponentProps, type ReactNode, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ErrorOutline, ErrorText, rounded, useAir } from './Air';
import { Field } from './Field';
import { space } from './Touch';

type Props = Omit<ComponentProps<typeof Field>, 'style' | 'onFocus' | 'onBlur'> & {
  label: string;
  /** What is wrong with what was typed. */
  error?: string | null;
  /** What stands at the end of the field. */
  children?: ReactNode;
};

/** A field with its name above it, on the pages before a person is signed in. */
export function FormField({ label, error, children, ...props }: Props) {
  const air = useAir();
  const [focus, setFocus] = useState(false);
  return (
    <View style={styles.group}>
      <Text style={[styles.label, { color: focus ? air.blue : air.ink }]}>{label}</Text>
      <View style={[styles.field, { borderColor: focus ? air.blue : air.line, backgroundColor: air.paper }]}>
        <Field
          selectionColor={air.blue}
          accessibilityLabel={label}
          placeholderTextColor={air.body}
          autoCapitalize="none"
          autoCorrect={false}
          {...props}
          style={[styles.input, { color: air.ink }]}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
        />
        {children}
        {error && <ErrorOutline />}
      </View>
      <ErrorText field id="auth-notice" message={error} />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[8] },
  label: { fontSize: 15, fontWeight: '500', marginLeft: space[2] },
  field: { flexDirection: 'row', borderWidth: 1, ...rounded, overflow: 'hidden', alignItems: 'center' },
  input: { flex: 1, minHeight: 50, paddingLeft: 15, paddingRight: space[8], paddingVertical: space[12], fontSize: 17 },
});
