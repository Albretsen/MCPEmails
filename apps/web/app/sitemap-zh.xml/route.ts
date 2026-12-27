import { localePath } from '@/i18n/seo';
import { entriesUnder, plainSitemapXml } from '@/lib/seo/chinese-sitemap.mjs';
import sitemap from '../sitemap';

/** Prerendered and refreshed hourly, for the reason given in ../sitemap.ts. */
export const dynamic = 'force-static';
export const revalidate = 3600;

/** GET /sitemap-zh.xml: the Chinese pages, without XML namespaces (see lib/seo/chinese-sitemap.mjs). */
export function GET() {
  return new Response(plainSitemapXml(entriesUnder(sitemap(), localePath('zh', ''))), {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
