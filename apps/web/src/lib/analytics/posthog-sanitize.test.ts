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
  assert.equal(p.utm_source, undefined);
  assert.equal(p.$browser, 'Chrome');
  assert.equal(out.$set?.$current_url, 'https://mcpemails.com/a');
  assert.equal(out.$set?.email, undefined);
  assert.equal(out.$set_once?.$initial_current_url, 'https://mcpemails.com/');
  assert.equal(out.$set_once?.$initial_referrer, 'https://t.co/x');
});

test('sanitizePostHogEvent passes null through', () => {
  assert.equal(sanitizePostHogEvent(null), null);
});

test('scrubErrorMessage removes emails, quoted text, URLs queries and tokens', async () => {
  const { scrubErrorMessage } = await import('./posthog-sanitize.ts');
  const out = scrubErrorMessage(
    `Failed to send to jane@example.com: subject "Quarterly numbers" at https://mcpemails.com/api/x?token=abc123 with key eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig and 'Jane Doe'`,
  );
  assert.doesNotMatch(out, /jane|Quarterly|abc123|eyJhbGci|Jane Doe/);
  assert.match(out, /^Failed to send to \[email\]: subject "…" at https:\/\/mcpemails\.com\/api\/x with key \[token\] and '…'$/);
  assert.equal(scrubErrorMessage("Cannot read properties of undefined (reading 'map')"), "Cannot read properties of undefined (reading '…')");
});

test('sanitizePostHogEvent scrubs $exception events', () => {
  const event = {
    uuid: 'u',
    event: '$exception',
    properties: {
      $current_url: 'https://mcpemails.com/dashboard?draft=1',
      $exception_message: 'Draft for bob@example.com failed',
      $exception_list: [
        {
          type: 'TypeError',
          value: 'Subject "Hi Bob" is invalid for bob@example.com',
          mechanism: { handled: false, type: 'onerror' },
          stacktrace: {
            type: 'raw',
            frames: [
              {
                filename: 'https://mcpemails.com/_next/static/chunks/app.js?dpl=abc',
                function: 'send',
                lineno: 1,
                colno: 2,
                in_app: true,
                context_line: 'const to = "bob@example.com"',
                vars: { to: 'bob@example.com' },
              },
            ],
          },
        },
      ],
    },
  };
  const out = sanitizePostHogEvent(event as SanitizableEvent)!;
  const json = JSON.stringify(out);
  assert.doesNotMatch(json, /bob|Hi Bob|dpl=abc|context_line|vars/);
  type Ex = { type: string; value: string; mechanism: unknown; stacktrace: { frames: unknown[] } };
  const p = out.properties as { $exception_message: string; $exception_list: Ex[] };
  assert.equal(p.$exception_message, 'Draft for [email] failed');
  assert.equal(p.$exception_list[0].type, 'TypeError');
  assert.equal(p.$exception_list[0].value, 'Subject "…" is invalid for [email]');
  assert.deepEqual(p.$exception_list[0].mechanism, { handled: false, type: 'onerror' });
  assert.deepEqual(p.$exception_list[0].stacktrace.frames[0], {
    filename: 'https://mcpemails.com/_next/static/chunks/app.js',
    function: 'send',
    lineno: 1,
    colno: 2,
    in_app: true,
  });
});

test('redacts token paths, including locale, API, repeated slash and encoded variants', () => {
  for (const path of [
    '/invite/PRIVATE', '/nb/APPROVALS/link/PRIVATE?d=approve', '/approvals//link//PRIVATE',
    'https://mcpemails.com/api/workspaces/invite/PRIVATE/accept', 'invite/PRIVATE',
    '//mcpemails.com/u/PRIVATE', '/r/PRIVATE', '/admin/growth/users/PRIVATE',
    '/%69nvite%2FPRIVATE', '%252Finvite%252FPRIVATE', '/invite/PRIVATE%XX',
    'data:text/plain,PRIVATE', 'https://name:PRIVATE@mcpemails.com/dashboard',
  ]) assert.doesNotMatch(sanitizeUrl(path), /PRIVATE/);
  assert.equal(sanitizeUrl('/invite/short'), '/invite/[token]');
  assert.equal(sanitizeUrl('/approvals/link/short?d=approve'), '/approvals/link/[token]');
  assert.equal(sanitizeUrl('/approvals/b4ce7e18-a580-4a94-9951-731fd8492bc1'), '/approvals/[id]');
  assert.equal(sanitizeUrl('/dashboard/approvals'), '/dashboard/approvals');
  assert.equal(sanitizeUrl('/docs/claude'), '/docs/claude');
});

test('scrubs route tokens and copied query fields throughout SDK events', () => {
  const url = 'https://mcpemails.com/invite/PRIVATE?q=PRIVATE';
  const out = sanitizePostHogEvent({
    properties: {
      $current_url: url, $pathname: '/invite/PRIVATE', $session_entry_url: url,
      $session_entry_pathname: '/approvals/link/PRIVATE', $referrer: url,
      $external_click_url: url, $initial_gclid: 'PRIVATE', $session_entry_utm_term: 'PRIVATE',
      $elements_chain: 'a:attr__href="/invite/PRIVATE"attr__aria-label="x;PRIVATE"attr__data-testid="onb-connect";div:nth-child="1"',
      $elements: [{ attr__href: url, attr__title: 'PRIVATE' }],
      $exception_message: 'Not found /invite/PRIVATE',
      $exception_list: [{ value: 'Request failed at ' + url, stacktrace: { frames: [{ filename: url, abs_path: url }] } }],
      $set_once: { $initial_referrer: url, $initial_ph_keyword: 'PRIVATE' },
    },
    $set: { $current_url: url, utm_source: 'PRIVATE' },
    $set_once: { $initial_current_url: url, $initial_utm_campaign: 'PRIVATE' },
  });
  assert.ok(out);
  assert.doesNotMatch(JSON.stringify(out), /PRIVATE/);
  assert.equal(out.properties.$elements_chain, 'a:attr__href="/invite/[token]"attr__data-testid="onb-connect";div:nth-child="1"');
});

test('throws from analytics input are isolated and drop the event', () => {
  const event = { get properties(): Record<string, unknown> { throw new Error('invalid analytics'); } };
  assert.equal(sanitizePostHogEvent(event), null);
});
