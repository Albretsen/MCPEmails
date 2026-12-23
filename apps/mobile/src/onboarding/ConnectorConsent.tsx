import { t } from '../i18n/index.ts';
import { SheetBanner } from '../notifications/BannerLayer';
import * as Local from 'expo-local-authentication';
import * as Browser from 'expo-web-browser';
import { useLayoutEffect, useRef, useState } from 'react';
import { AppState, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Modal } from '../ui/Modal';
import type { Access } from '../auth/Account';
import { decisionForeground } from '../approval/foreground';
import { panel, useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import { Touch } from '../ui/Touch';
import { nonce } from './browser';
import { prepareConsent, consentCallback, type Vendor } from './consentFlow';
import { SetupMark } from './SetupMark';
import type { ConsentLink } from './useConsentLink';

type State = 'checking' | 'confirm' | 'verifying' | 'failed' | 'done';
type Scope = { email: string; workspace: string };
const names = { claude: 'Claude', chatgpt: 'ChatGPT' } as const;

export function ConnectorConsent({ link: { ticket, close }, request, userId, workspaceId, email, workspace }:
  Scope & { link: ConsentLink; request: Access['request']; userId: string; workspaceId: string }) {
  const [state, setState] = useState<State>('checking');
  const [trusted, setTrusted] = useState<Vendor>();
  const [resume, setResume] = useState<string>();
  const confirm = useRef<() => void>(() => {});
  const cancel = useRef(close);
  useLayoutEffect(() => {
    // A fresh request never inherits the previous name, controls or approval.
    setState('checking');
    setTrusted(undefined);
    setResume(undefined);
    confirm.current = () => {};
    let presenting = false;
    let started = false;
    const controller = new AbortController();
    const { signal } = controller;
    function stop() {
      controller.abort();
      if (presenting) {
        presenting = false;
        try { Browser.dismissAuthSession(); } catch { /* Already dismissed. */ }
      }
    }
    cancel.current = () => { stop(); close(); };
    const timer = setTimeout(() => {
      if (!signal.aborted) { stop(); setState('failed'); }
    }, Math.min(ticket.expires - Date.now(), 60000));
    async function begin() {
      if (started || signal.aborted) return;
      started = true;
      try {
        const prepared = await prepareConsent(ticket, {
          userId, workspaceId, signal, nonce, request, foreground: decisionForeground,
          async verify(vendor) {
            const result = await Local.authenticateAsync({
              promptMessage: t('Confirm sign-in for {name}', { name: names[vendor] }),
              biometricsSecurityLevel: 'strong', disableDeviceFallback: false,
            });
            return result.success;
          },
          async browser(url) {
            presenting = true;
            try {
              const result = await Browser.openAuthSessionAsync(url, consentCallback, { preferEphemeralSession: false });
              return result.type === 'success' ? result.url : undefined;
            } finally { presenting = false; }
          },
        });
        if (signal.aborted) return;
        setTrusted(prepared.vendor);
        confirm.current = () => {
          if (signal.aborted) return;
          confirm.current = () => {};
          setState('verifying');
          void prepared.confirm().then(url => {
            if (signal.aborted) return;
            clearTimeout(timer);
            setResume(url);
            setState('done');
          }, () => {
            if (!signal.aborted) setState('failed');
          });
        };
        setState('confirm');
      } catch { if (!signal.aborted) setState('failed'); }
    }
    const listener = AppState.addEventListener('change', status => {
      if (status === 'background') cancel.current();
      if (status === 'active') void begin();
    });
    if (AppState.currentState !== 'background') void begin();
    return () => { clearTimeout(timer); listener.remove(); stop(); };
  }, [request, ticket, close, userId, workspaceId]);
  return <ConsentSheet state={state} vendor={trusted} email={email} workspace={workspace}
    open={resume ? () => {
      if (AppState.currentState === 'background') return;
      void Linking.openURL(resume).catch(() => setResume(undefined));
    } : undefined}
    close={() => cancel.current()} confirm={() => confirm.current()} />;
}

export function ConsentSheet({ state, vendor, email, workspace, close, confirm, open }:
  Scope & { state: State; vendor?: Vendor; close: () => void; confirm: () => void; open?: () => void }) {
  const air = useAttention();
  const name = vendor && names[vendor];
  const confirming = state === 'confirm' || state === 'verifying';
  const heading = state === 'checking' ? t('Checking request…') : state === 'failed' ? t('Couldn’t verify this request') :
    state === 'done' ? t('Review permissions') : t('Connect {name}?', { name });
  return <Modal visible transparent animationType="none" onRequestClose={close}>
    <ScrollView style={s.backdrop} contentContainerStyle={s.container} contentInsetAdjustmentBehavior="automatic">
      <View accessibilityViewIsModal style={[panel, s.card, { backgroundColor: air.paper }]}>
        {name && <SetupMark name={name} large />}
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[s.heading, { color: air.ink }]}>{heading}</Text>
        {confirming && name && <>
          <Text style={[s.copy, { color: air.body }]}>{t('Only continue if you started this in your own {name} account.', { name })}</Text>
          <View style={[panel, s.identity, { backgroundColor: air.page }]}>
            <Text style={[s.caption, { color: air.muted }]}>{t('MCPEmails account')}</Text>
            <Text style={[s.value, { color: air.ink }]}>{email}</Text>
            <Text style={[s.caption, { color: air.muted, marginTop: 9 }]}>{t('Workspace')}</Text>
            <Text style={[s.value, { color: air.ink }]}>{workspace}</Text>
          </View>
          <Text style={[s.copy, { color: air.body }]}>{t('You’ll choose what {name} can access after you verify.', { name })}</Text>
          <Action label={t('Confirm account')} testID="consent-verify" busy={state === 'verifying'} onPress={confirm} />
        </>}
        {state === 'done' && <>
          <Text style={[s.copy, { color: air.body }]}>{t('Switch back to {name} or the tab where you started. Permissions will open automatically.', { name })}</Text>
          {open && <>
            <Text style={[s.copy, { color: air.body }]}>{t('Can’t find the tab? Open permissions in your browser.')}</Text>
            <Action label={t('Open permissions')} testID="consent-resume" onPress={open} />
          </>}
        </>}
        {state === 'failed' && <Text style={[s.copy, { color: air.body }]}>{t('Start again in the browser where you opened this connection. Use a regular tab on this iPhone.')}</Text>}
        <Touch testID="consent-close" accessibilityRole="button" style={s.close} onPress={close}>
          <Text style={[s.value, { color: air.blue }]}>{confirming || state === 'checking' ? t('Cancel') : t('Close')}</Text>
        </Touch>
      </View>
    </ScrollView>
    <SheetBanner />
  </Modal>;
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(7,24,52,.46)' },
  container: { padding: 18, flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  card: { padding: 22, paddingBottom: 10, gap: 15, alignItems: 'stretch', width: '100%', maxWidth: 460 },
  heading: { fontSize: 26, lineHeight: 32, letterSpacing: -.7, fontWeight: '700' },
  identity: { gap: 4, padding: 16 },
  caption: { fontSize: 14, lineHeight: 19 },
  value: { fontSize: 16, fontWeight: '600', lineHeight: 22 },
  copy: { fontSize: 16, lineHeight: 22 },
  close: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
