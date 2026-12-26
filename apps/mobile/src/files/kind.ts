import type { SymbolViewProps } from '../ui/Symbol';

export type Kind = 'picture' | 'pdf' | 'text' | 'values' | 'web' | 'writing' | 'table' | 'slides' | 'sound' | 'film'
  | 'event' | 'contact' | 'archive' | 'program' | 'other';

// Only the ending decides what a file is. What its sender says it is, is never asked.
const known: Record<string, readonly [Kind, string]> = {
  jpg: ['picture', 'image/jpeg'], jpeg: ['picture', 'image/jpeg'], png: ['picture', 'image/png'], gif: ['picture', 'image/gif'],
  webp: ['picture', 'image/webp'], heic: ['picture', 'image/heic'], heif: ['picture', 'image/heif'], avif: ['picture', 'image/avif'],
  bmp: ['picture', 'image/bmp'], tif: ['picture', 'image/tiff'], tiff: ['picture', 'image/tiff'],
  pdf: ['pdf', 'application/pdf'],
  txt: ['text', 'text/plain'], log: ['text', 'text/plain'], md: ['text', 'text/markdown'], json: ['text', 'application/json'],
  xml: ['text', 'text/xml'], yaml: ['text', 'text/plain'], yml: ['text', 'text/plain'], css: ['text', 'text/plain'], ts: ['text', 'text/plain'],
  py: ['text', 'text/plain'], sql: ['text', 'text/plain'], eml: ['text', 'message/rfc822'],
  csv: ['values', 'text/csv'], tsv: ['values', 'text/tab-separated-values'],
  html: ['web', 'text/html'], htm: ['web', 'text/html'],
  rtf: ['writing', 'application/rtf'], doc: ['writing', 'application/msword'], pages: ['writing', 'application/vnd.apple.pages'],
  docx: ['writing', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  odt: ['writing', 'application/vnd.oasis.opendocument.text'],
  xls: ['table', 'application/vnd.ms-excel'], numbers: ['table', 'application/vnd.apple.numbers'],
  xlsx: ['table', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ods: ['table', 'application/vnd.oasis.opendocument.spreadsheet'],
  ppt: ['slides', 'application/vnd.ms-powerpoint'], key: ['slides', 'application/vnd.apple.keynote'],
  pptx: ['slides', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  odp: ['slides', 'application/vnd.oasis.opendocument.presentation'],
  mp3: ['sound', 'audio/mpeg'], m4a: ['sound', 'audio/mp4'], aac: ['sound', 'audio/aac'], wav: ['sound', 'audio/wav'],
  aif: ['sound', 'audio/aiff'], aiff: ['sound', 'audio/aiff'], caf: ['sound', 'audio/x-caf'], flac: ['sound', 'audio/flac'],
  ogg: ['sound', 'audio/ogg'], opus: ['sound', 'audio/ogg'],
  mp4: ['film', 'video/mp4'], m4v: ['film', 'video/mp4'], mov: ['film', 'video/quicktime'], '3gp': ['film', 'video/3gpp'], webm: ['film', 'video/webm'],
  ics: ['event', 'text/calendar'], vcf: ['contact', 'text/vcard'],
  zip: ['archive', 'application/zip'], rar: ['archive', 'application/vnd.rar'], '7z': ['archive', 'application/x-7z-compressed'],
  gz: ['archive', 'application/gzip'], tgz: ['archive', 'application/gzip'], tar: ['archive', 'application/x-tar'],
};
// Programs, installers, disk images, scripts and shortcuts. A dot or a space at the end is a way to hide one.
const programs = /\.(exe|dll|com|bat|cmd|msix?|msp|scr|pif|cpl|jse?|vb[se]?|ws[cfh]|hta|sh|command|ps1|psm1|reg|inf|jar|apk|apks|apkm|xapk|aab|ipa|app|pkg|dmg|iso|img|deb|rpm|mobileconfig|mobileprovision|lnk|url|webloc|desktop)$/i;
// Characters that can't be seen, or that turn the letters around them: "invoice" + U+202E + "fdp.exe" reads "invoiceexe.pdf".
const hidden = /[\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/;

const trimmed = (name: string) => name.replace(/[\s.\u200b-\u200f\u2060]+$/, '');
export const ending = (name: string) => /\.([a-z0-9]{1,16})$/i.exec(trimmed(name))?.[1].toLowerCase() ?? '';
const find = (end: string) => Object.hasOwn(known, end) ? known[end] : undefined;

export function kindOf(name: string): Kind {
  return programs.test(trimmed(name)) ? 'program' : find(ending(name))?.[0] ?? 'other';
}

/** For other apps, which choose by it. */
export const mimeOf = (name: string) => find(ending(name))?.[1] ?? 'application/octet-stream';

/** The ending a file of this type has. The first one listed is the usual one. */
export const endingOf = (mime: string | null | undefined) => Object.keys(known).find(end => known[end][1] === mime?.toLowerCase());

/** Why the app neither opens a file nor hands it to another app. */
export function refusal(name: string): 'program' | 'disguised' | undefined {
  if (hidden.test(name)) return 'disguised';
  if (kindOf(name) === 'program') return 'program';
  // A web page that looks like a document at first sight: "invoice.pdf.html".
  const before = kindOf(name) === 'web' ? kindOf(trimmed(name).replace(/\.\w+$/, '')) : 'other';
  return before === 'other' || before === 'web' || before === 'program' ? undefined : 'disguised';
}

const ios: readonly Kind[] = ['picture', 'pdf', 'text', 'values', 'web', 'writing', 'table', 'slides', 'sound', 'film', 'event', 'contact'];
const android: readonly Kind[] = ['picture', 'pdf', 'text', 'values', 'web'];

// What each phone's own system can't draw, of the kinds above.
const unknown = { ios: /^(webm|ogg|opus|od[tsp])$/, android: /^tiff?$/ };

/** Whether the app's own viewer shows it. iOS lends it one that knows nearly everything. */
export function showsInside(name: string, platform: string) {
  const system = platform === 'ios' ? 'ios' : 'android';
  return !refusal(name) && { ios, android }[system].includes(kindOf(name)) && !unknown[system].test(ending(name));
}

/** Another app on the phone probably knows it. Asked only where the app itself doesn't. */
export const showsElsewhere = (name: string) => !refusal(name) && !['archive', 'other'].includes(kindOf(name));

const icons: Record<Kind, SymbolViewProps['name']> = {
  picture: { ios: 'photo', android: 'image' },
  pdf: { ios: 'doc.richtext', android: 'picture_as_pdf' },
  text: { ios: 'doc.plaintext', android: 'article' },
  values: { ios: 'tablecells', android: 'table_chart' },
  web: { ios: 'globe', android: 'language' },
  writing: { ios: 'doc.text', android: 'description' },
  table: { ios: 'tablecells', android: 'table_chart' },
  slides: { ios: 'play.rectangle', android: 'slideshow' },
  sound: { ios: 'waveform', android: 'audio_file' },
  film: { ios: 'film', android: 'movie' },
  event: { ios: 'calendar', android: 'event' },
  contact: { ios: 'person.crop.rectangle', android: 'contact_page' },
  archive: { ios: 'doc.zipper', android: 'folder_zip' },
  program: { ios: 'exclamationmark.triangle', android: 'warning' },
  other: { ios: 'doc', android: 'draft' },
};
export const iconOf = (name: string) => icons[refusal(name) ? 'program' : kindOf(name)];
