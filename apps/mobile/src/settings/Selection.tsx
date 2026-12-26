import { useIsFocused } from '@react-navigation/native';
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState, BackHandler, Platform, StyleSheet, Text } from 'react-native';
import { useUnsaved } from '../approval/unsaved';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index';
import { haptic } from '../ui/haptics';
import { OVERLAY } from '../ui/scale.ts';
import { SelectionBar as Bar, TextLink } from '../ui/Selection';
import { undo } from '../ui/undo.ts';
import { approvable, eligible, openFirstText, selectionKey, type Decision } from './batch';
import type { AppData } from './contract';
import { useDecide } from './decisions';
import { headingAction } from './Rows';
import { createSelecting } from './selecting.ts';

export function useSelection(data: AppData, stale: boolean) {
  const focused = useIsFocused();
  const typed = useUnsaved();
  const [selecting] = useState(() => createSelecting(message => { undo.tell({ message }); }));
  const { keys, notice } = useSyncExternalStore(selecting.subscribe, selecting.get);
  const available = eligible(data);
  const selected = available.filter(item => keys?.includes(selectionKey(item)));
  const active = !!keys && focused && !!available.length;
  // Each time the list is drawn, because a request can also run out.
  useLayoutEffect(() => {
    if (!stale) selecting.look(data);
    if (!active) selecting.stop();
  });
  useLayoutEffect(() => {
    if (!active) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => { selecting.stop(); return true; });
    const listener = AppState.addEventListener('change', state => { if (state === 'background') selecting.stop(); });
    return () => { back.remove(); listener.remove(); };
  }, [active, selecting]);
  const all = selected.length === available.length;
  const control = available.length > 0 && <TextLink id="batch-select" style={headingAction}
    label={!active ? t('Select') : all ? t('Clear all') : t('Select all')} onPress={() => {
      haptic.select();
      selecting.choose(active && !all ? available : []);
    }} />;
  // The rest has to be opened one by one. Rejecting takes everything.
  const approving = approvable(selected, data, typed);
  const { toggle, take, stop } = selecting;
  return { active, control, selected, approving, openFirst: openFirstText(selected, data, typed), toggle, take, stop, available, notice };
}

/** Approve or reject what is selected, at once and without a question: the card at the bottom takes it back. */
export function SelectionBar({ selection }: { selection: ReturnType<typeof useSelection> }) {
  const air = useAttention();
  const decide = useDecide();
  const { selected, approving, openFirst, take, stop, notice } = selection;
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
  return <Bar id="batch-cancel" count={selected.length} cancel={stop}
    buttons={[
      { kind: 'softDanger', testID: 'batch-deny', disabled: !selected.length, onPress: () => press('reject'),
        label: several ? t('Reject {count}', { count: selected.length }) : t('Reject') },
      { testID: 'batch-approve', disabled: !approving.length, onPress: () => press('approve'),
        label: several && approving.length ? t('Approve {count}', { count: approving.length }) : t('Approve') },
    ]}
    above={!!notice && <Text testID="batch-result" accessibilityLiveRegion="polite" maxFontSizeMultiplier={OVERLAY} style={[s.detail, { color: air.ink, paddingTop: 8 }]}>
      {notice.message}
    </Text>}>
    {!!openFirst && <Text testID="batch-check-sender" accessibilityLiveRegion="polite" maxFontSizeMultiplier={OVERLAY} style={[s.detail, { color: air.amber, paddingBottom: 4 }]}>
      {openFirst}
    </Text>}
  </Bar>;
}

const s = StyleSheet.create({ detail: { fontSize: 15, lineHeight: 21 } });
