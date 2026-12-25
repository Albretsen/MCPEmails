import { Field } from '../ui/Field';
import { t } from '../i18n/index.ts';
import { SheetBanner } from '../notifications/BannerLayer';
import type { EditAttachment } from './attachmentProtocol';
import { ErrorOutline, ErrorText } from '../ui/Air';
import { Waiting } from '../ui/Waiting';
import { Touch, space } from '../ui/Touch';
import { SymbolView } from '../ui/Symbol';
import { type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View, type ScrollViewInstance,
} from 'react-native';
import { showAlert } from '../ui/alert';
import { Modal } from '../ui/Modal';
import { useReducedMotion } from '../ui/Motion';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { draftProblem, senders, type Draft, type DraftProblem } from './fixture';
import { addresses, finished, normalizeRecipients } from './addressUtils';
import { Recipients } from './Recipients';
import { Schedule } from './Schedule';
import { FileContents, Files } from './Files';
import type { LocalFiles } from './localFiles';
import type { Problem } from '../settings/approval';
import type { HeldEdit } from '../settings/contract';

type SheetProps = { title: string; children: ReactNode; close: () => void; save?: () => void; status?: string; scroll?: Ref<ScrollViewInstance>; waiting?: boolean };

// At the largest text sizes a word gets smaller rather than broken in two.
const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: .4 };

function Sheet({ title, children, close, save, status, scroll, waiting }: SheetProps) {
  const air = useAttention();
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaProvider>
        <SafeAreaView style={[s.fill, { backgroundColor: air.page }]}>
          <KeyboardAvoidingView style={s.fill} behavior={Platform.OS === 'android' ? 'height' : undefined}>
            <View style={[s.top, { borderBottomColor: air.line }]}>
              {!save && <View style={s.action} />}
              {save && (
                <Touch accessibilityRole="button" testID="cancel-draft" onPress={close} style={s.action}>
                  <Text {...fit} style={[s.control, { color: air.blue }]}>{t('Cancel')}</Text>
                </Touch>
              )}
              <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{status ?? title}</Text>
              <Touch accessibilityRole="button" testID={save ? 'save-draft' : 'close-attachment'}
                disabled={!!status || waiting} onPress={save ?? close} style={s.action}>
                <Text {...fit} style={[s.control, { color: air.blue, fontWeight: '600' }, (!!status || waiting) && { opacity: .45 }]}>{save ? t('Save') : t('Done')}</Text>
              </Touch>
            </View>
            {waiting && <View style={{ paddingTop: 8 }}><Waiting shown /></View>}
            <ScrollView ref={scroll} pointerEvents={status === t('Saving…') ? 'none' : 'auto'} contentContainerStyle={s.scroll} automaticallyAdjustKeyboardInsets
              keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
              {children}
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
        <SheetBanner />
      </SafeAreaProvider>
    </Modal>
  );
}

type AttachmentProps = { name: string; local: LocalFiles; close: () => void };

export function Attachment({ name, local, close }: AttachmentProps) {
  return (
    <Sheet title={t('Attachment')} close={close}>
      <FileContents name={name} asset={local.find(name)} />
    </Sheet>
  );
}

type EditorProps = {
  draft: Draft;
  local: LocalFiles;
  simulation: boolean;
  live?: { held?: HeldEdit; saving: boolean; stale: boolean; recipientDomain?: string;
    /** A saved draft can be left without recipients, subject or text. Only sending needs them. */
    unfinished?: boolean;
    /** What was typed here before the app was locked or restarted. */
    typed?: Draft;
    /** Files picked on this phone before that are gone. */
    lost?: boolean;
    /** Told about everything that isn’t saved yet, and `undefined` once there is nothing. */
    keep?: (next: Draft | undefined) => void;
    /** Read aloud after a save. */
    saved?: string;
    /** Resolves to why nothing is known to be saved. The editor then stays open, with everything typed in it. */
    save: (draft: Draft, files?: EditAttachment[]) => Promise<Problem | undefined> };
  cancel: () => void;
  save: (draft: Draft) => void;
};

export function EditDraft({ draft, local, simulation, cancel, save, live }: EditorProps) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const [focused, setFocused] = useState<'title' | 'summary'>();
  // The parts it opened with. A newer version of the request can have others.
  const [held] = useState(live?.held);
  const fixed = (name: string) => !!held?.fixed?.includes(name);
  const [initial] = useState(held ? { ...draft, summary: held.body } : draft);
  const [next, setNext] = useState(live?.typed ?? initial);
  const [failed, setFailed] = useState(false);
  const keep = useRef(live?.keep);
  useLayoutEffect(() => { keep.current = live?.keep; });
  useEffect(() => { keep.current?.(next === initial ? undefined : next); }, [next, initial]);
  const [file, setFile] = useState<string>();

  const [encoding, setEncoding] = useState(false);
  // What kept the last try from being saved, shown where it is until something changes.
  const [wrong, setWrong] = useState<Omit<DraftProblem, 'field'> & { field: NonNullable<DraftProblem['field']> | 'files' }>();
  useEffect(() => setWrong(undefined), [next]);
  const reason = (field: string) => wrong?.field === field ? wrong.reason : undefined;
  function mark(field: NonNullable<typeof wrong>['field'], reason: string, address?: string) {
    setWrong({ field, reason, address });
    if (field === 'files' || field === 'scheduled') scroll.current?.scrollToEnd({ animated: !reduced });
    else scroll.current?.scrollTo({ y: 0, animated: !reduced });
  }

  function dismiss() {
    if (live?.saving || encoding) return;
    if (next === initial) return cancel();
    showAlert(t('Discard changes?'), failed ? t('They aren’t saved. What you typed here will be lost.') : t('Your previous draft will be kept.'), [
      { text: t('Keep editing'), style: 'cancel' },
      { text: t('Discard'), style: 'destructive', onPress: cancel },
    ]);
  }
  async function commit() {
    if (live?.saving || live?.stale || local.busy || encoding) return;
    Keyboard.dismiss();
    const normalized = {
      ...finished(next),
      // The subject field wraps, but a subject is one line.
      title: next.title.replace(/\s*[\r\n]+\s*/g, ' '),
      recipient: normalizeRecipients(next.recipient),
      cc: normalizeRecipients(next.cc),
      bcc: normalizeRecipients(next.bcc),
    };
    const problem = draftProblem(normalized, live?.unfinished);
    if (problem) return mark(problem.field ?? 'recipient', problem.reason, problem.address);
    if (live) {
      if (normalized.title.length > 1000 || normalized.summary.length > 20000) {
        return mark(normalized.title.length > 1000 ? 'title' : 'summary', t('Use up to 1,000 characters for the subject and 20,000 for the message.'));
      }
      const recipients = [normalized.recipient, normalized.cc, normalized.bcc].flatMap(addresses);
      if (recipients.length > 50) return mark('recipient', t('Use up to 50 addresses in total.'));
      const domain = live.recipientDomain;
      const outside = domain && recipients.find(address => !address.endsWith('@' + domain));
      if (outside) {
        const field = (['recipient', 'cc', 'bcc'] as const).find(key => addresses(normalized[key]).includes(outside));
        return mark(field!, t('Use only @{domain} addresses in this workspace.', { domain }), outside);
      }
      let attachments;
      if (local.remote) {
        setEncoding(true);
        try { attachments = await local.prepare(next.attachments); }
        catch {
          return mark('files', t('Use up to 10 non-empty files with unique names, 5 MB total.'));
        } finally { setEncoding(false); }
      }
      const problem = await live.save(normalized, attachments);
      if (problem) { setFailed(true); return showAlert(...problem); }
    } else save(normalized);
    feedback();
    AccessibilityInfo.announceForAccessibility(live?.saved ?? t('Draft updated. Review your changes before approving.'));
  }
  return (
    <Sheet waiting={live?.stale} status={live?.saving || encoding ? t('Saving…') : undefined} title={t('Edit draft')} close={dismiss} save={commit} scroll={scroll}>
      {live ? <Text style={[s.label, { color: air.body }]}>{t('From')} {draft.mailbox}</Text> :
      <Options title={t('From')} choices={senders} selected={[next.mailbox]} prefix="sender"
        choose={mailbox => setNext({ ...next, mailbox })} />}
      {live?.recipientDomain && <Text style={[s.label, { color: air.muted }]}>{t('Use @{domain} addresses', { domain: live.recipientDomain })}</Text>}
      <Recipients fixedTo={fixed('to')} domain={live?.recipientDomain} draft={next} onChange={setNext} simulation={simulation}
        problem={wrong && wrong.field !== 'files' ? { ...wrong, field: wrong.field } : null} />
      <View style={[panel, { backgroundColor: air.paper }]}>
        {(['title', 'summary'] as const).map(key => {
          const label = key === 'title' ? t('Subject') : t('Message');
          if (fixed(key === 'title' ? 'subject' : 'body')) return <Kept key={key} first={key === 'title'} label={label} text={next[key]} />;
          return (
            <View key={key} style={[s.field, { borderTopColor: air.line, borderTopWidth: key === 'title' ? 0 : StyleSheet.hairlineWidth }]}>
              <Text style={[s.label, { color: focused === key ? air.blue : air.muted }]}>{label}</Text>
              <Field selectionColor={air.blue} onFocus={() => setFocused(key)}
                onBlur={() => setFocused(active => active === key ? undefined : active)}
                accessibilityLabel={label} testID={'draft-' + key}
                value={next[key]} onChangeText={text => setNext(current => ({ ...current, [key]: text }))}
                style={[s.input, { color: air.ink, minHeight: key === 'summary' ? 112 : 44 }]}
                textAlignVertical={key === 'summary' ? 'top' : 'center'}
                autoCapitalize="sentences" autoComplete="off"
                // One line would open scrolled to the end of a long subject.
                multiline scrollEnabled={false} {...key === 'title' && { submitBehavior: 'blurAndSubmit', returnKeyType: 'done' }} />
              {reason(key) && <View style={{ paddingBottom: 12 }}><ErrorText field message={reason(key)} /></View>}
              {reason(key) && <ErrorOutline />}
            </View>
          );
        })}
        {held?.signature && <Kept label={t('Signature')} text={held.signature} />}
        {held?.quote && <Kept label={t('Quoted message')} text={held.quote} />}
      </View>
      {(held?.signature || held?.quote) && <Text style={[s.label, { color: air.muted, marginHorizontal: space[4] }]}>
        {held.signature && held.quote ? t('The signature and the quoted message are sent unchanged.')
          : held.quote ? t('The quoted message is sent unchanged.') : t('The signature is sent unchanged.')}
      </Text>}
      {live?.lost && <ErrorText message={t('Files you added are no longer here. Add them again.')} />}
      {fixed('attachments') ? !!held?.files?.length && <View style={[panel, { backgroundColor: air.paper }]}>
        <Kept label={t('Attachments')} text={held.files.join('\n')} />
      </View> : (!live || local.remote) && <Files local={local} names={next.attachments} show={setFile}
        setNames={attachments => setNext(current => ({ ...current, attachments }))} />}
      <ErrorText field message={reason('files')} />
      {/* Last in the sheet, so its end is where the date and time are. */}
      {!fixed('schedule') && <Schedule value={next.scheduled} reveal={() => scroll.current?.scrollToEnd({ animated: !reduced })}
        onChange={scheduled => setNext(current => ({ ...current, scheduled }))} />}
      {file && <Attachment local={local} name={file} close={() => setFile(undefined)} />}
    </Sheet>
  );
}

// Part of the message, but not part of the edit.
function Kept({ label, text, first }: { label: string; text: string; first?: boolean }) {
  const air = useAttention();
  return (
    <View style={[s.field, { borderTopColor: air.line, borderTopWidth: first ? 0 : StyleSheet.hairlineWidth, backgroundColor: air.wash }]}>
      <Text style={[s.label, { color: air.muted }]}>{label}</Text>
      <Text selectable style={[s.input, { color: air.body }]}>{text}</Text>
    </View>
  );
}

type OptionsProps = {
  title: string; choices: string[]; prefix: string;
  selected: string[]; choose: (choice: string) => void;
};

function Options({ title, choices, selected, choose, prefix }: OptionsProps) {
  const air = useAttention();
  return (
    <View style={s.options}>
      <Text accessibilityRole="header" style={[s.section, { color: air.body }]}>{title}</Text>
      <View style={[panel, { backgroundColor: air.paper }]}>
        {choices.map((choice, index) => {
          const checked = selected.includes(choice);
          return (
            <Touch key={choice} testID={prefix + '-' + index}
              accessibilityRole="radio" accessibilityState={{ checked }}
              onPress={() => { feedback(); choose(choice); }}
              style={[s.option, { borderTopColor: air.line, borderTopWidth: index ? StyleSheet.hairlineWidth : 0 }]}>
              <Text style={[s.control, s.fill, { color: air.ink }]}>{choice}</Text>
              <SymbolView size={20} tintColor={checked ? air.blue : air.muted}
                name={checked ? { ios: 'checkmark.circle.fill', android: 'check_circle' }
                  : { ios: 'circle', android: 'radio_button_unchecked' }} />
            </Touch>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  top: { paddingHorizontal: space[12], minHeight: 60, flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 17, fontWeight: '600', flex: 1, textAlign: 'center' },
  action: { minHeight: 44, minWidth: 70, maxWidth: '32%', paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center' },
  control: { fontSize: 17 },
  scroll: { padding: space[20], gap: space[20], width: '100%', maxWidth: 600, alignSelf: 'center' },
  options: { gap: space[8] },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: space[16], paddingVertical: space[12] },
  section: { fontSize: 15, fontWeight: '600', marginHorizontal: space[4] },
  field: { paddingHorizontal: space[16], paddingTop: space[12] },
  label: { fontSize: 14, fontWeight: '500' },
  input: { fontSize: 17, lineHeight: 23, paddingHorizontal: 0, paddingVertical: space[8] },
});
