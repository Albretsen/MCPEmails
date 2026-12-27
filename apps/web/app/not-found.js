import { NotFoundPage } from '../components/errors/ErrorPages';

export const metadata = {
  title: '404 – Page not found',
  description: 'The page you are looking for does not exist.',
};

/**
 * app/not-found.js
 *
 * Rendered whenever Next.js cannot match a route, or when a Server Component
 * calls `notFound()`. A Server Component, so it can carry the metadata; the
 * page itself is a Client Component, because the visitor's language is only
 * known in the browser (NotFoundPage also sets the tab title in it).
 *
 * CSS is available from the root layout (theme.css, colors_and_type.css,
 * marketing.css).
 */
export default function NotFound() {
  return <NotFoundPage />;
}
