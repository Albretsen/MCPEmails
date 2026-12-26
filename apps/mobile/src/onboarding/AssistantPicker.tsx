import { t } from '../i18n/index.ts';
import { type ReactNode, useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type { useAuth } from '../auth/useAuth';
import { production } from '../auth/deployment';
import { useAttention } from '../attention/theme';
import { Action, ErrorText } from '../ui/Air';
import { TextButton } from '../ui/TextButton';
import { space } from '../ui/Touch';
import type { AppData } from '../settings/contract';
import { Page, Row, Section } from '../settings/Rows';
import { SetupMark } from './SetupMark';
import { useAssistantStatus } from './useAssistantStatus';
import { useShare } from './useShare';
import { assistantState, nextStep } from './assistantStatus';
import type { useSetupBrowser } from './useSetupBrowser';
import { assistants, clientIds, type Assistant } from './model';
import { instructions, desktopInstructions, displayName, chatGPTExisting } from './instructions';
import { commands, desktopLink, stagingServer } from './assistantLinks';

type Props = {
  auth: ReturnType<typeof useAuth>;
  data: AppData;
  browser: ReturnType<typeof useSetupBrowser>;
  client?: Assistant;
  focused: () => boolean;
  choose: (client: Assistant) => void;
};

// Store just a navigation preference. No email, workspace ID, URL, browser
// credential or authorization state is restored from this record.
function useRecent(auth: Props['auth'], workspace: string, selection?: Assistant) {
  const focused = useIsFocused();
  const [last, setLast] = useState<Assistant>();
  useEffect(() => {
    if (!focused) return;
    let active = true;
    async function recent() {
      const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256,
        JSON.stringify([auth.environment, auth.userId, workspace]));
      const key = 'assistant.choice.' + hash;
      if (!active) return;
      if (selection) {
        await SecureStore.setItemAsync(key, selection, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
      } else {
        const value = await SecureStore.getItemAsync(key);
        if (active) setLast(assistants.find(name => name === value));
      }
    }
    void recent().catch(() => {});
    return () => { active = false; };
  }, [auth.environment, auth.userId, workspace, focused, selection]);
  return last;
}

const groups: [string, Assistant[]][] = [
  [t('On this phone'), ['Claude', 'ChatGPT', 'Muse']],
  [t('On your computer'), ['Cursor', 'VS Code', 'Windsurf', 'Zed', 'Raycast', 'Warp']],
  [t('Terminal'), ['Claude Code', 'Codex', 'Gemini CLI']],
  [t('For developers'), ['Cline', 'JetBrains', 'API / curl']],
  [t('Other'), ['Other']],
];

export function AssistantPicker({ auth, data, browser, client, focused, choose }: Props) {
  const air = useAttention();
  const recent = useRecent(auth, data.workspaceId, client);
  const { status, retry, mismatch, unavailable } = useAssistantStatus(auth, data.workspaceId, 'guide');
  const failed = mismatch || unavailable;
  // The page looks again by itself every few seconds and when the app comes back from the browser.
  const check = failed && !status && <Row id="assistant-check" title={t('Couldn’t check your assistants. Try again.')} tone="blue" onPress={() => void retry()} />;
  const account = [data.workspaceName, data.user.email].filter(Boolean).join(' · ');
  const [refreshing, setRefreshing] = useState(false);
  const pull = { failed, refreshing, refresh: () => { setRefreshing(true); void retry().finally(() => setRefreshing(false)); } };
  if (client) return <Guide {...{ client, browser, focused, check, account, pull }} email={data.user.email}
    state={assistantState(client, status)} loading={!status && !failed} />;
  const started = recent && recent !== 'Other' && !assistantState(recent, status)?.connected && recent;
  return <Page {...pull} id="assistant-picker">
    <View style={{ gap: space[4] }}>
      <Text style={{ color: air.ink, fontSize: 17, lineHeight: 24 }}>{t('Where do you want to use MCPEmails?')}</Text>
      <Text style={{ color: air.muted, fontSize: 14, lineHeight: 20 }}>{account}</Text>
    </View>
    {(started || check) && <Section>
      {started && <Row id="assistant-resume" title={t('Finish connecting {name}', { name: started })} icon={<SetupMark name={started} />} onPress={() => choose(started)} />}
      {check}
    </Section>}
    {groups.map(([label, names]) => <Section key={label} label={label}>
      {names.map(name => <Row id={'assistant-' + clientIds[name]} key={name} title={displayName(name)}
        icon={<SetupMark name={name} />} detail={assistantState(name, status)?.text}
        onPress={() => choose(name)} />)}
    </Section>)}
  </Page>;
}

/** One assistant: how it is, and the one thing to do next. Setting it up stays within reach once it works. */
function Guide({ client, state, loading, account, email, check, pull, browser, focused }: Pick<Props, 'browser' | 'focused'> & {
  client: Assistant; state: ReturnType<typeof assistantState>; loading: boolean; account: string; email: string;
  check: ReactNode; pull: { failed: boolean; refreshing: boolean; refresh: () => void };
}) {
  const air = useAttention();
  const { share, failed } = useShare();
  const [installed, setInstalled] = useState(false);
  const [again, setAgain] = useState(false);
  const guide = instructions[client];
  const connecting = !state?.connected || again;
  const busy = !!browser.pending;
  const setup = desktopInstructions(client, installed);
  const install = client === 'Cursor' || client === 'VS Code' ? desktopLink(client) : undefined;
  const prompt = t('Use only the MCPEmails connection for {email}. List the inboxes you can access and return only the count. Do not read any messages.', { email });
  const launch = (external: boolean) => browser.start('assistant', focused, external, client === 'ChatGPT' && installed ? 'chatgpt_existing' : clientIds[client]);
  const text = { color: air.body, fontSize: 16, lineHeight: 23 };
  // What the text above it tells them to check, copy or run.
  const code = <Text selectable style={{ fontSize: 14, lineHeight: 21, color: air.body, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' }}>
    {client === 'Codex' ? commands.Codex + '\ncodex mcp login mcpemails' : guide.command ?? stagingServer}
  </Text>;
  const instructionsButton = <TextButton label={t('Share setup instructions')} testID="assistant-share" onPress={() => void share(setup)} />;
  return <Page {...pull} id="assistant-guide">
    <Section note={account}>
      <Row title={displayName(client)} icon={<SetupMark name={client} large />}
        detail={state ? [state.text, state.scope].filter(Boolean).join('\n') : loading ? t('Checking…') : t(guide.platform)} />
      {check}
    </Section>
    {nextStep(client, state) === 'try' && <View style={{ gap: space[12] }}>
      <Text style={text}>{t('Ask this in a new chat to see that it works:')}</Text>
      <Text selectable style={[text, { color: air.ink }]}>{prompt}</Text>
      <Action secondary={connecting} label={t('Share prompt')} testID="assistant-test" onPress={() => void share(prompt)} />
    </View>}
    {state?.connected && <TextButton label={again ? t('Hide setup details') : t('Set up again')} testID="assistant-again" expanded={again} onPress={() => setAgain(!again)} />}
    {connecting && (nextStep(client) === 'connect' ? <>
      {client === 'ChatGPT' && <Section label={t('ChatGPT setup')}>
        <Row title={t('First setup')} selected={!installed} onPress={() => setInstalled(false)} />
        <Row title={t('Already installed')} selected={installed} onPress={() => setInstalled(true)} />
      </Section>}
      <Text style={text}>
        {client === 'ChatGPT' && installed
          ? chatGPTExisting
          : client === 'ChatGPT' && !production
            ? t('New staging connections require a custom MCP server on ChatGPT web. If the link opens the phone app, share setup instructions with your computer.')
            : guide.intro}
      </Text>
      {client !== 'ChatGPT' && code}
      <View style={{ gap: space[8] }}>
        <Action label={t('Connect {name}', { name: client })} testID="assistant-open" busy={busy} onPress={() => launch(false)} />
        <TextButton label={t('Open in external browser')} testID="assistant-external" disabled={busy} onPress={() => launch(true)} />
        {instructionsButton}
      </View>
    </> : <>
      <Text style={text}>{guide.intro}</Text>
      {install ? <View style={{ gap: space[8] }}>
        <Action label={t('Share install link')} testID="assistant-share-link" onPress={() => void share(install)} />
        {instructionsButton}
      </View> : <Action label={t('Share setup instructions')} testID="assistant-share" onPress={() => void share(setup)} />}
      <Section label={t(guide.platform)}>{guide.steps.map((step, i) => <Row key={i} title={i + 1 + '. ' + step} />)}</Section>
      {code}
    </>)}
    {/* The share sheet didn’t open. Not the instructions for a choice that was changed since. */}
    {!!failed && [install, setup, prompt].includes(failed) && <View style={{ gap: space[8] }}>
      <ErrorText message={t('Touch and hold the instructions to copy them.')} />
      <Text selectable style={text}>{failed}</Text>
    </View>}
  </Page>;
}
