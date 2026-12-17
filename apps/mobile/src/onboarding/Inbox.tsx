import { useEffect, useRef, useState } from 'react';
import { AppState, Image, Keyboard, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { detectionForChoice, isMicrosoftKind, panelLinks } from '../../../web/src/lib/onboarding/inbox-detect';
import { appPasswordFormatWarning, takesAppPassword } from '../../../web/src/lib/onboarding/app-password-format';
import type { useAuth } from '../auth/useAuth';
import { panel, useAttention } from '../attention/theme';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { AuthNotice } from '../ui/AuthNotice';
import { Action, rounded } from '../ui/Air';
import { Touch } from '../ui/Touch';
import { SetupMark } from './SetupMark';
import { openSetupPage } from './services';
import { address, failures, inboxConnection, serversValid, type InboxDetection } from './inboxConnection';

type Props = {
  auth: ReturnType<typeof useAuth>;
  workspaceId: string;
  initialEmail?: string;
  onConnected: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
  simulate?: boolean;
};

function Field({ label, id, value, set, disabled, type, submit }: {
  label: string; id: string; value: string; set: (s: string) => void; disabled: boolean;
  type?: 'secret' | 'port' | 'email'; submit?: () => void;
}) {
  const air = useAttention();
  return <View style={{ gap: 6, flexGrow: 1 }}>
    <Text style={[s.label, { color: air.ink }]}>{label}</Text>
    <TextInput accessibilityLabel={label} testID={'inbox-' + id} editable={!disabled}
      value={value} onChangeText={set} onSubmitEditing={submit} autoCapitalize="none" autoCorrect={false}
      secureTextEntry={type === 'secret'} autoComplete="off" importantForAutofill="no"
      textContentType="none" maxLength={type === 'port' ? 5 : type === 'secret' ? 1024 : 254}
      keyboardType={type === 'port' ? 'number-pad' : type === 'email' ? 'email-address' : 'default'}
      returnKeyType={submit ? 'go' : 'done'}
      style={[s.field, { color: air.ink, borderColor: air.line, backgroundColor: air.paper }]} />
  </View>;
}

// Discard every field and pending request if an account or workspace changes.
export function Inbox(props: Props) {
  return <InboxForm key={props.auth.userId + '/' + props.workspaceId} {...props} />;
}

function InboxForm({ auth, workspaceId, initialEmail, onConnected, onCancel, cancelLabel = 'Cancel', simulate }: Props) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const [email, setEmail] = useState(initialEmail ?? '');
  const [provider, select] = useState<InboxDetection>();
  const [password, setPassword] = useState('');
  const [details, setDetails] = useState(false);
  const [manual, advanced] = useState(false);
  const [readOnly, receive] = useState(false);
  const [servers, setServers] = useState({ imapHost: '', imapPort: '993', smtpHost: '', smtpPort: '465', username: '' });
  const [error, warn] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const screen = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const account = auth.userId;
  const microsoft = isMicrosoftKind(provider?.kind);
  const proton = provider?.kind === 'proton';
  const preset = !!provider?.settings && provider.source === 'table' && !provider.customDomain && !manual;
  const token = takesAppPassword(provider?.kind) || provider?.settings?.requiresAppPassword;
  const links = panelLinks(provider?.kind, '');
  const mark = microsoft ? 'outlook' : provider?.kind === 'icloud' ? 'icloud' :
    provider?.kind === 'gmail' || provider?.kind === 'google_workspace' ? 'gmail' : 'imap';
  const typed = { ...servers, smtpPort: Number(servers.smtpPort), imapPort: Number(servers.imapPort) };
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') setPassword('');
    });
    return () => { listener.remove(); pending.current?.abort(); pending.current = null; };
  }, [account, workspaceId]);

  function choose(next?: InboxDetection) {
    const settings = next?.settings;
    select(next);
    setDetails(false);
    warn('');
    setPassword('');
    advanced(!!next && !settings && next.kind === 'imap');
    receive(false);
    setServers({ username: '', imapHost: settings?.imapHost ?? '', imapPort: String(settings?.imapPort || 993),
      smtpHost: settings?.smtpHost ?? '', smtpPort: String(settings?.smtpPort || 465) });
    screen.current?.scrollTo({ y: 0, animated: false });
  }
  async function submit() {
    if (pending.current || !account || auth.automatic || auth.status !== 'signedIn' || auth.environment !== 'staging') return;
    const value = address(email);
    if (!value) return warn('Enter a complete email address.');
    if (provider && !microsoft && manual && !serversValid(typed, readOnly)) return warn('Check the server names and port numbers.');
    if (provider && !microsoft && !password.trim()) return warn(token ? 'Enter an app password.' : 'Enter your mailbox password.');
    Keyboard.dismiss();
    warn('');
    setBusy(true);
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    const current = () => pending.current === controller && !signal.aborted;
    const connection = inboxConnection(auth.request, account, workspaceId, signal);
    const timeout = setTimeout(() => controller.abort(), !provider ? 12000 : microsoft ? 300000 : 95000);
    try {
      if (!provider) {
        const match = await connection.discover(value);
        if (current()) choose(match);
        return;
      }
      if (microsoft) {
        if (simulate || !await openSetupPage(auth, 'microsoft', undefined, { signal, workspaceId }) ||
            !current() || !await connection.verifyMicrosoft(value)) {
          if (current()) warn(failures.microsoft);
          return;
        }
      } else {
        setPassword('');
        const issue = await connection.connect(provider, value, password, readOnly, manual ? typed : undefined);
        if (issue) { if (current()) warn(failures[issue]); return; }
      }
      if (current()) onConnected();
    } catch {
      if (current()) warn(provider ? failures.unavailable : 'Couldn’t check your provider. Try again or enter your server settings.');
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
        if (signal.aborted) warn(failures.unavailable);
      }
    }
  }
  function link(id: string, label: string, action: () => void) {
    return <Touch testID={'inbox-' + id} accessibilityRole="button" disabled={busy} onPress={action} style={s.link}>
      <Text style={[s.label, { color: air.blue }]}>{label}</Text>
    </Touch>;
  }
  function serverField(id: keyof typeof servers, label: string) {
    return <Field {...{ id, label }} value={servers[id]} type={id.endsWith('Port') ? 'port' : undefined}
      disabled={busy} set={value => setServers(previous => ({ ...previous, [id]: value }))} />;
  }
  const help = (url: string) => {
    if (!simulate && url.startsWith('https://')) void Linking.openURL(url).catch(() => warn('Couldn’t open provider settings.'));
  };
  const label = !provider ? 'Continue' : microsoft ? 'Continue with Microsoft' : 'Connect inbox';
  return <KeyboardAvoidingView style={{ flex: 1, backgroundColor: air.page }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView ref={screen} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets
      contentContainerStyle={[s.page, { paddingBottom: inset.bottom + 24, paddingHorizontal: Math.max(24, inset.left, inset.right) }]}>
      <LinearGradient pointerEvents="none" colors={[air.sky, air.page]} style={s.sky} />
      <View style={s.column}>
        <View style={s.hero} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={[s.tile, { backgroundColor: air.paper }]}>
            <Image source={air.dark ? require('../ui/mark-dark.png') : require('../ui/mark.png')}
              style={{ width: 46, height: 46 }} resizeMode="contain" />
          </View>
          {provider && <>
            <SymbolView name={{ ios: 'link', android: 'link' }} size={23} tintColor={air.blue} />
            <View style={[s.tile, { backgroundColor: air.paper }]}>
              {mark === 'imap' ? <SymbolView name={{ ios: 'tray.fill', android: 'inbox' }} size={38} tintColor={air.blue} />
                : <SetupMark name={mark} large />}
            </View>
          </>}
        </View>
        <Text style={[s.title, { color: air.ink }]} accessibilityRole="header">
          {!provider ? 'Connect your inbox' : provider.label || (microsoft ? 'Microsoft' : 'Mail settings')}
        </Text>
        {!provider ? <>
          <Text style={[s.body, { color: air.body, textAlign: 'center' }]}>Enter the email address you want your assistant to use.</Text>
          <Field label="Email address" id="email" type="email" value={email} disabled={busy}
            set={value => { setEmail(value); warn(''); }} submit={submit} />
        </> : <>
          <View style={[panel, s.row, { backgroundColor: air.paper }]}>
            <Text selectable style={[s.label, { color: air.ink, flex: 1 }]}>{address(email)}</Text>
            {link('change', 'Change', () => choose())}
          </View>
          {microsoft ? <Text style={[s.body, { color: air.body }]}>Choose this address on Microsoft’s sign-in screen. Return here after granting access.</Text>
          : proton ? <Text style={[s.body, { color: air.body }]}>Proton Mail requires a local Bridge. Choose another inbox to connect on your phone.</Text>
          : <>
            <Text style={[s.body, { color: air.body }]}>{mark === 'gmail'
              ? 'Turn on 2-Step Verification in Google, then create a 16-letter app password for MCPEmails.'
              : mark === 'icloud' ? 'In your Apple Account, open Sign-In and Security and create an app-specific password for MCPEmails.'
              : token ? 'Create a new app password in your provider’s security settings.'
              : 'Enable IMAP in your mail settings. Use an app password if your provider requires one.'}</Text>
            {!!links.two_step && link('security', 'Open 2-Step Verification ↗', () => help(links.two_step!))}
            {!!links.app_passwords && link('generate', 'Get an app password ↗', () => help(links.app_passwords!))}
            {!!links.imap_setting && link('enable', 'Enable IMAP ↗', () => help(links.imap_setting!))}
            {preset && <Touch testID="inbox-details" accessibilityRole="button" disabled={busy}
              accessibilityState={{ expanded: details }} style={[s.row, { minHeight: 44 }]}
              onPress={() => setDetails(old => !old)}>
              <Text style={[s.label, { flex: 1, color: air.ink }]}>
                {details ? 'Hide server settings' : readOnly ? 'Server settings · Receive only' : 'Server settings'}
              </Text>
              <SymbolView name={details ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }}
                size={16} tintColor={air.muted} />
            </Touch>}
            {(!preset || details) && <View style={s.servers}>
              {manual ? <View style={s.servers}>
                {serverField('username', 'Sign-in name (optional)')}
                {serverField('imapHost', 'Incoming server · IMAP')}
                {serverField('imapPort', 'IMAP port')}
                {!readOnly && <>{serverField('smtpHost', 'Outgoing server · SMTP')}{serverField('smtpPort', 'SMTP port')}</>}
                <Text style={{ color: air.body }}>Use 993 or 465 for TLS, 143 or 587 for STARTTLS.</Text>
              </View> : provider.settings && <View style={{ gap: 4 }}>
                <Text style={{ color: air.body }}>IMAP · {provider.settings.imapHost} · {provider.settings.imapPort}</Text>
                {!readOnly && <Text style={{ color: air.body }}>SMTP · {provider.settings.smtpHost} · {provider.settings.smtpPort}</Text>}
                {link('edit', 'Edit server settings', () => { setPassword(''); advanced(true); })}
              </View>}
              <View style={s.row}>
                <Text style={[s.label, { flex: 1, color: air.ink }]}>Receive only</Text>
                <Switch accessibilityLabel="Receive only" testID="inbox-receive" disabled={busy} value={readOnly} onValueChange={receive} />
              </View>
            </View>}
            <Field label={token ? 'App password' : 'Mailbox password'} id="password" type="secret" value={password}
              disabled={busy} set={setPassword} submit={submit} />
            {appPasswordFormatWarning(provider.kind, password) &&
              <Text style={{ color: air.amber }}>Check the format. Use the password generated for this app.</Text>}
          </>}
        </>}
        <AuthNotice message={error} dismiss={() => warn('')} />
        {!proton && <Action testID="inbox-next" label={busy ? provider ? 'Connecting…' : 'Checking provider…' : label}
          onPress={submit} busy={busy} />}
        {!provider && !!address(email) && <>
          {link('manual', 'Enter IMAP settings', () => choose(detectionForChoice('imap', email, null)))}
          {link('microsoft', 'Use Microsoft 365', () => choose(detectionForChoice('microsoft365', email, null)))}
        </>}
        {onCancel && <Action label={cancelLabel} testID="inbox-cancel" disabled={busy} secondary onPress={onCancel} />}
      </View>
    </ScrollView>
  </KeyboardAvoidingView>;
}

const s = StyleSheet.create({
  page: { paddingTop: 24, flexGrow: 1 },
  column: { width: '100%', maxWidth: 480, alignSelf: 'center', gap: 16 },
  sky: { ...StyleSheet.absoluteFill, height: 235 },
  hero: { flexDirection: 'row', gap: 16, justifyContent: 'center', alignItems: 'center' },
  tile: { ...rounded, width: 76, height: 76, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#164882', shadowOpacity: .1, shadowOffset: { width: 0, height: 5 }, shadowRadius: 12, elevation: 2 },
  title: { textAlign: 'center', fontSize: 30, letterSpacing: -1, fontWeight: '700' },
  body: { fontSize: 17, lineHeight: 24 },
  field: { ...rounded, minHeight: 52, borderWidth: 1, paddingHorizontal: 16, fontSize: 17 },
  label: { fontWeight: '600', fontSize: 16 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingHorizontal: 14, paddingVertical: 4 },
  servers: { gap: 12 },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
});
