import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, BackHandler, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index';
import { Action } from '../ui/Air';
import { haptic } from '../ui/haptics';
import { fits } from '../ui/scale.ts';
import { SelectionBar as Bar, TextLink } from '../ui/Selection';
import { undo } from '../ui/undo.ts';
import { approvable, eligible, leftOut, leftOutText, selectionKey, type Decision } from './batch';
import type { AppData, AttentionItem } from './contract';
import { useDecide } from './decisions';
import { headingAction } from './Rows';

export function useSelection(data: AppData, stale: boolean) {
  const focused = useIsFocused();
  const [keys, select] = useState<string[]>();
  const [notice, report] = useState<{ message: string; left: ReturnType<typeof leftOut> }>();
  const dismiss = useCallback(() => report(undefined), []);
  // Decided from here. They leave the list at once, and that is no news to the person who did it.
  const mine = useRef(new Set<string>());
  const available = eligible(data);
  const selected = available.filter(item => keys?.includes(selectionKey(item)));
  const active = !!keys && focused && !!available.length;
  // Edited or decided somewhere else since it was selected.
  const gone = keys && !stale ? leftOut(keys.filter(key => !mine.current.has(key)), data) : [];
  const reset = () => { mine.current.clear(); select(undefined); };
  useLayoutEffect(() => {
    if (gone.length) {
      select(selected.map(selectionKey));
      const left = [...notice?.left ?? [], ...gone];
      const message = leftOutText(left, selected.length);
      if (available.length) report({ message, left });
      else { dismiss(); undo.tell({ message }); }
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
  function toggle(item: AttentionItem) {
    dismiss();
    const key = selectionKey(item);
    select(previous => previous?.includes(key) ? previous.filter(k => k !== key) : [...(previous ?? []), key]);
  }
  /** `run` decides these. What still waits stays selected, and nothing else is: then the selection is over. */
  async function take(items: AttentionItem[], run: () => Promise<boolean>) {
    dismiss();
    const taken = items.map(selectionKey);
    taken.forEach(key => mine.current.add(key));
    const done = await run();
    if (done) select(old => { const rest = old?.filter(key => !taken.includes(key)); return rest?.length ? rest : undefined; });
    else taken.forEach(key => mine.current.delete(key));
  }
  const all = selected.length === available.length;
  const control = available.length > 0 && <TextLink id="batch-select" style={headingAction}
    label={!active ? t('Select') : all ? t('Clear all') : t('Select all')} onPress={() => {
      haptic.select();
      dismiss();
      select(active && !all ? available.map(selectionKey) : []);
    }} />;
  return { active, control, selected, toggle, take, available, reset, notice, dismiss };
}

/** Approve or reject what is selected, at once and without a question: the card at the bottom takes it back. */
export function SelectionBar({ selection }: { selection: ReturnType<typeof useSelection> }) {
  const air = useAttention();
  const decide = useDecide();
  const { selected, take, reset, dismiss, notice } = selection;
  // The rest has to be opened one by one. Rejecting takes everything.
  const approving = approvable(selected);
  const unsafe = selected.filter(item => item.senderWarning).length;
  const late = selected.length - approving.length - unsafe;
  useEffect(() => {
    if (notice && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(notice.message);
  }, [notice]);
  function press(action: Decision) {
    haptic.press();
    const items = action === 'approve' ? approving : selected;
    void take(items, () => decide(items, action));
  }
  // How many it is about is on the button, before the tap.
  const several = selected.length > 1;
  const reject = several ? t('Reject {count}', { count: selected.length }) : t('Reject');
  const approve = several && approving.length ? t('Approve {count}', { count: approving.length }) : t('Approve');
  // Side by side while each fits on one line. Below each other, Approve comes first, as on a request.
  const { width, fontScale } = useWindowDimensions();
  const beside = fits([reject, approve], 17, Math.min(width - 40, 560) / 2 - 22, fontScale);
  return <Bar id="batch-cancel" count={selected.length} cancel={() => { dismiss(); reset(); }}
    above={!!notice && <Text testID="batch-result" accessibilityLiveRegion="polite" style={[s.detail, { color: air.ink, paddingTop: 8 }]}>
      {notice.message}
    </Text>}>
    {unsafe + late > 0 && <Text testID="batch-check-sender" accessibilityLiveRegion="polite" style={[s.detail, { color: air.amber, paddingBottom: 4 }]}>
      {[unsafe && (unsafe < selected.length ? t('Open {count} of these to check the sender before you approve.', { count: unsafe }) : t('Check the sender before you approve')),
        late && (late < selected.length ? t('Open {count} of these to choose a new send time.', { count: late }) : t('The send time has passed. Choose a new one before you approve.'))]
        .filter(Boolean).join('\n')}
    </Text>}
    <View style={beside ? { flexDirection: 'row', gap: 12 } : { flexDirection: 'column-reverse', gap: 8 }}>
      <View style={beside && s.flex}><Action fit={beside} kind="softDanger" testID="batch-deny" disabled={!selected.length} onPress={() => press('reject')} label={reject} /></View>
      <View style={beside && s.flex}><Action fit={beside} testID="batch-approve" disabled={!approving.length} onPress={() => press('approve')} label={approve} /></View>
    </View>
  </Bar>;
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  detail: { fontSize: 15, lineHeight: 21 },
});
