// The page a formatted email is drawn on. It is all that the web view ever gets:
// it cannot run or load anything (the first line of the page says so, and
// MessageWeb.swift and MessageWebView.kt hold it to that).
import { t } from '../i18n/index.ts';
import type { Formatted } from './formatted.ts';
import { findLinks, linkCard, type Link } from './links.ts';

type Colors = { ink: string; body: string; blue: string; line: string; wash: string; error: string };
export type Look = Colors & {
  dark: boolean;
  /** The size of text this person chose on the phone. */
  scale: number;
};

/** The size of ordinary text. The server writes every other size as a share of it. */
const base = 17;
const blocks = ['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'td', 'th', 'caption', 'pre'];
/** What an email with its own colors is made for, also when the app is dark. */
const white: Colors = { ink: '#0b2445', body: '#455670', blue: '#2143c8', line: '#dbe5f2', wash: '#edf3ff', error: '#af2435' };

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (html: string) => html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&amp;/g, '&');

/** Addresses and numbers that the email only wrote out can be tapped as well, like in the text. */
function withFound(html: string, links: Link[]) {
  let until = '';
  return html.split(/(<[^>]*>)/).map((part, i) => {
    if (i % 2) {
      // A link has its own already, and the place of a picture only says where that is kept.
      if (!until) until = /^<a\b/.test(part) ? '</a>' : part === '<span class="picture">' ? '</span>' : '';
      else if (part === until) until = '';
      return part;
    }
    const text = plain(part);
    // Another way of writing a character would come out as its code.
    if (until || /&#?\w+;/.test(part.replace(/&(?:lt|gt|quot|#39|amp);/g, ''))) return part;
    let at = 0, out = '';
    for (const { start, end, ...link } of findLinks(text)) {
      out += escape(text.slice(at, start)) + `<a class="found" href="link:${links.push(link) - 1}">${escape(text.slice(start, end))}</a>`;
      at = end;
    }
    return at ? out + escape(text.slice(at)) : part;
  }).join('');
}

/** An address can be put together from a link and the words that touch it: "https://bank.com/" and then a link that says "login". */
function withWords(html: string, links: Link[]) {
  const [open, places]: [number[], { index: number; start: number; end: number }[]] = [[], []];
  let text = '';
  html.split(/(<[^>]*>)/).forEach((part, i) => {
    if (!(i % 2)) { text += plain(part); return; }
    const index = /^<a .*?\bhref="link:(\d+)"/s.exec(part)?.[1];
    if (index) open.push(places.push({ index: +index, start: text.length, end: 0 }) - 1);
    else if (part === '</a>' && open.length) places[open.pop()!].end = text.length;
    // Only these stand in the middle of a word.
    else if (!/^<\/?(?:a|b|code|em|font|i|ins|mark|s|small|span|strong|su[bp]|u)\b/.test(part)) text += ' ';
  });
  for (const { index, start, end } of places) {
    const [before, after] = [/\S*$/.exec(text.slice(Math.max(0, start - 100), start))![0], /^\S*/.exec(text.slice(end, end + 100))![0]];
    const all = links[index] && { ...links[index], text: before + text.slice(start, end) + after };
    if (all && (before || after) && !linkCard(links[index]).warns && linkCard(all).warns) links[index] = all;
  }
}

/** Words that name one place and go to another have the real one behind them, as in the text. */
const withPlaces = (html: string, links: Link[]) => html.replace(/<a href="link:(\d+)"[^>]*>[\s\S]*?<\/a>/g, (link, index) => {
  const card = links[index] && linkCard(links[index]);
  return card?.warns ? `${link} <span class="place">(${escape(card.title)})</span>` : link;
});

// Everything in an email that has a size, a distance or a color of its own has it from the server, which vouches for
// every word (apps/web/src/lib/mobile/formatted-check.ts). Here it is only taken away: a rule for a tag that gives it a
// size or a color could hide words that were readable there.
const css = ({ ink, body, blue, line, wash, error }: Colors, scale: number, box: boolean) => `
html{font:${Math.round(base * scale * 100) / 100}px/1.45 -apple-system,system-ui,sans-serif;-webkit-text-size-adjust:100%}
body{margin:0;overflow-wrap:anywhere}
main{display:block;color:${ink}${box ? ';background:#fff;border-radius:14px;padding:14px;min-width:min-content' : ''}}
main *{box-sizing:border-box;margin:0;padding:0;border:0 solid ${line};background:none;color:inherit;font-size:inherit;line-height:inherit;text-decoration:none}
main>:first-child,main>:first-child>:first-child,main>:first-child>:first-child>:first-child{margin-top:0!important}
main>:last-child,main>:last-child>:last-child,main>:last-child>:last-child>:last-child{margin-bottom:0!important}
${blocks}{unicode-bidi:plaintext}
[dir],${blocks.map(tag => '[dir] ' + tag)}{unicode-bidi:isolate}
table{border-spacing:0}
td,th,caption{overflow-wrap:break-word}
pre{white-space:pre-wrap}
pre,code,kbd,samp{font-family:ui-monospace,Menlo,monospace}
a,u,ins,a .picture{text-decoration:underline}
s,del,strike{text-decoration:line-through}
a{color:${blue}}
a.found{color:inherit}
.ink{color:${ink}}
.soft{color:${body}}
img{max-width:100%;height:auto;max-height:400px;object-fit:contain;border:1px solid ${line}}
.picture,.place{display:inline-block;min-width:4rem;max-width:100%;border-radius:8px;background:${wash};font-size:.85rem;line-height:1.45;overflow-wrap:anywhere;text-transform:none}
.picture{padding:6px 10px;color:${body}}
.place{padding:0 6px;color:${error};direction:ltr}
`.replace(/\n/g, '');

/** `links`: what "link:0" and so on stand for in the page. */
export function page({ html, links: given, colors }: Formatted, { scale, dark, ...theme }: Look): { html: string; links: Link[] } {
  const links = [...given];
  const box = dark && colors;
  withWords(html, links);
  const message = withPlaces(withFound(html, links), links);
  return { links, html: '<!DOCTYPE html><html><head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">'
    // Nothing about its scale: a table wider than the phone is then shown whole, and made larger with two fingers.
    + '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="format-detection" content="telephone=no,address=no,email=no,date=no">'
    + `<style>${css(box ? white : theme, scale, box)}</style></head><body><main>${message}</main></body></html>` };
}

/** What the page leaves out, one line each. */
export const leftOut = ({ remote, missing }: Pick<Formatted, 'remote' | 'missing'>) => [
  remote > 0 && t('Pictures from the internet aren’t shown.'),
  missing > 0 && t('Some pictures in this email can’t be shown here.'),
].filter(line => line !== false);
