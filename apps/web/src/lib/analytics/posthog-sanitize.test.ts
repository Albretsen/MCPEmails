import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeElementsChain, sanitizePostHogEvent, sanitizeUrl, type SanitizableEvent } from './posthog-sanitize.ts';

test('sanitizeUrl drops query string and hash, keeps origin and path', () => {
  assert.equal(
    sanitizeUrl('https://mcpemails.com/signup?redirect=%2Fauthorize%3Fstate%3Dabc&code=123#access_token=x'),
    'https://mcpemails.com/signup',
  );
  assert.equal(sanitizeUrl('/dashboard/approvals?token=abc'), '/dashboard/approvals');
  assert.equal(sanitizeUrl('https://mcpemails.com/pricing'), 'https://mcpemails.com/pricing');
  assert.equal(sanitizeUrl('$direct'), '$direct');
});

test('sanitizeUrl redacts email addresses in the path', () => {
  assert.equal(sanitizeUrl('https://mcpemails.com/x/jane.doe%40example.com/y'), 'https://mcpemails.com/x/[email]/y');
  assert.equal(sanitizeUrl('https://mcpemails.com/x/jane.doe@example.com'), 'https://mcpemails.com/x/[email]');
});

test('sanitizeElementsChain keeps only safe attributes and strips href queries', () => {
  const chain =
    'button.btn:attr__aria-label="View details for Jane Doe"attr__class="btn"attr__data-testid="row-open"attr__title="jane@example.com"nth-child="1"nth-of-type="1"text="Jane"' +
    ';a:attr__href="/unsubscribe?token=secret#x"attr__id="unsub"attr__name="mailbox-secret"attr__style="color:red"href="/unsubscribe?token=secret#x"';
  const out = sanitizeElementsChain(chain);
  assert.doesNotMatch(out, /Jane|jane|example\.com|secret|token|aria-label|title|attr__name|style|text=/);
  assert.match(out, /attr__class="btn"/);
  assert.match(out, /attr__data-testid="row-open"/);
  assert.match(out, /attr__id="unsub"/);
  assert.match(out, /attr__href="\/unsubscribe"/);
  assert.match(out, /href="\/unsubscribe"/);
  assert.match(out, /nth-child="1"/);
});

test('sanitizePostHogEvent cleans URL properties, $set copies, elements and el_text', () => {
  const event = {
    uuid: 'u',
    event: '$autocapture',
    properties: {
      $current_url: 'https://mcpemails.com/signup?email=a%40b.com',
      $pathname: '/signup',
      $referrer: 'https://www.google.com/search?q=jane',
      $referring_domain: 'www.google.com',
      $initial_referrer: '$direct',
      $external_click_url: 'https://example.com/a?b=c',
      $el_text: 'jane@example.com',
      $elements_chain: 'a:attr__aria-label="Jane"attr__href="/x?y=1"href="/x?y=1"',
      $elements: [{ tag_name: 'a', attr__href: '/x?y=1', attr__title: 'Jane', $el_text: 'Jane', nth_child: 1 }],
      utm_source: 'newsletter',
      $browser: 'Chrome',
    },
    $set: { $current_url: 'https://mcpemails.com/a?b=c', email: 'a@b.com' },
    $set_once: { $initial_current_url: 'https://mcpemails.com/?ref=x', $initial_referrer: 'https://t.co/x?y' },
  };
  const out = sanitizePostHogEvent(event as SanitizableEvent)!;
  const p = out.properties as Record<string, unknown>;
  assert.equal(p.$current_url, 'https://mcpemails.com/signup');
  assert.equal(p.$referrer, 'https://www.google.com/search');
  assert.equal(p.$referring_domain, 'www.google.com');
  assert.equal(p.$external_click_url, 'https://example.com/a');
  assert.equal(p.$el_text, undefined);
  assert.equal(p.$elements_chain, 'a:attr__href="/x"href="/x"');
  assert.deepEqual(p.$elements, [{ tag_name: 'a', attr__href: '/x', nth_child: 1 }]);
  assert.equal(p.utm_source, 'newsletter');
  assert.equal(p.$browser, 'Chrome');
  assert.equal(out.$set?.$current_url, 'https://mcpemails.com/a');
  assert.equal(out.$set?.email, undefined);
  assert.equal(out.$set_once?.$initial_current_url, 'https://mcpemails.com/');
  assert.equal(out.$set_once?.$initial_referrer, 'https://t.co/x');
});

test('sanitizePostHogEvent passes null through', () => {
  assert.equal(sanitizePostHogEvent(null), null);
});
