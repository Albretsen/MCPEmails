import { StyleSheet } from 'react-native';
import { useAir } from './Air';
import { Touch } from './Touch';
import { Words } from './Words';

/** A quiet choice below or beside the main one: only words. */
export function TextButton({ label, testID, onPress, disabled, expanded }: {
  label: string; testID: string; onPress: () => void; disabled?: boolean;
  /** For one that shows or hides more. */
  expanded?: boolean;
}) {
  const air = useAir();
  return <Touch accessibilityRole="button" testID={testID} disabled={disabled} onPress={onPress} style={s.button}
    accessibilityState={expanded === undefined ? undefined : { expanded }}>
    <Words beside={48} style={[s.label, { color: air.blue }]}>{label}</Words>
  </Touch>;
}

const s = StyleSheet.create({
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
});
