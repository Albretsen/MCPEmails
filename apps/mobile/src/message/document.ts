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

/** Words that name one place and go to another have the real one behind them, as in the text. */
const withPlaces = (html: string, links: Link[]) => html.replace(/<a href="link:(\d+)"[^>]*>[\s\S]*?<\/a>/g, (link, index) => {
  const card = links[index] && linkCard(links[index]);
  return card?.warns ? `${link} <span class="place">(${escape(card.title)})</span>` : link;
});

const css = ({ ink, body, blue, line, wash, error }: Colors, scale: number, box: boolean) => `
html{font:${Math.round(base * scale * 100) / 100}px/1.45 -apple-system,system-ui,sans-serif;-webkit-text-size-adjust:100%}
body{margin:0;overflow-wrap:break-word}
main{display:block;color:${ink}${box ? ';background:#fff;border-radius:14px;padding:14px' : ''}}
main>:first-child,main>:first-child>:first-child,main>:first-child>:first-child>:first-child{margin-top:0!important}
main>:last-child,main>:last-child>:last-child,main>:last-child>:last-child>:last-child{margin-bottom:0!important}
p,div,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,pre{unicode-bidi:plaintext}
h1,h2,h3,h4,h5,h6{line-height:1.25}
a{color:${blue}}
a.found{color:inherit}
td a,th a{overflow-wrap:anywhere}
ul,ol{padding-left:1.5em}
blockquote{margin:.8em 0;padding-left:12px;border-left:3px solid ${line};color:${body}}
hr{border:0;border-top:1px solid ${line};margin:1em 0}
pre{white-space:pre-wrap}
pre,code,kbd,samp{font-family:ui-monospace,Menlo,monospace;font-size:.92em}
mark{background:#ffe58a;color:${white.ink}}
img{max-width:100%;height:auto}
.ink{color:${ink}}
.soft{color:${body}}
.place{color:${error};overflow-wrap:anywhere}
.picture{display:inline-block;box-sizing:border-box;max-width:100%;padding:6px 10px;border-radius:8px;background:${wash};color:${body};font-size:.85rem;overflow-wrap:anywhere}
`.replace(/\n/g, '');

/** `links`: what "link:0" and so on stand for in the page. */
export function page({ html, links: given, colors }: Formatted, { scale, dark, ...theme }: Look): { html: string; links: Link[] } {
  const links = [...given];
  const box = dark && colors;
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
