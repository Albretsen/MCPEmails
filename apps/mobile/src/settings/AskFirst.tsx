import { useIsFocused } from '@react-navigation/native';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { showAlert } from '../ui/alert';
import { AlertHost } from '../ui/AlertHost';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { SheetBanner } from '../notifications/BannerLayer';
import { usePushPreference } from '../notifications/useApprovalPush';
import { Action, ErrorText, fill } from '../ui/Air';
import { useReducedMotion } from '../ui/Motion';
import { Switch } from '../ui/Switch';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import { Waiting } from '../ui/Waiting';
import { askCard, asks, canAsk, createAskMemory, createAskWriter, sendable, type AskCardState } from './asking';
import type { Mailbox, Policy } from './contract';
import { displayedRule, groupedRules, ruleText, type Store } from './presentation';
import { Mark, Row, RowError, Section } from './Rows';

const memory = createAskMemory({
  digest: scope => digestStringAsync(CryptoDigestAlgorithm.SHA256, scope),
  get: key => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
});

export type AskStore = Store & { revalidating?: boolean };

/** Decides whether Attention shows the card. `ready` is false while something
 * more basic comes first, such as connecting an assistant. */
export function useAskFirst({ store, environment, ready }: { store: AskStore; environment: string; ready: boolean }) {
  const { data, stale, preview } = store;
  const scope = JSON.stringify([environment, data.user.id, data.workspaceId]);
  const focused = useIsFocused();
  const [hidden, setHidden] = useState<{ scope: string; known: string[] }>();
  const [kept, keep] = useState(false);
  useEffect(() => {
    if (preview) return setHidden({ scope, known: [] });
    let current = true;
    void memory.read(scope).then(known => { if (current && known) setHidden({ scope, known }); });
    return () => { current = false; };
  }, [scope, preview]);
  const waiting = data.attention.length > 0;
  useEffect(() => { if (!focused || waiting) keep(false); }, [focused, waiting, scope]);
  const known = hidden?.scope === scope ? hidden.known : undefined;
  const card = askCard({ data, stale, ready, known, kept });
  return {
    card,
    keep: () => keep(true),
    hide() {
      keep(false);
      if (!known || !card?.sending.length) return;
      const ids = data.mailboxes.map(box => box.id);
      setHidden({ scope, known: preview ? ids.map(id => id.slice(0, 8)) : memory.hide(scope, known, ids) });
    },
  };
}

function useAskSwitches(store: AskStore) {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [failed, setFailed] = useState<string>();
  const [turnedOn, setTurnedOn] = useState(false);
  const latest = useRef(store);
  const mounted = useRef(true);
  useLayoutEffect(() => { latest.current = store; });
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // Choices still waiting are saved even when the sheet closes. The account
  // refuses them itself after a workspace change.
  const [writer] = useState(() => createAskWriter((id, change) => latest.current.save(id, change), {
    changed: redraw,
    saved: (_id, policy) => { if (policy === 'dashboard') setTurnedOn(true); },
    failed: ids => setFailed(ids.map(id => latest.current.data.mailboxes.find(box => box.id === id)?.email).filter(Boolean).join(', ')),
  }));
  const shown = (from: Store, box: Mailbox): Policy => writer.shown(box.id) ?? displayedRule(from, box);
  const locked = (from: AskStore) => from.stale || !!from.revalidating || (from.saving && !writer.active());
  return {
    failed, turnedOn, locked: locked(store),
    on: (box: Mailbox) => asks(shown(store, box), store.data.chatEnabled),
    inChat: (box: Mailbox) => shown(store, box) === 'chat',
    toggle(box: Mailbox, on: boolean, chosen?: () => void) {
      const seen = shown(store, box);
      if (locked(store) || !canAsk(store.data, box) || asks(seen, store.data.chatEnabled) === on) return;
      const next = on ? 'dashboard' : 'off';
      const { user, workspaceId } = store.data;
      function apply() {
        // A confirmation can outlive what it was about.
        const now = latest.current;
        const current = now.data.mailboxes.find(item => item.id === box.id);
        if (!mounted.current || !current || locked(now) || now.data.user.id !== user.id || now.data.workspaceId !== workspaceId ||
            current.email !== box.email || !canAsk(now.data, current) || shown(now, current) !== seen) return;
        setFailed(undefined);
        chosen?.();
        writer.choose(box.id, next, seen);
      }
      if (on) return apply();
      // The same question as in Settings.
      const [title, detail] = ruleText(next, groupedRules(store, Platform.OS), store.data.chatEnabled);
      showAlert(t('Change the sending rule?'), box.email + '\n\n' + title + '\n' + detail + '\n\n' +
        (store.preview ? t('Only this preview changes.') : t('This affects future sends from this mailbox.')), [
        { text: t('Cancel'), style: 'cancel' },
        { text: t('Change rule'), style: 'destructive', onPress: apply },
      ]);
    },
  };
}

type Switches = ReturnType<typeof useAskSwitches>;

function AskSwitch({ box, switches, chosen }: { box: Mailbox; switches: Switches; chosen?: () => void }) {
  return <Switch testID={'ask-' + box.id} accessibilityLabel={t('Ask me before sending') + ', ' + box.email}
    disabled={switches.locked} value={switches.on(box)} onValueChange={on => switches.toggle(box, on, chosen)} />;
}

function Failure({ switches, store }: { switches: Switches; store: AskStore }) {
  return <ErrorText field message={!store.stale && switches.failed && t('We couldn’t confirm the change for {mailbox}. The switch shows the latest setting.', { mailbox: switches.failed }) || null} />;
}

type Push = Pick<ReturnType<typeof usePushPreference>, 'state'> & { enable: () => unknown; disable: () => unknown };

/** Offered once something asks for approval here. The system's own question
 * comes only after this switch is tapped. */
function Notify({ push: { state, enable, disable } }: { push: Push }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const off = state === 'off' || state === 'denied' || state === 'error';
  const [wants, want] = useState<boolean>();
  if (!off && wants === undefined) return null;
  const detail = {
    on: t('On'), off: t('So you don’t have to check'), denied: t('Allow notifications in device settings'),
    busy: t('Updating…'), waiting: t('Waiting for notification setup'),
    unavailable: t('Push unavailable on this build or device'),
    error: t('Off'), retryOff: t('On'),
  }[state];
  const denied = state === 'denied';
  const change = (on: boolean) => { want(on); void (on ? enable() : disable()); };
  return <Animated.View entering={reduced ? undefined : FadeInDown.duration(260)} style={[panel, { backgroundColor: air.paper }]}>
    <Row id="ask-notify" title={t('Notify me on this phone')} detail={detail}
      icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />}
      onPress={denied ? () => void Linking.openSettings() : undefined}
      end={denied ? undefined : <Switch testID="ask-notify-switch" accessibilityLabel={t('Notify me on this phone')}
        disabled={state === 'busy' || state === 'unavailable'}
        value={state === 'busy' ? !!wants : state === 'on' || state === 'waiting' || state === 'retryOff'}
        onValueChange={change} />} />
    {state === 'error' && <RowError message={t('Couldn’t connect. Tap to retry.')} />}
    {state === 'retryOff' && <RowError message={t('Couldn’t turn off. Tap to retry.')} />}
  </Animated.View>;
}

function LiveNotify() { return <Notify push={usePushPreference()} />; }
function SampleNotify() {
  const [state, set] = useState<Push['state']>('off');
  return <Notify push={{ state, enable: () => set('on'), disable: () => set('off') }} />;
}
const Offer = ({ store }: { store: Store }) => store.preview ? <SampleNotify /> : <LiveNotify />;

export function AskCard({ store, card, hide, keep, open }: {
  store: AskStore; card: AskCardState; hide: () => void; keep: () => void; open: () => void;
}) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const switches = useAskSwitches(store);
  const { boxes, sending, single, locked } = card;
  const asking = !!single && switches.on(single);
  const text = asking ? t('Emails waiting for your OK show up here.')
    : single ? undefined
      : boxes.length === 1 ? t('This applies to {mailbox}.', { mailbox: boxes[0].email })
        : sending.length === boxes.length ? t('This applies to all your mailboxes.')
          : t('This applies to {count} of your {total} mailboxes.', { count: sending.length, total: boxes.length });
  return <Animated.View testID="ask-card" entering={reduced ? undefined : FadeIn.duration(240)} style={{ gap: space[12] }}>
    <View style={[panel, s.card, { backgroundColor: air.paper }]}>
      <View style={s.top}>
        <Mark name={{ ios: 'paperplane', android: 'send' }} tone={asking ? 'blue' : 'amber'} />
        <Touch testID="ask-hide" accessibilityRole="button" accessibilityLabel={sending.length ? t('Don’t show this again') : t('Close')}
          onPress={() => { feedback(); hide(); }} style={s.close}>
          <View style={[s.circle, { backgroundColor: air.page }]}>
            <SymbolView name={{ ios: 'xmark', android: 'close' }} size={14} tintColor={air.body} />
          </View>
        </Touch>
      </View>
      <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>
        {asking ? t('Your assistant asks before sending') : t('Your assistant can send without asking')}
      </Text>
      {text && <Text style={[s.text, { color: air.body }]}>{text}</Text>}
      {locked && <Text style={[s.text, { color: air.body }]}>{t('Ask a workspace owner to change this.')}</Text>}
      {single && <View style={s.single}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[s.label, { color: air.ink }]}>{t('Ask me before sending')}</Text>
          <Text style={[s.text, { color: air.muted }]}>{single.email}</Text>
        </View>
        <AskSwitch box={single} switches={switches} chosen={keep} />
      </View>}
      {!single && !locked && <View style={{ marginTop: space[8] }}>
        <Action label={t('Choose mailboxes')} testID="ask-choose" onPress={() => { feedback(); open(); }} />
      </View>}
      <Failure switches={switches} store={store} />
    </View>
    {asking && switches.turnedOn && <Offer store={store} />}
  </Animated.View>;
}

/** The half sheet. It has its own insets: the window's don't fit a sheet. */
export function AskSheet(props: { store: AskStore; close: () => void }) {
  const air = useAttention();
  return <SafeAreaProvider style={{ backgroundColor: air.page }}>
    <AskMailboxes {...props} />
    <SheetBanner />
    <AlertHost sheet />
  </SafeAreaProvider>;
}

function AskMailboxes({ store, close }: { store: AskStore; close: () => void }) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const switches = useAskSwitches(store);
  const boxes = sendable(store.data);
  const fixed = boxes.filter(box => !canAsk(store.data, box));
  return <>
    {Platform.OS === 'android' && <View style={[s.handle, { backgroundColor: air.line }]} />}
    <View style={[s.bar, { paddingLeft: Math.max(space[16], inset.left), paddingRight: Math.max(space[16], inset.right) }]}>
      <View style={s.side} />
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.6} style={[s.heading, { color: air.ink }]}>{t('Ask me before sending')}</Text>
      <Touch testID="ask-done" accessibilityRole="button" accessibilityLabel={t('Done')} onPress={() => { feedback(); close(); }} style={s.side}>
        <View style={s.done}><SymbolView name={{ ios: 'checkmark', android: 'check' }} size={19} tintColor="#fff" /></View>
      </Touch>
    </View>
    <Waiting shown={store.stale} />
    <ScrollView nestedScrollEnabled style={{ flex: 1 }} contentInsetAdjustmentBehavior="never"
      contentContainerStyle={[s.list, { paddingBottom: inset.bottom + space[24],
        paddingHorizontal: Math.max(space[20], inset.left, inset.right) }]}>
      <Text style={[s.text, { color: air.body, textAlign: 'center' }]}>
        {t('Turn on a mailbox to approve its emails on this phone before they go.')}
      </Text>
      <Section>
        {boxes.length ? boxes.map(box => {
          const on = switches.on(box);
          return <Row key={box.id} id={'ask-row-' + box.id} title={box.email}
            detail={!on ? t('Sends without asking') : switches.inChat(box) ? t('Asks you in chat') : t('Asks you first')}
            icon={<Mark name={{ ios: 'envelope', android: 'mail' }} tone={on ? 'blue' : 'amber'} />}
            end={canAsk(store.data, box) ? <AskSwitch box={box} switches={switches} />
              : <SymbolView name={{ ios: 'lock', android: 'lock' }} size={18} tintColor={air.muted} />} />;
        }) : <Row title={t('No mailboxes')} />}
      </Section>
      <Failure switches={switches} store={store} />
      {switches.turnedOn && <Offer store={store} />}
      <Text style={[s.note, { color: air.muted }]}>
        {[fixed.length < boxes.length && t('Changes save right away.'),
          fixed.length > 0 && t('Ask a workspace owner to change the locked mailboxes.')].filter(Boolean).join(' ')}
      </Text>
    </ScrollView>
  </>;
}

/** Half the screen, or all of it. Starts tall where half shows too little. */
export function askSheetOptions(window: { height: number; fontScale: number }): NativeStackNavigationOptions {
  return {
    headerShown: false, presentation: 'formSheet', sheetGrabberVisible: true, sheetAllowedDetents: [.6, 1],
    sheetInitialDetentIndex: window.fontScale > 1.3 || window.height < 600 ? 1 : 0,
  };
}

const s = StyleSheet.create({
  card: { padding: space[20], gap: space[8] },
  top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: space[4] },
  close: { width: 44, height: 44, marginTop: -8, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 21, lineHeight: 26, fontWeight: '700', letterSpacing: -.5 },
  text: { fontSize: 15, lineHeight: 21 },
  label: { fontSize: 17, fontWeight: '500', letterSpacing: -.25 },
  single: { flexDirection: 'row', alignItems: 'center', gap: space[12], marginTop: space[8] },
  handle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: space[8] },
  bar: { flexDirection: 'row', alignItems: 'center', gap: space[8], paddingTop: space[16], paddingBottom: space[8] },
  side: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  done: { width: 40, height: 40, borderRadius: 20, backgroundColor: fill.solid, alignItems: 'center', justifyContent: 'center' },
  heading: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', letterSpacing: -.25 },
  list: { gap: space[16], paddingTop: space[4], width: '100%', maxWidth: 600, alignSelf: 'center' },
  note: { fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
