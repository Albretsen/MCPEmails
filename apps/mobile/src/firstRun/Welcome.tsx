import { t } from '../i18n/index.ts';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Action, useAir } from '../ui/Air';
import { JourneyChoice } from '../journey/JourneyChoice';
import { AccountLink, Sky } from './Sky';

type Props = { onStart: () => void; onRegister: () => void; onSignIn: () => void; onExit?: () => void };

export function Welcome({ onStart, onRegister, onSignIn, onExit }: Props) {
  const air = useAir();
  return (
    <Sky onExit={onExit}>
      <View accessible accessibilityLabel="MCPEmails" style={s.brand}>
        <Image accessible={false} style={s.mark}
          source={air.dark ? require('../ui/mark-dark.png') : require('../ui/mark.png')} />
        <Text style={[s.name, { color: air.ink }]}>MCPEmails</Text>
      </View>
      <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{t("Email in your AI app")}</Text>
      <Text style={[s.promise, { color: air.dark ? air.body : '#284767' }]}>
        {t("Connect your inbox to Claude, ChatGPT or another assistant. Ask it to find mail or draft replies. Review drafts here.")}</Text>
      <Action label={t("Try an example")} testID="welcome-start" onPress={onStart} />
      <View style={[s.secondary, { backgroundColor: air.dark ? '#ffffff11' : '#ffffff70' }]}>
        <Action secondary label={t("Create account")} testID="welcome-register" onPress={onRegister} />
      </View>
      <AccountLink testID="welcome-sign-in" onPress={onSignIn} />
      {!onExit && <JourneyChoice />}
    </Sky>
  );
}

const s = StyleSheet.create({
  secondary: { marginTop: 10, borderRadius: 42 },
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  mark: { width: 34, height: 34 },
  name: { fontSize: 22, fontWeight: '700', letterSpacing: -.95, flexShrink: 1 },
  title: { textAlign: 'center', fontSize: 33, fontWeight: '700', letterSpacing: -1.2, marginTop: 21 },
  promise: { textAlign: 'center', fontSize: 18, lineHeight: 26, marginTop: 10, marginBottom: 28 },
});
