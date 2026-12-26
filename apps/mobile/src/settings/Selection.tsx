import { useIsFocused } from '@react-navigation/native';
import { SymbolView } from '../ui/Symbol';
import { type ComponentRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, BackHandler, Platform, type ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Modal } from '../ui/Modal';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { validateDraft } from '../approval/fixture';
import { formatSchedule } from '../approval/scheduleUtils';
import { useVerification } from '../approval/useVerification';
import { feedback, success, useAttention } from '../attention/theme';
import { t } from '../i18n/index';
import { Action, ErrorText } from '../ui/Air';
import { Question, type Choice } from '../ui/Question';
import { fits } from '../ui/scale.ts';
import { SelectionBar as Bar, TextLink } from '../ui/Selection';
import { Touch } from '../ui/Touch';
import { Waiting } from '../ui/Waiting';
import { reviewDraft } from './approval';
import { approvable, batchChange, eligible, leftOut, leftOutText, remaining, selectionKey, summary as resultSummary, type DecideAll, type Decision } from './batch';
import { headingAction } from './Rows';
import type { AppData, AttentionItem } from './contract';

export type BatchProps = { decide: DecideAll; verifyDecisions: boolean; blocked: boolean };

export function useSelection(data: AppData, stale: boolean) {
  const focused = useIsFocused();
  const [keys, select] = useState<string[]>();
  const [notice, report] = useState<{ message: string; persistent: boolean; left?: ReturnType<typeof leftOut> }>();
  const dismiss = useCallback(() => report(undefined), []);
  const [pending, freeze] = useState<AttentionItem[]>();
  const available = eligible(data);
  const selected = pending ?? available.filter(item => keys?.includes(selectionKey(item)));
  const active = !!keys && focused && (!!pending || !!available.length);
  // Edited or decided somewhere else since it was selected.
  const gone = keys && !pending && !stale ? leftOut(keys, data) : [];
  const reset = () => { freeze(undefined); select(undefined); };
  useLayoutEffect(() => {
    if (gone.length) {
      select(selected.map(selectionKey));
      report(old => {
        const left = [...(old?.left ?? []), ...gone];
        return { message: leftOutText(left, selected.length), persistent: !!available.length, left };
      });
    }
    if (keys && !active) reset();
    if (!focused) dismiss();
  }, [active, keys, focused, dismiss, gone.length]);
  useLayoutEffect(() => {
    if (!active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { reset(); return true; });
    const listener = AppState.addEventListener('change', state => { if (state === 'background') reset(); });
    return () => { back.remove(); listener.remove(); };
  }, [active]);
  // Everything leaves the list at once. What still waits as it was stays selected.
  const keep = (left: string[]) => { freeze(undefined); select(left.length ? left : undefined); };
  function toggle(item: AttentionItem) {
    dismiss();
    const key = selectionKey(item);
    select(previous => previous?.includes(key) ? previous.filter(k => k !== key) : [...(previous ?? []), key]);
  }
  const all = selected.length === available.length;
  const control = available.length > 0 && <TextLink id="batch-select" style={headingAction}
    label={!active ? t('Select') : all ? t('Clear all') : t('Select all')} onPress={() => {
      feedback();
      dismiss();
      select(active && !all ? available.map(selectionKey) : []);
    }} />;
  return { active, freeze, control, selected, toggle, available, reset, keep, notice, dismiss, report };
}

type Selection = ReturnType<typeof useSelection>;

export function SelectionBar({ data, selection, decide, verifyDecisions, blocked, waiting }: BatchProps & {
  data: AppData; selection: Selection;
  /** The connection dropped. What is selected stays, and can be decided once it is back. */
  waiting: boolean;
}) {
  const air = useAttention();
  const [action, setAction] = useState<Decision>();
  const { selected, toggle, reset, dismiss, report, notice } = selection;
  // An approval leaves out what has to be opened first. A denial takes everything.
  const approving = approvable(selected);
  const chosen = action === 'approve' ? approving : selected;
  const count = chosen.length;
  const held = selected.length - count;
  // A check is for exactly these drafts. When one leaves, a check under way ends without a decision.
  const { verify, busy, error } = useVerification({ revision: 0, simulation: false,
    id: JSON.stringify([data.workspaceId, action, chosen.map(selectionKey)]) });
  const alive = useRef(true);
  useLayoutEffect(() => {
    alive.current = true;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') alive.current = false;
    });
    return () => { alive.current = false; listener.remove(); };
  }, []);
  // The bar takes the place of the toast while something is still selected.
  useEffect(() => {
    if (notice && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(notice.message);
  }, [notice]);
  const mailbox = (item: AttentionItem) => data.mailboxes.find(box => box.id === item.mailboxId)?.email ?? '';
  const invalid = () => action === 'approve' && chosen.find(item => validateDraft(reviewDraft(item.draft!, mailbox(item))));
  const problem = !busy && invalid();
  const failure = error || (problem && problem.subject + ' · ' + validateDraft(reviewDraft(problem.draft!, mailbox(problem))));
  const left = notice?.left && notice.message;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => { if (left) scroll.current?.scrollTo({ y: 0 }); }, [left]);
  const deny = action === 'reject';
  const label = deny ? t('Deny') : t('Approve');
  const summary = t('{count} selected', { count });
  const working = deny ? t('Denying…') : t('Approving…');
  const confirm = () => {
    if (!action || busy || blocked || !count || invalid()) return;
    void verify(label + ' · ' + summary, async () => {
      const current = () => alive.current;
      selection.freeze(selected);
      if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(working);
      const settled = await decide(batchChange(chosen, action), current);
      if (!current()) return false;
      if (!settled) {
        // Nothing was sent. The sheet stays open with the reason.
        selection.freeze(undefined);
        return false;
      }
      if (action === 'approve' && [...settled.outcomes.values()].every(outcome => outcome === 'done')) success();
      report({ message: resultSummary(action, settled.outcomes),
        persistent: [...settled.outcomes.values()].some(outcome => outcome !== 'done') });
      setAction(undefined);
      selection.keep(remaining(chosen, settled));
      return true;
    }, verifyDecisions);
  };
  const disabled = blocked || count === 0 || busy;
  // Side by side while each fits on one line. Below each other, Approve comes first, as on a request.
  const { width, fontScale } = useWindowDimensions();
  const beside = fits([t('Deny'), t('Approve')], 17, Math.min(width - 40, 560) / 2 - 22, fontScale);
  const close = () => { if (!busy) setAction(undefined); };
  const choose = (next: Decision) => { feedback(); setAction(next); };
  const buttons: Choice[] = count ? [
    { id: 'batch-confirm', label: busy ? working : label + ' (' + count + ')', kind: deny ? 'destructive' : 'main',
      busy, disabled: disabled || !!problem, press: () => { feedback(); confirm(); } },
    { id: 'batch-close', label: t('Cancel'), kind: 'quiet', disabled: busy, press: close },
  ] : [{ id: 'batch-done', label: t('Close'), kind: 'quiet', press: () => setAction(undefined) }];
  return <>
    <Bar id="batch-cancel" count={selected.length} cancel={() => { dismiss(); reset(); }}
      above={!!notice && <Text testID="batch-result" accessibilityLiveRegion="polite" style={[s.detail, { color: air.ink, paddingTop: 8 }]}>
        {notice.message}
      </Text>}>
      <View style={beside ? { flexDirection: 'row', gap: 12 } : { flexDirection: 'column-reverse', gap: 8 }}>
        <View style={beside && s.flex}><Action fit={beside} kind="softDanger" label={t('Deny')} testID="batch-deny" disabled={disabled} onPress={() => choose('reject')} /></View>
        <View style={beside && s.flex}><Action fit={beside} label={t('Approve')} testID="batch-approve" disabled={disabled || !approving.length} onPress={() => choose('approve')} /></View>
      </View>
      {!!selected.length && !approving.length && <Text testID="batch-check-sender" style={[s.detail, { color: air.amber, paddingTop: 4 }]}>
        {t('Check the sender before you approve')}
      </Text>}
    </Bar>
    {/* Not a DecisionPrompt: that one closes as soon as Face ID is on screen. */}
    {!!action && <Modal transparent animationType="none" onRequestClose={close}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <Question title={deny ? t('Deny selected drafts?') : t('Approve selected drafts?')} scroll={scroll} locked={busy} cancel={close} choices={buttons}
          text={count > 0 ? summary + (data.noDelivery ? ' · ' + t('Staging · No email will be sent') : deny ? '' : ' · ' + t('Unscheduled drafts start sending right away.')) : undefined}
          above={waiting && !busy ? <Waiting shown /> : !!failure && <ErrorText message={failure} />}>
          {left && <Text testID="batch-changed" accessibilityLiveRegion="polite" style={[s.detail, { color: air.amber }]}>{left}</Text>}
          {held > 0 && <Text testID="batch-left-out" style={[s.detail, { color: air.amber }]}>
            {t('{count} left out. Open to check the sender.', { count: held })}
          </Text>}
          {count > 0 && <View>
            {chosen.map((item, i) => {
              const draft = item.draft!;
              return <View key={selectionKey(item)} style={[s.item, { borderTopColor: air.line, borderTopWidth: i ? StyleSheet.hairlineWidth : 0 }]}>
                <View style={[s.flex, { gap: 4 }]}>
                  <Text style={[s.subject, { color: air.ink }]}>{draft.subject}</Text>
                  <Text style={[s.detail, { color: air.body }]}>{t('To')} {draft.to.join(', ')}</Text>
                  {[[t('Cc'), draft.cc], [t('Bcc'), draft.bcc], [t('Attachments'), draft.attachments?.map(a => a.name)],
                    [t('Scheduled for'), draft.sendAt ? [formatSchedule(draft.sendAt)] : []],
                    [t('From'), data.mailboxes.length > 1 ? [mailbox(item)] : []]
                  ].map(([key, list]) => Array.isArray(list) && list.length > 0 &&
                    <Text key={String(key)} style={[s.detail, { color: air.body }]}>{key} · {list.join(', ')}</Text>)}
                  {item.notes?.map(note => <Text key={note} style={[s.detail, { color: air.body }]}>{note}</Text>)}
                </View>
                <Touch accessibilityRole="button" accessibilityLabel={[t('Remove'), draft.subject, ...draft.to].join(', ')}
                  testID={'batch-remove-' + i} style={s.remove} disabled={busy} onPress={() => {
                    feedback(); toggle(item); if (count === 1) setAction(undefined);
                  }}>
                  <SymbolView name={{ ios: 'minus.circle', android: 'remove_circle_outline' }} size={24} tintColor={air.muted} />
                </Touch>
              </View>;
            })}
          </View>}
        </Question>
      </SafeAreaProvider>
    </Modal>}
  </>;
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  subject: { fontSize: 17, fontWeight: '600', letterSpacing: -.3 },
  detail: { fontSize: 15, lineHeight: 21 },
});
