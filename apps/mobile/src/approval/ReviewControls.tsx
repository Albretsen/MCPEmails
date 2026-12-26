import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { bottomRoom, fill, MainFill } from '../ui/Air';
import { docks, isLow, PAGE } from '../ui/bars.ts';
import { Touch, space } from '../ui/Touch';
import type { Draft } from './fixture';

/** Whether the buttons are at the end of the page instead of the bottom of the screen. `typing`: the keyboard is up. */
export function useInlineControls(typing = false) {
  const { height, fontScale } = useWindowDimensions();
  return !docks({ height, fontScale, typing });
}

export function approvalLabel(draft?: Draft, noDelivery?: boolean) {
  return draft?.scheduled ? t('Approve schedule') : noDelivery ? t('Approve') : t('Approve & send');
}

export function DeliveryNote({ simulation }: { simulation: boolean }) {
  const air = useAttention();
  return <Text style={[s.note, { color: air.muted }]}>
    {simulation ? t('Preview only · No email will be sent') : t('Staging · No email will be sent')}
  </Text>;
}

// The preview has no action handlers or automation targets. Measure the same
// labels even behind the placeholders so large text gets the right footprint.
export function PreviewControls({ draft, noDelivery, choice }: {
  draft?: Draft; noDelivery?: boolean; choice?: 'APPROVE' | 'REJECT';
}) {
  return <ReviewControls approval={approvalLabel(draft, noDelivery)} choice={choice} busy skeleton={!draft}>
    {noDelivery && <DeliveryNote simulation={false} />}
  </ReviewControls>;
}

/** `decline` and `ids` are for another decision than an approval. A missing action has no button. */
export function ReviewControls({ approval, choice, busy, blocked, spinning, skeleton, actions, children, decline, ids, typing }: {
  /** The keyboard is up. The page gives it to `useInlineControls` too. */ typing?: boolean;
  decline?: string; ids?: { primary: string; secondary: string };
  approval: string; choice?: 'APPROVE' | 'REJECT'; busy: boolean; blocked?: boolean; spinning?: boolean; skeleton?: boolean;
  actions?: { secondary?: () => void; primary?: () => void }; children?: ReactNode;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const inline = useInlineControls(typing);
  const { width, height, fontScale } = useWindowDimensions();
  const low = isLow(height);
  // On its side a phone has the width for both, and no height for one below the other.
  const stacked = width < 360 || (fontScale > 1.25 && (inline || !low));
  const disabled = !actions || busy;
  const main = choice === 'REJECT' ? t('Confirm rejection') : approval;
  return (
    <View style={[s.controls, inline ? { paddingHorizontal: 0 } : { borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line }, low && !inline && { paddingTop: 6 }, { paddingBottom: bottomRoom(inset), backgroundColor: air.page }]}>
      {children}
      <View accessibilityElementsHidden={!actions} importantForAccessibility={actions ? 'auto' : 'no-hide-descendants'}
        pointerEvents={actions ? 'auto' : 'none'}
        style={[s.buttons, disabled && { opacity: 0.45 }, stacked && { flexDirection: 'column-reverse' }]}>
        {(!actions || actions.secondary) && <Touch accessibilityRole="button" disabled={disabled} onPress={actions?.secondary}
          testID={ids ? ids.secondary : actions ? (choice ? 'cancel-alert-choice' : 'reject-draft') : undefined}
          style={[s.button, { backgroundColor: skeleton ? air.line : air.paper }]}>
          <Text style={[s.buttonText, { color: choice ? air.ink : air.error }, skeleton && { opacity: 0 }]}>
            {choice ? t('Cancel') : decline ?? t('Reject')}
          </Text>
        </Touch>}
        {(!actions || actions.primary) && <Touch accessibilityRole="button" accessibilityLabel={main} accessibilityState={{ busy, disabled: disabled || blocked }} disabled={disabled || blocked}
          onPress={actions?.primary} testID={ids ? ids.primary : actions ? (choice ? 'confirm-alert-choice' : 'approve-draft') : undefined}
          style={[s.button, s.approve, blocked && !disabled && { opacity: 0.45 }, { backgroundColor: skeleton ? air.line : choice === 'REJECT' ? fill.danger : fill.solid }]}>
          {!choice && !skeleton && <MainFill />}
          {/* Over the label, which keeps its place: a button is as large while it works. */}
          {spinning && <ActivityIndicator color="#fff" style={StyleSheet.absoluteFill} />}
          <Text style={[s.buttonText, (skeleton || spinning) && { opacity: 0 }]}>{main}</Text>
        </Touch>}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  controls: { width: '100%', maxWidth: PAGE, alignSelf: 'center', paddingHorizontal: space[20], paddingTop: 10, gap: space[12] },
  note: { fontSize: 14, textAlign: 'center' },
  buttons: { flexDirection: 'row', gap: space[12] },
  button: { borderRadius: 32, paddingHorizontal: space[20], paddingVertical: space[12], minHeight: 52, alignItems: 'center',
    justifyContent: 'center', flexDirection: 'row', gap: space[8], overflow: 'hidden' },
  buttonText: { fontSize: 17, fontWeight: '600', color: '#fff', flexShrink: 1, textAlign: 'center' },
  approve: { flexGrow: 1, flexShrink: 1 },
});
