import type { MetadataRoute } from 'next';

import { isStaging } from '@/lib/env/app-env';

const BASE_URL =
  process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ?? 'https://mcpemails.com';

/**
 * Next.js App Router robots.txt generator.
 * Renders as /robots.txt at build time.
 *
 * Rules:
 * - Public marketing pages: allow all crawlers.
 * - Dashboard, auth, API, and OAuth routes: disallow all crawlers.
 *   These are private and must not be indexed.
 * - Staging: disallow everything.
 */
export default function robots(): MetadataRoute.Robots {
  // Staging (APP_ENV=staging) is a copy of the site on another host: nothing
  // on it may be indexed.
  if (isStaging()) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/pricing', '/docs', '/blog', '/native-connectors-vs-mcp', '/tools/', '/connect/', '/privacy', '/terms', '/llms.txt'],
        disallow: [
          '/dashboard',
          '/dashboard/',
          '/login',
          '/signup',
          '/forgot-password',
          '/reset-password',
          '/authorize',
          '/api/',
          '/auth/',
          // The chat checkout link and the two pages it lands on. Bearer
          // links and per-purchase status pages; nothing here is content.
          '/u/',
          '/upgrade/',
        ],
      },
    ],
    // The second one is the Chinese pages alone, for search engines that refuse
    // a sitemap with XML namespaces (src/lib/seo/chinese-sitemap.mjs).
    sitemap: [`${BASE_URL}/sitemap.xml`, `${BASE_URL}/sitemap-zh.xml`],
  };
}
