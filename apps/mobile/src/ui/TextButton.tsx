import { StyleSheet, Text } from 'react-native';
import { useAir } from './Air';
import { Touch } from './Touch';

/** A quiet choice below or beside the main one: only words. */
export function TextButton({ label, testID, onPress, disabled, expanded }: {
  label: string; testID: string; onPress: () => void; disabled?: boolean;
  /** For one that shows or hides more. */
  expanded?: boolean;
}) {
  const air = useAir();
  return <Touch accessibilityRole="button" testID={testID} disabled={disabled} onPress={onPress} style={s.button}
    accessibilityState={expanded === undefined ? undefined : { expanded }}>
    <Text style={[s.label, { color: air.blue }]}>{label}</Text>
  </Touch>;
}

const s = StyleSheet.create({
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
});
