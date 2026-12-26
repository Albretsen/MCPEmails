import type { Listed } from '../drafts/contract.ts';
import type { AppData } from '../settings/contract.ts';
import { addresses, validEmail, type Entry } from './addressUtils.ts';

/** The addresses in what the app already shows: requests, activity and drafts. The ones used most go first, then the latest. */
export function knownPeople({ attention, activity = [] }: Pick<AppData, 'attention' | 'activity'>, drafts: readonly Listed[] = []): Entry[] {
  const lists = [
    ...attention.flatMap(({ draft, recipients }) => draft ? [draft.to, draft.cc, draft.bcc] : [recipients]),
    ...activity.flatMap(({ recipients, cc = [], bcc = [] }) => [recipients, cc, bcc]),
    ...drafts.map(({ to }) => to),
  ];
  const counts = new Map<string, { address: string; count: number }>();
  for (const address of lists.flat().flatMap(addresses)) {
    const seen = counts.get(address.toLowerCase());
    if (seen) seen.count++;
    else if (validEmail(address)) counts.set(address.toLowerCase(), { address, count: 1 });
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).map(({ address }) => ({ name: '', address }));
}

/** Somebody in the contacts of the phone. */
export type Person = { id: string; name: string; addresses: string[] };
export const entriesOf = (people: readonly Person[]) => people.flatMap(({ name, addresses }) => addresses.map((address): Entry => ({ name, address })));

/** Whom to suggest: known addresses first, with a name if the contacts have one. */
export function sources(known: readonly Entry[], people: readonly Person[]) {
  const contacts = entriesOf(people);
  const names = new Map(contacts.map(({ name, address }) => [address.toLowerCase(), name]));
  return [known.map(({ name, address }): Entry => ({ name: name || names.get(address.toLowerCase()) || '', address })), contacts];
}
