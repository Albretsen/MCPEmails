import { useIsFocused } from '@react-navigation/native';
import { SymbolView } from '../ui/Symbol';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Modal, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { validateDraft } from '../approval/fixture';
import { formatSchedule } from '../approval/scheduleUtils';
import { useVerification } from '../approval/useVerification';
import { feedback, useAttention } from '../attention/theme';
import { t } from '../i18n/index';
import { Touch } from '../ui/Touch';
import { reviewDraft } from './approval';
import { decideSelection, eligible, selectionKey, type Decide, type Decision } from './batch';
import type { AppData, AttentionItem } from './contract';

export type BatchProps = { decide: Decide; verifyDecisions: boolean; blocked: boolean };

export function useSelection(data: AppData, stale: boolean) {
  const focused = useIsFocused();
  const [keys, select] = useState<string[]>();
  const [notice, report] = useState<{ message: string; persistent: boolean }>();
  const dismiss = useCallback(() => report(undefined), []);
  const air = useAttention();
  const [pending, freeze] = useState<AttentionItem[]>();
  const available = eligible(data);
  const selected = pending ?? available.filter(item => keys?.includes(selectionKey(item)));
  const active = !!keys && focused && (!!pending || (!stale && selected.length === keys.length && !!available.length));
  const reset = () => { freeze(undefined); select(undefined); };
  useLayoutEffect(() => {
    if (keys && !active) reset();
    if (!focused) dismiss();
  }, [active, keys, focused, dismiss]);
  useLayoutEffect(() => {
    if (!active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { reset(); return true; });
    const listener = AppState.addEventListener('change', state => { if (state === 'background') reset(); });
    return () => { back.remove(); listener.remove(); };
  }, [active]);
  function toggle(item: AttentionItem) {
    dismiss();
    const key = selectionKey(item);
    select(previous => previous?.includes(key) ? previous.filter(k => k !== key) : [...(previous ?? []), key]);
  }
  const all = selected.length === available.length;
  const control = available.length > 0 && <Touch accessibilityRole="button" testID="batch-select"
    style={s.link} onPress={() => {
      feedback();
      dismiss();
      select(active && !all ? available.map(selectionKey) : []);
    }}>
    <Text style={[s.linkText, { color: air.blue }]}>{!active ? t('Select') : all ? t('Clear all') : t('Select all')}</Text>
  </Touch>;
  return { active, freeze, control, selected, toggle, available, reset, notice, dismiss, report };
}

type Selection = ReturnType<typeof useSelection>;

export function SelectionBar({ data, selection, decide, verifyDecisions, blocked }: BatchProps & {
  data: AppData; selection: Selection;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const [action, setAction] = useState<Decision>();
  const [completed, setCompleted] = useState(0);
  const { selected, toggle, reset, report } = selection;
  const count = selected.length;
  const { verify, busy, error } = useVerification({ id: data.workspaceId, revision: 0, simulation: false });
  const alive = useRef(true);
  useLayoutEffect(() => {
    alive.current = true;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') alive.current = false;
    });
    return () => { alive.current = false; listener.remove(); };
  }, []);
  const mailbox = (item: AttentionItem) => data.mailboxes.find(box => box.id === item.mailboxId)?.email ?? '';
  const invalid = () => action === 'approve' && selected.find(item => validateDraft(reviewDraft(item.draft!, mailbox(item))));
  const problem = !busy && invalid();
  const deny = action === 'reject';
  const label = deny ? t('Deny') : t('Approve');
  const summary = t('{count} selected', { count });
  const confirm = () => {
    if (!action || busy || blocked || !count || invalid()) return;
    setCompleted(0);
    void verify(label + ' · ' + summary, async () => {
      const current = () => alive.current;
      selection.freeze(selected);
      const done = await decideSelection(selected, action, decide, current, setCompleted);
      if (current()) {
        const outcome = done === 1 ? (deny ? t('Draft rejected') : t('Draft approved'))
          : deny ? t('{count} drafts denied', { count: done }) : t('{count} drafts approved', { count: done });
        const warning = t('Check Attention for the latest decision before retrying.');
        report({ message: done === count ? outcome : done ? outcome + '\n' + warning : warning, persistent: done < count });
        reset();
      }
      return done === count;
    }, verifyDecisions);
  };
  const disabled = blocked || count === 0 || busy;
  const button = (title: string, id: string, danger: boolean, onPress: () => void, muted = false) =>
    <Touch testID={id} accessibilityRole="button" disabled={disabled || muted} onPress={() => { feedback(); onPress(); }}
      style={[s.button, { backgroundColor: danger ? id === 'batch-confirm' ? '#b12138' : air.errorWash : '#2346df',
        opacity: disabled || muted ? .5 : 1 }]}>
      <Text style={[s.buttonText, { color: danger && id !== 'batch-confirm' ? air.error : '#fff' }]}>{title}</Text>
    </Touch>;
  return <View style={{ backgroundColor: air.paper, borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line,
    paddingBottom: Math.max(inset.bottom, 12), paddingHorizontal: Math.max(inset.left, inset.right, 20) }}>
    <View style={s.width}>
      <View style={s.bar}>
        <Text accessibilityLiveRegion="polite" style={[s.linkText, { color: air.ink }]}>{summary}</Text>
        <Touch testID="batch-cancel" accessibilityRole="button" style={s.link} onPress={reset}>
          <Text style={[s.linkText, { color: air.blue }]}>{t('Cancel')}</Text>
        </Touch>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={s.flex}>{button(t('Deny'), 'batch-deny', true, () => setAction('reject'))}</View>
        <View style={s.flex}>{button(t('Approve'), 'batch-approve', false, () => setAction('approve'))}</View>
      </View>
    </View>
    {!!action && <Modal transparent animationType="fade" onRequestClose={() => { if (!busy) setAction(undefined); }}>
      <View style={[s.shade, { paddingTop: inset.top + 14 }]} accessibilityViewIsModal>
        <View style={[s.sheet, { backgroundColor: air.paper, paddingBottom: Math.max(inset.bottom, 20),
          paddingHorizontal: Math.max(24, inset.left, inset.right) }]}>
          <View style={s.bar}>
            <Text accessibilityRole="header" style={[s.heading, { color: air.ink }]}>
              {deny ? t('Deny selected drafts?') : t('Approve selected drafts?')}
            </Text>
            <Touch accessibilityLabel={t('Close')} accessibilityRole="button" testID="batch-close"
              disabled={busy} style={s.close} onPress={() => setAction(undefined)}>
              <View style={[s.circle, { backgroundColor: air.page }]}>
                <SymbolView name={{ ios: 'xmark', android: 'close' }} size={15} tintColor={air.body} />
              </View>
            </Touch>
          </View>
          <Text style={[s.detail, { color: air.body }]}>{summary}{data.noDelivery ? ' · ' + t('Staging · No email will be sent')
            : deny ? '' : ' · ' + t('Unscheduled drafts send immediately.')}</Text>
          <ScrollView style={{ marginVertical: 12 }} contentContainerStyle={{ paddingHorizontal: 4 }}>
            {selected.map((item, i) => {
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
                </View>
                <Touch accessibilityRole="button" accessibilityLabel={[t('Remove'), draft.subject, ...draft.to].join(', ')}
                  testID={'batch-remove-' + i} style={s.close} disabled={busy} onPress={() => {
                    feedback(); toggle(item); if (count === 1) setAction(undefined);
                  }}>
                  <SymbolView name={{ ios: 'minus.circle', android: 'remove_circle_outline' }} size={24} tintColor={air.muted} />
                </Touch>
              </View>;
            })}
          </ScrollView>
          {(error || problem) && <Text style={{ color: air.error, marginBottom: 12 }}>
            {error || (problem && problem.subject + ' · ' + validateDraft(reviewDraft(problem.draft!, mailbox(problem))))}
          </Text>}
          {button(busy ? completed + ' / ' + count : label + ' (' + count + ')', 'batch-confirm', deny, confirm, !!problem)}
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
  shade: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(7,20,43,.38)' },
  sheet: { width: '100%', maxWidth: 600, maxHeight: '100%', borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingTop: 18 },
  heading: { flexShrink: 1, fontSize: 23, fontWeight: '700', letterSpacing: -.65 },
  circle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16 },
  subject: { fontSize: 17, fontWeight: '600', letterSpacing: -.3 },
  detail: { fontSize: 15, lineHeight: 21 },
});
