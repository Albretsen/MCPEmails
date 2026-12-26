import { Field } from '../ui/Field';
import { t } from '../i18n/index.ts';
import { rating } from '../rating/rating';
import { AddressValue } from './AddressValue';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { feedback, panel, useAttention } from '../attention/theme';
import { breakable } from '../ui/scale.ts';
import { space } from '../ui/Touch';
import { ErrorText } from '../ui/Air';
import type { Draft, DraftProblem } from './fixture';
import { Marked } from './Marked';
import { addresses, addressInput, editLine, examples, fields, keepLines, labelColumn, leaveLine, linesOf, rawOf, removeFrom, type Line, recipientProblem, suggestions, stackAddresses, validEmail, type Entry } from './addressUtils';

type Props = {
  /** On a page that is read first: plain lines, each a field once it is tapped. Empty Cc and Bcc are behind one button. */
  quiet?: boolean; locked?: boolean; onBlur?: () => void;
  /** Marked where it is, with the reason right under it. Without an address it is about the whole field. */
  problem?: DraftProblem | null;
  fixedTo?: boolean; domain?: string; draft: Draft; onChange: (change: (draft: Draft) => Draft) => void; simulation: boolean };
type Field = keyof typeof fields;
const keys = Object.keys(fields) as Field[];

// The index lives only for the active edit. Even a previous OS grant doesn't start a read.
function useAddressBook(simulation: boolean) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [status, setStatus] = useState('');
  const generation = useRef(0);
  useEffect(() => {
    function clear() {
      generation.current++;
      setEntries([]);
      setStatus('');
    }
    clear();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'background') clear();
    });
    return () => {
      generation.current++;
      listener.remove();
    };
  }, [simulation]);

  async function load() {
    if (simulation || status) return;
    const id = ++generation.current;
    setStatus(t('Loading contacts…'));
    try {
      const { Contact, ContactField, requestPermissionsAsync } = await import('expo-contacts');
      if (id !== generation.current) return;
      const permission = await requestPermissionsAsync();
      if (id !== generation.current) return;
      if (!permission.granted) {
        rating.hold();
        return setStatus(t('No access. Enter addresses manually.'));
      }
      const index: Entry[] = [];
      const limit = 200;
      for (let offset = 0; ; offset += limit) {
        const page = await Contact.getAllDetails([ContactField.FULL_NAME, ContactField.EMAILS] as const, { limit, offset });
        if (id !== generation.current) return;
        for (const contact of page) {
          for (const email of contact.emails) {
            const address = email.address?.trim();
            if (address && validEmail(address)) index.push({ name: contact.fullName ?? '', address });
          }
        }
        if (page.length < limit) break;
      }
      setEntries(index);
      setStatus(index.length ? t('Device suggestions on for this edit') : t('No email addresses found.'));
    } catch {
      if (id === generation.current) setStatus(t('Contacts unavailable. Enter addresses manually.'));
    }
  }
  return { entries: simulation ? examples : entries, status, load };
}

export function Recipients({ draft, onChange, simulation, domain, fixedTo, quiet, locked, onBlur, problem: given }: Props) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const labelWidth = labelColumn([...quiet ? [t('From')] : [], ...Object.values(fields)], 16, fontScale) + space[8];
  const { entries, status, load } = useAddressBook(simulation);
  const [focused, setFocused] = useState<Field>();
  /** The line that was tapped and is a field now. */
  const [active, setActive] = useState<Field>();
  const [all, showAll] = useState(false);
  // Only this writes these fields of the draft.
  const [lines, setLines] = useState(() => linesOf(draft));
  // Leaving can come before the render for the last key, so nothing here is read from a render.
  const latest = useRef(lines);
  /** The field an address was put back into. Its input starts over with that text, which must not count as leaving it. */
  const [reopened, reopen] = useState<Field>();
  const moving = useRef<Field>(undefined);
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
  const hidden = quiet && !all ? keys.filter(key => key !== 'recipient' && key !== active && !draft[key]) : [];
  const close = (key: Field) => { setActive(current => current === key ? undefined : current); onBlur?.(); };
  return (
    <View style={quiet ? undefined : [panel, { backgroundColor: air.paper, paddingHorizontal: 16 }]}>
      {keys.filter(key => !hidden.includes(key)).map(key => {
        const label = fields[key];
        if (quiet && active !== key) {
          const here = place === key ? problem : null;
          const color = here && !has(key) ? air.error : draft[key] ? air.ink : air.muted;
          const value = draft[key] || (key === 'recipient' ? t('Add recipients') : t('None'));
          return <View key={key}>
          <View style={[s.quiet, stacked && s.below]}>
            <Pressable testID={'open-' + key} accessibilityRole="button" accessibilityLabel={label + ' ' + (draft[key] || t('None')) + (here ? ', ' + here.reason : '')}
              accessibilityHint={locked ? undefined : t('Edit')} disabled={locked} onPress={() => setActive(key)} style={[s.line, stacked && s.stacked, stacked && s.wide]}>
              <Text style={[s.small, { width: stacked ? undefined : labelWidth, color: air.muted }]}>{label}</Text>
              {here && has(key) ? <View style={stacked ? { alignSelf: 'stretch' } : { flex: 1 }}><Marked stacked={stacked} value={draft[key]} wrong={wrong!} /></View> : stacked && draft[key] ? <AddressValue value={draft[key]} style={{ fontSize: 16, color }} />
                : <Text style={[s.value, !stacked && { flex: 1 }, { color }]}>{breakable(value)}</Text>}
            </Pressable>
            {key === 'recipient' && !!hidden.length && !locked && <Pressable testID="show-cc-bcc" accessibilityRole="button" style={[s.more, stacked && { alignItems: 'flex-start' }]}
              onPress={() => { feedback(); showAll(true); setActive(hidden[0]); }}>
              <Text style={{ fontSize: 15, color: air.blue }}>{hidden.map(name => fields[name]).join(', ')}</Text>
            </Pressable>}
          </View>
          {here && <View style={s.reason}><ErrorText field message={here.reason} said={here.said} /></View>}
          </View>;
        }
        if (key === 'recipient' && fixedTo) return (
          <View key={key} accessible accessibilityLabel={label + ' ' + draft[key]} style={[s.row, s.locked, { backgroundColor: air.wash }, stacked && { flexDirection: 'column' }]}>
            <Text style={[s.label, { width: stacked ? undefined : labelWidth, color: air.body }]}>{label}</Text>
            <Text style={[s.fixed, !stacked && { flex: 1 }, { color: air.body }]}>{draft[key]}</Text>
          </View>
        );
        const line = lines[key];
        const { before, text: input, after } = line;
        const chips = [...before, ...after];
        const { query, completed } = addressInput(before, input, after);
        const matches = focused === key && query.trim()
          ? suggestions(entries, query, [...completed, ...after, ...keys.filter(k => k !== key).flatMap(k => addresses(draft[k]))]) : [];

        function update(next: Line) {
          ended.current = undefined;
          latest.current = { ...latest.current, [key]: next };
          setLines(latest.current);
          const raw = rawOf(next);
          onChange(current => current[key] === raw ? current : { ...current, [key]: raw });
        }
        function edit(index: number) {
          moving.current = key;
          reopen(key);
          update(editLine(latest.current[key], index));
        }
        function commit() {
          reopen(current => current === key ? undefined : current);
          const line = latest.current[key];
          if (!line.text || leaving.current) return;
          ended.current = { key, line, at: Date.now() };
          update(leaveLine(line));
        }
        const items = chips.map((address, index) => {
          const lower = address.toLowerCase();
          const marked = place === key && lower === wrong;
          // The reason is under the field then.
          const issue = marked ? '' : !validEmail(address) ? t('Invalid email') :
            (counts.get(lower) ?? 0) > 1 ? t('Duplicate') : '';
          const bad = marked || !!issue;
          return (
            <View key={index} style={[s.chip, { backgroundColor: bad ? air.errorWash : air.wash }]}>
              <Pressable testID={'edit-' + key + '-' + index} accessibilityRole="button" style={s.address}
                accessibilityLabel={t('Edit {address} in {field}', { address, field: label }) + (marked ? ', ' + problem!.reason : issue ? ', ' + issue : '')}
                onPress={() => { feedback(); edit(index); }}>
                {stacked ? <AddressValue value={address} style={{ color: bad ? air.error : air.blue, fontSize: 15 }} />
                  : <Text style={{ color: bad ? air.error : air.blue, fontSize: 15 }}>{address}</Text>}
                {!!issue && <Text style={{ color: air.error, fontSize: 13, fontWeight: '600' }}>{issue}</Text>}
              </Pressable>
              <Pressable testID={'remove-' + key + '-' + index} accessibilityRole="button" style={s.remove}
                accessibilityLabel={t('Remove {address} from {field}', { address, field: label })}
                onPress={() => { feedback(); update(removeFrom(latest.current[key], index)); }}>
                <Text style={{ fontSize: 20, color: bad ? air.error : air.blue }}>×</Text>
              </Pressable>
            </View>
          );
        });
        const why = place === key && <View style={s.reason}><ErrorText field message={problem!.reason} said={problem!.said} /></View>;
        // Under a long list of addresses nobody would see it.
        const long = chips.length > 5;
        return (
          <View key={key} style={!quiet && key !== 'recipient' && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line }}>
            {long && why && <View style={{ paddingTop: 10 }}>{why}</View>}
            <View style={[s.row, stacked && { flexDirection: 'column' }]}>
              <Text style={[s.label, { width: stacked ? undefined : labelWidth, color: focused === key ? air.blue : air.body }]}>{label}</Text>
              <View style={[s.chips, !stacked && { flex: 1 }]}>
                {[...items.slice(0, before.length),
                  // A field doesn't tell the layout how wide its text is, so it stayed in the space beside
                  // a chip. The same text behind it does: once it no longer fits, both take a new line.
                  <View key="input" style={s.typing}>
                    <Text accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[s.input, s.measure]}>{input}</Text>
                    <Field autoFocus={reopened === key || quiet} selectionColor={air.blue} testID={'draft-' + key} accessibilityLabel={label} value={input}
                      style={[s.input, StyleSheet.absoluteFill, { color: air.ink }]} keyboardType="email-address" autoCapitalize="none"
                      multiline submitBehavior="blurAndSubmit" autoCorrect={false} autoComplete="off" spellCheck={false} returnKeyType="done"
                      onFocus={() => { moving.current = undefined; setFocused(key); }}
                      onBlur={() => { if (moving.current === key) return; commit(); setFocused(current => current === key ? undefined : current); if (quiet) close(key); }}
                      onSubmitEditing={commit} onChangeText={text => update({ ...latest.current[key], text })} />
                  </View>,
                  ...items.slice(before.length)]}
              </View>
            </View>
            {!long && why}
            {matches.map(({ name, address }) => (
              <Pressable key={address} accessibilityRole="button" style={[s.match, { marginLeft: stacked ? 0 : labelWidth }]}
                onPress={() => { feedback(); update({ before: [...completed, address], text: '', after }); }}>
                {name && <Text style={{ color: air.ink, fontWeight: '600' }}>{name}</Text>}
                <Text style={{ color: air.blue }}>{address}</Text>
              </Pressable>
            ))}
          </View>
        );
      })}
      {!simulation && !domain && (!quiet || !!active) && <Pressable accessibilityRole="button" disabled={!!status} onPress={load} style={s.contacts}>
        <Text style={{ color: status ? air.muted : air.blue }}>{status || t('Use device contacts for this edit')}</Text>
      </Pressable>}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', paddingVertical: 7, minHeight: 54 },
  label: { paddingTop: 10, fontSize: 16 },
  // As wide as the panel, like the signature and the quote.
  locked: { marginHorizontal: -16, paddingHorizontal: 16 },
  fixed: { fontSize: 16, paddingVertical: 10 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', minHeight: 44, paddingLeft: 12, borderRadius: 14, borderCurve: 'continuous' },
  address: { flexShrink: 1, minHeight: 44, justifyContent: 'center', paddingVertical: 4 },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  typing: { flexGrow: 1, minWidth: 36, minHeight: 44, maxWidth: '100%' },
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
  contacts: { minHeight: 44, justifyContent: 'center' },
});
