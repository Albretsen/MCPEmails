import { Contact, ContactAccessButton, ContactField, getPermissionsAsync } from 'expo-contacts';
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState, useWindowDimensions, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { useDrafts } from '../drafts/Provider';
import type { AppData } from '../settings/contract';
import type { Entry, fields } from './addressUtils';
import { createArrivals } from './arrivals.ts';
import { knownPeople, type Person } from './people.ts';
import { phone } from './phone';

type Field = keyof typeof fields;

const Known = createContext<() => Entry[]>(() => []);
/** Whom to suggest without the contacts of the phone. Read when somebody starts to type an address. */
export const useKnownPeople = () => useContext(Known);
export function KnownPeople({ data, children }: { data: AppData; children: ReactNode }) {
  const { store } = useDrafts();
  const latest = useRef({ data, store });
  useEffect(() => { latest.current = { data, store }; });
  const [read] = useState(() => () => knownPeople(latest.current.data, latest.current.store.get().drafts));
  return <Known.Provider value={read}>{children}</Known.Provider>;
}

/** `ask`: nobody has decided yet. `some`: only the people that were chosen. */
type Contacts = { access: 'all' | 'some' | 'ask' | 'none'; people: Person[] };
const nobody: Contacts = { access: 'none', people: [] };

async function read(): Promise<Contacts> {
  const { granted, status, accessPrivileges } = await getPermissionsAsync();
  if (!granted) return { access: status === 'undetermined' ? 'ask' : 'none', people: [] };
  const people: Person[] = [];
  const limit = 200;
  for (let offset = 0; ; offset += limit) {
    const page = await Contact.getAllDetails([ContactField.FULL_NAME, ContactField.EMAILS] as const, { limit, offset });
    for (const { id, fullName, emails } of page) {
      people.push({ id, name: fullName ?? '', addresses: emails.flatMap(({ address }) => address?.trim() || []) });
    }
    if (page.length < limit) return { access: accessPrivileges === 'limited' ? 'some' : 'all', people };
  }
}

/**
 * The contacts this phone already lets the app read. It never asks for them. Read once an address is typed (`on`), only
 * in memory, and gone with the form or when the app is left. `shared` is told who was added meanwhile.
 */
export function useContacts(on: boolean, shared: (people: Person[]) => void) {
  const [contacts, setContacts] = useState<Contacts>();
  const latest = useRef<Contacts>(undefined);
  const reading = useRef<object>(undefined);
  const tell = useRef(shared);
  useEffect(() => { tell.current = shared; });
  const look = useCallback(async () => {
    if (reading.current || AppState.currentState !== 'active') return;
    const mine = reading.current = {};
    const now = await read().catch(() => nobody);
    if (reading.current !== mine) return;
    reading.current = undefined;
    const before = latest.current;
    if (JSON.stringify(before) === JSON.stringify(now)) return;
    setContacts(latest.current = now);
    const added = before && now.people.filter(({ id }) => !before.people.some(person => person.id === id));
    if (added?.length) tell.current(added);
  }, []);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'background') return;
      reading.current = undefined;
      setContacts(latest.current = undefined);
    });
    return () => { reading.current = undefined; listener.remove(); };
  }, []);
  useEffect(() => {
    if (!on) return;
    if (!latest.current) void look();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void look(); });
    return () => listener.remove();
  }, [on, look]);
  return { contacts, look };
}

/**
 * Apple's own button (iOS 18). It finds a contact that the app can't see, and one tap shares that one person. The app
 * learns nothing from it, neither what it shows nor that it was tapped, so it looks for somebody new.
 */
export function ShareOne({ query, ignored, look, touched }: {
  query: string; ignored: string[]; look: () => void;
  /** It can open a list of the phone, which takes the keyboard away. */
  touched: () => void;
}) {
  const air = useAttention();
  const { fontScale } = useWindowDimensions();
  useEffect(() => {
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [look]);
  // Without a responder of its own, the page would take the tap for one beside the field and close the keyboard.
  return <View onStartShouldSetResponder={() => true} onTouchStart={touched}>
    <ContactAccessButton query={query} caption="email" ignoredEmails={ignored} style={{ height: Math.ceil(56 * Math.max(1, fontScale)) }}
      tintColor={air.blue} backgroundColor={air.paper} textColor={air.ink} />
  </View>;
}
/** With all or no contacts there is nobody left to share, and before iOS 18 there is no such button. */
export const canShareOne = (contacts: Contacts | undefined) => (contacts?.access === 'some' || contacts?.access === 'ask') && ContactAccessButton.isAvailable();

/** An address on its way from the phone's own list of people into one field of a form. Null when nobody was chosen. */
type Choice = { key: Field; open?: boolean; address?: string | null; failed?: boolean };
const choices = createArrivals<Choice | undefined>(undefined);
export const useChoice = (form: string) => useSyncExternalStore(choices.subscribe, () => choices.get(form));
export const canChoose = !!phone;
export async function choosePerson(form: string, key: Field) {
  const mine: Choice = { key, open: true };
  choices.set(form, mine);
  const answer = await phone!.pickEmailAsync().then(address => ({ key, address }), () => ({ key, failed: true }));
  // Signed out meanwhile.
  if (choices.get(form) === mine) choices.set(form, answer);
}
export const takeChoice = (form: string) => choices.set(form, undefined);
/** On sign-out. */
export const forgetChoices = choices.clear;
