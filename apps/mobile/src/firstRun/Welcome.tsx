import { t } from '../i18n/index.ts';
import { StyleSheet, View } from 'react-native';
import { Action, useAir } from '../ui/Air';
import { Brand } from '../ui/Brand';
import { SKY_PAGE } from '../ui/skyLayout.ts';
import { Sentence, Words } from '../ui/Words';
import { JourneyChoice } from '../journey/JourneyChoice';
import { AccountLink, Sky } from './Sky';

type Props = { onStart: () => void; onRegister: () => void; onSignIn: () => void; onExit?: () => void };

export function Welcome({ onStart, onRegister, onSignIn, onExit }: Props) {
  const air = useAir(true);
  return (
    <Sky onExit={onExit}>
      <Brand color={air.ink} />
      <Words beside={48} page={SKY_PAGE} accessibilityRole="header" style={[s.title, { color: air.ink }]}>{t("Email in your AI app")}</Words>
      <Sentence style={[s.promise, { color: air.body }]}>
        {t("Connect your inbox to Claude, ChatGPT or another assistant. Ask it to find emails or write replies. You approve what goes out here.")}</Sentence>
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
  title: { textAlign: 'center', fontSize: 33, fontWeight: '700', letterSpacing: -1.2, marginTop: 21 },
  promise: { textAlign: 'center', fontSize: 18, lineHeight: 26, marginTop: 10, marginBottom: 28 },
});
