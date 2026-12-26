import { Field } from '../ui/Field';
import { t } from '../i18n/index.ts';
import { AddressValue } from './AddressValue';
import { type ComponentRef, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, Keyboard, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { feedback, panel, useAttention } from '../attention/theme';
import { breakable } from '../ui/scale.ts';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';
import { Words } from '../ui/Words';
import { ErrorText } from '../ui/Air';
import type { Draft, DraftProblem } from './fixture';
import { Marked } from './Marked';
import { canChoose, canShareOne, choosePerson, ShareOne, takeChoice, useChoice, useContacts, useKnownPeople } from './contacts';
import { entriesOf, sources } from './people';
import { addresses, addressInput, editLine, examples, fields, keepLines, labelColumn, leaveLine, linesOf, rawOf, removeFrom, type Line, recipientProblem, suggestions, stackAddresses, typeInto, validEmail, type Entry } from './addressUtils';

type Props = {
  /** Names this form, so that a person chosen on a screen of the phone ends up in it, also after a lock. */
  form: string;
  /** On a page that is read first: plain lines, each a field once it is tapped. */
  quiet?: boolean; locked?: boolean; onBlur?: () => void;
  /** Return on the last line, once it is empty. Otherwise the keyboard closes. */
  onDone?: () => void;
  /** The keyboard lies over the people to choose from. They and the text they are for fit on the screen from `y` on. */
  onCovered?: (y: number) => void;
  /** Marked where it is, with the reason right under it. Without an address it is about the whole field. */
  problem?: DraftProblem | null;
  fixedTo?: boolean; domain?: string; draft: Draft; onChange: (change: (draft: Draft) => Draft) => void; simulation: boolean };
type Field = keyof typeof fields;
const keys = Object.keys(fields) as Field[];

/** What opens under a line while somebody types in it. `covered`: the keyboard lies over it. */
function Below({ children, style, covered }: { children: ReactNode; style: ViewStyle; covered: (y: number) => void }) {
  const view = useRef<ComponentRef<typeof View>>(null);
  return <View ref={view} style={style} onLayout={({ nativeEvent: { layout } }) => view.current?.measureInWindow((_x, y, _width, height) => {
    const keyboard = Keyboard.metrics();
    // A sheet can start a little below the top of the screen, which a view inside it doesn't know.
    if (height && keyboard && y + height > keyboard.screenY - 72) covered(layout.y);
  })}>{children}</View>;
}

export function Recipients({ form, draft, onChange, simulation, domain, fixedTo, quiet, locked, onBlur, onDone, onCovered, problem: given }: Props) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const [focused, setFocused] = useState<Field>();
  /** The line that was tapped and is a field now. */
  const [active, setActive] = useState<Field>();
  /** Cc and Bcc are behind one line until they are needed. These stay on screen, also when they are empty. */
  const [opened, open] = useState<readonly Field[]>(() => quiet ? [] : keys.filter(key => draft[key]));
  const inputs = useRef<Partial<Record<Field, ComponentRef<typeof Field> | null>>>({});
  const tops = useRef<Partial<Record<Field, number>>>({});
  // Only this writes these fields of the draft.
  const [lines, setLines] = useState(() => linesOf(draft));
  // Leaving can come before the render for the last key, so nothing here is read from a render.
  const latest = useRef(lines);
  /** The field an address was put back into. Its input starts over with that text, which must not count as leaving it. */
  const [reopened, reopen] = useState<Field>();
  const moving = useRef<Field>(undefined);
  /** The text that became an address just now. The phone can still send it once more, in front of the next letter. */
  const taken = useRef<{ key: Field; text: string }>(undefined);
  /** How often. After a paste in an empty field its text is empty as before, and only this tells the field to empty itself. */
  const [pastes, pasted] = useState(0);
  /** What the last field held when it was left. Android takes the focus away just before it says that the app is left. */
  const ended = useRef<{ key: Field; line: Line; at: number }>(undefined);
  const leaving = useRef(false);
  const shown = useRef(draft);
  useLayoutEffect(() => { shown.current = draft; });
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      leaving.current = state !== 'active';
      if (!leaving.current) return;
      // Leaving the app is not the end of an address. It stays text, also when the lock takes this page away.
      const last = ended.current;
      ended.current = undefined;
      if (last && Date.now() - last.at < 1000) setLines(latest.current = { ...latest.current, [last.key]: last.line });
      keepLines(shown.current, latest.current);
    });
    return () => listener.remove();
  }, []);

  // Nobody from outside may get an email where only one domain is allowed.
  const personal = !simulation && !domain;
  const readKnown = useKnownPeople();
  const [known, setKnown] = useState<Entry[]>([]);
  const { contacts, look } = useContacts(personal && !!focused, shared => {
    if (!focused) return;
    const entries = entriesOf(shared).filter(({ address }) => validEmail(address));
    if (entries.length !== 1) return setOffer({ key: focused, entries });
    add(focused, entries[0].address);
    settle(focused);
  });
  const people = useMemo(() => simulation ? [examples] : sources(known, contacts?.people ?? []), [simulation, known, contacts]);
  /** Who was shared a moment ago, when there is still an address to choose or none at all. */
  const [offer, setOffer] = useState<{ key: Field; entries: Entry[] }>();
  const choice = useChoice(form);
  const [closed, setClosed] = useState<Field>();
  useEffect(() => {
    if (!choice || choice.open) return;
    takeChoice(form);
    const { key, address, failed } = choice;
    setClosed(failed ? key : undefined);
    leaving.current = false;
    if (address) add(key, address);
    settle(key);
  }, [choice]);

  function update(key: Field, next: Line) {
    latest.current = { ...latest.current, [key]: next };
    setLines(latest.current);
    const raw = rawOf(next);
    onChange(current => current[key] === raw ? current : { ...current, [key]: raw });
  }
  /** Something the person did. The text from before is not put back any more. */
  function change(key: Field, next: Line) {
    ended.current = undefined;
    taken.current = undefined;
    setOffer(undefined);
    setClosed(undefined);
    update(key, next);
  }
  function startOver(key: Field) { moving.current = key; reopen(key); }
  function type(key: Field, text: string) {
    const next = typeInto(latest.current[key], text, taken.current?.key === key ? taken.current.text : '');
    moving.current = undefined;
    if (next.late) startOver(key);
    change(key, next.line);
    if (!next.taken) return;
    taken.current = { key, text: next.taken };
    pasted(count => count + 1);
  }
  function edit(key: Field, index: number) {
    startOver(key);
    change(key, editLine(latest.current[key], index));
  }
  /** Somebody who was looked up, instead of the text that was typed for it. */
  function add(key: Field, address: string) {
    const { before, text, after } = latest.current[key];
    change(key, { before: [...addressInput(before, text).completed, address], text: '', after });
  }
  function commit(key: Field) {
    reopen(current => current === key ? undefined : current);
    const line = latest.current[key];
    if (!line.text || leaving.current) return;
    ended.current = { key, line, at: Date.now() };
    update(key, leaveLine(line));
    taken.current = { key, text: line.text };
  }
  function leave(key: Field) {
    if (moving.current === key) return;
    commit(key);
    setFocused(current => current === key ? undefined : current);
    if (!quiet) return;
    setActive(current => current === key ? undefined : current);
    onBlur?.();
  }
  /** Back from a screen of the phone, which can have taken the keyboard away. */
  function settle(key: Field) {
    moving.current = undefined;
    if (!inputs.current[key]?.isFocused()) leave(key);
  }
  /** Return finishes an address and stays for the next one. On an empty line it goes on. */
  function submit(key: Field) {
    if (latest.current[key].text.trim()) return commit(key);
    const next = lineKeys[lineKeys.indexOf(key) + 1];
    if (next && quiet) go(next);
    else if (next) inputs.current[next]?.focus();
    else if (onDone) onDone();
    else inputs.current[key]?.blur();
  }
  /** Makes another line the field. */
  function go(key: Field) {
    if (active) leave(active);
    setActive(key);
  }
  function choose(key: Field) {
    feedback();
    // A whole address is not a search for somebody.
    if (validEmail(latest.current[key].text.trim())) commit(key);
    moving.current = key;
    void choosePerson(form, key);
  }

  const counts = new Map<string, number>();
  for (const key of keys) {
    for (const address of addresses(draft[key])) {
      const lower = address.toLowerCase();
      counts.set(lower, (counts.get(lower) ?? 0) + 1);
    }
  }
  // On a page that is read first, a wrong address says why, also when nobody has touched it.
  const problem: DraftProblem | null = given ?? (quiet ? recipientProblem(draft, true) : null);
  const wrong = problem?.address?.toLowerCase();
  const has = (key: Field) => !!wrong && addresses(draft[key]).some(address => address.toLowerCase() === wrong);
  const place = problem && (problem.field ?? keys.find(has));
  const hidden = keys.filter(key => key !== 'recipient' && key !== active && !draft[key] && !opened.includes(key));
  const shownKeys = keys.filter(key => !hidden.includes(key));
  const lineKeys = shownKeys.filter(key => key !== 'recipient' || !fixedTo);
  // A line that is folded away takes no room from an address. On a page that is read first the sender above has the same column.
  const labelWidth = labelColumn(quiet ? [t('From'), ...Object.values(fields)] : shownKeys.map(key => fields[key]), 16, fontScale) + space[8];
  const more = !!hidden.length && !locked && {
    testID: 'show-cc-bcc', accessibilityRole: 'button', accessibilityLabel: hidden.map(key => fields[key]).join(', '),
    onPress: () => { feedback(); open(keys); if (quiet) go(hidden[0]); else reopen(hidden[0]); },
  } as const;
  const both = hidden.map(key => fields[key]).join('/');
  return (
    <View style={quiet ? undefined : [panel, { backgroundColor: air.paper, paddingHorizontal: 16 }]}>
      {shownKeys.map(key => {
        const label = fields[key];
        if (quiet && active !== key) {
          const here = place === key ? problem : null;
          const color = here && !has(key) ? air.error : draft[key] ? air.ink : air.muted;
          const value = draft[key] || t('Add recipients');
          return <View key={key}>
          <View style={[s.quiet, stacked && s.below]}>
            <Pressable testID={'open-' + key} accessibilityRole="button" accessibilityLabel={label + ' ' + value + (here ? ', ' + here.reason : '')}
              accessibilityHint={locked ? undefined : t('Edit')} disabled={locked} onPress={() => go(key)} style={[s.line, stacked && s.stacked, stacked && s.wide]}>
              <Text style={[s.small, { width: stacked ? undefined : labelWidth, color: air.muted }]}>{label}</Text>
              {here && has(key) ? <View style={stacked ? { alignSelf: 'stretch' } : { flex: 1 }}><Marked stacked={stacked} value={draft[key]} wrong={wrong!} /></View> : stacked && draft[key] ? <AddressValue value={draft[key]} style={{ fontSize: 16, color }} />
                : <Text style={[s.value, !stacked && { flex: 1 }, { color }]}>{breakable(value)}</Text>}
            </Pressable>
            {key === 'recipient' && more && <Pressable {...more} style={[s.more, stacked && { alignItems: 'flex-start' }]}>
              <Text style={{ fontSize: 15, color: air.blue }}>{both}</Text>
            </Pressable>}
          </View>
          {here && <View style={s.reason}><ErrorText field message={here.reason} said={here.said} /></View>}
          </View>;
        }
        if (key === 'recipient' && fixedTo) return (
          <View key={key} accessible accessibilityLabel={label + ' ' + draft[key]} style={[s.row, s.locked, { backgroundColor: air.wash }, stacked && { flexDirection: 'column' }]}>
            <Text style={[s.label, { width: stacked ? undefined : labelWidth, color: air.body }]}>{label}</Text>
            <View style={[s.fixed, !stacked && { flex: 1 }]}>
              {stacked ? <AddressValue value={draft[key]} style={{ fontSize: 16, color: air.body }} />
                : <Text style={{ fontSize: 16, color: air.body }}>{breakable(draft[key])}</Text>}
            </View>
          </View>
        );
        const { before, text: input, after } = lines[key];
        const chips = [...before, ...after];
        const { query, completed } = addressInput(before, input, after);
        const used = [...completed, ...after, ...keys.filter(k => k !== key).flatMap(k => addresses(draft[k]))];
        const offered = offer?.key === key ? offer.entries : undefined;
        const beside = 72 + (stacked ? 0 : labelWidth);
        // Beside a long address there is no room for the field, and it would be an empty line of its own. It only takes one while somebody types.
        const rests = focused !== key && !input && !!chips.length;
        const begin = () => inputs.current[key]?.focus();
        const matches = focused !== key ? [] : offered ?? (query.trim() ? suggestions(people, query, used) : []);
        const items = chips.map((address, index) => {
          const lower = address.toLowerCase();
          const marked = place === key && lower === wrong;
          // The reason is under the field then.
          const issue = marked ? '' : !validEmail(address) ? t('Not a valid address') :
            (counts.get(lower) ?? 0) > 1 ? t('Added twice') : '';
          const bad = marked || !!issue;
          return (
            <View key={index} style={[s.chip, { backgroundColor: bad ? air.errorWash : air.wash }]}>
              <Pressable testID={'edit-' + key + '-' + index} accessibilityRole="button" style={s.address}
                accessibilityLabel={t('Edit {address} in {field}', { address, field: label }) + (marked ? ', ' + problem!.reason : issue ? ', ' + issue : '')}
                onPress={() => { feedback(); edit(key, index); }}>
                {stacked ? <AddressValue value={address} style={{ color: bad ? air.error : air.blue, fontSize: 15 }} />
                  : <Text style={{ color: bad ? air.error : air.blue, fontSize: 15 }}>{breakable(address)}</Text>}
                {!!issue && <Text style={{ color: air.error, fontSize: 13, fontWeight: '600' }}>{issue}</Text>}
              </Pressable>
              <Pressable testID={'remove-' + key + '-' + index} accessibilityRole="button" style={s.remove}
                accessibilityLabel={t('Remove {address} from {field}', { address, field: label })}
                onPress={() => { feedback(); change(key, removeFrom(latest.current[key], index)); }}>
                <SymbolView name={{ ios: 'xmark', android: 'close' }} size={Platform.OS === 'ios' ? 12 : 18} tintColor={bad ? air.error : air.blue} />
              </Pressable>
            </View>
          );
        });
        const why = place === key && <View style={s.reason}><ErrorText field message={problem!.reason} said={problem!.said} /></View>;
        // Under a long list of addresses nobody would see it.
        const long = chips.length > 5;
        const contactsButton = personal && canChoose && <Touch testID={'contacts-' + key} accessibilityRole="button"
          accessibilityLabel={label + ', ' + t('Choose from contacts')} onPress={() => choose(key)} style={s.contacts}>
          <SymbolView name={{ ios: 'person.crop.circle.badge.plus', android: 'person_add' }} size={23} tintColor={air.blue} />
        </Touch>;
        return (
          <View key={key} onLayout={({ nativeEvent }) => { tops.current[key] = nativeEvent.layout.y; }}
            style={!quiet && key !== 'recipient' && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line }}>
            {long && why && <View style={{ paddingTop: 10 }}>{why}</View>}
            <View style={[s.row, stacked && { flexDirection: 'column' }]}>
              <View style={stacked && s.head}>
                <Pressable accessible={rests} accessibilityRole="button" accessibilityLabel={label + ', ' + t('Add recipients')} onPress={begin}
                  style={{ width: stacked ? undefined : labelWidth }}>
                  <Text style={[s.label, { color: focused === key ? air.blue : air.body }]}>{label}</Text>
                </Pressable>
                {stacked && contactsButton}
              </View>
              <Pressable accessible={false} style={[s.chips, !stacked && { flex: 1 }]} onPress={begin}>
                {[...items.slice(0, before.length),
                  // A field doesn't tell the layout how wide its text is, so it stayed in the space beside
                  // a chip. The same text behind it does: once it no longer fits, both take a new line.
                  // Never left out of the page as a plain wrapper: the field would be moved when that changes, and lose the focus it just got.
                  <View key="input" collapsable={false} style={rests ? s.resting : s.typing} accessibilityElementsHidden={rests} importantForAccessibility={rests ? 'no-hide-descendants' : 'auto'}>
                    <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.input, s.measure]}>{input}</Text>
                    <Field ref={field => { inputs.current[key] = field; }} autoFocus={reopened === key || quiet} selectionColor={air.blue} testID={'draft-' + key} accessibilityLabel={label} value={input} taken={pastes}
                      style={[s.input, StyleSheet.absoluteFill, { color: air.ink }]} keyboardType="email-address" autoCapitalize="none"
                      textContentType="emailAddress" autoCorrect={false} autoComplete="off" spellCheck={false}
                      multiline submitBehavior="submit" returnKeyType="next"
                      onFocus={() => { moving.current = undefined; setFocused(key); if (!simulation) setKnown(readKnown().filter(({ address }) => !domain || address.endsWith('@' + domain))); }}
                      onBlur={() => leave(key)} onSubmitEditing={() => submit(key)} onChangeText={text => type(key, text)} />
                  </View>,
                  ...items.slice(before.length)]}
              </Pressable>
              {!stacked && contactsButton}
            </View>
            {!long && why}
            {closed === key && <View style={s.reason}><ErrorText field message={t('Couldn’t open your contacts. Type the address instead.')} /></View>}
            <Below style={{ marginLeft: stacked ? 0 : labelWidth }}
              // Not for an address that is changed in the middle of others: it could go off the screen.
              covered={y => { if (!after.length) onCovered?.((tops.current[key] ?? 0) + y - s.row.minHeight * Math.max(1, fontScale)); }}>
              {matches.map(({ name, address }) => (
                <Pressable key={address} accessibilityRole="button" style={s.match} onPress={() => { feedback(); add(key, address); settle(key); }}>
                  {!!name && <Words beside={beside} style={{ color: air.ink, fontSize: 14, fontWeight: '600' }}>{name}</Words>}
                  <Words beside={beside} style={{ color: air.blue, fontSize: 14 }}>{address}</Words>
                </Pressable>
              ))}
              {offered && !offered.length && <View style={s.reason}><ErrorText field message={t('This contact has no email address.')} /></View>}
              {focused === key && canShareOne(contacts) && query.trim().length > 1 && !validEmail(query) &&
                <ShareOne query={query} ignored={[...used, ...matches.map(({ address }) => address)]} look={look} touched={() => { moving.current = key; }} />}
            </Below>
          </View>
        );
      })}
      {!quiet && more && <Touch {...more} style={[s.fold, { borderColor: air.line }]}>
        <Text style={{ fontSize: 16, color: air.body }}>{both}</Text>
      </Touch>}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', paddingVertical: 7, minHeight: 54 },
  label: { paddingTop: 10, fontSize: 16 },
  // As wide as the panel, like the signature and the quote.
  locked: { marginHorizontal: -16, paddingHorizontal: 16 },
  fixed: { paddingVertical: 10 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', minHeight: 44, paddingLeft: 12, borderRadius: 14, borderCurve: 'continuous' },
  address: { flexShrink: 1, minHeight: 44, justifyContent: 'center', paddingVertical: 4 },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  typing: { flexGrow: 1, minWidth: 36, minHeight: 44, maxWidth: '100%' },
  // Still there to be focused, which Android refuses for a field without a size.
  resting: { position: 'absolute', right: 0, bottom: 0, width: 1, height: 1, opacity: 0 },
  input: { textAlignVertical: 'center', paddingVertical: 9, paddingHorizontal: 0, fontSize: 16 },
  // Room for the next letters, so the field has moved before its own text would wrap.
  measure: { opacity: 0, paddingRight: 24 },
  match: { minHeight: 44, justifyContent: 'center', paddingVertical: 8, gap: 4 },
  quiet: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  line: { flex: 1, flexDirection: 'row', alignItems: 'baseline', minHeight: 44, paddingVertical: 10 },
  stacked: { flexDirection: 'column', gap: 4 },
  // Large text: the button for Cc and Bcc goes under the address, which needs the whole width.
  below: { flexDirection: 'column', gap: 0 },
  wide: { flex: 0, alignSelf: 'stretch' },
  small: { fontSize: 15 },
  value: { fontSize: 16 },
  more: { minHeight: 44, minWidth: 44, paddingVertical: 11, alignItems: 'flex-end' },
  reason: { paddingBottom: 10 },
  head: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[8] },
  // The picture sits in line with what is above and below it. Its 44 points reach over the edge.
  contacts: { width: 44, height: 44, marginRight: -10, alignItems: 'center', justifyContent: 'center' },
  fold: { minHeight: 54, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth },
});
