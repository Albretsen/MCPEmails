/**
 * What a person should look at before a newsletter is approved: gaps the AI app
 * left, links, facts it may have made up, and the parts the law asks for.
 */
import type { PlatformId } from "./contract.ts";
import type { Checks, Fact, Problem, ReviewedLink } from "./views.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import { attr, decodeEntities, type HtmlToken, tokenize, VOID_TAGS } from "./markdown.ts";
import { fromWallClock } from "./schedule-time.ts";

// ── Reading what a reader sees ──────────────────────────────────────────────

export function isHidden(attrs: [string, string][]): boolean {
  if (attrs.some((a) => a[0] === "hidden")) return true;
  const style = (attr(attrs, "style") ?? "").toLowerCase().replace(/\s+/g, "").replace(/!important/g, "");
  return /(?:^|;)(?:display:none|visibility:hidden|opacity:0(?=;|$)|max-height:0(?:px)?(?=;|$))/.test(style);
}

const UNSEEN = new Set(["head", "style", "script", "title", "template", "noscript"]);

/** The comments around what everything but Outlook on Windows shows. */
const NOT_MSO_OPEN = /^\[if\s+!\s*mso\b[^\]]*\]><!(--\s*)?$/i;
const NOT_MSO_CLOSE = /^<!\[endif\]$/i;

/**
 * Walks the elements a reader can see. Comments and hidden parts are skipped.
 * With `outlook`, so is what Outlook on Windows never shows.
 */
export function walkVisible(
  html: string,
  visit: (token: HtmlToken, open: string[]) => void,
  { outlook = false } = {},
): void {
  const open: string[] = [];
  let hiddenAt = -1;
  let notOutlook = false;
  const show = (token: HtmlToken) => {
    if (hiddenAt < 0 && !notOutlook) visit(token, open);
  };
  for (const token of tokenize(html)) {
    if (token.type === "comment") {
      if (outlook && NOT_MSO_OPEN.test(token.value)) notOutlook = true;
      else if (NOT_MSO_CLOSE.test(token.value)) notOutlook = false;
      continue;
    }
    if (token.type === "start") {
      const unseen = UNSEEN.has(token.name) || isHidden(token.attrs);
      if (!VOID_TAGS.has(token.name)) {
        if (unseen && hiddenAt < 0) hiddenAt = open.length;
        open.push(token.name);
      } else if (unseen) continue;
      show(token);
    } else if (token.type === "end") {
      const at = open.lastIndexOf(token.name);
      if (at < 0) continue;
      show(token);
      open.length = at;
      if (at <= hiddenAt) hiddenAt = -1;
    } else show(token);
  }
}

/** `{{ unsubscribe }}` and `%7B%7Bunsubscribe%7D%7D` are the same tag. */
function plainTag(value: string): string {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch { /* not percent-encoded */ }
  return decoded.replace(/\s+/g, "").toLowerCase();
}

export function footerTag(href: string, platform: PlatformId): "unsubscribe" | "view" | null {
  const tags = PLATFORM_INFO[platform].tags;
  const value = plainTag(href);
  if (value === plainTag(tags.unsubscribe)) return "unsubscribe";
  return tags.view && value === plainTag(tags.view) ? "view" : null;
}

// ── Gaps ────────────────────────────────────────────────────────────────────

const PLATFORM_TAGS = [
  ...Object.values(PLATFORM_INFO).flatMap((p) => [p.tags.unsubscribe, p.tags.view ?? ""]),
  "*|LIST:ADDRESSLINE|*", "*|HTML:LIST_ADDRESS_HTML|*", "*|REWARDS|*",
].filter(Boolean);

const HTML_NAMES = new Set(["a", "b", "br", "div", "em", "h1", "h2", "h3", "hr", "i", "img", "li", "p", "span", "strong", "table", "td", "tr", "u", "ul", "ol", "script", "iframe", "style"]);

/** Gaps an AI app left, as written. */
export function findPlaceholders(text: string): string[] {
  let clean = text.replace(/[\u200b\u200c]/g, "");
  for (const tag of PLATFORM_TAGS) clean = clean.split(tag).join(" ");
  const found: { at: number; text: string }[] = [];
  const take = (pattern: RegExp, keep?: (match: RegExpExecArray) => boolean) => {
    for (const match of clean.matchAll(pattern)) {
      if (!keep || keep(match as RegExpExecArray)) found.push({ at: match.index, text: match[0] });
    }
  };
  take(/\*\|[^|*\n]{1,80}\|\*/g);
  take(/\{\{[^{}\n]{0,80}\}\}/g);
  take(/\{[%$][^{}\n]{0,80}\}/g);
  take(/\[\[[^\[\]\n]{1,80}\]\]/g);
  // `[words](url)` is a link and `![alt]` a picture.
  take(/(?<![!\[\\])\[(?![\[\s])[^\[\]\n]{1,60}\](?![(\[\]:])/g, (m) =>
    /\p{L}/u.test(m[0]) && !/^\[(sic|x)\]$/i.test(m[0]));
  take(/<\/?[\p{L}][^<>\n@:/]{0,40}>/gu, (m) => !HTML_NAMES.has(m[0].replace(/[<>/]/g, "").split(/\s/)[0].toLowerCase()));
  take(/(?<![\p{L}\p{N}])(?:X{2,}|TODO|TBD|FIXME)(?![\p{L}\p{N}])/gu);
  take(/lorem ipsum/gi);
  take(/(?<![\p{L}\p{N}-])(?:[\w-]{1,40}\.)?example\.(?:com|org|net)(?![\p{L}\p{N}-])/giu);
  found.sort((a, b) => a.at - b.at);
  return [...new Set(found.map((f) => f.text))];
}

// ── Links ───────────────────────────────────────────────────────────────────

function hostOf(url: string): string {
  const scheme = /^(mailto|tel):/i.exec(url);
  if (scheme) return url.slice(scheme[0].length).split("?")[0];
  try {
    return new URL(url).hostname.replace(/\.$/, "");
  } catch {
    return "";
  }
}

// Mailchimp adds these links to saved HTML. Match only the complete generated
// destinations. A URL containing a merge tag still needs review.
const MAILCHIMP_FOOTER = new Set(["mailto:*|EMAIL|*", "*|ABOUT_LIST|*", "*|UPDATE_PROFILE|*"]);

export function findLinks(html: string, platform: PlatformId, options: { readback?: boolean } = {}): ReviewedLink[] {
  const links: ReviewedLink[] = [];
  let current: { href: string; words: string; alt: string; button: boolean } | null = null;
  const close = () => {
    if (!current) return;
    const label = (current.words.replace(/\s+/g, " ").trim() || current.alt).slice(0, 200);
    const generated = options.readback && platform === "mailchimp" && MAILCHIMP_FOOTER.has(current.href);
    if (!generated && !footerTag(current.href, platform)) {
      links.push({ label, url: current.href, host: hostOf(current.href), button: current.button });
    }
    current = null;
  };
  // Hidden links count too: a reader's mail app may still follow them.
  for (const token of tokenize(html)) {
    if (token.type === "start" && (token.name === "a" || token.name === "area")) {
      close();
      const href = attr(token.attrs, "href");
      if (href === null) continue;
      const style = (attr(token.attrs, "style") ?? "").replace(/\s+/g, "");
      current = {
        href: href.trim(),
        words: "",
        alt: "",
        button: attr(token.attrs, "data-nl") === "button" || /\bnl-btn\b/.test(attr(token.attrs, "class") ?? "") ||
          (style.includes("display:inline-block") && /(^|;)padding/.test(style)),
      };
      if (token.name === "area") {
        current.alt = attr(token.attrs, "alt") ?? "";
        close();
      }
    } else if (token.type === "end" && token.name === "a") close();
    else if (current && token.type === "text") current.words += decodeEntities(token.value);
    else if (current && token.type === "start" && token.name === "img") current.alt ||= attr(token.attrs, "alt") ?? "";
  }
  close();
  return links;
}

const EXAMPLE_HOST = /(^|\.)example\.(com|org|net)$/i;

function badLink(url: string): boolean {
  if (/^mailto:/i.test(url)) {
    const address = hostOf(url);
    const domain = address.slice(address.lastIndexOf("@") + 1);
    return !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) || EXAMPLE_HOST.test(domain);
  }
  if (/^tel:/i.test(url)) return !/\d{3}/.test(url.replace(/[\s().-]|%20/g, ""));
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }
  const host = parsed.hostname.replace(/\.$/, "");
  return parsed.protocol !== "https:" || !!parsed.username || !!parsed.password ||
    !(host.includes(".") || host.startsWith("[")) || EXAMPLE_HOST.test(host);
}

/** The links to refuse, by address. One without an address is named by its words. */
export function badLinks(links: ReviewedLink[]): string[] {
  const bad = links.filter((l) => badLink(l.url)).map((l) => l.url === "#" || !l.url ? `[${l.label}](#)` : l.url);
  return [...new Set(bad)];
}

// ── Facts and dates ─────────────────────────────────────────────────────────

interface Names {
  months: Map<string, number>;
  weekdays: Map<string, number>;
}

const namesCache = new Map<string, Names>();

/** Month and weekday names, lower case, from Intl. English is always understood. */
function names(language: string): Names {
  const base = language.toLowerCase().split(/[-_]/)[0];
  const locale = base === "no" || base === "nn" ? "nb" : base;
  const cached = namesCache.get(locale);
  if (cached) return cached;
  const found: Names = { months: new Map(), weekdays: new Map() };
  for (const code of [locale, "en"]) {
    let formats: Intl.DateTimeFormat[];
    try {
      formats = [
        { day: "numeric", month: "long" }, { month: "long" }, { day: "numeric", month: "short" }, { weekday: "long" },
      ].map((o) => new Intl.DateTimeFormat(code, { ...o, timeZone: "UTC" } as Intl.DateTimeFormatOptions));
    } catch {
      continue; // not a locale at all
    }
    const part = (f: Intl.DateTimeFormat, at: Date, type: string) =>
      f.formatToParts(at).find((p) => p.type === type)?.value.toLowerCase().replace(/\.$/, "") ?? "";
    for (let month = 0; month < 12; month++) {
      const at = new Date(Date.UTC(2027, month, 15));
      for (const f of formats.slice(0, 3)) {
        const name = part(f, at, "month");
        // A number here (ja, zh) is covered by the numeric patterns.
        if (name.length >= 3 && !/\d/.test(name)) found.months.set(name, month + 1);
      }
    }
    for (let day = 0; day < 7; day++) {
      // 3 January 2027 is a Sunday.
      const name = part(formats[3], new Date(Date.UTC(2027, 0, 3 + day)), "weekday");
      if (name.length >= 3) found.weekdays.set(name, day);
    }
  }
  if (found.months.has("september")) found.months.set("sept", 9);
  namesCache.set(locale, found);
  return found;
}

interface Found {
  at: number;
  end: number;
  text: string;
  kind: Fact["kind"];
}

interface FoundDate extends Found {
  day: number;
  month: number;
  year: number | null;
  weekday: number | null;
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const alternation = (map: Map<string, number>) =>
  [...map.keys()].sort((a, b) => b.length - a.length).map(escapeRegex).join("|");

const GAP = "[ \\u00a0\\t]{1,3}";
const START = "(?<![\\p{L}\\p{N}])";
const END = "(?![\\p{L}\\p{N}])";

/** Addresses hold numbers and dates that nobody reads. */
function withoutAddresses(text: string): string {
  return text.replace(/[\u200b\u200c]/g, "")
    .replace(/(?:https?:\/\/|www\.|mailto:|tel:)[^\s()<>\]]+/gi, (m) => " ".repeat(m.length))
    .replace(/(?<![\w.+-])[\w.+-]{1,64}@[\w.-]{1,255}/g, (m) => " ".repeat(m.length));
}

function findDates(text: string, language: string): FoundDate[] {
  const { months, weekdays } = names(language);
  const month = `(?<month>${alternation(months)})`;
  const weekday = `(?:(?<weekday>${alternation(weekdays)}),?${GAP}(?:(?:the|den|le|el|der|am)${GAP})?)?`;
  const day = "(?<day>\\d{1,2})";
  const year = `(?:,?${GAP}(?:(?:de|of)${GAP})?(?<year>20\\d\\d))?`;
  const patterns = [
    `${START}${weekday}${day}(?:st|nd|rd|th|er|\\.|º)?${GAP}(?:(?:de|of)${GAP})?${month}(?![\\p{L}\\p{N}])\\.?${year}`,
    `${START}${weekday}${month}\\.?${GAP}(?:the${GAP})?${day}(?:st|nd|rd|th)?(?![\\p{L}\\p{N}]|[.,:]\\d)${year}`,
    `${START}${weekday}(?<year>20\\d\\d)-(?<month>\\d\\d)-(?<day>\\d\\d)${END}`,
    `${START}${weekday}${day}\\.(?<month>\\d{1,2})\\.(?<year>(?:20)?\\d\\d)?(?![\\p{N}])`,
    `${START}${weekday}${day}/(?<month>\\d{1,2})/(?<year>20\\d\\d)${END}`,
  ];
  const dates: FoundDate[] = [];
  patterns.forEach((pattern, index) => {
    for (const match of text.matchAll(new RegExp(pattern, "giu"))) {
      const g = match.groups!;
      // "you may 5 times": written month-first, a month has a capital.
      if (index === 1 && g.month[0] === g.month[0].toLowerCase() && /^(may|march)$/.test(g.month)) continue;
      let m = months.get(g.month.toLowerCase()) ?? Number(g.month);
      let d = Number(g.day);
      // "13/02" says which is the day; "03/04" does not, so it is not checked.
      if (index === 4 && m > 12) [d, m] = [m, d];
      const ambiguous = index === 4 && d <= 12 && m <= 12 && d !== m;
      let y: number | null = g.year ? Number(g.year) : null;
      if (y !== null && y < 100) y += 2000;
      if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) continue;
      // "3.2." in "version 3.2." is not a date unless a weekday says so.
      if (index === 3 && y === null && g.weekday === undefined && !/^de|^nb|^da|^fi/i.test(language)) continue;
      dates.push({
        at: match.index, end: match.index + match[0].length, text: match[0], kind: "date",
        day: ambiguous ? 0 : d, month: m, year: y,
        weekday: g.weekday ? weekdays.get(g.weekday.toLowerCase())! : null,
      });
    }
  });
  return dates;
}

const AMOUNT = "\\d{1,12}(?:[ \\u00a0.,']\\d{3}){0,4}(?:[.,]\\d{1,2})?";
const SYMBOL = "(?:US\\$|\\$|€|£|¥|₹|kr\\.?|NOK|SEK|DKK|EUR|USD|GBP|CHF|PLN|JPY)";
const SYMBOL_AFTER = "(?:€|\\$|£|¥|₹|kr(?![\\p{L}])|NOK|SEK|DKK|EUR|USD|GBP|CHF|PLN|JPY|zł|Kč|kroner|euros?|dollars?|pounds|元|円)";
const CLOCK = "(?:[01]?\\d|2[0-4])";

const PATTERNS: [Fact["kind"], RegExp][] = ([
  ["price", `(?<![\\p{L}\\p{N}])${SYMBOL}[ \\u00a0]?${AMOUNT}(?:,-)?`],
  ["price", `(?<![\\p{N}.,])${AMOUNT}(?:[ \\u00a0]?${SYMBOL_AFTER}(?![\\p{L}])|,-)`],
  ["percent", `(?<![\\p{N}.,])${AMOUNT}[ \\u00a0]?%`],
  ["time", `${START}(?:kl\\.?|klokken)[ \\u00a0]?${CLOCK}(?:[.:][0-5]\\d)?${END}`],
  ["time", `(?<![\\p{N}.:,])${CLOCK}(?:[.:][0-5]\\d)?[ \\u00a0]?(?:a\\.m\\.|p\\.m\\.|am${END}|pm${END}|Uhr${END})`],
  ["time", `(?<![\\p{N}.:,])${CLOCK}(?::[0-5]\\d|[ \\u00a0]?h[ \\u00a0]?(?:[0-5]\\d)?${END})`],
  ["number", `(?<![\\p{L}\\p{N}.,:/-])\\d{1,12}(?:[ \\u00a0.,]\\d{3}){0,4}(?:[.,]\\d{1,2})?(?![\\p{N}])`],
] as [Fact["kind"], string][]).map(([kind, source]) => [kind, new RegExp(source, "giu")]);

/** The word a number counts, so a person reads "12 places", "20 km" and "8 on Saturdays" and not only the number. */
const COUNTED = /^[ \u00a0](?:(?:km|cm|mm|kg|hg|dl|cl|ml|min|stk|pcs|m²|[mgltKh])(?![\p{L}\p{N}])|(?:\p{L}{1,3}[ \u00a0])?\p{L}[\p{L}\p{M}'’-]{2,23})/u;

/** Dates, times, prices, percentages and numbers: in order, no doubles, at most 20. */
export function findFacts(text: string, language: string): Fact[] {
  // The "1." of a numbered list is not a fact.
  const clean = withoutAddresses(text).replace(/^([ \t]{0,6})(\d{1,3}[.)])(?=[ \t])/gm, (_m, space, n) => space + " ".repeat(n.length));
  const candidates: Found[] = [...findDates(clean, language)];
  for (const [kind, pattern] of PATTERNS) {
    for (const match of clean.matchAll(pattern)) {
      candidates.push({ at: match.index, end: match.index + match[0].length, text: match[0], kind });
    }
  }
  // Earliest first, the longest of those that start together; no overlaps.
  candidates.sort((a, b) => a.at - b.at || b.end - a.end);
  const facts: (Fact & { date: FoundDate | null })[] = [];
  let end = 0;
  for (const c of candidates) {
    if (c.at < end) continue;
    end = c.end;
    // The dot after "13 February." ends the sentence, the one after "13 Feb." belongs to it.
    let words = c.text.trim().replace(/(?<=\p{L}{4})\.$/u, "");
    if (c.kind === "number" && !/^(?:19|20)\d\d$/.test(words)) words += clean.slice(c.end).match(COUNTED)?.[0] ?? "";
    if (facts.some((f) => f.text === words)) continue;
    const date = c.kind === "date" && (c as FoundDate).day ? c as FoundDate : null;
    // The same day again: once, in the words that say most. Two different weekdays stay two.
    const same = date && facts.find(({ date: d }) => d && d.day === date.day && d.month === date.month &&
      (d.year === date.year || !d.year || !date.year) && (d.weekday === date.weekday || d.weekday === null || date.weekday === null));
    if (same) {
      if (words.length > same.text.length) Object.assign(same, { text: words, date });
      continue;
    }
    // Quote just the local line, without URLs or email addresses. A bare
    // digit such as the 2 in "revision 2" otherwise looks like a count.
    const context = c.kind === "number"
      ? (clean.slice(Math.max(0, c.at - 32), c.at).split(/\r?\n/).pop()! +
        clean.slice(c.at, c.end + 32).split(/\r?\n/)[0]).replace(/\s+/g, " ").trim()
      : null;
    facts.push({ text: words, kind: c.kind, date, ...(context && context !== words ? { context } : {}) });
    if (facts.length === 20) break;
  }
  return facts.map(({ text, kind, context }) => ({ text, kind, ...(context ? { context } : {}) }));
}

const DAY_MS = 86_400_000;

function dayNumber(year: number, month: number, day: number): number | null {
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCMonth() === month - 1 ? at.getTime() / DAY_MS : null;
}

function localDay(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  return Date.parse(`${parts}T00:00:00Z`) / DAY_MS;
}

const weekdayOf = (day: number) => new Date(day * DAY_MS).getUTCDay();

export function dateProblems(
  text: string,
  language: string,
  at: { sendAt: Date | null; now: Date; timeZone: string },
): Problem[] {
  const zone = fromWallClock("2027-01-01", "12:00", at.timeZone) ? at.timeZone : "UTC";
  const today = localDay(at.now, zone);
  const goesOut = localDay(at.sendAt ?? at.now, zone);
  const year = new Date(today * DAY_MS).getUTCFullYear();
  const problems: Problem[] = [];
  const seen = new Set<string>();
  const flag = (code: "weekday_mismatch" | "date_passed", detail: string) => {
    if (seen.has(code + detail) || problems.length >= 20) return;
    seen.add(code + detail);
    problems.push({ code, blocks: false, detail });
  };
  for (const date of findDates(withoutAddresses(text), language)) {
    if (!date.day) continue;
    let when = dayNumber(date.year ?? year, date.month, date.day);
    if (date.year === null) {
      // The first time it comes round from today. 29 February may be years away.
      for (let y = year + 1; (when === null || when < today) && y <= year + 4; y++) {
        when = dayNumber(y, date.month, date.day);
      }
      // A weekday that fits a date just gone by is about that one.
      const before = dayNumber(year, date.month, date.day);
      const last = before !== null && before < today ? before : dayNumber(year - 1, date.month, date.day);
      if (date.weekday !== null && last !== null && today - last <= 60 && weekdayOf(last) === date.weekday) when = last;
    }
    if (when === null) continue;
    if (date.weekday !== null && weekdayOf(when) !== date.weekday) flag("weekday_mismatch", date.text);
    if (when < goesOut) flag("date_passed", date.text);
  }
  return problems;
}

// ── Required parts ──────────────────────────────────────────────────────────

const bare = (s: string) =>
  ` ${s.normalize("NFC").toLowerCase().replace(/\]\([^)\s]*\)/g, " ").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim()} `;

/** Of these statements, the ones the text still makes. Signs and Markdown do not count. */
export function stillSaid(statements: string[], text: string): string[] {
  const said = bare(text);
  return statements.filter((s) => said.includes(bare(s)));
}

const words = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}*|:_]+/gu, " ").trim();

/**
 * Whether the parts the law asks for are there for EVERY reader, so what only
 * some mail apps show does not count.
 */
export function requiredParts(
  html: string,
  platform: PlatformId,
  postalAddress: string,
): Pick<Checks, "unsubscribeLink" | "postalAddress"> {
  let unsubscribeLink = false;
  let text = "";
  walkVisible(html, (token) => {
    if (token.type === "text") text += decodeEntities(token.value);
    else {
      text += " ";
      if (token.type === "start" && token.name === "a") {
        unsubscribeLink ||= footerTag(attr(token.attrs, "href") ?? "", platform) === "unsubscribe";
      }
    }
  }, { outlook: true });
  const address = words(postalAddress);
  const byPlatform = platform === "mailchimp" && /\*\|(LIST:ADDRESSLINE|HTML:LIST_ADDRESS_HTML)\|\*/.test(text);
  return { unsubscribeLink, postalAddress: byPlatform || (!!address && ` ${words(text)} `.includes(` ${address} `)) };
}

/**
 * What each picture that is still missing should show. Read from the HTML, so
 * it also works on what comes back from a platform.
 */
export function missingPictures(html: string): string[] {
  const missing: string[] = [];
  let slot: { depth: number; alt: string | null; words: string } | null = null;
  let depth = 0;
  const done = () => {
    if (slot) missing.push(slot.alt ?? slot.words.replace(/\s+/g, " ").trim());
    slot = null;
  };
  for (const token of tokenize(html)) {
    if (token.type === "start") {
      const marked = attr(token.attrs, "data-nl") === "picture-slot" ||
        /(^|\s)nl-picture-slot(\s|$)/.test(attr(token.attrs, "class") ?? "");
      if (VOID_TAGS.has(token.name)) {
        if (!slot && token.name === "img" && !attr(token.attrs, "src")?.trim()) missing.push(attr(token.attrs, "alt") ?? "");
        continue;
      }
      depth++;
      if (marked && !slot) slot = { depth, alt: attr(token.attrs, "data-alt"), words: "" };
    } else if (token.type === "end") {
      if (slot && depth <= slot.depth) done();
      depth--;
    } else if (token.type === "text" && slot) {
      slot.words += decodeEntities(token.value);
    }
  }
  done();
  return missing;
}
