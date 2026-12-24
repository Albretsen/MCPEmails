import { Field } from '../ui/Field';
import { t } from '../i18n/index.ts';
import { rating } from '../rating/rating';
import { AddressValue } from './AddressValue';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { feedback, panel, useAttention } from '../attention/theme';
import { space } from '../ui/Touch';
import type { Draft } from './fixture';
import { addresses, addressInput, aroundInput, examples, fields, labelColumn, suggestions, stackAddresses, validEmail, type Entry } from './addressUtils';

type Props = { fixedTo?: boolean; domain?: string; draft: Draft; onChange: (draft: Draft) => void; simulation: boolean };
type Field = keyof typeof fields;
const idle = { text: '', tail: '' };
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

export function Recipients({ draft, onChange, simulation, domain, fixedTo }: Props) {
  const air = useAttention();
  const { width, fontScale } = useWindowDimensions();
  const stacked = stackAddresses(width, fontScale);
  const labelWidth = labelColumn(Object.values(fields), 16, fontScale) + space[8];
  const { entries, status, load } = useAddressBook(simulation);
  const [focused, setFocused] = useState<Field>();
  /** What is being typed, and the addresses behind it: one that is edited stays in its place. */
  const [pending, setPending] = useState({ recipient: idle, cc: idle, bcc: idle });
  /** The field an address was put back into. Its input starts over with that text, which must not count as leaving it. */
  const [reopened, reopen] = useState<Field>();
  const moving = useRef<Field>(undefined);
  const counts = new Map<string, number>();
  for (const key of keys) {
    for (const address of addresses(draft[key])) {
      const lower = address.toLowerCase();
      counts.set(lower, (counts.get(lower) ?? 0) + 1);
    }
  }
  return (
    <View style={[panel, { backgroundColor: air.paper, paddingHorizontal: 16 }]}>
      {keys.map(key => {
        const label = fields[key];
        if (key === 'recipient' && fixedTo) return (
          <View key={key} accessible accessibilityLabel={label + ' ' + draft[key]} style={[s.row, stacked && { flexDirection: 'column' }]}>
            <Text style={[s.label, { width: stacked ? undefined : labelWidth, color: air.body }]}>{label}</Text>
            <Text style={[s.fixed, !stacked && { flex: 1 }, { color: air.ink }]}>{draft[key]}</Text>
          </View>
        );
        const { text: input, tail } = pending[key];
        const { before, after } = aroundInput(draft[key], input, tail);
        const chips = [...before, ...after];
        const { query, completed } = addressInput(before, input, after);
        const matches = focused === key && query.trim()
          ? suggestions(entries, query, [...completed, ...after, ...keys.filter(k => k !== key).flatMap(k => addresses(draft[k]))]) : [];

        function update(before: string[], text: string, after: string[]) {
          setPending(previous => ({ ...previous, [key]: { text, tail: after.join(', ') } }));
          onChange({ ...draft, [key]: addressInput(before, text, after).raw });
        }
        function edit(index: number) {
          moving.current = key;
          reopen(key);
          // What was being typed becomes an address where it is.
          const typed = addresses(input);
          const all = [...before, ...typed, ...after];
          const at = index < before.length ? index : index + typed.length;
          update(all.slice(0, at), all[at], all.slice(at + 1));
        }
        function remove(index: number) {
          update(before.filter((_, i) => i !== index), input, after.filter((_, i) => i !== index - before.length));
        }
        function commit() {
          setPending(previous => ({ ...previous, [key]: idle }));
        }
        const items = chips.map((address, index) => {
          const lower = address.toLowerCase();
          const issue = !validEmail(address) ? t('Invalid email') :
            (counts.get(lower) ?? 0) > 1 ? t('Duplicate') : '';
          return (
            <View key={index} style={[s.chip, { backgroundColor: issue ? air.errorWash : air.wash }]}>
              <Pressable testID={'edit-' + key + '-' + index} accessibilityRole="button" style={s.address}
                accessibilityLabel={t('Edit {address} in {field}', { address, field: label }) + (issue ? ', ' + issue : '')}
                onPress={() => { feedback(); edit(index); }}>
                {stacked ? <AddressValue value={address} style={{ color: issue ? air.error : air.blue, fontSize: 15 }} />
                  : <Text style={{ color: issue ? air.error : air.blue, fontSize: 15 }}>{address}</Text>}
                {!!issue && <Text style={{ color: air.error, fontSize: 13, fontWeight: '600' }}>{issue}</Text>}
              </Pressable>
              <Pressable testID={'remove-' + key + '-' + index} accessibilityRole="button" style={s.remove}
                accessibilityLabel={t('Remove {address} from {field}', { address, field: label })}
                onPress={() => { feedback(); remove(index); }}>
                <Text style={{ fontSize: 20, color: issue ? air.error : air.blue }}>×</Text>
              </Pressable>
            </View>
          );
        });
        return (
          <View key={key} style={key !== 'recipient' && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: air.line }}>
            <View style={[s.row, stacked && { flexDirection: 'column' }]}>
              <Text style={[s.label, { width: stacked ? undefined : labelWidth, color: focused === key ? air.blue : air.body }]}>{label}</Text>
              <View style={[s.chips, !stacked && { flex: 1 }]}>
                {[...items.slice(0, before.length),
                  <Field key="input" autoFocus={reopened === key} selectionColor={air.blue} testID={'draft-' + key} accessibilityLabel={label} value={input}
                    style={[s.input, { color: air.ink }]} keyboardType="email-address" autoCapitalize="none"
                    multiline submitBehavior="blurAndSubmit" autoCorrect={false} autoComplete="off" spellCheck={false} returnKeyType="done"
                    onFocus={() => { moving.current = undefined; setFocused(key); }}
                    onBlur={() => { if (moving.current === key) return; commit(); setFocused(current => current === key ? undefined : current); }}
                    onSubmitEditing={commit} onChangeText={text => update(before, text, after)} />,
                  ...items.slice(before.length)]}
              </View>
            </View>
            {matches.map(({ name, address }) => (
              <Pressable key={address} accessibilityRole="button" style={[s.match, { marginLeft: stacked ? 0 : labelWidth }]}
                onPress={() => { feedback(); update([...completed, address], '', after); }}>
                {name && <Text style={{ color: air.ink, fontWeight: '600' }}>{name}</Text>}
                <Text style={{ color: air.blue }}>{address}</Text>
              </Pressable>
            ))}
          </View>
        );
      })}
      {!simulation && !domain && <Pressable accessibilityRole="button" disabled={!!status} onPress={load} style={s.contacts}>
        <Text style={{ color: status ? air.muted : air.blue }}>{status || t('Use device contacts for this edit')}</Text>
      </Pressable>}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', paddingVertical: 7, minHeight: 54 },
  label: { paddingTop: 10, fontSize: 16 },
  fixed: { fontSize: 16, paddingVertical: 10 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 5, flexWrap: 'wrap' },
  chip: { flexDirection: 'row', alignItems: 'center', maxWidth: '100%', minHeight: 44, paddingLeft: 12, borderRadius: 14, borderCurve: 'continuous' },
  address: { flexShrink: 1, minHeight: 44, justifyContent: 'center', paddingVertical: 4 },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  input: { flexGrow: 1, minWidth: 36, minHeight: 44, textAlignVertical: 'center', paddingVertical: 9, paddingHorizontal: 0, fontSize: 16, maxWidth: '100%' },
  match: { minHeight: 44, justifyContent: 'center', paddingVertical: 8, gap: 4 },
  contacts: { minHeight: 44, justifyContent: 'center' },
});
