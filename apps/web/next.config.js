// @ts-check

// ---------------------------------------------------------------------------
// Build-time environment variable validation
// ---------------------------------------------------------------------------
// These checks run when Next.js starts (dev) or builds (production/CI).
// They catch misconfigured deployments before bad code reaches users.
//
// CI builds supply placeholder values (see .github/workflows/ci.yml), so
// validation is skipped when the CI environment variable is set.
// ---------------------------------------------------------------------------

// Skip validation only for placeholder CI builds (e.g. GitHub Actions), which
// inject all-zero dummy secrets. Vercel ALSO sets CI=1, so we must NOT skip
// there — `!process.env.VERCEL` keeps validation ON for real deployments.
// (A missing/short CSRF_SECRET previously passed the build and only blew up at
// runtime because Vercel's CI=1 short-circuited this whole block.)
const SKIP_VALIDATION = Boolean(process.env.CI) && !process.env.VERCEL;

/** Variables required in every environment. */
const REQUIRED_ALWAYS = [
  // Supabase — public (safe to bundle in client JavaScript)
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  // App base URL — public
  'NEXT_PUBLIC_APP_URL',
  // Supabase service-role key — server-side only, bypasses RLS
  'SUPABASE_SERVICE_ROLE_KEY',
  // AES-256-GCM key for encrypting OAuth tokens at rest — server-side only
  'ENCRYPTION_KEY',
  // HMAC key for CSRF token signing — must be distinct from ENCRYPTION_KEY
  'CSRF_SECRET',
];

/** Secrets that must be exactly 64 hex characters (output of `openssl rand -hex 32`). */
const HEX64_SECRETS = ['ENCRYPTION_KEY', 'CSRF_SECRET'];

if (!SKIP_VALIDATION) {
  const missing = REQUIRED_ALWAYS.filter((key) => !process.env[key]);

  if (missing.length > 0) {
    throw new Error(
      [
        '',
        '══════════════════════════════════════════════════════════════',
        '  MCPEmails — Missing required environment variables',
        '══════════════════════════════════════════════════════════════',
        '',
        '  The following variables must be set before starting:',
        ...missing.map((k) => `    • ${k}`),
        '',
        '  Copy .env.example to .env.local and fill in the values.',
        '  See Documents/Architecture/deployment-architecture.md §3.',
        '',
        '══════════════════════════════════════════════════════════════',
        '',
      ].join('\n'),
    );
  }

  // Enforce 64-hex format. The runtime helpers (csrf.ts, crypto) require exactly
  // 64 hex chars and throw otherwise — catch a malformed value at build time so
  // it can never reach a user as a 500.
  const HEX64 = /^[0-9a-f]{64}$/i;
  const malformed = HEX64_SECRETS.filter((key) => !HEX64.test(process.env[key] ?? ''));
  if (malformed.length > 0) {
    throw new Error(
      [
        '',
        '══════════════════════════════════════════════════════════════',
        '  MCPEmails — Malformed secret(s)',
        '══════════════════════════════════════════════════════════════',
        '',
        '  These must be exactly 64 hexadecimal characters:',
        ...malformed.map((k) => `    • ${k}`),
        '',
        '  Generate each with: openssl rand -hex 32',
        '  Check for stray whitespace, quotes, or trailing newlines.',
        '',
        '══════════════════════════════════════════════════════════════',
        '',
      ].join('\n'),
    );
  }

  // Reject trivially weak ENCRYPTION_KEY values (all-same byte or sequential bytes).
  // Length is already guaranteed 64 by the check above.
  const encKey = process.env.ENCRYPTION_KEY ?? '';
  const bytes = [];
  for (let i = 0; i < 64; i += 2) bytes.push(parseInt(encKey.slice(i, i + 2), 16));
  const allSame      = bytes.every((b) => b === bytes[0]);
  const isAscending  = bytes.every((b, i) => i === 0 || b === (bytes[i - 1] + 1) % 256);
  const isDescending = bytes.every((b, i) => i === 0 || b === (bytes[i - 1] - 1 + 256) % 256);
  if (allSame || isAscending || isDescending) {
    throw new Error(
      [
        '',
        '══════════════════════════════════════════════════════════════',
        '  MCPEmails — Weak ENCRYPTION_KEY detected',
        '══════════════════════════════════════════════════════════════',
        '',
        '  ENCRYPTION_KEY is trivially weak (all-same or sequential bytes).',
        '  Generate a secure key with: openssl rand -hex 32',
        '',
        '══════════════════════════════════════════════════════════════',
        '',
      ].join('\n'),
    );
  }
}

const path = require('path');

// ---------------------------------------------------------------------------
// /api/mcp → the mcp-server Edge Function
// ---------------------------------------------------------------------------
// The MCP endpoint is not a Next route. It is an external rewrite to the
// Supabase Edge Function, proxied by Vercel's edge (an external rewrite in
// next.config.js compiles to the same Vercel route a vercel.json rewrite does).
// It lived in vercel.json until 2026-10-26; it moved here so the target can
// come from MCP_EDGE_URL and a staging project can point at its own Supabase.
// Unset, it is exactly the production URL it always was.
//
// `beforeFiles` matters: without it the request would first match the
// app/api/[[...unmatched]] catch-all and 404. proxy.ts excludes api/mcp in its
// matcher, so no session or CSP work runs on these requests either.
// Keep `?forceFunctionRegion=us-east-1` on any MCP_EDGE_URL override: it pins
// the function to the region it has always run in.
// MCP_EU_ROUTING=1 moves it to Frankfurt (docs/runbooks/eu-processing.md). An
// old MCP_EDGE_URL may still pin Virginia, so it is ignored in that mode.
const euMail = process.env.MCP_EU_ROUTING === '1';
const mailProject = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '');
const mailOrigin = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '');
const prodProject = 'https://swvaxorwumispmjaaszb.supabase.co';
if (euMail) {
  const valid = process.env.APP_ENV === 'staging'
    ? mailOrigin === 'https://staging.mcpemails.com' && mailProject !== prodProject &&
      /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(mailProject || '')
    : mailOrigin === 'https://mcpemails.com' && mailProject === prodProject;
  if (!valid) throw new Error('MCP_EU_ROUTING requires a matching app and project');
}
const MCP_EDGE_URL = euMail
  ? `${mailProject}/functions/v1/mcp-server/web?forceFunctionRegion=eu-central-1`
  : process.env.MCP_EDGE_URL ||
  'https://swvaxorwumispmjaaszb.supabase.co/functions/v1/mcp-server/web?forceFunctionRegion=us-east-1';
if (!/^https:\/\/[^/]+\/\S*$/.test(MCP_EDGE_URL)) {
  throw new Error(`MCP_EDGE_URL must be an absolute https URL, got: ${MCP_EDGE_URL}`);
}

// ---------------------------------------------------------------------------
// inbox.mcpemails.com: the second connector's own host, on this same project
// ---------------------------------------------------------------------------
// Every path on that host is served by app/inbox-host, except /mcp, which goes
// to its own Edge Function. A main-site path does not exist there. The table is
// the one in supabase/functions/mcp-server/inbox-surface.ts, which this file
// cannot import; src/lib/inbox-host/hosting.test.ts compares the two.
const inboxOrigin = {
  'https://mcpemails.com': 'https://inbox.mcpemails.com',
  'https://staging.mcpemails.com': 'https://inbox-staging.mcpemails.com',
}[mailOrigin || ''] || 'http://inbox.localhost:3000';
/** @type {import('next/dist/lib/load-custom-routes').RouteHas[]} */
const inboxHost = [{ type: 'host', value: new URL(inboxOrigin).hostname.replaceAll('.', '\\.') }];
// The only files that host shares with the main site: the icons.
const inboxPath = '/:path((?!(?:favicon\\.svg|favicon\\.ico|apple-touch-icon\\.png|icon\\.png)$).+)';

// ---------------------------------------------------------------------------
// Growth cache generation
// ---------------------------------------------------------------------------
// The growth board's cached reads are keyed on this, so a deploy that changes
// what they return starts cold and never renders a payload shaped for the
// previous build. It hashes the code that builds those payloads instead of
// naming the deployment: main deploys dozens of times a day, and keying on the
// deployment emptied the cache on every one of them, which is when the board's
// sections timed out.
function growthCacheGeneration() {
  const fs = require('fs');
  const crypto = require('crypto');
  const hash = crypto.createHash('sha256');
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) files.push(full);
    }
  };
  walk(path.join(__dirname, 'src/lib/analytics'));
  files.push(path.join(__dirname, 'src/lib/stripe/plans.ts'));
  for (const file of files.sort()) {
    hash.update(path.relative(__dirname, file));
    hash.update(fs.readFileSync(file));
  }
  return hash.digest('hex').slice(0, 16);
}

const invoiceOcrFiles = [
  './src/lib/invoices/ocr-worker.mjs',
  ...[
    '@hyzyla/pdfium',
    '@hyzyla/pdfium/package.json',
    '@hyzyla/pdfium/pdfium.wasm',
    'tesseract.js-core/package.json',
    'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    ...Object.values(require('./src/lib/invoices/ocr-models.json')).flatMap(code => [
      `@tesseract.js-data/${code}/package.json`,
      `@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`,
    ]),
  ].map(id => path.relative(__dirname, require.resolve(id))),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // Worker threads resolve these files themselves, outside Next's module graph.
  // Trace only the offline runtime and model in the two collection functions.
  outputFileTracingRoot: path.resolve(__dirname, '../..'),
  outputFileTracingIncludes: {
    '/api/dpa/sign': ['./public/legal/mcpemails-dpa-2026-12-27.pdf', './src/lib/dpa/*.ttf.gz'],
    '/api/invoices': invoiceOcrFiles,
    '/api/internal/invoices/dispatch': invoiceOcrFiles,
  },
  env: {
    GROWTH_CACHE_GENERATION: growthCacheGeneration(),
  },

  // ---------------------------------------------------------------------------
  // Turbopack workspace root (Next.js 16)
  // ---------------------------------------------------------------------------
  // Prevents Next.js from auto-detecting the wrong workspace root when there
  // are multiple package-lock.json files on the filesystem above this package.
  turbopack: {
    root: path.resolve(__dirname, '../..'),
  },

  // ---------------------------------------------------------------------------
  // Server-only external packages
  // ---------------------------------------------------------------------------
  // Deliberately empty. isomorphic-dompurify/jsdom used to be listed here, but
  // externalizing makes the server require() them raw at runtime, and jsdom's
  // ESM-only transitive deps (@csstools/css-calc via @asamuzakjp/css-color)
  // then crash with ERR_REQUIRE_ESM on every request. Listing them here does
  // not even help, because Next's BUILT-IN default externals list already
  // contains jsdom, so it stays external either way. The real fix: no server
  // code imports isomorphic-dompurify at all anymore. Route handlers use the
  // dependency-free src/lib/sanitizeSignatureHtmlServer.js; the DOMPurify
  // module (src/lib/sanitizeSignatureHtml.js) is only imported by client
  // components, where it uses the native browser DOM. Do not re-import it in
  // any Node route handler; it cannot load under the Vercel runtime.
  //
  // `ws` stays external: @vercel/functions' upgradeWebSocket imports it at
  // runtime for the legacy TLS bridge (app/api/internal/legacy-tls), and its
  // optional native add-ons must not be bundled.
  serverExternalPackages: ['ws'],

  // ---------------------------------------------------------------------------
  // Image optimisation
  // ---------------------------------------------------------------------------
  // Allow Next.js to optimise images served from Supabase Storage.
  // Supabase project storage domains follow the pattern <ref>.supabase.co.
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },

  // ---------------------------------------------------------------------------
  // Security headers
  // ---------------------------------------------------------------------------
  // These are the REAL production headers, not a local-development mirror. The
  // comment here used to say "in production these headers are set by
  // vercel.json"; that is false and was worth checking rather than believing.
  // The Vercel project's Root Directory is apps/web (see .vercel/project.json),
  // and Vercel only reads a vercel.json found inside the Root Directory — the
  // one at the repo root is never loaded. Production proves it: mcpemails.com
  // returns `strict-transport-security: max-age=63072000` (Vercel's default),
  // not the `; includeSubDomains; preload` that the root vercel.json asks for.
  // Everything below is what actually ships.
  //
  // The Content-Security-Policy is deliberately NOT here any more. It carries a
  // per-request nonce now, so it is built and set in proxy.ts (see src/lib/csp.ts).
  // It must not also be emitted from this file: two Content-Security-Policy
  // headers are enforced as an intersection, so a second, static, nonce-less
  // policy would have to allow 'unsafe-inline' to let the framework's inline
  // scripts through — reintroducing exactly the hole this removed, and showing
  // up as `unsafe-inline` in any header scan an assessor runs.
  //
  // proxy.ts's matcher covers every HTML document. It skips /_next/static,
  // /_next/image, favicon.ico and bare image/font files, which therefore no
  // longer carry a CSP. That is an accepted, small loss: those paths serve
  // first-party static assets only (public/ holds SVG, one PNG and llms.txt —
  // no user-supplied content), CSP does not govern the execution of a .js file
  // fetched as a script, and nosniff + X-Frame-Options still apply to them.
  async headers() {
    return [
      {
        // Never let the edge cache a rewritten /api/mcp response: every MCP
        // call is authenticated and per-user.
        source: '/api/mcp',
        headers: [{ key: 'x-vercel-enable-rewrite-caching', value: '0' }],
      },
      {
        source: '/mcp',
        has: inboxHost,
        headers: [{ key: 'x-vercel-enable-rewrite-caching', value: '0' }],
      },
      {
        // The Arabic guide is served under the English route, so the root
        // layout's <html lang> says "en" (its nav and footer are English) and
        // the Arabic is marked on <main lang="ar" dir="rtl">. This header is
        // the document-level signal crawlers that read Content-Language (Bing)
        // get instead; the sitemap and hreflang already declare it as ar.
        source: '/docs/claude-email-arabic',
        headers: [{ key: 'Content-Language', value: 'ar' }],
      },
      {
        source: '/(.*)',
        headers: [
          {
            // Two years, matching the HSTS preload-list requirement. This was
            // declared in the repo-root vercel.json, which Vercel never loads
            // (Root Directory is apps/web), so production has been serving
            // Vercel's bare `max-age=63072000` with neither directive. Only www
            // resolves besides the apex and it already redirects to HTTPS, so
            // includeSubDomains is safe.
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          // Content-Security-Policy is set per request in proxy.ts — see the
          // block comment above this headers() function before adding it back.
          { key: 'Cross-Origin-Opener-Policy',         value: 'same-origin' },
          { key: 'X-Permitted-Cross-Domain-Policies',  value: 'none' },
        ],
      },
      // Staging only (APP_ENV=staging at build): nothing on that host may be
      // indexed, including API answers and files robots.txt cannot cover.
      ...(process.env.APP_ENV === 'staging'
        ? [{ source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }]
        : []),
    ];
  },

  // ---------------------------------------------------------------------------
  // Redirects
  // ---------------------------------------------------------------------------
  // /home is a legacy path that never existed in this app. It 404s today
  // because the redirect declaring it lived in the same dead repo-root
  // vercel.json as the HSTS value above.
  async rewrites() {
    /** @type {import('next/dist/lib/load-custom-routes').RouteHas[]} */
    const unpinned = [
      { type: 'header', key: 'x-region' },
      { type: 'query', key: 'forceFunctionRegion' },
    ];
    return {
      beforeFiles: [
        ...(mailProject ? [
          {
            source: '/mcp', has: inboxHost, missing: unpinned,
            destination: `${mailProject}/functions/v1/mcp-inbox/web?forceFunctionRegion=eu-central-1`,
          },
          { source: '/', has: inboxHost, destination: '/inbox-host' },
          { source: inboxPath, has: inboxHost, destination: '/inbox-host/:path' },
        ] : []),
        {
          source: '/api/mcp',
          ...(euMail ? { missing: unpinned } : {}),
          destination: MCP_EDGE_URL,
        },
      ],
      afterFiles: [
        // Markdown copies of the reference pages, at the page's own address
        // plus .md. src/lib/llms/markdown-paths.mjs decides which exist.
        ...['/:a(docs|developers|self-hosting|help)', '/:a(docs|connect)/:b([a-z0-9-]+)', '/:a(connect)/:b([a-z0-9-]+)/:c(calendar|contacts)']
          .map((source) => ({
            source: `${source}\\.md`,
            missing: inboxHost,
            destination: `/data/pages${source.replace(/\([^)]*\)/g, '')}`,
          })),
      ],
      fallback: [],
    };
  },

  async redirects() {
    return [
      { source: '/home', missing: inboxHost, destination: '/', permanent: true },
      // /docs/claude covers claude.ai and Claude Desktop on one page, but
      // Google ranks the guessed /docs/claude-desktop URL (a 404) for "MCP
      // servers for Claude Desktop email". Send it, in every locale, there.
      { source: '/docs/claude-desktop', missing: inboxHost, destination: '/docs/claude', permanent: true },
      { source: '/:locale(nb|es|fr|de|zh|pt|ja|it|ko)/docs/claude-desktop', missing: inboxHost, destination: '/:locale/docs/claude', permanent: true },
      // The guessed address of the list of supported AI apps, a 404 in every
      // language until 2026-12-27.
      { source: '/clients', missing: inboxHost, destination: '/docs/clients', permanent: true },
      { source: '/:locale(nb|es|fr|de|zh|pt|ja|it|ko)/clients', missing: inboxHost, destination: '/:locale/docs/clients', permanent: true },
      // Microsoft, Fastmail and Zoho return to this host's registered callbacks,
      // and Supabase to /auth/callback. A sign-in that started on the inbox host
      // goes on there, query and all: its cookies are there. The state has a
      // shape no other flow makes (src/lib/inbox-host/provider-state.ts).
      {
        source: '/auth/:provider(outlook|fastmail|zoho)/callback',
        has: [{ type: 'query', key: 'state', value: 'inbox-(?:switch-)?[0-9a-f]{64}' }],
        missing: inboxHost, destination: `${inboxOrigin}/auth/:provider/callback`, permanent: false,
      },
      {
        source: '/auth/callback', has: [{ type: 'query', key: 'inbox', value: '1' }],
        missing: inboxHost, destination: `${inboxOrigin}/auth/callback`, permanent: false,
      },
    ];
  },
};

const createNextIntlPlugin = require('next-intl/plugin');
const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

module.exports = withNextIntl(nextConfig);
