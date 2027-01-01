import test from 'node:test';
import assert from 'node:assert/strict';
import { guide, paths, locales, translations } from './catalog.js';
import { providers } from './providers.js';
import { organizerLocales } from './routes.mjs';
import { safeLandingPath } from '../acquisition-context.mjs';

test('every indexable calendar and contact page has complete, distinct localized copy', () => {
  assert.deepEqual(locales, organizerLocales);
  assert.deepEqual(new Set(paths), new Set(['/calendar','/contacts', ...Object.keys(providers).map(key => '/connect/' + key)]));
  for (const locale of locales) {
    const titles = new Set();
    const descriptions = new Set();
    for (const path of paths) {
      const key = path.replace(/^\/(connect\/)?/, '');
      const item = guide(locale, key);
      assert.equal(item.path, path);
      assert.ok(item.title.length <= 60 && item.description.length <= 160, path);
      titles.add(item.title);
      descriptions.add(item.description);
      assert.ok(['contacts','calendar'].includes(item.feature));
      assert.equal(item.steps.length, 3);
      assert.ok(item.faq.length >= 2 && item.faq.every(pair => pair.length === 2));
      if (path.startsWith('/connect/')) {
        assert.ok(item.source.startsWith('https://'));
        if (locale !== 'en') {
          for (const field of ['title','description','h1','intro','prompt','answer','steps','caveat','faq']) {
            assert.ok(translations[locale].providers[key][field], locale + path + field);
          }
        }
      }
      assert.notEqual(safeLandingPath(path), '/other');
    }
    assert.equal(titles.size, paths.length);
    assert.equal(descriptions.size, paths.length);
  }
  assert.equal(guide('en', 'yahoo/calendar'), null);
  assert.equal(guide('en', 'constructor'), null);
});

test('Google guides distinguish reviewed event changes from read-only saved contacts', () => {
  for (const locale of locales) {
    const calendar = guide(locale, 'google/calendar');
    const contacts = guide(locale, 'google/contacts');
    assert.match(calendar.steps.join(' '), /10 min/);
    assert.match(calendar.caveat, /without guests|uten gjester|sin invitados|sans invités/);
    assert.match(contacts.intro, /read-only|bare lesetilgang|solo lectura|lecture seule/);
    assert.match(contacts.source, /people\.connections/);
    assert.doesNotMatch(calendar.intro + contacts.intro, /test workspace|testområde|entorno de prueba|espace de test/);
  }
});
