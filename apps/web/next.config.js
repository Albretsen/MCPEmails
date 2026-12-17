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
// Never inherit the legacy MCP_EDGE_URL (possibly pinned to Virginia) on
// staging. Build from the same project as Auth, and reject a production URL.
const staging = process.env.APP_ENV === 'staging' ||
  process.env.NEXT_PUBLIC_APP_ENV === 'staging' ||
  process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '') === 'https://staging.mcpemails.com' ||
  process.env.VERCEL_GIT_COMMIT_REF === 'staging';
const project = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, '') || '';
const selfHosted = process.env.EU_SELF_HOSTED === '1';
const direct = process.env.EU_DIRECT_STAGING === '1';
if (direct && (selfHosted || process.env.VERCEL || process.env.VERCEL_REGION || process.env.VERCEL_ENV ||
    process.env.APP_ENV !== 'staging' || process.env.NEXT_PUBLIC_APP_ENV !== 'staging' ||
    project !== 'https://staging.mcpemails.com' || process.env.NEXT_PUBLIC_SUPABASE_URL !== project ||
    process.env.NEXT_PUBLIC_APP_URL !== project || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) {
  throw new Error('Direct staging requires the dedicated staging origin and backend');
}
if (selfHosted && (process.env.VERCEL || process.env.VERCEL_REGION ||
    process.env.APP_ENV !== 'staging' || process.env.NEXT_PUBLIC_APP_ENV !== 'staging' ||
    !['https://localhost:18443', 'https://eu-staging.mcpemails.com'].includes(project) ||
    process.env.NEXT_PUBLIC_APP_URL !== project || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) {
  throw new Error('Isolated staging requires matching HTTPS app and Supabase origins');
}
if (staging && !selfHosted && !direct && (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(project) ||
    project === 'https://swvaxorwumispmjaaszb.supabase.co')) {
  throw new Error('Staging requires a non-production NEXT_PUBLIC_SUPABASE_URL');
}
// Hosted builds must use the same project as the Edge region guard.
// Keep isolated local test projects usable without Vercel or the hosted origin.
const hostedStaging = staging && !direct && (process.env.VERCEL || process.env.VERCEL_GIT_COMMIT_REF === 'staging' ||
  process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '') === 'https://staging.mcpemails.com');
if (hostedStaging && project !== 'https://wwsstwvvkjfqmuuasecu.supabase.co') {
  throw new Error('Hosted staging requires the approved NEXT_PUBLIC_SUPABASE_URL');
}
if (staging && process.env.VERCEL && (process.env.APP_ENV !== 'staging' ||
    process.env.NEXT_PUBLIC_APP_ENV !== 'staging')) {
  throw new Error('Vercel staging requires both APP_ENV and NEXT_PUBLIC_APP_ENV set to staging');
}
// Explicit opt-in on the hosted production project. Do not inherit a legacy
// MCP_EDGE_URL override when routing production mail to Frankfurt.
const euProduction = process.env.MCP_EU_ROUTING === '1';
if (euProduction && (staging || project !== 'https://swvaxorwumispmjaaszb.supabase.co' ||
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, '') !== 'https://mcpemails.com')) {
  throw new Error('MCP_EU_ROUTING requires the hosted production project and origin');
}
const MCP_EDGE_URL = staging || euProduction
  ? `${project}/functions/v1/mcp-server/web?forceFunctionRegion=eu-central-1`
  : process.env.MCP_EDGE_URL ||
    'https://swvaxorwumispmjaaszb.supabase.co/functions/v1/mcp-server/web?forceFunctionRegion=us-east-1';
if (!/^https:\/\/[^/]+\/\S*$/.test(MCP_EDGE_URL)) {
  throw new Error(`MCP_EDGE_URL must be an absolute https URL, got: ${MCP_EDGE_URL}`);
}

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
  ...(selfHosted || direct ? { output: /** @type {const} */ ('standalone'), experimental: { cpus: 2 } } : {}),
  // Worker threads resolve these files themselves, outside Next's module graph.
  // Trace only the offline runtime and model in the two collection functions.
  outputFileTracingRoot: path.resolve(__dirname, '../..'),
  outputFileTracingIncludes: {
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
    // Never let a staging image request leave the selected project.
    ...(staging ? { maximumRedirects: 0 } : {}),
    remotePatterns: selfHosted || direct ? [] : [
      {
        protocol: 'https',
        hostname: staging ? new URL(project).hostname : '**.supabase.co',
        ...(staging ? { port: '' } : {}),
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
    // Direct TLS sends /api/mcp to the private mail service before Next.js.
    // A bypass of that front door must hit the existing unmatched API route.
    if (selfHosted || direct) return { beforeFiles: [], afterFiles: [], fallback: [] };
    return {
      // A caller-supplied routing control must miss the rewrite entirely.
      // The API catch-all returns 404 without forwarding the request.
      beforeFiles: staging || euProduction
        ? [{
            source: '/api/mcp',
            missing: [
              { type: 'header', key: 'x-region' },
              { type: 'query', key: 'forceFunctionRegion' },
            ],
            destination: MCP_EDGE_URL,
          }, ...(staging ? [{
            // Keep the original lab URL and analytics exclusions while using
            // the marketing layout for the English homepage sections.
            source: '/lab/air-final',
            has: [{ type: 'query', key: 'layout', value: 'launch' }],
            destination: '/en/lab/air-final',
          }] : [])]
        : [{ source: '/api/mcp', destination: MCP_EDGE_URL }],
      afterFiles: [],
      fallback: [],
    };
  },

  async redirects() {
    return [
      { source: '/home', destination: '/', permanent: true },
      // /docs/claude covers claude.ai and Claude Desktop on one page, but
      // Google ranks the guessed /docs/claude-desktop URL (a 404) for "MCP
      // servers for Claude Desktop email". Send it, in every locale, there.
      { source: '/docs/claude-desktop', destination: '/docs/claude', permanent: true },
      { source: '/:locale(nb|es|fr|de|zh|pt|ja|it|ko)/docs/claude-desktop', destination: '/:locale/docs/claude', permanent: true },
    ];
  },
};

const createNextIntlPlugin = require('next-intl/plugin');
const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

module.exports = withNextIntl(nextConfig);
