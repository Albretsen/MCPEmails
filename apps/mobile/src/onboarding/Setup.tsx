import { t } from '../i18n/index.ts';
import { JourneyChoice } from '../journey/JourneyChoice';
import { chosenPrompt } from '../journey/events';
import { isHosted } from '../auth/deployment.ts';
import { PracticeReview } from './PracticeReview';
import { assistantCheck, alertDetail } from './firstApproval';
import { usePushPreference } from '../notifications/useApprovalPush';
import { SetupRules } from './SetupRules';
import { Mark, Row, Section } from '../settings/Rows';
import type { Store } from '../settings/presentation';
import { AuthNotice } from '../ui/AuthNotice';
import type { BrowserStep } from './useSetupBrowser';
import { useAssistantStatus } from './useAssistantStatus';
import { needsAssistant } from './assistantStatus';
import { AssistantGuide } from './AssistantGuide';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from '../ui/Symbol';
import { useState } from 'react';
import { Image, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import { Touch, space } from '../ui/Touch';
import { SetupMark, type MailProvider } from './SetupMark';
import { SetupArt } from './SetupArt';
import type { useAuth } from '../auth/useAuth';
import { assistants, type Assistant, type InboxStatus, type SetupEvent, type SetupState } from './model';
import { clientIds, displayName, instructions, testPrompt } from './instructions';

type Props = {
  auth: ReturnType<typeof useAuth> | null;
  state: SetupState;
  send: (event: SetupEvent) => void;
  browser?: { pending?: BrowserStep; start: (step: BrowserStep) => void };
  finish: () => void;
  onPracticeRejected?: () => void;
  status: InboxStatus;
  retry: () => void;
  workspaceId?: string;
  canConnect?: boolean;
  grouped?: boolean;
  store?: Store;
  testMode?: boolean;
  openSettings?: (page: 'Approvals' | 'Notifications') => void;
};

const providers = {
  gmail: t('Gmail or Google Workspace'),
  outlook: t('Outlook or Microsoft 365'),
  icloud: 'iCloud Mail',
  imap: t('Other email provider'),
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

export function Setup({ auth, browser, store, workspaceId, canConnect = true, state: { step, assistant }, send, finish, status, retry, grouped, testMode, openSettings, onPracticeRejected }: Props) {
  const air = useAttention();
  const insets = useSafeAreaInsets();
  const [practice, setPractice] = useState(false);
  const [mailboxId, selectMailbox] = useState<string>();
  const push = usePushPreference();
  const [promptError, setPromptError] = useState(false);
  const [provider, choose] = useState<MailProvider>();
  const [more, setMore] = useState(false);
  const live = !!auth && isHosted(auth.environment) && auth.status === 'signedIn' && !auth.automatic;
  const progress = useAssistantStatus(live && step !== 'mailbox' ? auth : null, workspaceId, 'guide');
  const connected = live && (step === 'mailbox' ? status === 'connected' :
    !!progress.status && !needsAssistant(progress.status));
  const next = () => send({ type: 'next' });
  const skip = () => send({ type: 'skip' });
  // The offline sample can preview the old choices, never a live session.
  if (!live && step === 'assistant' && assistant) return <AssistantGuide assistant={assistant} auth={null} next={next} />;
  const current = live && store && !store.preview && store.data.workspaceId === workspaceId &&
    store.data.user.id === auth.userId ? store : null;
  const suggestion = current && status === 'connected' && progress.status?.connected && !progress.unavailable && !progress.mismatch
    ? chosenPrompt() : undefined;
  const check = assistantCheck(progress.status, progress.unavailable || progress.mismatch);
  if (practice && current && step === 'approvals' && onPracticeRejected)
    return <PracticeReview cancel={() => setPractice(false)} reject={() => {
      setPractice(false);
      onPracticeRejected();
    }} />;
  const title = step === 'mailbox' ? connected ? t('Inbox connected') : t('Connect your inbox')
    : step === 'assistant' ? !live ? t('Choose your assistant') : connected ? t('Assistant connected') : t('Connect an assistant')
    : current ? suggestion ? t('Try your first request') : t('Your first approval') : grouped ? t('How should your assistant send?') : t('Review before sending');
  const description = step === 'mailbox'
    ? connected ? t('MCPEmails found a connected inbox on your account.')
      : t('Signing in doesn’t give access to email. Connect an inbox so your assistant can find messages and draft replies.')
    : step === 'assistant' ? !live ? t('Where do you want to use MCPEmails?') :
      connected ? t('Ask your assistant which inboxes it can access.') :
      t('Choose your assistant and review access in your browser. Return here when you’re done.')
    : null;
  return (
    <ScrollView style={{ backgroundColor: air.page }}
      contentContainerStyle={[s.page, { paddingBottom: Math.max(16, insets.bottom) + 8 }]}>
      <Illustration step={step} />
      <View style={[s.column, step === 'approvals' && current && { gap: 12 }, { paddingHorizontal: Math.max(space[24], insets.left, insets.right) }]}>
        <View style={s.heading}>
          {current && step !== 'approvals' && <Text style={[s.hint, { color: air.body }]}>
            {step === 'mailbox' ? t('1 of 2 · Inbox') : t('2 of 2 · AI assistant')}
          </Text>}
          <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{title}</Text>
          {description && <Text style={[s.description, { color: air.body }]}>{description}</Text>}
          {!live && step !== 'mailbox' && <Text style={[s.caption, { color: air.muted, textAlign: 'center' }]}>{t('Preview only · No account changes')}</Text>}
        </View>
        {live && step === 'mailbox' && !connected && !canConnect &&
          <Text style={[s.hint, { color: air.body }]}>{t('Ask a workspace owner to connect an inbox.')}</Text>}
        {step === 'mailbox' && !live && (provider ? <View style={[panel, s.card, { backgroundColor: air.paper }]}>
            <View style={[s.line, { alignItems: 'center' }]}>
              <SetupMark name={provider} />
              <Text style={[s.label, s.grow, { color: air.ink }]}>{providers[provider]}</Text>
            </View>
            <Text style={[s.instruction, { color: air.body }]}>{t('Preview only. No inbox was connected.')}</Text>
            <Action secondary label={t('Choose another provider')} testID="setup-change-provider" onPress={() => choose(undefined)} />
          </View> : <View style={s.providers}>
            {(Object.keys(providers) as MailProvider[]).map(name => <Choice key={name} id={'setup-inbox-' + name}
              mark={name} label={providers[name]} onPress={() => choose(name)} />)}
            <Text style={[s.hint, { color: air.body }]}>{t('Preview only · No inbox will be connected')}</Text>
          </View>)}
        {step === 'assistant' && !live && <View style={[panel, { backgroundColor: air.paper }]}>
          {assistants.filter(name => more || ['Claude', 'ChatGPT', 'Cursor', 'VS Code', 'Claude Code', 'Codex', 'Gemini CLI'].includes(name))
            .map((name, i) => <Choice key={name} mark={name} first={i === 0} label={displayName(name)}
              detail={t(instructions[name].platform)} id={'setup-choose-' + (name === 'API / curl' ? clientIds[name] : name.toLowerCase().replaceAll(' ', '-'))}
              onPress={() => send({ type: 'assistant', assistant: name })} />)}
          <Touch accessibilityRole="button" testID="setup-more" style={s.change} accessibilityState={{ expanded: more }} onPress={() => setMore(!more)}>
            <Text style={[s.label, { color: air.blue }]}>{more ? t('Show fewer') : t('More assistants')}</Text>
          </Touch>
        </View>}
        {step === 'approvals' && current && <>
          {suggestion && <View style={{ gap: 10 }}>
            <Text style={[s.label, { color: air.ink }]}>{t('Ask in your AI assistant')}</Text>
            <Text selectable style={[s.instruction, { color: air.body }]}>{suggestion}</Text>
            <Action label={t('Share prompt')} testID="setup-share-goal" onPress={() => {
              setPromptError(false);
              void Share.share({ message: suggestion }).catch(() => setPromptError(true));
            }} />
          </View>}
          {!suggestion && onPracticeRejected && <View style={{ gap: 6 }}>
            <Action label={t('Try a practice approval')} testID="setup-practice" onPress={() => setPractice(true)} />
            <Text style={[s.hint, { color: air.body }]}>{t('On this phone only. No email or alert will be sent.')}</Text>
          </View>}
          <Section label={t('Your account')}>
            <Row title={check.title}
              id={check.action === 'share' ? 'setup-share-prompt' : 'setup-check-assistant'}
              detail={suggestion ? undefined : check.action === 'share' ? t('Share a prompt to check which inboxes it can access.') : undefined}
              icon={<Mark name={{ ios: 'sparkles', android: 'auto_awesome' }} />}
              disabled={!!browser?.pending}
              onPress={suggestion ? undefined : check.action === 'retry' ? progress.retry : check.action === 'connect' && browser ?
                () => browser.start('assistant') : check.action === 'share' ?
                  () => { setPromptError(false); void Share.share({ message: testPrompt }).catch(() => setPromptError(true)); } : undefined} />
            {openSettings && <Row id="setup-open-alerts" title={t('Phone notifications')} detail={alertDetail[push.state]}
              icon={<Mark name={{ ios: 'bell', android: 'notifications' }} />} onPress={() => openSettings('Notifications')} />}
          </Section>
          <SetupRules store={current} status={status} retry={retry} mailboxId={mailboxId} selectMailbox={selectMailbox}
            connect={canConnect && browser ? () => browser.start('inbox') : undefined} />
          {promptError && <Text selectable style={[s.instruction, { color: air.body }]}>{suggestion ? t('Select the prompt above to copy it.') : testPrompt}</Text>}
        </>}
        {step === 'approvals' && !current && <>
          {assistant && <View style={[panel, s.card, { backgroundColor: air.paper }]}>
            <Text style={[s.label, { color: air.ink }]}>{t('Check assistant access')}</Text>
            <Text style={[s.instruction, { color: air.body }]}>{t('Ask {name} after connecting your inbox.', { name: assistant === 'Other' ? t('your assistant') : assistant })}</Text>
            <Text selectable style={[s.instruction, { color: air.ink }]}>“{testPrompt}”</Text>
            <Touch accessibilityRole="button" testID="setup-share-prompt" style={s.change}
              onPress={() => { setPromptError(false); void Share.share({ message: testPrompt }).catch(() => setPromptError(true)); }}>
              <Text style={[s.label, { color: air.blue }]}>{t('Copy or share prompt')}</Text>
            </Touch>
            {promptError && <AuthNotice message={t('Touch and hold the prompt to copy it.')} dismiss={() => setPromptError(false)} />}
          </View>}
          <View style={[panel, s.card, { backgroundColor: air.paper }]}>
            <Text style={[s.label, { color: air.ink }]}>{t('Sending rules')}</Text>
            <Text style={[s.instruction, { color: air.body }]}>{t('Choose {rule} for your mailbox to review requests on your phone. Open Attention to decide, then check {activity} for the outcome.', { activity: t('Activity'), rule: grouped ? t('Review before sending') : t('Dashboard approval') })}</Text>
            <Text style={[s.instruction, { color: air.body }]}>{t('Your existing rules stay in place until you change them. Phone alerts are optional on each device.')}</Text>
          </View>
        </>}
        <View style={s.actions}>
          {live && step !== 'approvals' && <>
            {connected ? <Action label={t('Continue')} testID="setup-next" onPress={step === 'assistant' ? skip : next} /> :
              <>
                {step === 'mailbox' && (status === 'error' || status === 'unknown') ?
                  <Action label={t('Check connection')} testID="setup-retry" onPress={retry} /> :
                  (canConnect || step === 'assistant') && browser &&
                    <Action label={step === 'mailbox' ? t('Connect an inbox') : t('Connect an assistant')}
                      testID={step === 'mailbox' ? 'setup-open-inbox' : 'setup-open-assistant'}
                      busy={!!browser.pending || (step === 'mailbox' ? status === 'loading' : !progress.status && !progress.unavailable)}
                      onPress={() => browser.start(step === 'mailbox' ? 'inbox' : 'assistant')} />}
                <Touch accessibilityRole="button" testID="setup-later" disabled={!!browser?.pending} style={s.change} onPress={skip}>
                  <Text style={[s.label, { color: air.blue }]}>{t('Skip for now')}</Text>
                </Touch>
              </>}
          </>}
          {!live && step === 'mailbox' && (provider
            ? <Action label={t('Continue')} testID="setup-next" onPress={next} />
            : <Action secondary label={t('Skip inbox')} testID="setup-later" onPress={skip} />)}
          {!live && step === 'assistant' && <Touch accessibilityRole="button" testID="setup-later" style={s.change} onPress={skip}>
            <Text style={[s.label, { color: air.blue }]}>{t('Skip assistant')}</Text>
          </Touch>}
          {step === 'approvals' && <Action secondary={!!current && !!onPracticeRejected} label={testMode ? t('Explore sample emails') : t('Go to Attention')} testID="setup-finish" disabled={current?.saving && !current.pendingRule} onPress={finish} />}
        </View>
        {current && <JourneyChoice settings />}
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
  caption: { fontSize: 14, fontWeight: '600', lineHeight: 20 },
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
