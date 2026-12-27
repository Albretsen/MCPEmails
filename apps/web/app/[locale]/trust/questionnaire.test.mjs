import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { questionnaire, QUESTIONNAIRE_LOCALES } from './questionnaire.mjs';
import { DPA_VERSION } from '../dpa/content.mjs';

const web = new URL('../../../', import.meta.url);
const locales = readdirSync(new URL('messages/', web), { withFileTypes: true })
  .filter(entry => entry.isDirectory()).map(entry => entry.name);

test('each site language has its own review and unknown languages fall back to English', () => {
  assert.deepEqual(QUESTIONNAIRE_LOCALES.toSorted(), locales.toSorted());
  assert.deepEqual(questionnaire('unknown'), questionnaire('en'));
  assert.deepEqual(questionnaire('__proto__'), questionnaire('en'));
  assert.equal(new Set(locales.map(locale => questionnaire(locale).title)).size, locales.length);
});

for (const locale of locales) {
  test(`review and five-page download agree in ${locale}`, async () => {
    const doc = questionnaire(locale);
    assert.equal(doc.href, `/legal/security-questionnaire-${doc.date}-${locale}.pdf`);
    assert.ok(doc.date >= DPA_VERSION, 'Review the answers against the updated DPA before publishing');
    assert.equal(doc.sections.length, 5);
    const questions = new Set();
    for (const { title, items } of doc.sections) {
      assert.ok(title.trim());
      assert.equal(items.length, 5);
      for (const { q, a } of items) {
        assert.ok(q.trim() && a.trim());
        questions.add(q);
      }
    }
    assert.equal(questions.size, 25);
    const source = JSON.stringify(doc);
    for (const term of ['AES-256-GCM', 'EXAMINE', 'SOC 2', 'ISO 27001', '48', 'privacy@mcpemails.com', 'security@mcpemails.com']) {
      assert.ok(source.includes(term), term);
    }
    const file = new URL('public' + doc.href, web);
    const pdf = await PDFDocument.load(readFileSync(file));
    assert.equal(pdf.getPageCount(), doc.sections.length);
    assert.ok(pdf.getTitle().includes(doc.title));
    assert.equal(pdf.getSubject(), createHash('sha256').update(source).digest('hex'),
      'Regenerate the download with node scripts/build-questionnaire.mjs');
  });
}
