import { ending, endingOf } from './kind.ts';

const bytes = (text: string) => new TextEncoder().encode(text).length;

/** Shortens the part before the ending. A file system counts bytes, and a Japanese letter is three. */
function fitted(name: string, most: number) {
  const end = ending(name) && name.slice(name.lastIndexOf('.'));
  const letters = [...name.slice(0, name.length - end.length)];
  while (letters.length > 1 && bytes(letters.join('') + end) > most) letters.pop();
  return letters.join('').trimEnd() + end;
}

/** What a file is called on the phone, so that an app it is shared with shows its real name. Never a path. */
export function storedName(name: string) {
  const plain = name.replace(/[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, '').replace(/[/\\:]/g, '-').trim().replace(/^\.+/, '');
  return fitted(plain, 180) || 'file';
}

/** A name for a file somebody adds. Without one, or without an ending, its type gives it. */
export function addedName(name: string | null | undefined, mime: string | null | undefined, unnamed: string) {
  const plain = name?.trim() ? storedName(name) : unnamed;
  const end = endingOf(mime);
  return ending(plain) || !end ? plain : plain + '.' + end;
}

const same = (name: string) => name.normalize('NFC').toLowerCase();
/** "Photo.jpg", then "Photo 2.jpg". An email can't have two files of one name. */
export function freeName(name: string, taken: Iterable<string>) {
  const names = new Set(Array.from(taken, same));
  const end = ending(name) && name.slice(name.lastIndexOf('.'));
  const start = name.slice(0, name.length - end.length);
  let free = name;
  for (let next = 2; names.has(same(free)); next++) free = start + ' ' + next + end;
  return free;
}
