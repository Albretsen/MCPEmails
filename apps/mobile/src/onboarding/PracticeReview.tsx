import { Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { Page, Section, Row } from '../settings/Rows';
import { Action } from '../ui/Air';

// Deliberately no live mailbox, request ID, or decision transport.
export function PracticeReview({ cancel, reject }: { cancel: () => void; reject: () => void }) {
  const air = useAttention();
  return <Page id="practice-review">
    <View style={{ gap: 8 }}>
      <Text style={{ color: air.blue, fontSize: 16, fontWeight: '600' }}>Practice only · No email will be sent</Text>
      <Text accessibilityRole="header" style={{ color: air.ink, fontSize: 28, fontWeight: '700' }}>Friday’s design review</Text>
    </View>
    <Section>
      <Row title="From" detail="alex@example.com" />
      <Row title="To" detail="sam@example.com" />
      <Text style={{ color: air.ink, padding: 16, fontSize: 17, lineHeight: 24 }}>Hi Sam, can we move Friday’s design review to 3 pm?</Text>
    </Section>
    <Text style={{ color: air.body, fontSize: 16, lineHeight: 22 }}>
      You’re busy at 3 pm. Reject this reply to stop it and see the result in Recent activity.
    </Text>
    <View style={{ gap: 8 }}>
      <Action testID="practice-reject" label="Reject sample" onPress={reject} />
      <Action secondary testID="practice-cancel" label="Back to setup" onPress={cancel} />
    </View>
  </Page>;
}
