import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';
import { catalogs, languages, resolveLocale, translate } from '../src/i18n/index.ts';
import development from '../src/i18n/development.ts';
import { attentionSubject } from '../src/settings/feedState.ts';

const all = [...catalogs, development];
const keys = new Set(all.flatMap(catalog => Object.keys(catalog)));
const tokens = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

test('native language order agrees with web routing, including regional variants and fallback', () => {
  const source = readFileSync('../web/src/i18n/routing.ts', 'utf8');
  const list = source.match(/locales:\s*\[([^\]]+)\]/)?.[1];
  assert.deepEqual(list?.match(/[a-z]{2}/g), languages);
  assert.equal(resolveLocale('no-NO'), 'nb');
  assert.equal(resolveLocale('pt_BR'), 'pt');
  assert.equal(resolveLocale('nl-NL,zh-Hans-CN,en'), 'zh');
  assert.equal(resolveLocale('sv-SE'), 'en');
});

test('each native string has one translation per non-English locale with matching placeholders', () => {
  assert.equal(keys.size, all.reduce((size, catalog) => size + Object.keys(catalog).length, 0));
  for (const catalog of all) for (const [key, texts] of Object.entries(catalog)) {
    assert.equal(texts.length, languages.length - 1, key);
    for (const text of texts) {
      assert.ok(text.trim(), key);
      assert.deepEqual(tokens(text), tokens(key), key);
    }
  }
  assert.equal(translate('de', 'Unlock with {method}', { method: '{method} $&' }).includes('{method} $&'), true);
  assert.equal(attentionSubject({ kind: 'approval', subject: 'Mailbox disconnected' }), 'Mailbox disconnected');
});

test('literal mobile translation calls resolve to a catalog entry', () => {
  const paths = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter(file => /\.tsx?$/.test(file) && !file.startsWith('i18n/')).map(file => 'src/' + file);
  const missing = new Set<string>();
  for (const path of ['App.tsx', ...paths]) {
    const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
    function check(node: ts.Node) {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
        const key = node.arguments[0];
        if (key && ts.isStringLiteralLike(key) && !keys.has(key.text)) missing.add(path + ' ' + key.text);
      }
      ts.forEachChild(node, check);
    }
    check(file);
  }
  assert.deepEqual([...missing], []);
});

test('Android notification and document controls match the supported locales', () => {
  const base = 'modules/air-preview/android/src/main/res/';
  const xml = readFileSync(base + 'xml/mcp_locales.xml', 'utf8');
  assert.deepEqual([...xml.matchAll(/android:name="(\w+)"/g)].map(m => m[1]), languages);
  function names(code: string) {
    const resource = readFileSync(base + (code === 'en' ? 'values' : 'values-' + code) + '/approval_strings.xml', 'utf8');
    assert.match(resource, /%1\$d/);
    assert.match(resource, /%2\$d/);
    return [...resource.matchAll(/<string name="(\w+)">[^<]+<\/string>/g)].map(m => m[1]).sort();
  }
  for (const language of languages) assert.deepEqual(names(language), names('en'));
});
