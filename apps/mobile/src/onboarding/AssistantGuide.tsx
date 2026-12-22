import { t } from '../i18n/index.ts';
import { production } from '../auth/deployment.ts';
import { SetupSky } from './SetupSky';
import { SymbolView } from '../ui/Symbol';
import { useRef, useState } from 'react';
import { Image, Platform, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { useAuth } from '../auth/useAuth';
import { panel, useAttention } from '../attention/theme';
import { Action, rounded } from '../ui/Air';
import { Touch } from '../ui/Touch';
import { SetupMark } from './SetupMark';
import { useAssistantStatus } from './useAssistantStatus';
import { commands, stagingServer } from './assistantLinks';
import { initializedClient, matchesActivity, desktopInstructions, displayName, instructions, testPrompt, chatGPTExisting } from './instructions';
import type { Assistant } from './model';
import { openSetupPage } from './services';
import { supportsConnectorConsent } from './useConsentLink';
import { useBrowserLifetime } from './useBrowserLifetime';

type Props = {
  assistant: Assistant;
  auth: ReturnType<typeof useAuth> | null;
  workspaceId?: string;
  next: () => void;
};

export function AssistantGuide(props: Props) {
  const { assistant, auth, workspaceId, next } = props;
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const lifetime = useBrowserLifetime(auth, workspaceId);
  const { status, unavailable } = useAssistantStatus(auth, workspaceId, 'guide');
  const [openedAt] = useState(Date.now);
  const tested = matchesActivity(assistant, status?.assistant, openedAt, Date.now());
  const match = tested || initializedClient(assistant, status?.initialized);
  const [details, setDetails] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);
  const guide = instructions[assistant];
  const name = displayName(assistant);
  const direct = assistant === 'Claude' || assistant === 'ChatGPT' || assistant === 'Muse';
  const directory = assistant === 'ChatGPT' && production;
  const value = guide.command ?? stagingServer;
  const caption = assistant === 'Muse' ? t('Setup prompt') : !guide.command ? t('Server URL') :
    guide.platform === 'Terminal' ? t('Terminal command') : t('Configuration');
  async function share(message: string, full = false) {
    if (pending.current) return;
    pending.current = true;
    setError('');
    try {
      const result = await Share.share({ message });
      if (full && result.action === Share.sharedAction) setAttempted(true);
    } catch {
      setDetails(true);
      setError(t('Touch and hold the instructions to copy them.'));
    } finally { pending.current = false; }
  }
  async function open(browserOnly = false, existing = false) {
    if (!direct || pending.current) return;
    if (!auth) { setAttempted(true); setDetails(true); return; }
    pending.current = true;
    setBusy(true);
    setError('');
    const signal = lifetime();
    const ok = await openSetupPage(auth, existing ? 'claudeConnectors' : assistant, undefined, {
      browserOnly, workspaceId, signal, appConsent: supportsConnectorConsent,
    });
    pending.current = false;
    if (signal?.aborted) return;
    setBusy(false);
    if (ok) setAttempted(true);
    else { setDetails(true); setError(t('Couldn’t open {name}. Follow the steps below.', { name })); }
  }
  const checking = !!auth && !!workspaceId && !status && !unavailable;
  const recoverClaude = !!auth && assistant === 'Claude' && attempted && !match;
  const proceed = match || (attempted && !recoverClaude);
  const primary = proceed ? t('Continue') : recoverClaude ? t('Open Claude connectors') : direct
    ? !auth ? t('Preview setup') : t('Open {name}', { name })
    : t('Share setup instructions');
  const subtitle = tested ? t('MCPEmails received a request from {name}.', { name }) :
    match ? t('Try this question in a new chat to check inbox access.') :
    recoverClaude ? t('Finish signing in to give Claude access.') :
    assistant === 'API / curl' ? guide.intro :
    attempted && auth ? t('Check access by asking your assistant the question below.') : guide.intro;
  const shareAll = () => void share(desktopInstructions(assistant), true);
  const link = (label: string, id: string, press: () => void) => (
    <Touch testID={id} accessibilityRole="button" disabled={busy} style={s.link} onPress={press}>
      <Text style={[s.linkLabel, { color: air.blue }]}>{label}</Text>
    </Touch>
  );
  return (
    <View style={{ flex: 1, backgroundColor: air.page }}>
      <SetupSky />
      <ScrollView contentContainerStyle={s.scroll}>
        <View style={[s.column, { paddingHorizontal: Math.max(22, inset.left, inset.right), paddingBottom: inset.bottom + 14 }]}>
          <View style={s.hero} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[s.tile, { backgroundColor: air.paper }]}>
              <Image source={air.dark ? require('../ui/mark-dark.png') : require('../ui/mark.png')} style={{ width: 46, height: 46 }} resizeMode="contain" />
            </View>
            <SymbolView name={match ? { ios: 'checkmark.circle.fill', android: 'check_circle' } : { ios: 'link', android: 'link' }}
              size={23} tintColor={match ? air.green : air.blue} />
            <View style={[s.tile, { backgroundColor: air.paper }]}><SetupMark name={assistant} large /></View>
          </View>
          <View style={s.heading}>
            <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>
              {match ? t('{name} connected', { name }) : assistant === 'Other' ? t('Connect an assistant') : assistant === 'API / curl' ? t('Connect your client') : t('Connect {name}', { name })}
            </Text>
            <Text style={[s.summary, { color: air.body }]}>{subtitle}</Text>
            {!auth && <Text style={{ color: air.muted }}>{t('Preview only · No account changes')}</Text>}
          </View>
          <View style={[panel, { backgroundColor: air.paper }]}>
            {recoverClaude ? <View style={s.body}>
              <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]}</Text>
              <Text selectable style={[s.instruction, { color: air.ink }]}>{t('Ask Claude “{prompt}”', { prompt: testPrompt })}</Text>
            </View> : assistant !== 'API / curl' && !tested && (match || attempted && auth) ? <View style={s.body}>
              <Text selectable style={[s.instruction, { color: air.ink }]}>“{testPrompt}”</Text>
              {assistant === 'Muse' && !details && <Text style={[s.instruction, { color: air.body }]}>{guide.steps[guide.steps.length - 1]}</Text>}
              {link(t('Share question'), 'setup-share-prompt', () => void share(testPrompt))}
            </View> : !match && <View style={s.body}>
              {assistant === 'Claude' ?
                <>
                  <Text style={[s.instruction, { color: air.body }]}>{guide.steps[1]}</Text>
                  <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]}</Text>
                </>
                : directory ? <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]} {guide.steps[1]}</Text>
                : assistant === 'ChatGPT' ? <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]} {chatGPTExisting}</Text>
                : assistant === 'Muse' ? null :
                <Text style={[s.instruction, { color: air.body }]}>{guide.steps[0]}</Text>}
              {!directory && (assistant === 'Muse' || assistant === 'ChatGPT' || guide.platform === 'Terminal') &&
                <Text selectable style={[s.code, { color: air.ink }]}>{value}</Text>}
            </View>}
            <Touch testID="setup-manual" accessibilityRole="button" accessibilityState={{ expanded: details }}
              style={[s.toggle, { borderColor: air.line }]} onPress={() => setDetails(old => !old)}>
              <Text style={[s.bold, s.flex, { color: air.ink }]}>{details ? t('Hide setup details') : t('Setup details')}</Text>
              <SymbolView name={details ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }}
                size={16} tintColor={air.muted} />
            </Touch>
            {details && <View style={s.body} testID={!auth && assistant === 'Claude' ? 'setup-claude-preview' : 'setup-details'}>
              {guide.steps.map((step, i) => <View style={s.row} key={step}>
                <Text style={[s.bold, { color: air.blue }]}>{i + 1}</Text>
                <Text selectable style={[s.flex, s.instruction, { color: air.body }]}>{step}</Text>
              </View>)}
              {!directory && <View style={[s.codePanel, { backgroundColor: air.page }]}>
                <Text style={[s.caption, { color: air.muted }]}>{caption}</Text>
                <Text selectable style={[s.code, { color: air.ink }]}>{value}</Text>
                {assistant === 'Codex' && <Text selectable style={[s.code, { color: air.ink }]}>{commands.Codex}{'\n'}codex mcp login mcpemails</Text>}
                {link(t('Copy or share'), 'setup-copy', () => void share(value))}
              </View>}
              {auth && assistant === 'Claude' && !match &&
                link(t('Add in browser'), 'setup-browser', () => void open(true))}
              {(direct || attempted) && link(t('Share desktop instructions'), 'setup-share', shareAll)}
            </View>}
          </View>
          {!!error && <Text accessibilityRole="alert" style={[s.note, { color: air.error }]}>{error}</Text>}
          {attempted && unavailable && !match && <Text style={[s.note, { color: air.muted }]}>{t('Can’t check activity right now. You can continue and try later.')}</Text>}
          <View style={s.footer}>
            <Action testID={proceed ? 'setup-next' : direct ? 'setup-open-assistant' : 'setup-share'} label={primary}
              busy={busy || (checking && !attempted)} onPress={proceed ? next : direct ? () => void open(false, recoverClaude) : shareAll} />
            {!proceed && (assistant === 'Claude' && auth && !attempted
              ? link(t('Open existing connector'), 'setup-existing', () => void open(false, true))
              : link(t('Skip for now'), 'setup-next', next))}
            {attempted && !match && !recoverClaude && direct && auth && link(t('Open again'), 'setup-retry-assistant', () => void open(true))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  scroll: { flexGrow: 1, alignItems: 'center' },
  column: { flexGrow: 1, width: '100%', maxWidth: 520, paddingTop: 28, gap: 22 },
  hero: { flexDirection: 'row', gap: 16, alignItems: 'center', justifyContent: 'center' },
  tile: { ...rounded, width: 76, height: 76, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#164882', shadowOpacity: .1, shadowOffset: { width: 0, height: 5 }, shadowRadius: 12, elevation: 2 },
  heading: { gap: 8, alignItems: 'center' },
  title: { fontSize: 30, fontWeight: '700', letterSpacing: -.9, textAlign: 'center' },
  summary: { fontSize: 17, lineHeight: 24, textAlign: 'center' },
  body: { padding: 18, gap: 12 },
  instruction: { fontSize: 16, lineHeight: 23 },
  row: { flexDirection: 'row', gap: 12 },
  flex: { flex: 1 },
  bold: { fontWeight: '600', fontSize: 16, lineHeight: 23 },
  caption: { fontWeight: '600', fontSize: 14 },
  codePanel: { ...rounded, gap: 8, padding: 12, borderRadius: 14 },
  code: { fontSize: 14, lineHeight: 21, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  toggle: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, minHeight: 54, gap: 12, borderTopWidth: StyleSheet.hairlineWidth },
  footer: { marginTop: 'auto', gap: 4 },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  linkLabel: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
  note: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
