// Pins the claim rules for the /for/<profession> pages (src/lib/personas/verticals.mjs).
// These pages are read by lawyers and brokers who will hold us to every word,
// so the cheap mistakes are caught here rather than in review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERTICAL_SLUGS } from './verticals.mjs';

// Read from disk: Node needs an import attribute for JSON that the Next
// bundler path in verticals.mjs does not use.
const getVerticalCopy = async (slug) =>
  JSON.parse(readFileSync(new URL(`./verticals/${slug}.json`, import.meta.url), 'utf8'));

function strings(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) if (k !== '_rules') strings(v, out);
  }
  return out;
}

for (const slug of VERTICAL_SLUGS) {
  test(`${slug}: copy loads and has every section`, async () => {
    const copy = await getVerticalCopy(slug);
    for (const key of ['meta', 'hero', 'pains', 'day', 'safety', 'providers', 'faq', 'ctaBand']) {
      assert.ok(copy[key], `${slug} is missing ${key}`);
    }
    assert.ok(copy._rules, `${slug} needs a _rules note`);
  });

  test(`${slug}: house style and claim rules`, async () => {
    const all = strings(await getVerticalCopy(slug));
    for (const s of all) {
      assert.ok(!s.includes('—'), `em dash in: ${s}`);
      assert.ok(!/<(?!\/?b>)/.test(s), `only <b> tags allowed: ${s}`);
      assert.ok(!/HIPAA|GDPR[- ]compliant|ISO 27001|certified|privilege/i.test(s), `compliance claim: ${s}`);
      assert.ok(!/30 days|one click|MCP Emails/i.test(s), `banned phrase: ${s}`);
      if (/SOC 2/.test(s)) assert.match(s, /does not hold a SOC 2/, `SOC 2 may only be named to say we have none: ${s}`);
      if (/Microsoft 365/.test(s) && /connect/i.test(s) && /Sign in with Microsoft|signing in with Microsoft/.test(s)) {
        assert.match(s, /admin/, `Microsoft 365 connect copy must name the admin approval: ${s}`);
      }
    }
  });

  test(`${slug}: internal links point at pages that exist`, () => {
    const raw = readFileSync(new URL(`./verticals/${slug}.json`, import.meta.url), 'utf8');
    for (const [, href] of raw.matchAll(/"href": "([^"]+)"/g)) {
      assert.match(href, /^\/(connect\/[a-z0-9-]+|privacy|dpa|self-hosting|security|docs\/providers)$/, href);
    }
  });
}
