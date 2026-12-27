import { NewsletterNotFound } from '../../../components/newsletters/NotFound';

export const metadata = {
  title: 'Page unavailable',
  robots: { index: false, follow: false },
};

export default function NewsletterNotFoundPage() {
  return <NewsletterNotFound />;
}
