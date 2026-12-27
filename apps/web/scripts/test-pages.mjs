// Real marketing routes under `node --test`, rendered the way the server does.
//
// WHY THIS EXISTS. A component test shows that a component can do something. It
// does not show that the route passes it what it needs: which name, which date,
// which links. This loads app/[locale]/<route>/page.js itself, with the real
// copy and registries, and hands back the document a visitor would get.
//
//   const page = await renderRoute('connect/[provider]', { locale: 'zh', provider: 'qq' });
//   page.document   the page as a DOM document
//   page.jsonLd     every application/ld+json block, parsed
//   page.metadata   what generateMetadata returned
//
//   const { description } = await metadataAt('zh', '/connect/qq');
//
// is the metadata alone, by public address, for a test that walks the sitemap.
//
// A route that redirects or answers 404 rejects with { status, location }.
//
// Needs `--import ./scripts/register-dom-tests.mjs`, which transpiles the .jsx
// and .tsx components. On top of it this substitutes what only exists inside
// Next: next-intl/server (reads the message files), the locale-aware Link (a
// plain anchor with the address it would get), the design experiment (`air`
// picks the arm), next/image (a plain img), next/headers (a first visit), the
// prices from Stripe (none) and stylesheets (nothing).
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript6';
import { installDom } from './test-dom.mjs';

const stub = (name) => new URL(`./test-stubs/${name}`, import.meta.url).href;
const SUBSTITUTIONS = {
  'next-intl/server': stub('next-intl-server.mjs'),
  '@/i18n/navigation': stub('i18n-navigation.mjs'),
  '@/lib/experiments/air-journey': stub('air-journey.mjs'),
  'next/image': stub('next-image.mjs'),
  'next/navigation': stub('next-navigation-routes.mjs'),
  'next/headers': stub('next-headers.mjs'),
  '@/lib/stripe/getPrices': stub('stripe-prices.mjs'),
  '@/lib/stripe/eur-launch': stub('stripe-prices.mjs'),
  '@/lib/stripe/business-seat-display': stub('stripe-prices.mjs'),
  '@/lib/stripe/founder-display': stub('stripe-prices.mjs'),
};

registerHooks({
  resolve(specifier, context, next) {
    const url = SUBSTITUTIONS[specifier];
    if (url) return { url, shortCircuit: true };
    if (specifier.endsWith('.css') && !specifier.endsWith('.module.css')) {
      return { url: 'data:text/javascript,', shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    // Route files are .js with JSX in them, which the loader leaves alone.
    if (!/\/app\/.*\.js$/.test(url)) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext },
    });
    return { format: 'module', source: outputText, shortCircuit: true };
  },
});

const window = installDom();
const { cloneElement, createElement, isValidElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const { NextIntlClientProvider } = await import('next-intl');
const { messagesFor } = await import(stub('next-intl-server.mjs'));
const { setAir } = await import(stub('air-journey.mjs'));
const { AirProvider } = await import('../src/components/AirProvider.tsx');
const parser = new window.DOMParser();

/** The namespaces app/[locale] pages read, from src/i18n/request.ts. */
const NAMESPACES = ['home', 'pricing', 'docs', 'security', 'selfHosting', 'about', 'blog', 'compare', 'connect', 'forFounders'];

/** Await every async component in a tree, as the server does before it writes HTML. */
async function settle(node) {
  if (Array.isArray(node)) return Promise.all(node.map(settle));
  if (!isValidElement(node)) return node;
  if (node.type?.constructor?.name === 'AsyncFunction') return settle(await node.type(node.props));
  const { children } = node.props;
  if (children === undefined || typeof children === 'function') return node;
  const settled = await settle(children);
  return Array.isArray(settled) ? cloneElement(node, undefined, ...settled) : cloneElement(node, undefined, settled);
}

/** An element as static HTML, inside the messages and the design every marketing page has. */
export async function renderHtml(element, locale, { air = false } = {}) {
  const messages = Object.fromEntries(NAMESPACES.map((namespace) => [namespace, messagesFor(locale, namespace)]));
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, { locale, messages, timeZone: 'Europe/Oslo' },
      createElement(AirProvider, { air, measure: false }, await settle(element))),
  );
}

const props = (params) => ({ params: Promise.resolve(params), searchParams: Promise.resolve({}) });

const APP = new URL('../app/[locale]/', import.meta.url);
/** Every page under app/[locale] with the segments of its address, which leave out route groups: "(catalogue)". */
const PAGES = readdirSync(APP, { recursive: true })
  .filter((file) => /(^|\/)page\.(js|jsx|tsx)$/.test(file))
  .map((file) => ({ file, segments: file.split('/').slice(0, -1).filter((part) => !part.startsWith('(')) }));
const isDynamic = (part) => part.startsWith('[');

/** The metadata of a public address, "/connect/qq", without rendering the page. */
export async function metadataAt(locale, address) {
  const parts = address.split('/').filter(Boolean);
  const [match] = PAGES
    .filter(({ segments }) => segments.length === parts.length && segments.every((part, i) => isDynamic(part) || part === parts[i]))
    // A page of its own, connect/caldav, before the pattern it also fits, connect/[provider].
    .sort((a, b) => a.segments.filter(isDynamic).length - b.segments.filter(isDynamic).length);
  if (!match) throw new Error(`no page under app/[locale] answers ${address || '/'}`);
  const page = await import(new URL(match.file, APP).href);
  const dynamic = match.segments.flatMap((part, i) => (isDynamic(part) ? [[part.slice(1, -1), parts[i]]] : []));
  return page.generateMetadata ? page.generateMetadata(props({ locale, ...Object.fromEntries(dynamic) })) : page.metadata;
}

/** The document, its structured data and its metadata for one route. '' is the home page. */
export async function renderRoute(route, params, { air = false } = {}) {
  setAir(air);
  const [file] = ['page.js', 'page.tsx']
    .map((name) => new URL(`../app/[locale]/${route ? `${route}/` : ''}${name}`, import.meta.url)).filter(existsSync);
  const page = await import(file.href);
  const html = await renderHtml(await page.default(props(params)), params.locale, { air });
  const document = parser.parseFromString(html, 'text/html');
  return {
    html,
    document,
    jsonLd: [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => JSON.parse(s.textContent)),
    metadata: page.generateMetadata ? await page.generateMetadata(props(params)) : null,
  };
}
