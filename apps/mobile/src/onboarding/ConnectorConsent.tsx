import { t } from '../i18n/index.ts';
import { SheetBanner } from '../notifications/BannerLayer';
import * as Local from 'expo-local-authentication';
import * as Browser from 'expo-web-browser';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Linking, StyleSheet, Text, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { Modal } from '../ui/Modal';
import { Question } from '../ui/Question';
import { breakable } from '../ui/scale.ts';
import type { Access } from '../auth/Account';
import { decisionForeground } from '../approval/foreground';
import { useAttention } from '../attention/theme';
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
  const confirming = (state === 'confirm' || state === 'verifying') && name;
  const heading = state === 'checking' ? t('Checking connection…') : state === 'failed' ? t('Couldn’t check this connection') :
    state === 'done' ? t('Review permissions') : t('Connect {name}?', { name });
  // The sheet reads its title once, when it opens. After that a new title has to be said.
  const said = useRef(heading);
  useEffect(() => {
    if (said.current === heading) return;
    said.current = heading;
    AccessibilityInfo.announceForAccessibility(heading);
  }, [heading]);
  return <Modal visible transparent animationType="none" onRequestClose={close}>
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <Question title={heading} cancel={close}
        text={confirming ? t('Only continue if you started this in your own {name} account.', { name })
          : state === 'done' ? t('Switch back to {name} or the tab where you started. Permissions will open automatically.', { name })
          : state === 'failed' ? t('Start again in the browser where you opened this connection. Use a regular tab on this iPhone.') : undefined}
        choices={[
          ...(confirming ? [{ label: t('Confirm account'), id: 'consent-verify', kind: 'main' as const, busy: state === 'verifying', press: confirm }] : []),
          ...(state === 'done' && open ? [{ label: t('Open permissions'), id: 'consent-resume', kind: 'main' as const, press: open }] : []),
          { label: confirming || state === 'checking' ? t('Cancel') : t('Close'), id: 'consent-close', kind: 'quiet', press: close },
        ]}>
        {confirming && <>
          <View style={[s.identity, { backgroundColor: air.page }]}>
            <SetupMark name={confirming} />
            <View style={s.account}>
              <Text style={[s.caption, { color: air.muted }]}>{t('MCPEmails account')}</Text>
              <Text style={[s.value, { color: air.ink }]}>{breakable(email)}</Text>
              <Text style={[s.caption, { color: air.muted, marginTop: 8 }]}>{t('Workspace')}</Text>
              <Text style={[s.value, { color: air.ink }]}>{workspace}</Text>
            </View>
          </View>
          <Text style={[s.copy, { color: air.body }]}>{t('You’ll choose what {name} can access after you verify.', { name })}</Text>
        </>}
        {state === 'done' && open && <Text style={[s.copy, { color: air.body }]}>{t('Can’t find the tab? Open permissions in your browser.')}</Text>}
      </Question>
      <SheetBanner />
    </SafeAreaProvider>
  </Modal>;
}

const s = StyleSheet.create({
  identity: { flexDirection: 'row', gap: 12, borderRadius: 16, borderCurve: 'continuous', padding: 12 },
  account: { flex: 1, gap: 2 },
  caption: { fontSize: 14, lineHeight: 20 },
  value: { fontSize: 16, fontWeight: '600', lineHeight: 21 },
  copy: { fontSize: 16, lineHeight: 22 },
});
