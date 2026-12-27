import { useIsFocused, useNavigation, usePreventRemove } from '@react-navigation/native';
import { type ComponentRef, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Keyboard, type ScrollView, Text, View } from 'react-native';
import { feedback, useAttention } from '../attention/theme';
import { EmailFields } from '../drafts/DraftFields';
import { listed } from '../files/loader.ts';
import { t } from '../i18n/index.ts';
import { Row, Section } from '../settings/Rows';
import { useSlowSave } from '../ui/useSlowSave';
import { unsavedMessage } from '../settings/approval';
import { Action, ErrorText } from '../ui/Air';
import { showAlert } from '../ui/alert';
import { Exit } from '../ui/Exit';
import { haptic } from '../ui/haptics';
import { useReducedMotion } from '../ui/Motion';
import { space } from '../ui/Touch';
import { AddFiles, useAdding } from './AddFiles';
import { maxFiles, maxWithNew } from './attachmentProtocol';
import { useChoice } from './contacts';
import { CardFiles } from './DraftCard';
import { Files } from './Files';
import { senders, type Draft, type DraftProblem } from './fixture';
import { blockedEdit, inlineEdit, type Receipt } from './inlineEdit';
import type { LocalFiles } from './localFiles';
import { endAdding, takeReady } from './photos';
import { filesProblem } from './photoUtils';
import type { Live } from './Review';
import { Schedule } from './Schedule';
import { formatSchedule, scheduleError } from './scheduleUtils';

type Props = {
  draft: Draft; live?: Live; local: LocalFiles; current: Receipt;
  scroll: RefObject<ComponentRef<typeof ScrollView> | null>;
  editable: boolean; locked: boolean; expired: boolean;
  hold: (editing: boolean, receipt?: Receipt) => void;
  reset: () => void;
};

/** Edits happen in the page. The only sheets left are for choosing a file or a person. */
export function useInlineApproval({ draft, local, live, current, scroll, editable, locked, expired, hold, reset }: Props) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const focused = useIsFocused();
  const navigation = useNavigation();
  const people = useRef(0);
  const form = live?.form ?? 'preview';
  const [held] = useState(live?.typed ? live.typed.held : live?.held);
  const fixed = (name: string) => !!held?.fixed?.includes(name);
  const [editor] = useState(() => {
    const opened = live?.typed?.draft ?? draft;
    const initial = held ? { ...opened, summary: held.body } : opened;
    return inlineEdit(initial, live?.typed?.next, live?.typed?.why ?? live?.typed?.blocked);
  });
  const state = useSyncExternalStore(editor.subscribe, editor.get);
  const { next, dirty, saving, receipt, why, problem } = state;
  const [choosing, choose] = useState(false);
  const [schedule, expand] = useState(false);
  const [rich] = useState(!!live?.formatted);
  const [refused, refuse] = useState<string>();
  const adding = useAdding(form);
  const { ready } = adding;
  const onWay = !!adding.open || !!adding.photos.length || !!ready.length;
  const choosingPerson = !!useChoice(form);
  const sizes = next.attachments.map(local.sized);
  const tooMuch = filesProblem(sizes);
  const lost = local.remote && next.attachments.some(name => !local.has(name));
  const fileError = lost ? t('Files you added are no longer here. Add them again.') : refused;
  const waiting = onWay || choosingPerson || choosing;
  const badFile = !!(tooMuch || fileError || adding.failed);
  const active = dirty || waiting || badFile;
  const visible = editable || active;
  const failure = blockedEdit(active, editable, expired, why);
  const disabled = locked || !editable || saving && !!why;
  const keep = useRef(live?.keep);
  useLayoutEffect(() => { keep.current = live?.keep; });
  useLayoutEffect(() => {
    if (!visible) return;
    hold(active, receipt);
    keep.current?.(active ? next : undefined, why);
  }, [next, active, receipt, why, visible]);
  const returned = live?.typed?.why;
  useLayoutEffect(() => {
    if (!returned || !focused) return;
    editor.refused(returned);
    live?.told?.();
  }, [returned, focused]);

  function attach(attachments: string[]) {
    refuse(undefined);
    local.keep([...attachments, ...draft.attachments]);
    editor.change(now => ({ ...now, attachments, files: local.picked(attachments) }));
  }
  useEffect(() => {
    if (!ready.length) return;
    const { added, refused } = local.add(takeReady(form));
    if (added.length) attach([...editor.get().next.attachments, ...added]);
    if (refused.length) refuse(refused.map(name => t('Couldn’t add “{name}”. This type of file can’t be sent. Choose another one.', { name })).join('\n'));
  }, [ready]);

  function flush(retry = false) {
    if (waiting || badFile || !editable && !(expired && retry && live?.editable && !live.readOnly) || live?.saving) return Promise.resolve(undefined);
    return editor.flush(async (normalized, renew) => {
      if (!live) return current;
      const attachments = local.remote && !fixed('attachments') ? await local.prepare(normalized.attachments).catch(() => null) : undefined;
      if (attachments === null) {
        refuse(t('Couldn’t read the files you added. Remove them and add them again.'));
        return 'unknown';
      }
      return live.save(normalized, attachments, renew || expired);
    }, live?.recipientDomain, retry);
  }
  // Native blur can arrive before the render with the last letter. The writer reads its own latest snapshot.
  const latest = useRef(flush);
  useLayoutEffect(() => { latest.current = flush; });
  useEffect(() => {
    if (!dirty || failure || saving || waiting || badFile || !editable) return;
    const timer = setTimeout(() => { void latest.current(); }, 950);
    return () => clearTimeout(timer);
  }, [next, dirty, failure, saving, waiting, badFile, editable]);
  useEffect(() => {
    if (!focused) void latest.current();
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') void latest.current(); });
    return () => listener.remove();
  }, [focused]);

  function discard(done: () => void) {
    haptic.warning();
    showAlert(t('Discard changes?'), dirty ? t('They aren’t saved. What you typed here will be lost.') : t('The email stays as it was.'), [
      { text: t('Keep editing'), style: 'cancel' },
      { text: t('Discard'), style: 'destructive', onPress: () => {
        endAdding(form);
        live?.keep?.(undefined);
        done();
      } },
    ]);
  }
  usePreventRemove(active, ({ data }) => {
    if (choosing) return choose(false);
    if (live?.saving) return;
    const leave = () => navigation.dispatch(data.action);
    if (waiting || badFile || failure || !editable) return discard(leave);
    void flush().then(() => {
      if (!navigation.isFocused()) return;
      if (!editor.get().dirty) { live?.keep?.(undefined); leave(); }
      else if (editor.get().problem || editor.get().why) discard(leave);
    });
  });
  const reason = failure && unsavedMessage(failure);
  const conflict = failure === 'changed' || failure === 'replaced';
  const retry = failure && !['replaced', 'gone', 'draft_gone', 'locked'].includes(failure)
    && (editable || expired && live?.editable && !live.readOnly);
  const slow = useSlowSave(saving || !!live?.pending);
  const status = failure || problem || badFile ? t('Not saved') : slow ? t('Saving…')
    : receipt && !live ? t('Edited') : undefined;
  const notice = reason && <View testID="save-problem" pointerEvents={locked ? 'none' : 'auto'} style={{ gap: space[8] }}>
    <ErrorText field message={reason[0]} said={failure === 'changed' ? t('It was also changed somewhere else. Your text isn’t saved yet.')
      : failure === 'replaced' ? t('Your text can’t be added to the other version. Copy it if you need it.') : reason[1]} />
    {!editable && <Text selectable testID="copy-unsaved" style={{ color: air.body }}>
      {[next.title, next.recipient, next.cc, next.bcc, next.summary].filter(Boolean).join('\n')}
    </Text>}
    {retry && <Action secondary testID="save-retry" label={reason[2] ?? (conflict ? t('Save my text') : t('Try again'))}
      busy={saving || !!live?.saving} onPress={() => { Keyboard.dismiss(); void flush(true); }} />}
    {!saving && !live?.saving && <Action secondary testID="discard-changes" label={conflict ? t('Use the other version') : t('Discard')} onPress={() => discard(reset)} />}
  </View>;
  const over = choosing && <AddFiles form={form} count={maxFiles - next.attachments.length} close={() => choose(false)}
    room={Math.max(0, maxWithNew - sizes.reduce((sum, { size = 0 }) => sum + size, 0))} />;
  const attachments = live?.files ?? (held?.files && listed(held.files.map(name => ({ name }))));
  const changeSender = live ? undefined : () => showAlert(t('From'), undefined, [
    ...senders.map(mailbox => ({ text: mailbox, onPress: () => editor.change(now => ({ ...now, mailbox })) })),
    { text: t('Cancel'), style: 'cancel' },
  ]);
  const fields = (heading: ReactNode, note: ReactNode, wrong?: DraftProblem) => <>
    {/* A locked EmailFields ignores touches, including selection and recovery actions. */}
    {!editable && notice}
    <EmailFields heading={heading} time="" next={next} form={form} change={editor.change} leave={() => { void latest.current(); }}
      fixed={held?.fixed} signature={held?.signature} quote={held?.quote} domain={live?.recipientDomain} locked={disabled}
      changeSender={changeSender} version={String(current.revision)}
      rich={rich} look={active ? undefined : live?.formatted} readOnlyBody={fixed('body') ? next.summary : undefined} simulation={!live}
      problem={problem ?? wrong} people={people} onCovered={y => scroll.current?.scrollTo({ y: Math.max(0, people.current + y), animated: !reduced })}
      note={<>{editable && notice}{note}{!!live?.recipientDomain && <Text style={{ color: air.muted }}>
        {t('Use @{domain} addresses', { domain: live.recipientDomain })}
      </Text>}</>} files={attachments && <CardFiles files={attachments} />} />
    <View pointerEvents={disabled ? 'none' : 'auto'} style={{ gap: space[16] }}>
      {!fixed('attachments') && (!live || local.remote) && <Files local={local} names={next.attachments} setNames={attach} form={form}
        problem={tooMuch ?? (fileError ? { reason: fileError } : null)} add={() => { refuse(undefined); feedback(); choose(true); }} />}
      {fixed('schedule') ? next.scheduled && <Text style={{ color: air.body }}>{t('Send')} {formatSchedule(next.scheduled)}</Text>
        : !schedule && !scheduleError(next.scheduled)
          ? <Section><Row id="choose-schedule" title={t('Send')} value={formatSchedule(next.scheduled)}
              onPress={() => { Keyboard.dismiss(); feedback(); expand(true); }} /></Section>
          : <Schedule value={next.scheduled} reveal={() => scroll.current?.scrollToEnd({ animated: !reduced })}
          onChange={scheduled => { editor.change(now => ({ ...now, scheduled })); if (!scheduled) expand(false); }} />}
    </View>
  </>;
  return { latest: editor.get, state, status, visible, active, waiting, failure, badFile, fields, flush,
    overlay: <Exit>{over}</Exit> };
}
