import { useIsFocused } from '@react-navigation/native';
import { SymbolView } from '../ui/Symbol';
import { type ComponentRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, BackHandler, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '../ui/Modal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { validateDraft } from '../approval/fixture';
import { formatSchedule } from '../approval/scheduleUtils';
import { useVerification } from '../approval/useVerification';
import { feedback, useAttention } from '../attention/theme';
import { t } from '../i18n/index';
import { ErrorText } from '../ui/Air';
import { Touch } from '../ui/Touch';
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
  const air = useAttention();
  const [pending, freeze] = useState<AttentionItem[]>();
  const available = eligible(data);
  const selected = pending ?? available.filter(item => keys?.includes(selectionKey(item)));
  const active = !!keys && focused && (!!pending || (!stale && !!available.length));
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
  const control = available.length > 0 && <Touch accessibilityRole="button" testID="batch-select"
    style={headingAction} onPress={() => {
      feedback();
      dismiss();
      select(active && !all ? available.map(selectionKey) : []);
    }}>
    <Text style={[s.linkText, { color: air.blue }]}>{!active ? t('Select') : all ? t('Clear all') : t('Select all')}</Text>
  </Touch>;
  return { active, freeze, control, selected, toggle, available, reset, keep, notice, dismiss, report };
}

type Selection = ReturnType<typeof useSelection>;

export function SelectionBar({ data, selection, decide, verifyDecisions, blocked }: BatchProps & {
  data: AppData; selection: Selection;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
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
      report({ message: resultSummary(action, settled.outcomes),
        persistent: [...settled.outcomes.values()].some(outcome => outcome !== 'done') });
      setAction(undefined);
      selection.keep(remaining(chosen, settled));
      return true;
    }, verifyDecisions);
  };
  const disabled = blocked || count === 0 || busy;
  const button = (title: string, id: string, danger: boolean, onPress: () => void, muted = false) =>
    <Touch testID={id} accessibilityRole="button" accessibilityState={{ busy }} disabled={disabled || muted} onPress={() => { feedback(); onPress(); }}
      style={[s.button, { flexGrow: id === 'batch-confirm' ? 0 : 1, backgroundColor: danger ? id === 'batch-confirm' ? '#ba2438' : air.errorWash : '#2141dc',
        opacity: disabled || muted ? .5 : 1 }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[s.buttonText, { color: danger && id !== 'batch-confirm' ? air.error : '#fff' }]}>{title}</Text>
    </Touch>;
  return <View style={{ backgroundColor: air.paper, borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line,
    paddingBottom: Math.max(inset.bottom, 12), paddingHorizontal: Math.max(inset.left, inset.right, 20) }}>
    <View style={s.width}>
      {!!notice && <Text testID="batch-result" accessibilityLiveRegion="polite" style={[s.detail, { color: air.ink, paddingTop: 12 }]}>
        {notice.message}
      </Text>}
      <View style={s.bar}>
        <Text accessibilityLiveRegion="polite" style={[s.linkText, { color: air.ink }]}>{t('{count} selected', { count: selected.length })}</Text>
        <Touch testID="batch-cancel" accessibilityRole="button" style={s.link} onPress={() => { dismiss(); reset(); }}>
          <Text style={[s.linkText, { color: air.blue }]}>{t('Cancel')}</Text>
        </Touch>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={s.flex}>{button(t('Deny'), 'batch-deny', true, () => setAction('reject'))}</View>
        <View style={s.flex}>{button(t('Approve'), 'batch-approve', false, () => setAction('approve'), !approving.length)}</View>
      </View>
      {!!selected.length && !approving.length && <Text testID="batch-check-sender" style={[s.detail, { color: air.amber, paddingTop: 4 }]}>
        {t('Check the sender before you approve')}
      </Text>}
    </View>
    {!!action && <Modal transparent animationType="fade" onRequestClose={() => { if (!busy) setAction(undefined); }}>
      <View style={[s.shade, { paddingTop: inset.top + 14 }]} accessibilityViewIsModal>
        <View style={[s.sheet, { backgroundColor: air.paper, paddingBottom: Math.max(inset.bottom, 20),
          paddingHorizontal: Math.max(24, inset.left, inset.right) }]}>
          <ScrollView ref={scroll} style={{ marginBottom: 12 }} contentContainerStyle={{ paddingHorizontal: 4 }}>
            <View style={s.bar}>
              <Text accessibilityRole="header" maxFontSizeMultiplier={1.6} style={[s.heading, { color: air.ink }]}>
                {deny ? t('Deny selected drafts?') : t('Approve selected drafts?')}
              </Text>
              <Touch accessibilityLabel={t('Close')} accessibilityRole="button" testID="batch-close"
                disabled={busy} style={s.close} onPress={() => setAction(undefined)}>
                <View style={[s.circle, { backgroundColor: air.page }]}>
                  <SymbolView name={{ ios: 'xmark', android: 'close' }} size={15} tintColor={air.body} />
                </View>
              </Touch>
            </View>
            {count > 0 && <Text style={[s.detail, { color: air.body }]}>{summary}{data.noDelivery ? ' · ' + t('Staging · No email will be sent')
              : deny ? '' : ' · ' + t('Unscheduled drafts start sending right away.')}</Text>}
            {left && <Text testID="batch-changed" accessibilityLiveRegion="polite" style={[s.detail, { color: air.amber, marginTop: 8 }]}>{left}</Text>}
            {held > 0 && <Text testID="batch-left-out" style={[s.detail, { color: air.amber, marginTop: 8 }]}>
              {t('{count} left out. Open to check the sender.', { count: held })}
            </Text>}
            <View style={{ marginTop: 12 }}>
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
                    testID={'batch-remove-' + i} style={s.close} disabled={busy} onPress={() => {
                      feedback(); toggle(item); if (count === 1) setAction(undefined);
                    }}>
                    <SymbolView name={{ ios: 'minus.circle', android: 'remove_circle_outline' }} size={24} tintColor={air.muted} />
                  </Touch>
                </View>;
              })}
            </View>
          </ScrollView>
          {!!failure && <View style={{ marginBottom: 12 }}><ErrorText message={failure} /></View>}
          {!count ? <Touch testID="batch-done" accessibilityRole="button" onPress={() => setAction(undefined)}
            style={[s.button, { backgroundColor: air.page }]}>
            <Text style={[s.buttonText, { color: air.blue }]}>{t('Close')}</Text>
          </Touch> : button(busy ? working : label + ' (' + count + ')', 'batch-confirm', deny, confirm, !!problem)}
        </View>
      </View>
    </Modal>}
  </View>;
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  width: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 4 },
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  link: { minHeight: 44, paddingHorizontal: 4, justifyContent: 'center' },
  linkText: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
  button: { justifyContent: 'center', borderRadius: 28, minHeight: 52, padding: 12 },
  buttonText: { textAlign: 'center', fontSize: 17, fontWeight: '600' },
  shade: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(0, 12, 32, 0.45)' },
  sheet: { width: '100%', maxWidth: 600, maxHeight: '100%', borderCurve: 'continuous', borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingTop: 18 },
  heading: { flexShrink: 1, fontSize: 23, fontWeight: '700', letterSpacing: -.65 },
  circle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  subject: { fontSize: 17, fontWeight: '600', letterSpacing: -.3 },
  detail: { fontSize: 15, lineHeight: 21 },
});
