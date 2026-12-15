// Run against a staging server. No hydration: compare what the server actually
// sends, including links in closed native disclosures and the JSON-LD graph.
import { JSDOM } from 'jsdom';
import assert from 'node:assert/strict';

const base = new URL(process.env.AIR_REVIEW_URL || 'http://localhost:3198');
assert.ok(['localhost', '127.0.0.1', 'staging.mcpemails.com'].includes(base.hostname));
const paths = process.argv.slice(2);
if (!paths.length) paths.push(
  '/connect', '/connect/icloud', '/connect/imap', '/connect/icloud/claude',
  '/nb/connect', '/de/connect/icloud', '/pricing', '/for/business', '/for/founders',
  '/invoice-collection', '/about', '/trust', '/security', '/privacy', '/terms',
  '/dpa', '/docs', '/docs/claude', '/blog', '/changelog', '/developers',
  '/help', '/status', '/tools/email-settings-lookup', '/self-hosting',
);
async function read(path, arm) {
  const url = new URL(path, base);
  assert.equal(url.origin, base.origin);
  const response = await fetch(url, {
    headers: { cookie: 'air_journey_v1=' + arm }, redirect: 'manual',
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('x-robots-tag') || '', /noindex/);
  const dom = new JSDOM(await response.text());
  try {
    const doc = dom.window.document;
    assert.equal(doc.documentElement.dataset.air, arm);
    const all = selector => [...doc.querySelectorAll(selector)];
    for (const br of all("h1 br")) br.replaceWith(" ");
    const links = new Set(all('a[href]').map(a => a.getAttribute('href')));
    const seo = {
      title: doc.title,
      description: doc.querySelector('meta[name="description"]')?.content,
      canonical: doc.querySelector('link[rel="canonical"]')?.href,
      languages: all('link[hreflang]').map(a => [a.hreflang, a.href]).sort(),
      h1: all('h1').map(h => h.textContent.replace(/\s+/g, ' ').trim()),
      graph: all('script[type="application/ld+json"]').map(el => JSON.parse(el.textContent)),
    };
    assert.ok(seo.title && seo.h1.length === 1, 'Missing title or single h1');
    return { seo, links };
  } finally {
    dom.window.close();
  }
}
for (const path of paths) {
  try {
    const control = await read(path, 'control');
    const air = await read(path, 'air');
    for (const key of Object.keys(control.seo)) {
      assert.deepEqual(air.seo[key], control.seo[key], key + ' changed');
    }
    const lost = [...control.links].filter(href => !air.links.has(href));
    assert.equal(lost.length, 0, 'Missing links ' + lost.join(', '));
    console.log('PASS', path, control.links.size, 'unique links retained');
  } catch (e) {
    console.error('FAIL', path, e.message.slice(0, 240));
    process.exitCode = 1;
  }
}
