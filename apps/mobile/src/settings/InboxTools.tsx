import { clock } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, View } from 'react-native';
import { useUnsaved } from '../approval/unsaved';
import { useAttention } from '../attention/theme';
import { ErrorOutline } from '../ui/Air';
import { Field } from '../ui/Field';
import { Saved } from '../ui/Saved';
import { TextLink } from '../ui/Selection';
import { Switch } from '../ui/Switch';
import { space } from '../ui/Touch';
import { undo } from '../ui/undo.ts';
import { useRetry } from '../ui/Waiting';
import type { Mailbox } from './contract';
import { draftSwitch, type InboxClient } from './inboxClient';
import { headingAction, Row, RowError, Section } from './Rows';

export function CheckConnection({ client, rejected }: { client: InboxClient; rejected?: () => void }) {
  const air = useAttention();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>();
  async function check() {
    if (busy) return;
    setBusy(true);
    const health = await client.check().catch(() => undefined);
    const text = health === 'healthy' ? t('Works. Checked at {time}.', { time: clock(new Date()) })
      : health === 'rejected' ? t('Reconnect needed') : t('Couldn’t check the connection. Try again.');
    setBusy(false);
    setResult(text);
    AccessibilityInfo.announceForAccessibility(text);
    if (health === 'rejected') rejected?.();
  }
  return <Row id="mailbox-check" title={t('Check connection')} detail={result} tone="blue" onPress={() => void check()}
    end={busy ? <ActivityIndicator accessibilityLabel={t('Checking…')} color={air.blue} /> : false} />;
}

/** The name others see. Unlike a switch it isn't saved with every letter: Save comes when it has changed. */
export function SenderName({ box, client, refresh }: { box: Mailbox; client: InboxClient; refresh?: () => void }) {
  const air = useAttention();
  const unsaved = useUnsaved();
  const kept = 'sender/' + box.id;
  const [text, setText] = useState(() => unsaved?.get<string>(kept));
  // Until the account has been read again it still has the old one.
  const [saved, setSaved] = useState<{ name: string; over?: string }>();
  const [state, setState] = useState<'saving' | 'saved' | 'failed'>();
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const name = saved && saved.over === box.displayName ? saved.name : box.displayName ?? '';
  const value = text ?? name;
  const saving = state === 'saving';
  const changed = value.trim() !== name;
  function change(next?: string) {
    setText(next);
    unsaved?.set(kept, next === name ? undefined : next);
  }
  async function save() {
    if (saving || !changed) return;
    setState('saving');
    try {
      const now = await client.rename(value, name);
      setSaved({ name: now, over: box.displayName });
      change(undefined);
      setState('saved');
    } catch {
      if (here.current) setState('failed');
      else undo.tell({ title: box.email, message: t('Couldn’t save the name. Check your connection and try again.'), failed: true });
    }
    refresh?.();
  }
  const label = t('Sender name');
  return <Section label={label} note={t('People see this name when you write to them.')}
    action={state === 'saved' ? <Saved /> : (changed || saving) && <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[8] }}>
      {saving && <ActivityIndicator color={air.blue} />}
      <TextLink id="mailbox-save" label={t('Save')} disabled={saving} onPress={() => void save()} style={headingAction} />
    </View>}>
    <View>
      <Field testID="mailbox-sender" accessibilityLabel={label} value={value} maxLength={100} editable={!saving}
        onChangeText={next => { setState(undefined); change(next); }} placeholder={box.email} placeholderTextColor={air.muted}
        autoCapitalize="words" autoComplete="off" returnKeyType="done" onSubmitEditing={() => void save()}
        style={{ minHeight: 54, paddingHorizontal: space[16], paddingVertical: 14, fontSize: 17, color: air.ink }} />
      {state === 'failed' && <ErrorOutline />}
    </View>
    {state === 'failed' && <RowError message={t('Couldn’t save the name. Check your connection and try again.')} />}
  </Section>;
}

/** Only the server knows whether this workspace has it. Last on its page, so nothing moves when it comes. */
export function DraftsInChat({ box, client, stale }: { box: Mailbox; client: InboxClient; stale: boolean }) {
  const focused = useIsFocused();
  const [on, show] = useState<boolean>();
  const [missed, setMissed] = useState(false);
  const [drafts] = useState(() => draftSwitch(client, show, () => undo.tell({ title: box.email,
    message: t('Couldn’t save the change. Check your connection and try again.'), failed: true })));
  const load = useCallback(() => { void drafts.load().then(ok => setMissed(!ok)); }, [drafts]);
  useEffect(() => { if (focused && !stale) load(); }, [focused, stale, load]);
  useRetry(missed && !stale, load);
  if (on === undefined) return null;
  const label = t('Show drafts in the chat');
  return <Section>
    <Row title={label} detail={t('You can read and edit them there, in assistants that support it.')}
      end={<Switch testID="mailbox-draft" accessibilityLabel={label} value={on} disabled={stale} onValueChange={next => void drafts.set(next)} />} />
  </Section>;
}
