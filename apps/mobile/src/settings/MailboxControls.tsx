import { Field } from '../ui/Field';
import { dateLocale, t } from '../i18n/index.ts';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Switch } from '../ui/Switch';
import { useUnsaved } from '../approval/unsaved';
import { useAttention } from '../attention/theme';
import type { useAuth } from '../auth/useAuth';
import { useBrowserLifetime } from '../onboarding/useBrowserLifetime';
import { openSetupPage } from '../onboarding/services';
import type { Mailbox } from './contract';
import { ErrorOutline, ErrorText } from '../ui/Air';
import { Row, Section } from './Rows';

type Details = { name: string; showDraft?: boolean };
type Reply = Details & { user: { id: string }; workspaceId: string; mailboxId: string; health?: string };
type Props = {
  auth: ReturnType<typeof useAuth>; box: Mailbox; workspaceId: string; refresh?: () => void;
};

export function MailboxControls({ auth, box, workspaceId, refresh }: Props) {
  const air = useAttention();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const lifetime = useBrowserLifetime(auth, workspaceId);
  const [details, setDetails] = useState<Details>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [feedback, setFeedback] = useState<{ text: string; wrong?: 'name' | 'other' }>();
  const [check, setCheck] = useState('');
  const running = useRef(false);
  const request = auth.request;
  const id = box.id;
  const unsaved = useUnsaved();
  const kept = 'sender/' + id;
  const userId = auth.userId;

  useEffect(() => {
    if (!focused) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => { controller.abort(); setFailed(true); }, 10000);
    request<Reply>('/mailbox', { method: 'POST', body: { workspaceId, mailboxId: id, action: 'details' },
      signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      if (data.workspaceId !== workspaceId || data.user.id !== userId ||
          data.mailboxId !== id || typeof data.name !== 'string') throw Error();
      setFailed(false);
      setDetails(data);
      setName(unsaved?.get<string>(kept) ?? data.name);
    }).catch(() => {
      if (!controller.signal.aborted) { setFailed(true); setDetails(undefined); }
    }).finally(() => clearTimeout(timeout));
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [focused, workspaceId, id, userId, request, retry, unsaved, kept]);

  async function run(action: 'repair' | 'sender' | 'draft' | 'check') {
    const signal = lifetime();
    if ((!details && action !== 'repair') || running.current || !signal || signal.aborted || !focused) return;
    running.current = true;
    setBusy(action);
    setFeedback(undefined);
    try {
      if (action === 'repair') {
        const opened = await openSetupPage(auth, 'mailbox', undefined, {
          signal, workspaceId, mailboxId: id, current: navigation.isFocused, onRetry: () => void run('repair'),
        });
        if (signal.aborted) return;
        if (opened) refresh?.();
        else setFeedback({ text: t('Couldn’t open mailbox settings. Try again.'), wrong: 'other' });
        return;
      }
      if (!details) return;
      const change = action === 'sender' ? { name, previous: details.name } :
        action === 'draft' ? { showDraft: !details.showDraft, previous: details.showDraft } : {};
      const response = await request<Reply>('/mailbox', { method: 'POST', signal,
        body: { action, mailboxId: id, workspaceId, ...change } });
      if (signal.aborted) return;
      if (response.workspaceId !== workspaceId || response.user.id !== userId || response.mailboxId !== id) throw Error();
      if (action === 'check') {
        setCheck((response.health === 'healthy' ? t('Connection is healthy') :
          response.health === 'rejected' ? t('Reconnect this mailbox') : t('Couldn’t reach provider. Try again')) +
          ' · ' + new Date().toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' }));
      } else {
        if (typeof response.name !== 'string') throw Error();
        setDetails(response);
        if (action === 'sender') { setName(response.name); unsaved?.set(kept, undefined); }
        setFeedback({ text: t('Saved') });
      }
      refresh?.();
    } catch {
      if (!signal.aborted) setFeedback(action === 'check' ? { text: t('Couldn’t check the connection. Try again.'), wrong: 'other' } :
        { text: t('Couldn’t save. Reopen the mailbox to check the latest settings.'), wrong: action === 'sender' ? 'name' : 'other' });
    } finally {
      running.current = false;
      if (!signal.aborted) setBusy('');
    }
  }

  const problem = <ErrorText message={feedback?.wrong === 'other' ? feedback.text : null} />;
  if (failed || !details) return <><Section label={t('Connection tools')}>
    {failed ? <>
      <Row title={t('Try again')} detail={t('Couldn’t load mailbox tools.')} tone="blue" disabled={!!busy}
        onPress={() => { setFailed(false); setRetry(value => value + 1); }} />
      <Row id="mailbox-reconnect" title={t('Reconnect mailbox')} detail={t('Open this mailbox in your browser')}
        tone="blue" disabled={!!busy} onPress={() => void run('repair')} />
    </> : <Row title={t('Loading mailbox tools…')} />}
  </Section>{problem}</>;
  return <>
    <Section label={t('Connection tools')}>
      <Row id="mailbox-check" title={busy === 'check' ? t('Checking…') : t('Check connection')} detail={check}
        tone="blue" disabled={!!busy} onPress={() => void run('check')} />
      <Row id="mailbox-reconnect" title={t('Reconnect mailbox')} detail={t('Open this mailbox in your browser')}
        tone="blue" disabled={!!busy} onPress={() => void run('repair')} />
    </Section>
    <Section label={t('Sending')}>
      <View style={{ padding: 16, gap: 10 }}>
        <Text style={{ color: air.ink, fontWeight: '600', fontSize: 17 }}>{t('Sender name')}</Text>
        <View><Field testID="mailbox-sender" accessibilityLabel={t('Sender name')} value={name} maxLength={100}
          editable={!busy} onChangeText={text => { setFeedback(undefined); setName(text); unsaved?.set(kept, text === details.name ? undefined : text); }}
          placeholder={box.email} placeholderTextColor={air.muted} returnKeyType="done"
          style={{ minHeight: 44, paddingHorizontal: 12, fontSize: 17, color: air.ink,
            backgroundColor: air.page, borderRadius: 12, borderCurve: 'continuous' }} />
          {feedback?.wrong === 'name' && <ErrorOutline radius={12} />}</View>
        <ErrorText field message={feedback?.wrong === 'name' ? feedback.text : null} />
      </View>
      {name !== details.name && <Row id="mailbox-save" title={busy === 'sender' ? t('Saving…') : t('Save sender name')}
        tone="blue" disabled={!!busy} onPress={() => void run('sender')} />}
      {typeof details.showDraft === 'boolean' && <Row title={t('Draft editor card')} detail={t('Show editable drafts in supported assistants')}
        end={<Switch testID="mailbox-draft" accessibilityLabel={t('Show draft editor card')}
          value={details.showDraft} disabled={!!busy} onValueChange={() => void run('draft')} />} />}
    </Section>
    {problem}
    {feedback && !feedback.wrong && <Text accessibilityLiveRegion="polite" style={{ color: air.body, fontSize: 15 }}>{feedback.text}</Text>}
  </>;
}
