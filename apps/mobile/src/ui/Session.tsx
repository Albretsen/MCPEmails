import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, StyleSheet, Switch, Text, View } from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { ArrivalCheck, useArrival } from './Arrival';
import { Action, ErrorText, Heading, Page, rounded, useAir } from './Air';

export function Session({ auth, reducedMotion, play }: {
  auth: ReturnType<typeof useAuth>;
  reducedMotion: boolean;
  play: () => () => void;
}) {
  const clock = useArrival(auth, reducedMotion, play);
  const air = useAir();
  const { status, biometric, lockEnabled } = auth;
  const unlocking = status === 'unlocking';
  const offline = status === 'offline';

  if (status === 'restoring' || status === 'signingOut') {
    return (
      <Page testLogin={auth.automatic} environment={auth.environment} arrival={null}>
        <ActivityIndicator color={air.blue} />
        <Text accessibilityLiveRegion="polite" style={[styles.progress, { color: air.body }]}>
          {status === 'restoring' ? 'Checking session…' : 'Signing out…'}
        </Text>
      </Page>
    );
  }

  return (
    <Page testLogin={auth.automatic} environment={auth.environment} arrival={status === 'signedIn' ? clock : null}>
      {status === 'signedIn' ? (
        <>
          <ArrivalCheck clock={clock} dark={air.dark} />
          <Heading title="You’re signed in" detail={auth.email} />
          {(biometric || lockEnabled) && (
            <View style={[styles.preference, { backgroundColor: air.wash }]}>
              <Text style={[styles.label, { color: air.ink }]}>Unlock with {biometric ?? 'device security'}</Text>
              <Switch
                testID="lock-toggle"
                accessibilityLabel={`Unlock with ${biometric ?? 'device security'}`}
                value={lockEnabled}
                onValueChange={auth.setLockEnabled}
              />
            </View>
          )}
          <ErrorText message={auth.error} />
        </>
      ) : (
        <>
          <SymbolView
            name={offline ? { ios: 'wifi.slash', android: 'wifi_off' } : { ios: 'lock.fill', android: 'lock' }}
            size={40} tintColor={air.blue} style={styles.icon}
          />
          <Heading title={offline ? 'Can’t connect' : 'Welcome back'} />
          <ErrorText message={auth.error} />
          <Action
            testID={offline ? 'retry' : 'unlock'}
            label={offline ? 'Try again' : unlocking ? 'Unlocking…' : 'Unlock'}
            onPress={offline ? auth.retry : auth.unlock}
            busy={unlocking}
          />
        </>
      )}
      <Action label="Sign out" testID="sign-out" secondary disabled={unlocking} onPress={auth.signOut} />
    </Page>
  );
}

const styles = StyleSheet.create({
  progress: { fontSize: 17, textAlign: 'center' },
  icon: { alignSelf: 'center' },
  preference: { flexDirection: 'row', alignItems: 'center', ...rounded, padding: 16, gap: 12 },
  label: { flex: 1, fontSize: 17, fontWeight: '500' },
});
