// Which addresses in an email can be opened, and when the real one is shown
// first. React Native's own `URL` skips half of the rules, so nothing here uses it.
import { t } from '../i18n/index.ts';

/** What stands in the email, and the address behind it. */
export type Link = { text: string; href: string };
export type Found = Link & { start: number; end: number };
export type Target = {
  /** The address as it is opened, copied and shown. */
  url: string;
  /** Where it goes: the host as it really is, the email address or the number. */
  place: string;
  /** Opens inside the app. The rest belongs to the phone's own mail, phone and messages apps. */
  web: boolean;
  /** It can be mistaken for another place, whatever the text says. */
  odd: boolean;
};

const digit = (n: number) => String.fromCharCode(n < 26 ? n + 97 : n + 22);

/** RFC 3492: the "xn--" form of a name with letters outside a–z. */
function punycode(label: string) {
  const points = [...label].map(char => char.codePointAt(0)!);
  const plain = points.filter(point => point < 128);
  let out = String.fromCodePoint(...plain) + (plain.length ? '-' : '');
  let next = 128, delta = 0, bias = 72;
  for (let done = plain.length; done < points.length; delta++, next++) {
    const lowest = Math.min(...points.filter(point => point >= next));
    delta += (lowest - next) * (done + 1);
    next = lowest;
    for (const point of points) {
      if (point < next) delta++;
      if (point !== next) continue;
      let rest = delta;
      for (let k = 36; ; k += 36) {
        const limit = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
        if (rest < limit) break;
        out += digit(limit + (rest - limit) % (36 - limit));
        rest = Math.floor((rest - limit) / (36 - limit));
      }
      out += digit(rest);
      delta = Math.floor(delta / (done === plain.length ? 700 : 2));
      delta += Math.floor(delta / ++done);
      let steps = 0;
      for (; delta > 455; steps += 36) delta = Math.floor(delta / 35);
      bias = steps + Math.floor(36 * delta / (delta + 38));
      delta = 0;
    }
  }
  return 'xn--' + out;
}

// Characters nobody sees. In a name they only serve to make it look like another one.
const unseen = /[\u0000-\u0020\u007f-\u00a0\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u3000\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\uffff]/;

/** The host the way it is looked up. Letters from other alphabets are never shown as they look. */
function hostOf(raw: string): string | null {
  if (raw.length > 1000 || unseen.test(raw)) return null;
  const host = raw.normalize('NFKC').toLowerCase().replace(/\u3002/g, '.').replace(/\.$/, '');
  if (/^\[[0-9a-f:.]{2,45}\]$/.test(host)) return host;
  const labels = host.split('.').map(label => {
    // eslint-disable-next-line no-control-regex
    if (/^[\x00-\x7f]*$/.test(label)) return /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(label) ? label : '';
    // eslint-disable-next-line no-control-regex
    const name = label.length <= 63 && !/[\x00-\x2c\x2e\x2f\x3a-\x60\x7b-\x7f]/.test(label) ? punycode(label) : '';
    return name.length <= 63 ? name : '';
  });
  return host.length <= 253 && labels.every(Boolean) ? labels.join('.') : null;
}

/** Everything behind the host as plain characters: iOS 16 refuses an address with others in it. */
const plain = (rest: string) => rest.replace(/%(?![0-9a-f]{2})/gi, '%25').replace(/[^!#$%&'()*+,\-./0-9:;=?@A-Z_a-z~]/gu, encodeURIComponent);

function mail(rest: string): Target | null {
  const [, people, query] = /^([^?]*)(.*)$/s.exec(rest)!;
  const read = (list: string) => decodeURIComponent(list).split(',').map(one => one.trim()).filter(Boolean).map(address => {
    const [, name, domain] = /^([^\s<>()[\]\\:;"/]+)@([^@]+)$/.exec(address) ?? [];
    const host = domain && !unseen.test(name) && hostOf(domain);
    return host ? name + '@' + host : '';
  });
  const places = read(people);
  // Whoever else gets a copy.
  const all = places.concat(query.slice(1).split('&').flatMap(part => read(/^(?:to|cc|bcc)=(.*)$/is.exec(part)?.[1] ?? '')));
  if (!all.every(Boolean) || !all.length && !query) return null;
  const url = 'mailto:' + places.map(place => encodeURIComponent(place).replace(/%(?:40|2B)/g, decodeURIComponent)).join(',') + plain(query);
  // eslint-disable-next-line no-control-regex
  return { url, place: all.join(', ') || url, web: false, odd: /[^\x00-\x7f]|[@.]xn--/.test(all.join(',')) };
}

/** A number as it is dialled. The "(0)" in +44 (0)20 is for callers in the country itself. */
const dial = (number: string) => number.replace(/^(\s*\+.*?)\(0\)/, '$1').replace(/[\s\u00a0\u202f().\/-]/g, '');

/**
 * Where an address goes, or null for one that is never opened: a script, a file,
 * another app's scheme (this app's own too), or anything that can be read in two ways.
 */
export function target(href: string): Target | null {
  if (href.length > 8000) return null;
  // What a browser takes out before it reads an address: blanks and control characters around it, and lines in it.
  let [start, end] = [0, href.length];
  while (href.charCodeAt(start) <= 32) start++;
  while (end > start && href.charCodeAt(end - 1) <= 32) end--;
  const [, scheme, rest] = /^([a-z][a-z0-9+.-]*):(.*)$/is.exec(href.slice(start, end).replace(/[\t\n\r]/g, '')) ?? [];
  if (!scheme) return null;
  try {
    switch (scheme.toLowerCase()) {
      case 'mailto': return mail(rest);
      case 'tel':
      case 'sms': {
        const [, number, query] = /^([^?&]*)(.*)$/s.exec(rest)!;
        const place = dial(decodeURIComponent(number));
        // Codes with * and # do things on some phones as soon as they are entered.
        if (!/^\+?\d{2,20}$/.test(place) || query && scheme.toLowerCase() === 'tel') return null;
        return { url: scheme.toLowerCase() + ':' + place + plain(query), place, web: false, odd: false };
      }
      case 'http':
      case 'https': {
        // Browsers read "\" as "/". Others don't, and would go somewhere else.
        const parts = /^\/\/([^/?#]+)(.*)$/s.exec(rest.replace(/^[^?#]*/, start => start.replace(/\\/g, '/')));
        const at = parts?.[1].lastIndexOf('@') ?? -1;
        const [, name, port] = /^(\[[^\]]*\]|[^:]*)(?::(\d{0,5}))?$/s.exec(parts?.[1].slice(at + 1) ?? '') ?? [];
        const host = name && hostOf(name);
        if (!parts || !host) return null;
        const path = parts[2] && !parts[2].startsWith('/') ? '/' + parts[2] : parts[2];
        return {
          // Without the name in front of "@": it only looks like the place this goes to.
          url: scheme.toLowerCase() + '://' + host + (port ? ':' + port : '') + plain(path),
          place: host, web: true, odd: at >= 0 || /(?:^|\.)xn--/.test(host),
        };
      }
    }
  } catch { /* Broken percent codes or half a character. */ }
  return null;
}

// Where an address in running text ends. Chinese, Japanese and Korean go on without a space.
const stop = '\\s<>"`{}|\\\\^\\u0000-\\u0020\\u007f-\\u00a0\\u00ab\\u00bb\\u061c\\u1100-\\u11ff\\u2000-\\u206f\\u2e80-\\ud7af\\uf900-\\ufaff\\ufe30-\\ufe4f\\ufeff\\uff00-\\uffef';
// Letters of any alphabet with spaces between its words. A name is found as a whole or not at all: "exämple.com" is not "mple.com".
const letter = 'a-z0-9\\u00c0-\\u00d6\\u00d8-\\u00f6\\u00f8-\\u10ff\\u1200-\\u1fff';
const label = `[${letter}](?:[${letter}-]{0,61}[${letter}])?`;
const front = `(?<![${letter}\\uff10-\\uff19\\uff21-\\uff3a\\uff41-\\uff5a_@.%+'\\/-]|\\ud835[\\udc00-\\udfff])`;
const back = `(?![${letter}_@-]|\\.[${letter}])`;
// Without https:// or www. only endings that are no word and no file type, so a missing space after a full stop makes no link.
const endings = 'com|org|net|edu|gov|io|app|dev|co|info|biz|shop|eu|uk|de|fr|es|pt|br|nl|no|se|dk|fi|pl|cz|ch|ca|au|nz|jp|kr|cn|tw|hk|sg|mx|ar|cl';
const pattern = new RegExp([
  `((?:https?:\\/\\/|www\\.)[^${stop}]+)`,
  front + `(?:([${letter}][${letter}._%+'-]{0,63}@(?:${label}\\.){1,8}[a-z]{2,24}(?![${letter}_-]))`,
  `((?:${label}\\.){1,6}(?:${endings})${back}(?::\\d{2,5})?(?:[/?#][^${stop}]*)?)`,
  '([+(]{0,2}\\d[\\d \\u00a0\\u202f().\\/-]{5,24}\\d(?![\\w@])))',
].join('|'), 'gi');

// In the words of a link, the other countries' endings and the usual ones that are words count as well: a name is meant there.
// Not the ones that are files or numbers more often, as in "notes.md" and "Org.nr".
const claimed = new RegExp(`${front}(?:${label}\\.){1,6}(?:${endings}|a[c-gilmoq-uwxz]|b[abd-jmnorstwyz]|c[acdf-ik-oru-z]|d[ejkmoz]|e[cegr-u]|f[i-kmor]|g[abd-ilmnp-uwy]|h[kmnrtu]|i[del-oq-t]|j[emop]`
  + '|k[eg-imnprwyz]|l[a-cikr-vy]|m[aceghk-z]|n[acefgilopuz]|om|p[ae-hk-nrtw]|qa|r[eouw]|s[a-egi-or-vx-z]|t[cdf-hj-ortvwz]|u[agksyz]|v[aceginu]|w[fs]|y[et]|z[amw]'
  + `|bank|blog|click|cloud|club|digital|email|finance|group|help|life|link|live|media|money|news|one|online|page|pay|pro|services|site|space|store|studio|support|team|tech|today|top|travel|vip|website|work|world|xyz|zone)${back}`, 'gi');

const named = /(?:^|[\s(,;|·•])(?:tel|tlf|tél|telefon|telephone|téléphone|teléfono|telefone|telefono|phone|mobile?|mobil|mob|móvil|cell|call|fax|whatsapp|sms)\.?(?:\s+(?:no|nr|number|nummer)\.?)?\s*:?\s*$|(?:電話|電話番号|携帯|电话|手机|手机号|전화|전화번호|휴대폰|연락처)\s*[:：]?\s*$/i;

/** A phone number, and not a date, an amount, an account or an order. */
function phone(raw: string, before: string) {
  const number = dial(raw);
  const digits = number.replace(/\D/g, '').length;
  if (digits > 15 || /^\(?\d{1,2}[./-]\d{1,2}[./-]\d{2,4}(?=$|[ ,])|^\(?\d{4}[./-]\d{1,2}[./-]\d{1,2}(?=$|[ ,])|^\d{4}\.\d{2}\.\d{5}$/.test(raw)) return false;
  if (named.test(before)) return true;
  if (number.startsWith('+')) return digits >= 8;
  if (/^00[1-9]/.test(number)) return digits >= 10;
  if (/^0[1-9]/.test(number)) return digits >= 9 && digits <= 12 && /\D/.test(raw.replace(/^\(/, ''));
  return /^(?:1[ .-])?(?:\([2-9]\d\d\) ?|[2-9]\d\d[ .-])\d{3}[ .-]\d{4}$/.test(raw);
}

/** Without the punctuation of the sentence around it. A bracket that was opened inside belongs to it. */
function trimmed(address: string) {
  const [round, square] = ['()', '[]'].map(([open, close]) => address.split(close).length - address.split(open).length);
  const extra: Record<string, number> = { ')': round, ']': square };
  let end = address.length;
  for (; end > 0; end--) {
    const last = address[end - 1];
    if (last in extra ? extra[last]-- <= 0 : !/[.,;:!?'*]/.test(last)) break;
  }
  return address.slice(0, end);
}

/** The links, email addresses and phone numbers in a text, in order. */
export function findLinks(text: string): Found[] {
  const found: Found[] = [];
  pattern.lastIndex = 0;
  for (let hit = pattern.exec(text); hit; hit = pattern.exec(text)) {
    const [, web, email, host, number] = hit;
    let start = hit.index, shown = '', href = '';
    if (number) {
      // An opening bracket of the sentence, not of the number.
      if (number.startsWith('(') && !number.includes(')')) start++;
      shown = number.slice(start - hit.index);
      if (phone(shown, text.slice(Math.max(0, start - 24), start))) href = 'tel:' + dial(shown);
    } else {
      shown = email ?? trimmed(web ?? host);
      href = email ? 'mailto:' + email : /^https?:/i.test(shown) ? shown : 'https://' + shown;
      // "Done.No problem" is a missing space.
      if (host && /\.[A-Z][a-z]*(?:[:/?#]|$)/.test(shown)) href = '';
    }
    pattern.lastIndex = Math.max(start + shown.length, hit.index + 1);
    if (href && target(href)) found.push({ start, end: start + shown.length, text: shown, href });
  }
  // The server writes a link of an HTML email as its words with the address behind them in brackets.
  found.forEach((link, index) => {
    const next = found[index + 1];
    if (next && text.slice(link.end, next.start) === ' (' && text[next.end] === ')' && /^(?:https?|mailto):/i.test(text.slice(next.start, next.end))) link.href = next.href;
  });
  return found;
}

/** The address that a link's own words give, if they are one. */
function said(text: string) {
  const words = text.trim();
  const [only] = findLinks(words);
  if (only && only.text === words) return target(only.href);
  return target(words) ?? (/^[^\s@/.]+\.[^\s@]+$/.test(words) ? target('https://' + words) : null);
}

const same = (url: string) => url.startsWith('mailto:') ? url.toLowerCase() : url.replace(/^https?:\/\/(?:www\.)?/, '//').replace(/\/$/, '');

/** Whether a tap shows the real address first. Only words that are the address itself open it at once. */
export function asks({ text, href }: Link) {
  const to = target(href);
  const words = said(text);
  return !to || to.odd || !words || words.odd || same(words.url) !== same(to.url);
}

const kind = ({ web, url }: Pick<Target, 'web' | 'url'>) => web ? 'web' : url.startsWith('mailto:') ? 'mail' : 'phone';
/** The digits that make a number, wherever it is dialled from: "020…" is "+44 20…" abroad. */
const digits = (number: string) => number.replace(/\D/g, '').replace(/^0+/, '');

/** Whether an address that the words of a link give is where it goes. */
function agrees(named: Pick<Target, 'web' | 'url' | 'place'>, to: Target) {
  const [one, other] = [named.place, to.place];
  switch (kind(named) + ' ' + kind(to)) {
    case 'phone phone': return one[0] === '+' && other[0] === '+' ? one === other : digits(other).endsWith(digits(one)) || digits(one).endsWith(digits(other));
    case 'mail mail': return one.toLowerCase() === other.toLowerCase();
    case 'web web': case 'web mail': case 'mail web': {
      const [host, ...hosts] = [one, ...other.split(', ')].map(place => place.slice(place.lastIndexOf('@') + 1).replace(/^www\./, ''));
      return hosts.every(same => same === host);
    }
  }
  return false;
}

/** An address or a number that the words of a link give, although it goes somewhere else. */
function pretended({ text, href }: Link) {
  const to = target(href);
  const wrong = [...findLinks(text).map(link => link.href), ...(text.match(claimed) ?? []).map(name => 'https://' + name)]
    .flatMap(href => target(href) ?? []).find(named => !to || !agrees(named, to));
  if (wrong || !to || kind(to) !== 'phone') return wrong?.place;
  // In a link that calls, any longer number is one to call, but for a date and for the hours.
  const numbers = (text.match(/(?:\+?\d{0,3}[ \u00a0]?\(\d{1,5}\)|\+?\d)(?:[ \u00a0\u202f./-]{0,3}\d)+/g) ?? [])
    .filter(number => number.replace(/\D/g, '').length > 4 && phone(number, 'tel') && !/^(?:[01]?\d|2[0-4])\.[0-5]\d ?- ?(?:[01]?\d|2[0-4])\.[0-5]\d$/.test(number)).map(dial);
  return numbers.some(number => agrees({ url: 'tel:', place: number, web: false }, to)) ? undefined : numbers[0];
}

/** What a hold on a link shows, and a tap on one that `asks`. `url` is opened, `copy` is copied.
 * `warns`: its words, or the look of its host, name another place. */
export function linkCard(link: Link) {
  const to = target(link.href);
  const url = to?.url ?? link.href.trim();
  const other = pretended(link);
  // A tracking address can fill the whole screen. Where it goes is at its start.
  const address = url.replace(new RegExp(unseen, 'g'), '');
  const long = address.length > 300 ? address.slice(0, 300) + '…' : address;
  return {
    title: to ? to.place : t('This link can’t be opened from here.'),
    text: [other && t('The text says {place}, but the link doesn’t go there.', { place: other }),
      url.replace(/^\w+:/, '') !== to?.place && long].filter(Boolean).join('\n\n'),
    url, opens: !!to, web: !!to?.web, warns: !!other || !!to?.odd,
    copy: to && !to.web ? to.place : url,
    copyLabel: !to || to.web ? t('Copy link') : url.startsWith('mailto:') ? t('Copy address') : t('Copy number'),
  };
}

/** What a person did with a link. The last two are choices in the phone's own menu. */
export type Choice = 'tap' | 'hold' | 'open' | 'copy';

/** That menu has no room for a warning, so a link that needs one is shown in full before it opens. */
export function after(choice: Choice, link: Link): 'open' | 'copy' | 'show' {
  if (choice === 'copy') return 'copy';
  const { opens, warns } = linkCard(link);
  return opens && (choice === 'tap' ? !asks(link) : choice === 'open' && !warns) ? 'open' : 'show';
}
