import { useState, useSyncExternalStore } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { useAir } from '../ui/Air';
import { available, observeChoice, setChoice, sharing } from './events';

export function JourneyChoice({ settings = false }: { settings?: boolean }) {
  const air = useAir();
  const enabled = useSyncExternalStore(observeChoice, sharing);
  const [expanded, expand] = useState(false);
  if (!available || (settings && !enabled)) return null;
  return <View style={{ paddingHorizontal: 12, paddingVertical: 6 }}>
    {!settings && !enabled && !expanded ?
      <Pressable accessibilityRole="button" onPress={() => expand(true)} testID="setup-privacy"
        style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={{ textAlign: 'center', fontSize: 15, color: air.body }}>Optional setup statistics · Off</Text>
      </Pressable> : <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
        <Text style={{ flex: 1, fontSize: 16, fontWeight: '600', color: air.ink }}>Share setup statistics</Text>
        <Switch accessibilityLabel="Share setup statistics" testID="share-setup" value={enabled} onValueChange={setChoice} />
      </View>
      <Text style={{ fontSize: 14, lineHeight: 20, color: air.body }}>
        Optional. Help MCPEmails improve setup by sharing your platform, first example choice, steps reached and time ranges this session. No email content or account ID. Turn off here or in Settings.
      </Text>
    </>}
  </View>;
}
