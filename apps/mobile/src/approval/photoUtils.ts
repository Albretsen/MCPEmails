import { fileSize as size } from '../files/size.ts';
import { clock } from '../i18n/dates.ts';
import { dateLocale, t } from '../i18n/index.ts';
import { maxFiles, maxWithNew } from './attachmentProtocol.ts';

const alike = (name: string) => name.normalize('NFC').toLowerCase();

/** The name itself, or with a number when another file has it: "Plan (2).pdf". */
export function freeName(name: string, taken: Iterable<string>) {
  const used = new Set([...taken].map(alike));
  const dot = name.lastIndexOf('.');
  const end = dot > 0 ? dot : name.length;
  let free = name;
  for (let number = 2; used.has(alike(free)); number++) free = `${name.slice(0, end)} (${number})${name.slice(end)}`;
  return free;
}

/** Text as a file name that can be sent (`safeName`). It can't hold the ":" of a time or the "/" of a date. */
export const asName = (text: string) => text.replace(/\s+/g, ' ').replace(/[\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
  .replace(/[:/\\]/g, '.').replace(/^[. ]+|[. ]+$/g, '');
/** "Photo 26 Dec 14.30": when it was added. When it was taken is nobody's business. */
export const photoName = (at: Date) =>
  asName([t('Photo'), at.toLocaleDateString(dateLocale, { day: 'numeric', month: 'short' }), clock(at)].join(' '));

export type Photo = { uri: string; width: number; height: number; mimeType?: string };
export type Look = { type: 'jpg' | 'png';
  /** The longest side. Without it the picture keeps its size. */
  side?: number; quality?: number };
export type Drawn = { uri: string; size: number };

// From what fills a large screen to what can still be read. The first that fits is sent.
const steps = [[2048, .8], [2048, .6], [1600, .7], [1280, .7], [1024, .6]] as const;
// More points than this are never drawn at once: a phone may not have the memory for them.
const points = 24_000_000;
// A screenshot is far smaller. More is a photo that somebody saved as a PNG.
const largestPng = 1_500_000;

/** The longest side for a picture of this shape. A long screenshot gets more, or its text could not be read. */
export function longSide(side: number, { width, height }: Pick<Photo, 'width' | 'height'>) {
  const ratio = Math.max(width, height) / Math.min(width, height);
  return Math.round(side * (Number.isFinite(ratio) ? Math.max(1, Math.sqrt(ratio * .75)) : 1));
}

/** Whether a GIF says something about itself beside its pictures. */
export function hasNotes(gif: Uint8Array) {
  for (let at = gif.indexOf(88); at >= 0; at = gif.indexOf(88, at + 1)) {
    if (String.fromCharCode(...gif.subarray(at, at + 8)) === 'XMP Data') return true;
  }
  return false;
}

/**
 * A photo as it is sent. It is drawn anew, so nothing of the file it came from goes along: not where it was taken, nor
 * when, nor with which phone. It also turns HEIC into a JPEG, which opens everywhere. When nothing fits in `room` it
 * comes as small as it gets. Everything else is deleted, and the original with its place always.
 */
export async function preparePhoto(photo: Photo, room: number, { draw, read, remove }: {
  draw: (uri: string, look: Look) => Promise<Drawn>;
  read: (uri: string) => Promise<Uint8Array>;
  remove: (uri: string) => void;
}): Promise<Drawn & { type: 'jpg' | 'png' | 'gif' }> {
  const looks: Look[] = steps.map(([side, quality]) => ({ type: 'jpg', side: longSide(side, photo), quality }));
  // The text of a screenshot stays sharp.
  if (photo.mimeType === 'image/png' && photo.width * photo.height <= points) looks.unshift({ type: 'png' }, { type: 'jpg', quality: .9 });
  let still = true;
  try {
    // Drawn anew it would stand still. No camera makes one, so without notes there is no place in it.
    if (photo.mimeType === 'image/gif') {
      const gif = await read(photo.uri);
      still = hasNotes(gif);
      if (!still) return { uri: photo.uri, size: gif.length, type: 'gif' };
    }
    for (const look of looks) {
      const drawn = await draw(photo.uri, look);
      const fits = drawn.size <= (look.type === 'png' ? Math.min(room, largestPng) : room);
      if (fits || look === looks.at(-1)) return { ...drawn, type: look.type };
      remove(drawn.uri);
    }
    throw new Error();
  } finally { if (still) remove(photo.uri); }
}

const mega = 1_000_000;
/** What keeps these files from going with the email, and which one it is, in the order they were added. Only `added` ones
 * can be in the way: what the assistant put in an email fits, for as long as nothing is added to it. */
export function filesProblem(files: { name: string; size?: number; added?: boolean }[]): { name?: string; reason: string } | null {
  if (files.length > maxFiles) {
    return { reason: t('An email takes up to {count} files. Remove {over} of them.', { count: maxFiles, over: files.length - maxFiles }) };
  }
  const total = size(maxWithNew);
  let room = Math.max(0, files.reduce((left, { size = 0, added }) => added ? left : left - size, maxWithNew));
  for (const { name, size: bytes, added } of files) {
    if (!added || bytes === undefined) continue;
    if (!bytes) return { name, reason: t('“{name}” is empty. Remove it.', { name }) };
    if (bytes > maxWithNew) return { name, reason: t('“{name}” is too large. Files can be {total} in total. Remove it or choose a smaller one.', { name, total }) };
    if (bytes > room) {
      // Rounded down: never promises more than there is.
      const step = room < mega ? 1000 : mega / 10;
      const left = Math.floor(room / step) * step;
      return { name, reason: left ? t('“{name}” doesn’t fit. {left} of {total} is left. Remove a file or choose a smaller one.', { name, left: size(left), total })
        : t('“{name}” doesn’t fit. The other files already take up all {total}. Remove one of them.', { name, total }) };
    }
    room -= bytes;
  }
  return null;
}
