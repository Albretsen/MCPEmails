import { t } from '../i18n/index.ts';
import { JourneyChoice } from '../journey/JourneyChoice';
import { chosenPrompt } from '../journey/events';
import { isHosted } from '../auth/deployment.ts';
import { usePracticeCard } from './PracticeReview';
import { type Decision, practiceReceipt } from './practice';
import { assistantCheck, inboxSummary } from './firstApproval';
import { PhoneNotifications } from '../settings/AskFirst';
import { Mark, Row, Section } from '../settings/Rows';
import type { PreferencePage, Store } from '../settings/presentation';
import type { BrowserStep } from './useSetupBrowser';
import { useAssistantStatus } from './useAssistantStatus';
import { needsAssistant } from './assistantStatus';
import { AssistantGuide } from './AssistantGuide';
import { useShare } from './useShare';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from '../ui/Symbol';
import { useState } from 'react';
import { Image, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { panel, useAttention } from '../attention/theme';
import { Action, ErrorText } from '../ui/Air';
import { haptic } from '../ui/haptics';
import { TextButton } from '../ui/TextButton';
import { Touch, space } from '../ui/Touch';
import { Sentence, Words } from '../ui/Words';
import { SetupMark, type MailProvider } from './SetupMark';
import { SetupArt } from './SetupArt';
import type { useAuth } from '../auth/useAuth';
import { assistants, type Assistant, type InboxStatus, type SetupEvent, type SetupState } from './model';
import { clientIds, displayName, instructions, testPrompt } from './instructions';

type Props = {
  auth: ReturnType<typeof useAuth> | null;
  /** `revisit`: opened from Attention, so it isn’t the last of three steps. */
  state: SetupState & { revisit?: boolean };
  send: (event: SetupEvent) => void;
  browser?: { pending?: BrowserStep; start: (step: BrowserStep) => void };
  finish: () => void;
  practice?: { open: () => void; answer?: Decision };
  openAssistant?: (name: Assistant) => void;
  openSettings?: (page: PreferencePage) => void;
  status: InboxStatus;
  retry: () => void;
  workspaceId?: string;
  canConnect?: boolean;
  store?: Store;
  testMode?: boolean;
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
      <LinearGradient colors={[air.page, air.sky, air.page]} style={StyleSheet.absoluteFill} />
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
      onPress={() => { haptic.select(); onPress(); }}
      style={[s.row, !detail ? [panel, s.provider, { backgroundColor: air.paper }] :
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line }]}>
      <SetupMark name={mark} />
      <View style={[s.grow, s.rowLabel]}>
        <Words beside={170} page={540} style={[s.label, { color: air.ink }]}>{label}</Words>
        {!!detail && <Text style={[s.caption, { color: air.muted }]}>{detail}</Text>}
      </View>
      <SymbolView size={16} tintColor={air.muted} name={{ ios: 'chevron.right', android: 'chevron_right' }} />
    </Touch>
  );
}

export function Setup({ auth, browser, store, workspaceId, canConnect = true, state: { step, assistant, revisit }, send, finish, status, retry, testMode, practice, openAssistant, openSettings }: Props) {
  const air = useAttention();
  const insets = useSafeAreaInsets();
  const side = Math.max(space[24], insets.left, insets.right);
  const { share, failed } = useShare();
  const [provider, choose] = useState<MailProvider>();
  const [more, setMore] = useState(false);
  const live = !!auth && isHosted(auth.environment) && auth.status === 'signedIn' && !auth.automatic;
  const progress = useAssistantStatus(live && step !== 'mailbox' ? auth : null, workspaceId, 'guide');
  const next = () => send({ type: 'next' });
  const skip = () => send({ type: 'skip' });
  usePracticeCard();
  // The offline sample can preview the old choices, never a live session.
  if (!live && step === 'assistant' && assistant) return <AssistantGuide assistant={assistant} next={next} />;
  const current = live && store && !store.preview && store.data.workspaceId === workspaceId &&
    store.data.user.id === auth.userId ? store : null;
  const inboxes = current ? inboxSummary(current) : undefined;
  // An inbox that was here a moment ago still is while the list is read again.
  const connected = live && (step === 'mailbox' ? status === 'connected' || !!inboxes :
    !!progress.status && !needsAssistant(progress.status));
  const check = assistantCheck(progress.status, progress.unavailable || progress.mismatch);
  const suggestion = inboxes && check.action === 'open' ? chosenPrompt() : undefined;
  const connect = canConnect && browser ? () => browser.start('inbox') : undefined;
  const title = step === 'mailbox' ? connected ? t('Inbox connected') : t('Connect an inbox')
    : step === 'assistant' ? !live ? t('Choose your assistant') : connected ? t('Assistant connected') : t('Connect an assistant')
    : suggestion ? t('Ask your assistant') : t('You decide what goes out');
  const description = step === 'mailbox'
    ? connected ? t('MCPEmails found a connected inbox on your account.')
      : t('Signing in doesn’t give access to email. Connect an inbox so your assistant can find emails and draft replies.')
    : step === 'assistant' ? !live ? t('Where do you want to use MCPEmails?') :
      connected ? t('Ask your assistant which inboxes it can access.') :
      t('Choose your assistant and review access in your browser. Return here when you’re done.')
    : practice?.answer ? practiceReceipt(practice.answer) : t('When your assistant wants to send an email, you can approve or reject it here.');
  const leave = testMode ? t('Explore sample emails') : t('Go to Attention');
  return (
    <ScrollView style={{ backgroundColor: air.page }}
      contentContainerStyle={[s.page, { paddingBottom: Math.max(16, insets.bottom) + 8 }]}>
      <Illustration step={step} />
      <View style={[s.column, { maxWidth: 492 + 2 * side, paddingHorizontal: side }]}>
        <View style={s.heading}>
          {current && !revisit && <Text style={[s.hint, { color: air.body }]}>
            {step === 'mailbox' ? t('1 of 3 · Inbox') : step === 'assistant' ? t('2 of 3 · Assistant') : t('3 of 3 · Requests')}
          </Text>}
          <Words beside={48} page={540} accessibilityRole="header" style={[s.title, { color: air.ink }]}>{title}</Words>
          {suggestion ? <Text selectable style={[s.description, { color: air.body }]}>{suggestion}</Text>
            : <Sentence style={[s.description, { color: air.body }]}>{description}</Sentence>}
          {!live && step !== 'mailbox' && <Text style={[s.caption, { color: air.muted, textAlign: 'center' }]}>{t('Preview only · No account changes')}</Text>}
        </View>
        {live && step === 'mailbox' && !connected && !canConnect &&
          <Sentence style={[s.hint, { color: air.body }]}>{t('Ask a workspace owner or admin to connect an inbox.')}</Sentence>}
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
          <TextButton testID="setup-more" label={more ? t('Show fewer') : t('More assistants')} expanded={more} onPress={() => setMore(!more)} />
        </View>}
        {step === 'approvals' && current && <>
          {/* Right under the text: after an answer the card with Undo lies over the bottom of the screen. */}
          {suggestion ? <Action label={t('Share prompt')} testID="setup-share-goal" onPress={() => void share(suggestion)} />
            : practice && !practice.answer ? <Action label={t('Try a practice request')} testID="setup-practice" onPress={practice.open} />
              : <Action label={leave} testID="setup-finish" onPress={finish} />}
          {!!failed && <Text accessibilityLiveRegion="polite" style={[s.hint, { color: air.body }]}>{t('Hold the prompt to copy it.')}</Text>}
          <Section>
            {inboxes && openSettings
              ? <Row id="setup-inboxes" title={inboxes.title} detail={inboxes.text} onPress={() => openSettings(inboxes.page)}
                  icon={<Mark name={{ ios: 'envelope', android: 'mail' }} tone={inboxes.asks ? 'blue' : 'amber'} />} />
              : <Row id="setup-inboxes" title={connect ? t('Connect an inbox') : t('No inboxes')} detail={connect ? undefined : t('Ask a workspace owner or admin to connect an inbox.')} onPress={connect}
                  icon={<Mark name={{ ios: 'envelope', android: 'mail' }} />} disabled={!!browser?.pending} />}
            <Row id="setup-check-assistant" title={check.title} detail={check.text} icon={<Mark name={{ ios: 'sparkles', android: 'auto_awesome' }} />}
              onPress={check.action === 'retry' ? () => void progress.retry() : check.action === 'connect' && browser ? () => browser.start('assistant')
                : check.action === 'open' && openAssistant ? () => openAssistant(check.name) : undefined} />
            <PhoneNotifications id="setup-notify" />
          </Section>
        </>}
        {step === 'approvals' && !current && assistant && <View style={[panel, s.card, { backgroundColor: air.paper }]}>
          <Words beside={88} page={540} style={[s.label, { color: air.ink }]}>{t('Check assistant access')}</Words>
          <Text style={[s.instruction, { color: air.body }]}>{t('Ask {name} after connecting your inbox.', { name: assistant === 'Other' ? t('your assistant') : assistant })}</Text>
          <Text selectable style={[s.instruction, { color: air.ink }]}>{t('“{value}”', { value: testPrompt })}</Text>
          <TextButton testID="setup-share-prompt" label={t('Share prompt')} onPress={() => void share(testPrompt)} />
          {!!failed && <Text accessibilityLiveRegion="polite" style={[s.instruction, { color: air.body }]}>{t('Hold the prompt to copy it.')}</Text>}
        </View>}
        <View style={s.actions}>
          {live && step !== 'approvals' && <>
            {connected ? <Action label={t('Continue')} testID="setup-next" onPress={step === 'assistant' ? skip : next} /> :
              <>
                {step === 'mailbox' && status === 'error' && <ErrorText message={t('Couldn’t check your inboxes. Try again.')} />}
                {step === 'mailbox' && (status === 'error' || status === 'unknown') ?
                  <Action label={t('Try again')} testID="setup-retry" onPress={retry} /> :
                  (canConnect || step === 'assistant') && browser &&
                    <Action label={step === 'mailbox' ? t('Connect an inbox') : t('Connect an assistant')}
                      testID={step === 'mailbox' ? 'setup-open-inbox' : 'setup-open-assistant'}
                      busy={!!browser.pending || (step === 'mailbox' ? status === 'loading' : !progress.status && !progress.unavailable)}
                      onPress={() => browser.start(step === 'mailbox' ? 'inbox' : 'assistant')} />}
                <TextButton testID="setup-later" label={t('Skip for now')} disabled={!!browser?.pending} onPress={skip} />
              </>}
          </>}
          {!live && step === 'mailbox' && (provider
            ? <Action label={t('Continue')} testID="setup-next" onPress={next} />
            : <Action secondary label={t('Skip inbox')} testID="setup-later" onPress={skip} />)}
          {!live && step === 'assistant' && <TextButton testID="setup-later" label={t('Skip assistant')} onPress={skip} />}
          {step === 'approvals' && (!current ? <Action label={leave} testID="setup-finish" onPress={finish} />
            : suggestion || (practice && !practice.answer) ? <Action secondary label={leave} testID="setup-finish" onPress={finish} />
              : practice && <TextButton label={t('Practice again')} testID="setup-practice" onPress={practice.open} />)}
        </View>
        {current && <JourneyChoice settings />}
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  grow: { flex: 1 },
  page: { alignItems: 'center', flexGrow: 1 },
  column: { width: '100%', flexGrow: 1, gap: space[20], paddingTop: space[8] },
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
  hint: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  actions: { paddingTop: space[4], gap: space[8], marginTop: 'auto' },
});
