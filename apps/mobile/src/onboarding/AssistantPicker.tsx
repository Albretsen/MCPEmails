import { t, dateLocale } from '../i18n/index.ts';
import { useEffect, useState } from 'react';
import { Share, Text } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import type { useAuth } from '../auth/useAuth';
import { production } from '../auth/deployment';
import { useAttention } from '../attention/theme';
import { Action } from '../ui/Air';
import type { AppData } from '../settings/contract';
import { Page, Row, Section } from '../settings/Rows';
import { SetupMark } from './SetupMark';
import { useAssistantStatus } from './useAssistantStatus';
import type { AssistantStatus } from './assistantStatus';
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

function summary(name: Assistant, status?: AssistantStatus) {
  const id = clientIds[name];
  if (id === 'other') return;
  const profile = status?.profiles?.find(row => row.client === id);
  if (!profile) {
    if (status?.connectedClient === id) return t('Authorized');
    if (status?.initialized.includes(id)) return t('Detected · Check access');
    if (status?.disconnected?.includes(id)) return t('Disconnected');
    return;
  }
  const scope = profile.inboxCount === null ? t('All inboxes') :
    profile.inboxCount === 1 ? t('{count} inbox', { count: profile.inboxCount }) : t('{count} inboxes', { count: profile.inboxCount });
  const date = new Date(profile.verifiedAt ?? profile.authorizedAt!);
  return (profile.verifiedAt ? t('Verified') : t('Authorized')) + ' · ' + scope + '\n' + date.toLocaleString(dateLocale);
}

const groups: [string, Assistant[]][] = [
  [t('On this phone'), ['Claude', 'ChatGPT', 'Muse']],
  [t('On your computer'), ['Cursor', 'VS Code', 'Windsurf', 'Zed', 'Raycast', 'Warp']],
  [t('Terminal'), ['Claude Code', 'Codex', 'Gemini CLI']],
  [t('Remote clients'), ['Cline', 'JetBrains', 'API / curl']],
  [t('Other'), ['Other']],
];

export function AssistantPicker({ auth, data, browser, client, focused, choose }: Props) {
  const air = useAttention();
  const recent = useRecent(auth, data.workspaceId, client);
  const { status, retry, mismatch, unavailable } = useAssistantStatus(auth, data.workspaceId, 'guide');
  const [shareFailed, setShareFailed] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<string>();
  const account = [data.workspaceName, data.user.email].filter(Boolean).join(' · ');
  const busy = !!browser.pending;
  const error = mismatch || unavailable;
  const shown = error ? undefined : status;
  const check = <Row title={checking ? t('Checking…') : t('Check connection')} id="assistant-check" tone="blue"
    detail={error ? t('Couldn’t verify this workspace. Check again.') : checking || !checked ? undefined :
      !shown ? t('Couldn’t check status. Try again.') :
      client && !summary(client, shown) ? t('No matching connection found at {time}.', { time: checked }) :
      t('Last checked at {time}.', { time: checked })}
    disabled={busy || checking} onPress={() => {
      setChecking(true);
      void retry().finally(() => {
        setChecked(new Date().toLocaleTimeString(dateLocale));
        setChecking(false);
      });
    }} />;
  if (!client) return <Page refresh={retry} id="assistant-picker">
    <Section label={account}>
      {recent && <Row title={t('Resume {name}', { name: displayName(recent) })} icon={<SetupMark name={recent} />}
        detail={summary(recent, shown) ?? t('Last selected')} onPress={() => choose(recent)} />}
      {check}
    </Section>
    {groups.map(([label, names]) => <Section key={label} label={label}>
      {names.map(name => <Row id={'assistant-' + clientIds[name]} key={name} title={displayName(name)}
        icon={<SetupMark name={name} />} detail={summary(name, shown)}
        onPress={() => choose(name)} />)}
    </Section>)}
  </Page>;

  const direct = client === 'Claude' || client === 'ChatGPT' || client === 'Muse';
  const guide = instructions[client];
  const state = summary(client, shown);
  const share = async (message: string) => {
    setShareFailed(false);
    try { await Share.share({ message }); } catch { setShareFailed(true); }
  };
  const install = client === 'Cursor' || client === 'VS Code' ? desktopLink(client) : undefined;
  const prompt = t('Use only the MCPEmails connection for {email}. List the inboxes you can access and return only the count. Do not read any messages.', { email: data.user.email });
  const launch = (external: boolean) => browser.start('assistant', focused, external, client === 'ChatGPT' && installed ? 'chatgpt_existing' : clientIds[client]);
  return <Page refresh={retry} id="assistant-guide">
    <Section label={account}>
      <Row title={displayName(client)} detail={state ?? (error ? t('Status unavailable') : t(guide.platform))} icon={<SetupMark name={client} large />} />
      {check}
    </Section>
    {direct ? <>
      {client === 'ChatGPT' && <Section label={t('ChatGPT setup')}>
        <Row title={t('First setup')} selected={!installed} onPress={() => setInstalled(false)} />
        <Row title={t('Already installed')} selected={installed} onPress={() => setInstalled(true)} />
      </Section>}
      <Text style={{ color: air.body, fontSize: 16, lineHeight: 23 }}>
        {client === 'ChatGPT' && installed
          ? chatGPTExisting
          : client === 'ChatGPT' && !production
            ? t('New staging connections require a custom MCP server on ChatGPT web. If the link opens the phone app, share setup instructions with your computer.')
            : guide.intro}
      </Text>
      <Action label={t('Open setup')} testID="assistant-open" busy={busy} onPress={() => launch(false)} />
      <Action secondary label={t('Open in external browser')} testID="assistant-external" disabled={busy} onPress={() => launch(true)} />
    </> : <>
      <Section label={t(guide.platform)}>{guide.steps.map((step, i) => <Row key={i} title={step} />)}</Section>
      {install && <Action label={t('Share install link')} testID="assistant-share-link" onPress={() => void share(install)} />}
      <Text selectable style={{ fontSize: 15, lineHeight: 22, color: air.body }}>
        {client === 'Codex' ? commands.Codex + '\ncodex mcp login mcpemails' : guide.command ?? stagingServer}
      </Text>
    </>}
    <Action secondary={direct || !!install} label={t('Share setup instructions')} testID="assistant-share"
      onPress={() => void share(desktopInstructions(client, installed))} />
    {shareFailed && <Text selectable style={{ color: air.body }}>{desktopInstructions(client, installed)}</Text>}
    {client !== 'API / curl' && <Section label={t('Check access in a new chat')} note={t('Authorized means access was granted. Verified means MCPEmails received a successful request.')}>
      <Row title={t('Share test prompt')} detail={prompt} onPress={() => void share(prompt)} />
    </Section>}
  </Page>;
}
