import { Field } from '../ui/Field';
import { t } from '../i18n/index.ts';
import { SheetBanner } from '../notifications/BannerLayer';
import { maxBytes, maxFiles, type EditAttachment } from './attachmentProtocol';
import { Action, ErrorOutline, ErrorText } from '../ui/Air';
import { isLow, PAGE } from '../ui/bars.ts';
import { Exit } from '../ui/Exit';
import { barTitle, PageFrame } from '../ui/Header';
import { holdToRead, Touch, space } from '../ui/Touch';
import { SymbolView } from '../ui/Symbol';
import { type ComponentRef, type ReactNode, type Ref, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View,
  type LayoutChangeEvent, type ScrollViewInstance,
} from 'react-native';
import { showAlert } from '../ui/alert';
import { haptic } from '../ui/haptics';
import { Modal } from '../ui/Modal';
import { useReducedMotion } from '../ui/Motion';
import { breakable } from '../ui/scale.ts';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { FileRows } from '../files/FileRows';
import { type FileItem, listed } from '../files/loader.ts';
import { AddFiles, useAdding } from './AddFiles';
import { draftProblem, senders, type Draft, type DraftProblem } from './fixture';
import { finished, limitProblem, normalizeRecipients } from './addressUtils';
import { unchanged } from './DraftCard';
import { useChoice } from './contacts';
import { Recipients } from './Recipients';
import { Schedule } from './Schedule';
import { Files } from './Files';
import type { LocalFiles } from './localFiles';
import { endAdding, takeReady } from './photos';
import { filesProblem } from './photoUtils';
import type { Problem } from '../settings/approval';
import type { HeldEdit } from '../settings/contract';

type SheetProps = { title: string; children: ReactNode; close: () => void; save: () => void; scroll?: Ref<ScrollViewInstance>;
  /** Save is at work. `locked`: and nothing can be changed any more. */
  busy?: boolean; locked?: boolean;
  /** A question about the sheet. It lies over all of it. */
  over?: ReactNode };

const ios = Platform.OS === 'ios';
// As in the bar of a page: on iOS its words don't grow, and are shown large while a finger rests on them.
const word = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: .7, allowFontScaling: !ios, maxFontSizeMultiplier: 1.3 };

function Sheet({ title, children, close, save, busy = false, locked = false, scroll, over }: SheetProps) {
  const air = useAttention();
  const low = isLow(useWindowDimensions().height);
  const [cancel, done] = [t('Cancel'), t('Save')];
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaProvider>
        <SafeAreaView edges={['top', 'left', 'right']} importantForAccessibility={over ? 'no-hide-descendants' : 'auto'} style={[s.fill, { backgroundColor: air.page }]}>
          <KeyboardAvoidingView style={s.fill} behavior={ios ? undefined : 'height'}>
            <View style={[s.top, low && { minHeight: 48 }]}>
              <Touch accessibilityRole="button" accessibilityLabel={cancel} {...holdToRead(cancel)} testID="cancel-draft" disabled={locked} onPress={close}
                android_ripple={{ color: air.line, borderless: true, radius: 24 }} style={[s.action, locked && { opacity: .45 }]}>
                {ios ? <Text {...word} style={[s.control, { color: air.blue }]}>{cancel}</Text>
                  : <SymbolView fixed name={{ ios: 'xmark', android: 'close' }} size={24} tintColor={air.ink} />}
              </Touch>
              <View {...holdToRead(title)} style={s.title}>
                <Text {...word} maxFontSizeMultiplier={1.6} accessibilityRole="header" style={[barTitle, { color: air.ink }]}>{title}</Text>
              </View>
              <Touch accessibilityRole="button" accessibilityLabel={done} {...holdToRead(done)} testID="save-draft" accessibilityState={{ busy, disabled: busy }}
                disabled={busy} onPress={save} style={s.action}>
                <Text {...word} style={[s.control, { color: air.blue, fontWeight: '600' }, busy && { opacity: 0 }]}>{done}</Text>
                {busy && <ActivityIndicator color={air.blue} style={StyleSheet.absoluteFill} />}
              </Touch>
            </View>
            <PageFrame>
              <Body scroll={scroll} locked={locked}>{children}</Body>
            </PageFrame>
          </KeyboardAvoidingView>
        </SafeAreaView>
        <Exit>{over}</Exit>
        <SheetBanner />
      </SafeAreaProvider>
    </Modal>
  );
}

/** Runs on under the phone's lower edge. Only its end stays clear of it. */
function Body({ children, locked, scroll }: Pick<SheetProps, 'children' | 'locked' | 'scroll'>) {
  const { bottom } = useSafeAreaInsets();
  return <ScrollView ref={scroll} pointerEvents={locked ? 'none' : 'auto'} contentContainerStyle={[s.scroll, { paddingBottom: space[20] + bottom }]} automaticallyAdjustKeyboardInsets
    // On Android a drag would close the keyboard at once, and with it the people somebody scrolls to.
    keyboardShouldPersistTaps="handled" keyboardDismissMode={ios ? 'interactive' : 'none'}>
    {children}
  </ScrollView>;
}

type EditorProps = {
  draft: Draft;
  local: LocalFiles;
  simulation: boolean;
  live?: { held?: HeldEdit; saving: boolean; recipientDomain?: string;
    /** Of a saved draft. They stay in the mailbox, and an edit keeps them. */
    files?: FileItem[];
    /** Names this form, so that what was chosen on a screen of the phone finds the way back to it. */
    form: string;
    /** What was typed here before the app was locked or restarted. */
    typed?: Draft;
    /** It was saved, and the server didn’t take it. */
    problem?: Problem;
    /** Told about everything that isn’t saved yet, and `undefined` once there is nothing. */
    keep?: (next: Draft | undefined) => void;
    /** Resolves to why nothing is known to be saved. The editor then stays open, with everything typed in it. */
    save: (draft: Draft, files?: EditAttachment[], renew?: boolean) => Promise<Problem | undefined> };
  cancel: () => void;
  save: (draft: Draft) => void;
};

// As it is saved. The subject field wraps, but a subject is one line.
const whole = ({ files: _, ...next }: Draft): Draft => ({ ...finished(next), title: next.title.replace(/\s*[\r\n]+\s*/g, ' '),
  recipient: normalizeRecipients(next.recipient), cc: normalizeRecipients(next.cc), bcc: normalizeRecipients(next.bcc) });
const words = (next: Draft) => JSON.stringify(whole(next));

export function EditDraft({ draft, local, simulation, cancel, save, live }: EditorProps) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const scroll = useRef<ScrollViewInstance>(null);
  const subject = useRef<ComponentRef<typeof Field>>(null);
  const message = useRef<ComponentRef<typeof Field>>(null);
  const [focused, setFocused] = useState<'title' | 'summary'>();
  const form = live?.form ?? 'preview';
  // The parts it opened with. A newer version of the request can have others.
  const [held] = useState(live?.held);
  const fixed = (name: string) => !!held?.fixed?.includes(name);
  const [initial] = useState(held ? { ...draft, summary: held.body } : draft);
  // The phone clears copies of files when it needs the room.
  const [typed] = useState(() => live?.typed && { ...live.typed, attachments: live.typed.attachments.filter(local.has) });
  const lost = !!typed && typed.attachments.length < live!.typed!.attachments.length;
  const [next, setNext] = useState(typed ?? initial);
  // A photo, an address or the last letter can come before the next render, so nothing is changed from a render.
  const latest = useRef(next);
  function change(update: (now: Draft) => Draft) {
    latest.current = update(latest.current);
    setNext(latest.current);
  }
  const edited = words(next) !== words(initial);

  const adding = useAdding(form);
  const { ready } = adding;
  const onWay = !!adding.open || !!adding.photos.length || !!ready.length;
  /** Somebody is being chosen from the contacts. */
  const choosingPerson = !!useChoice(form);
  const [choosing, choose] = useState(false);
  /** Files that were not added, or can’t be read. */
  const [refused, refuse] = useState<string>();
  function attach(attachments: string[]) {
    refuse(undefined);
    // The copy of a file that was taken out goes at once.
    local.keep([...attachments, ...draft.attachments]);
    change(now => ({ ...now, attachments, files: local.picked(attachments) }));
  }
  useEffect(() => {
    if (!ready.length) return;
    const { added, refused } = local.add(takeReady(form));
    if (added.length) attach([...latest.current.attachments, ...added]);
    if (refused.length) refuse(refused.map(name => t('Couldn’t add “{name}”. This type of file can’t be sent. Choose another one.', { name })).join('\n'));
  }, [ready]);
  const sizes = next.attachments.map(name => ({ name, size: local.size(name) }));
  const tooMuch = filesProblem(sizes);

  const keep = useRef(live?.keep);
  useLayoutEffect(() => { keep.current = live?.keep; });
  // Also when a lock takes the form away under a screen of the phone, before anything in it was changed.
  useEffect(() => { keep.current?.(edited || onWay || choosingPerson ? next : undefined); }, [next, edited, onWay, choosingPerson]);

  const [saving, setSaving] = useState(false);
  /** Save was tapped while a photo was still on its way. */
  const [waiting, wait] = useState(false);
  const locked = saving || !!live?.saving;
  const [failed, setFailed] = useState(live?.problem);
  // What kept the last try from being saved, shown where it is until something changes.
  const [wrong, setWrong] = useState<DraftProblem & { about: string }>();
  // Not when only the keyboard closed: that turns typed addresses into the same ones, a moment later.
  useEffect(() => setWrong(old => old?.about === words(next) ? old : undefined), [next]);
  const reason = (field: DraftProblem['field']) => wrong?.field === field ? wrong?.reason : undefined;
  const tops = useRef({ people: 0, text: 0, summary: 0, files: 0, scheduled: 0 });
  const top = (part: keyof typeof tops.current) => ({ nativeEvent }: LayoutChangeEvent) => { tops.current[part] = nativeEvent.layout.y; };
  function show(field?: DraftProblem['field'] | 'files') {
    const { text, summary, files, scheduled } = tops.current;
    const y = field === 'title' ? text : field === 'summary' ? text + summary : field === 'files' ? files : field === 'scheduled' ? scheduled : 0;
    scroll.current?.scrollTo({ y: Math.max(0, y - space[12]), animated: !reduced });
  }

  function leave() {
    endAdding(form);
    cancel();
  }
  function dismiss() {
    if (locked) return;
    if (choosing) return choose(false);
    wait(false);
    if (!edited && !onWay) return leave();
    haptic.warning();
    showAlert(t('Discard changes?'), failed ? t('They aren’t saved. What you typed here will be lost.') : t('The email stays as it was.'), [
      { text: t('Keep editing'), style: 'cancel' },
      { text: t('Discard'), style: 'destructive', onPress: leave },
    ]);
  }
  useEffect(() => {
    if (!live?.problem) return;
    haptic.error();
    setFailed(live.problem);
    show();
  }, [live?.problem]);
  /** `renew`: its request is put back up for approval first. */
  async function commit(renew = false) {
    if (locked) return;
    Keyboard.dismiss();
    const about = words(latest.current);
    const normalized = whole(latest.current);
    // The server looks at every address here, also those it already had.
    const problem: DraftProblem | null = draftProblem(normalized) ?? (live ? limitProblem(normalized, live.recipientDomain) : null);
    if (problem) {
      haptic.error();
      setWrong({ ...problem, about });
      return show(problem.field);
    }
    if (tooMuch) {
      haptic.error();
      // On screen since the file was added, so nothing else would read it aloud.
      AccessibilityInfo.announceForAccessibility(tooMuch.reason);
      return show('files');
    }
    // The same email again would be a new version, which everybody has to read again.
    if (!onWay && !failed && about === words(initial)) return leave();
    if (!waiting) haptic.press();
    if (onWay) return wait(true);
    endAdding(form);
    // Its own button stays where it is while it works.
    if (!renew) setFailed(undefined);
    if (live) {
      setSaving(true);
      try {
        const attachments = local.remote ? await local.prepare(normalized.attachments).catch(() => null) : undefined;
        if (attachments === null) {
          haptic.error();
          refuse(t('Couldn’t read the files you added. Remove them and add them again.'));
          return show('files');
        }
        const problem = await live.save(normalized, attachments, renew);
        if (problem) {
          haptic.error();
          setFailed(problem);
          return show();
        }
      } finally { setSaving(false); }
    } else save(normalized);
    haptic.success();
    AccessibilityInfo.announceForAccessibility(t('Saved'));
  }
  useEffect(() => {
    if (!waiting || onWay) return;
    wait(false);
    // Never without the photo somebody waited for.
    if (!adding.failed && !refused) return void commit();
    haptic.error();
    show('files');
  }, [waiting, onWay]);
  return (
    <Sheet title={t('Edit email')} busy={locked || waiting} locked={locked} close={dismiss} save={() => void commit()} scroll={scroll}
      over={choosing && <AddFiles form={form} count={maxFiles - next.attachments.length} close={() => choose(false)}
        room={Math.max(0, maxBytes - sizes.reduce((sum, { size = 0 }) => sum + size, 0))} />}>
      {failed && <View testID="save-problem" style={[panel, s.problem, { backgroundColor: air.errorWash }]}><ErrorText field message={failed[0]} said={failed[1]} /></View>}
      {failed?.[2] && <Action testID="save-renew" label={failed[2]} busy={locked} onPress={() => void commit(true)} />}
      {live ? <Text style={[s.label, { color: air.body }]}>{breakable(t('From') + ' ' + draft.mailbox)}</Text> :
      <Options title={t('From')} choices={senders} selected={[next.mailbox]} prefix="sender"
        choose={mailbox => change(now => ({ ...now, mailbox }))} />}
      {live?.recipientDomain && <Text style={[s.label, { color: air.muted }]}>{t('Use @{domain} addresses', { domain: live.recipientDomain })}</Text>}
      <View onLayout={top('people')}><Recipients form={form} fixedTo={fixed('to')} domain={live?.recipientDomain} draft={next} onChange={change} simulation={simulation}
        problem={wrong ?? null} onDone={() => (subject.current ?? message.current)?.focus()}
        onCovered={y => scroll.current?.scrollTo({ y: Math.max(0, tops.current.people + y), animated: !reduced })} /></View>
      <View onLayout={top('text')} style={[panel, { backgroundColor: air.paper }]}>
        {(['title', 'summary'] as const).map(key => {
          const first = key === 'title';
          const label = first ? t('Subject') : t('Message');
          if (fixed(first ? 'subject' : 'body')) return <Kept key={key} first={first} label={label} text={next[key]} />;
          return (
            <View key={key} onLayout={first ? undefined : top('summary')} style={[s.field, { borderTopColor: air.line, borderTopWidth: first ? 0 : StyleSheet.hairlineWidth }]}>
              <Text style={[s.label, { color: focused === key ? air.blue : air.muted }]}>{label}</Text>
              {/* Above a message, which can be longer than the screen. */}
              {!first && reason(key) && <View style={{ paddingTop: space[8] }}><ErrorText field message={reason(key)} /></View>}
              <Field ref={first ? subject : message} selectionColor={air.blue} onFocus={() => setFocused(key)}
                onBlur={() => setFocused(active => active === key ? undefined : active)}
                accessibilityLabel={label} testID={'draft-' + key}
                value={next[key]} onChangeText={text => change(now => ({ ...now, [key]: text }))}
                style={[s.input, { color: air.ink, minHeight: first ? 44 : 112 }]}
                textAlignVertical={first ? 'center' : 'top'}
                autoCapitalize="sentences" autoComplete="off"
                // One line would open scrolled to the end of a long subject.
                multiline scrollEnabled={false} {...first && (fixed('body') ? { submitBehavior: 'blurAndSubmit', returnKeyType: 'done' }
                  : { submitBehavior: 'submit', returnKeyType: 'next', onSubmitEditing: () => message.current?.focus() })} />
              {first && reason(key) && <View style={{ paddingBottom: space[12] }}><ErrorText field message={reason(key)} /></View>}
              {reason(key) && <ErrorOutline />}
            </View>
          );
        })}
        {held?.signature && <Kept label={t('Signature')} text={held.signature} />}
        {held?.quote && <Kept label={t('Quoted message')} text={held.quote} />}
      </View>
      {(held?.signature || held?.quote) && <Text style={[s.label, { color: air.muted, marginHorizontal: space[4] }]}>
        {unchanged(held)}
      </Text>}
      {fixed('attachments') ? !!held?.files?.length && <View style={s.options}>
        <Text accessibilityRole="header" style={[s.section, { color: air.body }]}>{t('Attachments')}</Text>
        <View style={[panel, { backgroundColor: air.paper }]}><FileRows id="file" files={live?.files ?? listed(held.files.map(name => ({ name })))} /></View>
      </View> : (!live || local.remote) && <View onLayout={top('files')} style={{ gap: space[8] }}>
        {lost && <ErrorText field message={t('Files you added are no longer here. Add them again.')} />}
        <Files local={local} names={next.attachments} setNames={attach} form={form}
          problem={tooMuch ?? (refused ? { reason: refused } : null)} add={() => { refuse(undefined); feedback(); choose(true); }} />
      </View>}
      {/* Last in the sheet, so its end is where the date and time are. */}
      {!fixed('schedule') && <View onLayout={top('scheduled')}><Schedule value={next.scheduled} reveal={() => scroll.current?.scrollToEnd({ animated: !reduced })}
        onChange={scheduled => change(now => ({ ...now, scheduled }))} /></View>}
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
  top: { paddingHorizontal: ios ? space[12] : space[4], minHeight: 60, flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, marginLeft: ios ? 0 : space[8] },
  action: { ...ios ? { minHeight: 44, minWidth: 70, maxWidth: '32%' } : { minHeight: 48, minWidth: 48, maxWidth: '40%' },
    paddingHorizontal: 6, justifyContent: 'center', alignItems: 'center' },
  control: { fontSize: 17 },
  scroll: { padding: space[20], gap: space[20], width: '100%', maxWidth: PAGE, alignSelf: 'center' },
  options: { gap: space[8] },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: space[16], paddingVertical: space[12] },
  section: { fontSize: 15, fontWeight: '600', marginHorizontal: space[4] },
  field: { paddingHorizontal: space[16], paddingTop: space[12] },
  label: { fontSize: 14, fontWeight: '500' },
  input: { fontSize: 17, lineHeight: 23, paddingHorizontal: 0, paddingVertical: space[8] },
  problem: { paddingHorizontal: space[16], paddingVertical: space[12] },
});
