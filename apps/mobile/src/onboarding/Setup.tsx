import { useBrowserLifetime } from './useBrowserLifetime';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { useRef, useState } from 'react';
import { Image, Platform, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { Action, rounded } from '../ui/Air';
import { Touch, space } from '../ui/Touch';
import { SetupMark, type MailProvider } from './SetupMark';
import { SetupArt } from './SetupArt';
import type { useAuth } from '../auth/useAuth';
import { assistants, type Assistant, type InboxStatus, type SetupEvent, type SetupState } from './model';
import { desktopInstructions, instructions, testPrompt } from './instructions';
import { openSetupPage, stagingServer, type SetupDestination } from './services';

type Props = {
  auth: ReturnType<typeof useAuth> | null;
  state: SetupState;
  send: (event: SetupEvent) => void;
  changeAssistant: () => void;
  finish: () => void;
  status: InboxStatus;
  retry: () => void;
  workspaceId?: string;
  grouped?: boolean;
  testMode?: boolean;
  openSettings?: (page: 'Approvals' | 'Notifications') => void;
};

const providers = {
  gmail: 'Gmail or Google Workspace',
  outlook: 'Outlook or Microsoft 365',
  icloud: 'iCloud Mail',
  imap: 'Other email provider',
} as const;

function Illustration({ step }: Pick<SetupState, 'step'>) {
  const air = useAttention();
  const { width, height, fontScale } = useWindowDimensions();
  const artHeight = Math.min(height * .15, height < 720 || fontScale > 1.3 ? 76 : step === 'mailbox' ? 128 : 94);
  const span = Math.min(width, artHeight * 3.1);
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={{ width, height: artHeight, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <LinearGradient colors={[air.page, air.dark ? '#1b355b' : '#b2dfff', air.page]} style={StyleSheet.absoluteFill} />
      <Image source={air.dark ? require('../ui/bank-night.png') : require('../ui/bank-day.png')}
        style={{ position: 'absolute', width: span * .71, height: span * .33, left: -span * .2, bottom: 0 }} />
      <Image source={air.dark ? require('../ui/wisp-night.png') : require('../ui/wisp-day.png')}
        style={{ position: 'absolute', width: span * .64, height: span * .29, right: -span * .18, bottom: 0 }} />
      <SetupArt size={Math.min(76, artHeight * .68)} step={step} />
    </View>
  );
}

function Choice({ label, id, onPress, mark, detail, first, disabled }: {
  label: string; id: string; onPress: () => void; mark: MailProvider | Assistant;
  detail?: string; first?: boolean; disabled?: boolean;
}) {
  const air = useAttention();
  return (
    <Touch accessibilityRole="button" testID={id} disabled={disabled}
      onPress={() => { feedback(); onPress(); }}
      style={[s.row, !detail ? [panel, s.provider, { backgroundColor: air.paper }] :
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line }]}>
      <SetupMark name={mark} />
      <View style={[s.grow, s.rowLabel]}>
        <Text style={[s.label, { color: air.ink }]}>{label}</Text>
        {!!detail && <Text style={[s.caption, { color: air.muted }]}>{detail}</Text>}
      </View>
      <SymbolView size={16} tintColor={air.muted} name={{ ios: 'chevron.right', android: 'chevron_right' }} />
    </Touch>
  );
}

function AssistantGuide({ assistant, live, open, opening, error }: {
  assistant: Assistant; live: boolean; open: () => void; opening: boolean; error: boolean;
}) {
  const air = useAttention();
  const guide = instructions[assistant];
  const [preview, setPreview] = useState(false);
  const [manual, setManual] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  async function share(message: string) {
    setShareFailed(false);
    try { await Share.share({ message }); } catch { setShareFailed(true); }
  }
  const value = guide.command ?? stagingServer;
  return <>
    {assistant === 'ChatGPT' && live && <>
      <Action label="Open ChatGPT Plugins on web" testID="setup-open-assistant" busy={opening} onPress={open} />
      {error && <Text accessibilityRole="alert" style={[s.hint, { color: air.error }]}>Couldn’t open Plugins. Use the instructions below on your computer.</Text>}
    </>}
    {assistant === 'Claude' && <>
      {preview ? <View testID="setup-claude-preview" style={[panel, s.card, { backgroundColor: air.paper }]}>
        <Text accessibilityRole="header" style={[s.label, { color: air.ink }]}>Connector preview</Text>
        <Text style={[s.instruction, { color: air.body }]}>Name · MCPEmails</Text>
        <Text selectable style={[s.code, { color: air.ink }]}>{stagingServer}</Text>
        <Text style={[s.hint, { color: air.body }]}>Claude would ask you to review these details. No access was granted.</Text>
      </View> : <Action label={live ? 'Open Claude connector' : 'Preview Claude connector'}
        testID="setup-open-assistant" busy={opening} onPress={live ? open : () => setPreview(true)} />}
      {error && <Text accessibilityRole="alert" style={[s.hint, { color: air.error }]}>Couldn’t open Claude. Try again or follow the steps below.</Text>}
    </>}
    {assistant === 'Claude' && !error && <Touch accessibilityRole="button" accessibilityState={{ expanded: manual }}
      testID="setup-manual" style={s.change} onPress={() => setManual(!manual)}>
      <Text style={[s.label, { color: air.blue }]}>{manual ? 'Hide manual setup' : 'Set up manually'}</Text>
    </Touch>}
    {(assistant !== 'Claude' || manual || error) && <View style={[panel, s.card, { backgroundColor: air.paper }]}>
      {guide.steps.map((line, index) => <View key={line} style={s.line}>
        <Text style={[s.number, { color: air.blue, backgroundColor: air.wash }]}>{index + 1}</Text>
        <Text style={[s.grow, s.instruction, { color: air.body }]}>{line}</Text>
      </View>)}
      <View style={[s.codePanel, { backgroundColor: air.page }]}>
        <Text style={[s.caption, { color: air.muted }]}>{guide.command ? assistant === 'Cursor' ? 'Cursor configuration' : 'Terminal command' : 'Staging server URL'}</Text>
        <Text selectable style={[s.code, { color: air.ink }]}>{value}</Text>
        <Touch accessibilityRole="button" testID="setup-copy" style={s.change} onPress={() => share(value)}>
          <Text style={[s.label, { color: air.blue }]}>Copy or share</Text>
        </Touch>
      </View>
    </View>}
    <Touch accessibilityRole="button" testID="setup-share" style={s.change} onPress={() => share(desktopInstructions(assistant))}>
        <Text style={[s.label, { color: air.blue }]}>Share desktop instructions</Text>
    </Touch>
    {shareFailed && <Text accessibilityRole="alert" style={[s.hint, { color: air.error }]}>Sharing unavailable. Touch and hold text in the setup steps to copy it.</Text>}
  </>;
}

export function Setup({ auth, workspaceId, state: { step, assistant }, send, finish, changeAssistant, status, retry, grouped, testMode, openSettings }: Props) {
  const browserSignal = useBrowserLifetime(auth, workspaceId);
  const air = useAttention();
  const insets = useSafeAreaInsets();
  const [promptError, setPromptError] = useState(false);
  const [provider, choose] = useState<MailProvider>();
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState(false);
  const pending = useRef(false);
  const live = auth?.environment === 'staging' && auth.status === 'signedIn' && !auth.automatic;
  const guide = step === 'assistant' && assistant ? instructions[assistant] : null;
  const connected = live && status === 'connected';
  const next = () => send({ type: 'next' });
  const skip = () => send({ type: 'skip' });
  async function open(destination: SetupDestination) {
    if (!live || pending.current) return;
    pending.current = true;
    setError(false);
    setOpening(true);
    const accepted = await openSetupPage(auth, destination, undefined, { signal: browserSignal(), workspaceId });
    if (accepted) retry();
    pending.current = false;
    setOpening(false);
    setError(!accepted);
  }
  function handoff(name: MailProvider) {
    choose(name);
    if (live) void open(name);
  }
  const title = step === 'mailbox' ? connected ? 'Inbox connected' : 'Connect your inbox'
    : step === 'assistant' ? guide ? assistant === 'Other' ? 'Other assistants' : 'Connect ' + assistant : 'Choose your assistant'
    : grouped ? 'How should your assistant send?' : 'Review before sending';
  const description = step === 'mailbox'
    ? connected ? 'MCPEmails found a connected inbox on your account.'
      : 'Signing in doesn’t give access to email. Connect an inbox so your assistant can find messages and draft replies.'
    : step === 'assistant' ? guide ? !live && assistant === 'Claude' ? 'See what Claude would open or follow the steps on your computer.' : guide.intro : 'Choose where you’ll ask about your email.'
    : null;
  return (
    <ScrollView style={{ backgroundColor: air.page }}
      contentContainerStyle={[s.page, { paddingBottom: Math.max(16, insets.bottom) + 8 }]}>
      {!guide && <Illustration step={step} />}
      <View style={[s.column, { paddingHorizontal: Math.max(space[24], insets.left, insets.right) }]}>
        <View style={s.heading}>
          <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{title}</Text>
          {description && <Text style={[s.description, { color: air.body }]}>{description}</Text>}
          {!live && step !== 'mailbox' && <Text style={[s.caption, { color: air.muted, textAlign: 'center' }]}>Preview only · No account changes</Text>}
        </View>
        {step === 'mailbox' && !connected && (provider ? <>
          <View style={[panel, s.card, { backgroundColor: air.paper }]}>
            <View style={[s.line, { alignItems: 'center' }]}>
              <SetupMark name={provider} />
              <Text style={[s.label, s.grow, { color: air.ink }]}>{providers[provider]}</Text>
            </View>
            <Text accessibilityLiveRegion="polite" style={[s.instruction, { color: error ? air.error : air.body }]}>
              {!live ? 'Preview only. In the browser, you would confirm your MCPEmails account and follow the provider’s steps. No inbox was connected.'
                : error ? 'Couldn’t open the browser. Try again or choose another provider.'
                : status === 'loading' ? 'Checking your account…'
                : status === 'missing' ? 'No connected inbox found yet. Check that you signed in to the same MCPEmails account in the browser and finished granting access.'
                : 'We can’t confirm inbox access right now. If you finished in the browser, check again or continue.'}
            </Text>
            {live && !error && <Action label="Check again" testID="setup-retry" busy={status === 'loading'} onPress={retry} />}
            {live && <Action secondary={!error} label="Retry in browser" testID="setup-open-mailbox" busy={opening} onPress={() => handoff(provider)} />}
            <Action secondary label="Choose another provider" testID="setup-change-provider" disabled={opening}
              onPress={() => { choose(undefined); setError(false); }} />
          </View>
        </> : <>
          <View style={s.providers}>
            {(Object.keys(providers) as MailProvider[]).map(name => <Choice key={name} id={'setup-inbox-' + name}
              mark={name} label={providers[name]} disabled={opening} onPress={() => handoff(name)} />)}
          </View>
          {live && (status === 'unknown' || status === 'error') && <Action label="Check existing connection" secondary testID="setup-retry" onPress={retry} />}
          <Text style={[s.hint, { color: air.body }]}>{live ? 'Opens in your browser. Use the same MCPEmails account, then return here.' : 'Preview only · No inbox will be connected'}</Text>
        </>)}
        {step === 'assistant' && !guide && <View style={[panel, { backgroundColor: air.paper }]}>
          {assistants.map((name, i) => <Choice key={name} mark={name} first={i === 0} label={name === 'Other' ? 'Other MCP assistant' : name}
            detail={instructions[name].platform} id={'setup-choose-' + name.toLowerCase().replaceAll(' ', '-')}
            onPress={() => send({ type: 'assistant', assistant: name })} />)}
        </View>}
        {guide && assistant && <AssistantGuide assistant={assistant} live={live} opening={opening} error={error} open={() => open(assistant === 'ChatGPT' ? 'ChatGPT' : 'Claude')} />}
        {step === 'approvals' && <>
          {assistant && <View style={[panel, s.card, { backgroundColor: air.paper }]}>
            <Text style={[s.label, { color: air.ink }]}>Check assistant access</Text>
            <Text style={[s.instruction, { color: air.body }]}>Ask {assistant === 'Other' ? 'your assistant' : assistant} after connecting your inbox.</Text>
            <Text selectable style={[s.instruction, { color: air.ink }]}>“{testPrompt}”</Text>
            <Touch accessibilityRole="button" testID="setup-share-prompt" style={s.change}
              onPress={() => { setPromptError(false); void Share.share({ message: testPrompt }).catch(() => setPromptError(true)); }}>
              <Text style={[s.label, { color: air.blue }]}>Copy or share prompt</Text>
            </Touch>
            {promptError && <Text accessibilityRole="alert" style={{ color: air.error }}>Touch and hold the prompt to copy it.</Text>}
          </View>}
          <View style={[panel, s.card, { backgroundColor: air.paper }]}>
            <Text style={[s.label, { color: air.ink }]}>Sending rules</Text>
            <Text style={[s.instruction, { color: air.body }]}>Choose {grouped ? 'Review before sending' : 'Dashboard approval'} for your mailbox to review requests on your phone. Open Attention to decide, then check Recent activity for the outcome.</Text>
            <Text style={[s.instruction, { color: air.body }]}>Your existing rules stay in place until you change them. Phone alerts are optional on each device.</Text>
          </View>
          {live && openSettings ? <>
            <Action secondary label="Review sending rules" testID="setup-open-rules" onPress={() => openSettings('Approvals')} />
            <Action secondary label="Phone notifications" testID="setup-open-alerts" onPress={() => openSettings('Notifications')} />
          </> : live && <Action secondary label="Review sending rules"  testID="setup-open-rules" busy={opening} onPress={() => open('mailbox')} />}
          {error && <Text accessibilityRole="alert" style={[s.hint, { color: air.error }]}>Couldn’t open your browser. Try again later.</Text>}
        </>}
        <View style={s.actions}>
          {step === 'mailbox' && (connected || (!live && provider)
            ? <Action label="Continue" testID="setup-next" onPress={next} />
            : <Action secondary label={provider && !error ? 'Continue without verification' : 'Skip inbox'}
                testID="setup-later" disabled={opening} onPress={skip} />)}
          {step === 'assistant' && (guide ? <>
            <Action label="Continue" testID="setup-next" disabled={opening} onPress={next} />
            <Action secondary label="Choose another assistant" testID="setup-change" onPress={changeAssistant} />
          </> : <Action secondary label="Skip assistant" testID="setup-later" onPress={skip} />)}
          {step === 'approvals' && <Action label={testMode ? 'Explore sample emails' : 'Go to Attention'} testID="setup-finish" onPress={finish} />}
        </View>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  page: { alignItems: 'center', flexGrow: 1 },
  column: { width: '100%', maxWidth: 540, flexGrow: 1, gap: space[20], paddingTop: space[8] },
  heading: { gap: space[8], marginBottom: space[4] },
  title: { fontSize: 31, lineHeight: 37, fontWeight: '700', letterSpacing: -1.1, textAlign: 'center' },
  description: { fontSize: 17, lineHeight: 24, textAlign: 'center' },
  label: { fontSize: 17, fontWeight: '600' },
  line: { flexDirection: 'row', gap: space[12], alignItems: 'flex-start' },
  number: { ...rounded, overflow: 'hidden', borderRadius: 14, minWidth: 26, textAlign: 'center', fontSize: 15, lineHeight: 26, fontWeight: '700' },
  codePanel: { ...rounded, borderRadius: 14, padding: space[12], gap: space[4] },
  caption: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
  code: { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 14, lineHeight: 21 },
  providers: { gap: space[8] },
  provider: { paddingVertical: space[12], minHeight: 64 },
  instruction: { fontSize: 16, lineHeight: 22 },
  card: { padding: space[16], gap: space[16] },
  rowLabel: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space[8] },
  row: { minHeight: 52, paddingHorizontal: space[16], paddingVertical: space[8], gap: space[12], alignItems: 'center', flexDirection: 'row' },
  change: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  hint: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  actions: { paddingTop: space[4], gap: space[8], marginTop: 'auto' },
});
