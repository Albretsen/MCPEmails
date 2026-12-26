import { clock } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useReducer, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator } from 'react-native';
import { useUnsaved } from '../approval/unsaved';
import { useAttention } from '../attention/theme';
import { Field } from '../ui/Field';
import { Saved } from '../ui/Saved';
import { TextLink } from '../ui/Selection';
import { Switch } from '../ui/Switch';
import { space } from '../ui/Touch';
import { undo } from '../ui/undo.ts';
import { useRetry } from '../ui/useRetry';
import type { Mailbox } from './contract';
import { draftSwitch, type InboxClient } from './inboxClient';
import { senderKey } from './inboxChanges';
import { headingAction, Row, Section } from './Rows';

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
export function SenderName({ box, save: rename }: { box: Mailbox; save: (name: string) => void }) {
  const air = useAttention();
  const unsaved = useUnsaved();
  const kept = senderKey(box);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [saved, setSaved] = useState(false);
  const name = box.displayName ?? '';
  // Read here every time: a name that the server didn’t take comes back to where it was typed.
  const value = unsaved?.get<string>(kept) ?? name;
  const changed = value.trim() !== name;
  function change(next?: string) {
    unsaved?.set(kept, next === name ? undefined : next);
    setSaved(false);
    redraw();
  }
  function save() {
    if (!changed) return;
    rename(value);
    change(undefined);
    setSaved(true);
  }
  const label = t('Sender name');
  return <Section label={label} note={t('People see this name when you write to them.')}
    action={changed ? <TextLink id="mailbox-save" label={t('Save')} onPress={save} style={headingAction} /> : saved && <Saved />}>
    <Field testID="mailbox-sender" accessibilityLabel={label} value={value} maxLength={100}
      onChangeText={change} placeholder={box.email} placeholderTextColor={air.muted}
      autoCapitalize="words" autoComplete="off" returnKeyType="done" onSubmitEditing={save}
      style={{ minHeight: 54, paddingHorizontal: space[16], paddingVertical: 14, fontSize: 17, color: air.ink }} />
  </Section>;
}

/** Only the server knows whether this workspace has it. Last on its page, so nothing moves when it comes. */
export function DraftsInChat({ box, client }: { box: Mailbox; client: InboxClient }) {
  const focused = useIsFocused();
  const [on, show] = useState<boolean>();
  const [missed, setMissed] = useState(false);
  const about = 'drafts/' + box.id;
  const [drafts] = useState(() => draftSwitch(client, show, () => undo.tell({ title: box.email,
    message: t('Couldn’t save the change. Check your connection and try again.'), failed: true, about })));
  const load = useCallback(() => { void drafts.load().then(ok => setMissed(!ok)); }, [drafts]);
  useEffect(() => { if (focused) load(); }, [focused, load]);
  useRetry(missed, load);
  if (on === undefined) return null;
  const label = t('Show drafts in the chat');
  return <Section>
    <Row title={label} detail={t('You can read and edit them there, in assistants that support it.')}
      end={<Switch testID="mailbox-draft" accessibilityLabel={label} value={on} onValueChange={next => { undo.again(about); void drafts.set(next); }} />} />
  </Section>;
}
