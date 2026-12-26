import { Text, View } from 'react-native';
import { panel, useAttention } from '../attention/theme';
import { t } from '../i18n/index';
import { SymbolView } from '../ui/Symbol';
import { space } from '../ui/Touch';
import { Words } from '../ui/Words';

// The same words as the web review (approvals.senderWarning). A reason this
// build does not know still says the sender could not be verified.
export function SenderWarning({ reason }: { reason?: string }) {
  const air = useAttention();
  if (!reason) return null;
  return <View testID="sender-warning" accessible accessibilityRole="alert"
    style={[panel, { flexDirection: 'row', gap: space[12], padding: space[16], backgroundColor: air.amberWash }]}>
    <SymbolView name={{ ios: 'exclamationmark.triangle', android: 'warning' }} size={22} tintColor={air.amber} />
    <View style={{ flex: 1, gap: 4 }}>
      <Words beside={120} style={{ color: air.amber, fontSize: 17, fontWeight: '600' }}>{t('Check the sender before you approve')}</Words>
      <Text style={{ color: air.ink, fontSize: 16, lineHeight: 22 }}>{reason === 'sender_failed'
        ? t('This email failed the checks that show who sent it, so it may not be from who it says. Check it carefully before you approve.')
        : t('The sender couldn’t be verified, so this email may not be from who it says. Check it before you approve.')}</Text>
    </View>
  </View>;
}
