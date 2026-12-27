import assert from 'node:assert/strict';
import { test } from 'node:test';
import { domainToASCII } from 'node:url';
import { after, asks, findLinks, linkCard, target } from '../src/message/links.ts';

const found = (text: string) => findLinks(text).map(link => [text.slice(link.start, link.end), link.href]);
const texts = (text: string) => findLinks(text).map(link => link.text);

test('only web, mail, phone and message addresses are ever opened', () => {
  for (const href of ['https://example.com', 'http://example.com/a?b=c#d', 'HTTPS://EXAMPLE.COM/', 'mailto:maya@example.com', 'tel:+4722334455', 'sms:+4722334455?body=Hi'])
    assert.ok(target(href), href);
  for (const href of [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', ' javascript:alert(1)', 'data:text/html,<b>x</b>', 'file:///etc/passwd',
    'vbscript:x', 'blob:https://example.com/x', 'about:blank', 'ftp://example.com', 'intent://example.com#Intent;end', 'itms-apps://example.com',
    'mcpemails://browser/paired', 'mcpemails-dev://browser/paired', 'com.mcpemails.app://x', 'shortcuts://run', 'content://x', 'link:1',
    '', '/relative', '//example.com', 'example.com', '#top', 'https:', 'https://', 'https:example.com', 'https:///example.com', 'https://exa mple.com',
    'https://exam%70le.com', 'https://example.com:80:90', 'https://.', 'https://a..b', 'https://-a.com', 'https://exa\u200bmple.com', 'https://\u202emoc.elpmaxe',
    'https://ℂ℀.example', 'tel:*#06#', 'tel:%2A21%2A5550100%23', 'tel:abc', 'mailto:', 'mailto:maya', 'mailto:"<b>"@example.com', 'mailto:%ff@example.com',
  ]) assert.equal(target(href), null, JSON.stringify(href));
  assert.equal(target('https://example.com/' + 'a'.repeat(9000)), null);
});

test('an address is opened as one that every reader reads the same way', () => {
  const url = (href: string) => target(href)?.url;
  assert.equal(url('https://Example.COM.'), 'https://example.com');
  assert.equal(url('https://example.com?a=1'), 'https://example.com/?a=1');
  assert.equal(url('https://example.com:8443/a'), 'https://example.com:8443/a');
  assert.equal(url('\n https://exam\tple.com/a \r'), 'https://example.com/a');
  // A browser reads "\" as "/". Another reader would go to evil.example.
  assert.equal(url('https://bank.example\\@evil.example/x'), 'https://bank.example/@evil.example/x');
  assert.equal(url('https://example.com/søk?q=på "a"'), 'https://example.com/s%C3%B8k?q=p%C3%A5%20%22a%22');
  assert.equal(url('https://example.com/100%/[1]?a=%20'), 'https://example.com/100%25/%5B1%5D?a=%20');
  assert.equal(url('https://example.com/\ud800'), undefined);
  assert.equal(url('https://[2001:db8::1]:8080/x'), 'https://[2001:db8::1]:8080/x');
  assert.equal(url('mailto:maya+news@example.com?subject=Hi there'), 'mailto:maya+news@example.com?subject=Hi%20there');
  assert.equal(url('mailto:a@example.com, b@example.com'), 'mailto:a@example.com,b@example.com');
  assert.equal(url('tel:+44%20(0)20-7946.0958'), 'tel:+442079460958');
});

test('names in other alphabets are shown the way they are looked up', () => {
  for (const name of ['münchen.example', 'bücher.example', 'аррӏе.example', 'xn--pple-43d.example', '日本語.example', '例え.テスト', 'παράδειγμα.δοκιμή', 'правда.example', '한국어.example', 'faß.example', 'ｅｘａｍｐｌｅ.com', 'example。com', 'I❤.example'])
    assert.equal(target('https://' + name)?.place, domainToASCII(name), name);
  const mixed = target('https://аpple.example/login')!;
  assert.equal(mixed.place, 'xn--pple-43d.example');
  assert.equal(mixed.url, 'https://xn--pple-43d.example/login');
  assert.equal(target('mailto:maya@аpple.example')?.place, 'maya@xn--pple-43d.example');
});

test('a tap opens an address at once only when the words are that address', () => {
  for (const [text, href] of [
    ['https://example.com', 'https://example.com'], ['https://example.com/', 'https://example.com'], ['example.com', 'https://www.example.com/'],
    ['www.example.com/a', 'http://example.com/a'], [' HTTPS://Example.com/A ', 'https://example.com/A'], ['example.xyz', 'https://example.xyz'],
    ['Maya@Example.com', 'mailto:maya@example.com'], ['+47 22 33 44 55', 'tel:+4722334455'], ['mailto:maya@example.com', 'mailto:maya@example.com'],
  ]) assert.equal(asks({ text, href }), false, text + ' ' + href);
  for (const [text, href] of [
    ['Open', 'https://example.com'], ['', 'https://example.com'], ['bank.example', 'https://evil.example'], ['https://example.com', 'https://example.com/unsubscribe'],
    ['example.com', 'https://example.com.evil.example'], ['example.com', 'https://example.com@evil.example'], ['https://example.com', 'https://examp1e.com'],
    // The words look right, and that is the point of these.
    ['https://аpple.example', 'https://аpple.example'], ['xn--pple-43d.example', 'https://xn--pple-43d.example'], ['https://bank.example@evil.example', 'https://bank.example@evil.example'],
    ['maya@example.com', 'mailto:maya@example.org'], ['maya@example.com', 'mailto:maya@example.com?bcc=x@example.org'], ['22 33 44 55', 'tel:+4722334455'],
    ['https://example.com', 'javascript:alert(1)'],
  ]) assert.equal(asks({ text, href }), true, text + ' ' + href);
});

test('the card names the place first and says when the words name another', () => {
  assert.deepEqual(linkCard({ text: 'Pay your invoice', href: 'https://pay.example.com/i/1' }),
    { title: 'pay.example.com', text: 'https://pay.example.com/i/1', url: 'https://pay.example.com/i/1', copy: 'https://pay.example.com/i/1', copyLabel: 'Copy link', opens: true, web: true, warns: false });
  const fake = linkCard({ text: 'Sign in at bank-example.com', href: 'https://user@evil.example/login' });
  assert.deepEqual([fake.title, fake.warns], ['evil.example', true]);
  assert.equal(fake.text, 'The text says bank-example.com, but the link doesn’t go there.\n\nhttps://evil.example/login');
  assert.equal(linkCard({ text: 'www.example.com', href: 'https://example.com' }).text, 'https://example.com');
  // An address or a number says everything already.
  assert.deepEqual(linkCard({ text: 'Write to us', href: 'mailto:maya@example.com' }),
    { title: 'maya@example.com', text: '', url: 'mailto:maya@example.com', copy: 'maya@example.com', copyLabel: 'Copy address', opens: true, web: false, warns: false });
  const refused = linkCard({ text: 'Open', href: 'javascript:alert(1)' });
  assert.equal(refused.opens, false);
  assert.equal(refused.text, 'javascript:alert(1)');
  assert.ok(linkCard({ text: 'Open', href: 'https://example.com/' + 'a'.repeat(5000) }).text.length < 310);
  const number = linkCard({ text: 'Call', href: 'tel:+47 22 33 44 55' });
  assert.deepEqual([number.copy, number.copyLabel], ['+4722334455', 'Copy number']);
});

test('words that give another address than the one behind them are warned about, on the web, by mail and by phone', () => {
  const another = (text: string, href: string) => /^The text says .+, but the link doesn’t go there\./.test(linkCard({ text, href }).text);
  for (const [text, href] of [
    ['boss@example.com', 'mailto:thief@evil.example'], ['Write to boss@example.com', 'mailto:thief@evil.example'], ['boss@example.com', 'https://evil.example'], ['example.com', 'mailto:thief@evil.example'],
    // Whoever gets a copy is written to as well.
    ['boss@example.com', 'mailto:boss@example.com?cc=thief@evil.example'], ['boss@example.com', 'mailto:boss@example.com?subject=Hi&BCC=thief%40evil.example'], ['boss@example.com', 'mailto:?to=thief@evil.example'],
    ['+47 22 33 44 55', 'tel:+4790012345'], ['Call 22 33 44 55', 'tel:+4790012345'], ['Call 08000', 'tel:+4790012345'], ['22.33-44.55', 'tel:+4790012345'], ['020 7946 0958', 'sms:+442079460959'], ['+47 22 33 44 55', 'https://evil.example'], ['example.com', 'tel:+4790012345'],
    ['example.it', 'https://evil.example'], ['Pay at example.me/studio', 'https://evil.example'], ['example.bank', 'https://evil.example'], ['Example.Com', 'https://evil.example'], ['exämple.com', 'https://mple.com'], ['søren@example.com', 'mailto:ren@example.com'],
    ['example.com', 'javascript:alert(1)'], ['example.com', ''],
  ]) assert.equal(another(text, href), true, text + ' ' + href);
  for (const [text, href] of [
    ['Maya@Example.com', 'mailto:maya@example.com'], ['maya@example.com', 'mailto:maya@example.com?subject=Hi'], ['www.example.com', 'mailto:maya@example.com'], ['maya@example.com', 'https://example.com/maya'],
    ['+47 22 33 44 55', 'tel:+4722334455'], ['22 33 44 55', 'tel:+4722334455'], ['+44 (0)20 7946 0958', 'tel:+442079460958'], ['020 7946 0958', 'tel:+442079460958'], ['Call us (020 7946 0958) before 17:00', 'tel:+442079460958'], ['Call us before 17:00', 'tel:+442079460958'], ['Ring 08.00-16.00', 'tel:+4722334455'], ['Call before 26.12.2026', 'tel:+4722334455'],
    ['example.it', 'https://www.example.it/x'], ['exämple.com', 'https://xn--exmple-cua.com'],
    ...['Our prices', 'README.md', 'Report.pdf', 'Org.nr 938 000 000', '17.mai', 'St.Olavs gate 1', '499 kr.pr.mnd', 'Version 2.4.1', '26.12.2026', ''].map(text => [text, 'https://example.com']),
  ]) assert.equal(another(text, href), false, text + ' ' + href);
});

test('nothing opens before the real address was seen', () => {
  const bare = { text: 'https://example.com', href: 'https://example.com' };
  const words = { text: 'Our prices', href: 'https://example.com/prices' };
  const fake = { text: 'bank.example.com', href: 'https://evil.example' };
  const odd = { text: 'Our prices', href: 'https://аpple.example' };
  const refused = { text: 'Our prices', href: 'javascript:alert(1)' };
  const all = [bare, words, fake, odd, refused];
  assert.deepEqual(all.map(link => after('tap', link)), ['open', 'show', 'show', 'show', 'show']);
  assert.deepEqual(all.map(link => after('hold', link)), Array(5).fill('show'));
  // The phone's own menu has the address on top, but not the warning.
  assert.deepEqual(all.map(link => after('open', link)), ['open', 'open', 'show', 'show', 'show']);
  assert.deepEqual(all.map(link => after('copy', link)), Array(5).fill('copy'));
});

test('addresses in a text are found without the punctuation around them', () => {
  assert.deepEqual(found('See https://example.com/a, or (https://example.com/b_(c)). Or www.example.org!'), [
    ['https://example.com/a', 'https://example.com/a'], ['https://example.com/b_(c)', 'https://example.com/b_(c)'], ['www.example.org', 'https://www.example.org']]);
  assert.deepEqual(texts('“https://example.com/a?b=c&d=e#f”… <https://example.com/x_> *https://example.com/y*'),
    ['https://example.com/a?b=c&d=e#f', 'https://example.com/x_', 'https://example.com/y']);
  assert.deepEqual(texts('请访问https://example.com/path，谢谢。https://example.comをご覧ください https://example.com에서'),
    ['https://example.com/path', 'https://example.com', 'https://example.com']);
  assert.deepEqual(found('Write to maya.chen+x@mail.example.com. Or example.com/a?b, example.co.uk'), [
    ['maya.chen+x@mail.example.com', 'mailto:maya.chen+x@mail.example.com'], ['example.com/a?b', 'https://example.com/a?b'], ['example.co.uk', 'https://example.co.uk']]);
  for (const text of ['Use Node.js and notes.md, report.pdf or e.g. this.', 'Done.No problem', 'thanks.it works', 'a@b', 'version 1.2.com3', 'javascript:alert(1)', 'mcpemails://x', 'file:///x'])
    assert.deepEqual(texts(text), [], text);
  assert.deepEqual(found('https://аpple.example/x'), [['https://аpple.example/x', 'https://аpple.example/x']]);
  // As a whole or not at all. "mple.com" would be somebody else.
  assert.deepEqual(found('See exämple.com, or søren@example.com. 网址：example.com'), [['exämple.com', 'https://exämple.com'], ['søren@example.com', 'mailto:søren@example.com'], ['example.com', 'https://example.com']]);
  for (const text of ['example.com.év', '𝐞xample.com', 'ｅxample.com', 'x_example.com', 'example.com_x']) assert.deepEqual(texts(text), [], text);
});

test('the words of a link that the server wrote before its address belong to that address', () => {
  const [words, address] = findLinks('Go to bank-example.com (https://evil.example/login) now');
  assert.deepEqual([words.text, words.href], ['bank-example.com', 'https://evil.example/login']);
  assert.equal(asks(words), true);
  assert.equal(asks(address), false);
});

test('phone numbers are found, and dates, amounts and account numbers are not', () => {
  for (const [text, href] of [
    ['+47 22 33 44 55', 'tel:+4722334455'], ['(+47) 22334455', 'tel:+4722334455'], ['+44 (0)20 7946 0958', 'tel:+442079460958'], ['+1 (555) 123-4567', 'tel:+15551234567'],
    ['(555) 123-4567', 'tel:5551234567'], ['555-123-4567', 'tel:5551234567'], ['1-800-555-0100', 'tel:18005550100'], ['020 7946 0958', 'tel:02079460958'], ['0047 22 33 44 55', 'tel:004722334455'],
    ['01 23 45 67 89', 'tel:0123456789'], ['01.23.45.67.89', 'tel:0123456789'], ['0171/1234567', 'tel:01711234567'], ['010-1234-5678', 'tel:01012345678'], ['03-1234-5678', 'tel:0312345678'],
  ]) assert.deepEqual(found('Hi ' + text + ', thanks'), [[text, href]]);
  assert.deepEqual(found('Tlf. 22 33 44 55 / Mobile: 912 34 567'), [['22 33 44 55', 'tel:22334455'], ['912 34 567', 'tel:91234567']]);
  assert.deepEqual(texts('電話：03-1234-5678 전화 1588-1234'), ['03-1234-5678', '1588-1234']);
  assert.deepEqual(texts('Call us (020 7946 0958).'), ['020 7946 0958']);
  for (const text of ['2026-12-26 10:00', '26.12.2026', '01.02.2026 - 05.02.2026', '01.02.2026 10.30', '12 345 678 kr', '1 234 567,00', 'order 12345678', 'NO93 8601 1117 947', 'DE89 3704 0044 0532 0130 00',
    '4111 1111 1111 1111', '1234.56.78901', '0530.12.34567', '123 456 789', '192.168.100.200', '00340434161094042557', '10.000.000', 'ID 0123456789abc'])
    assert.deepEqual(texts(text), [], text);
});

test('no text and no address takes long, however it is written', () => {
  const long = (part: string) => part.repeat(100_000 / part.length);
  for (const text of [...['a', '1 ', 'a.', '(+1', 'www.', 'https://', 'a@', 'word https://example.com/a ', ')', ' ', '\u00a0', '(1) ', '1.', '-', 'a-', "'", '.', 'ø', 'é.no', '1(', '\u0301'].map(long), 'https://example.com/' + long(')('), 'a' + long(' ') + 'a', long('0') + 'x'])
    for (const one of [text, text + 'x', '+' + text, 'https://' + text, 'mailto:' + text, 'tel:' + text, text + '.com']) {
      const now = performance.now();
      findLinks(one);
      for (const link of [{ text: one, href: 'https://example.com' }, { text: one, href: 'tel:+4722334455' }, { text: 'example.com', href: one }, { text: one, href: one }]) { linkCard(link); asks(link); }
      assert.ok(performance.now() - now < 2000, JSON.stringify(one.slice(0, 40)) + ' ' + (performance.now() - now));
    }
});
