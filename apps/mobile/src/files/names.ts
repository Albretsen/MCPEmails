import { ending } from './kind.ts';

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
