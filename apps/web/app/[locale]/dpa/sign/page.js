import { notFound } from 'next/navigation';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { requireLocale } from '@/i18n/require-locale';
import { Nav, Footer } from '../../../../components/marketing/Sections';
import { DPA_PDF_PATH, DPA_VERSION, dpaPageCopy } from '../content.mjs';
import { signingMode, signingPath } from './config.mjs';
import { signingCopy } from './copy.mjs';
import Signing from './Signing';
import './sign.css';

export async function generateMetadata({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  return { title: dpaPageCopy(locale).meta.title, robots: { index: false, follow: false } };
}

export default async function SignPage({ params }) {
  const { locale } = await params;
  requireLocale(locale);
  setRequestLocale(locale);
  const mode = signingMode();
  if (mode === 'off') notFound();
  const path = signingPath(locale);
  const copy = signingCopy(locale);
  const agreement = dpaPageCopy(locale);
  const privacy = await getTranslations({ locale, namespace: 'privacy' });
  const privacyPath = (locale === 'en' ? '' : '/' + locale) + '/privacy#dpa-signing';
  return (
    <>
      <Nav authRedirect={path} />
      <main className="dpa-sign">
        <header>
          <a href={DPA_PDF_PATH} target="_blank" rel="noopener noreferrer">
            {agreement.meta.title} · {DPA_VERSION} (PDF)
          </a>
          <h1>{copy[mode]}</h1>
          <p>{copy.applies}</p>
          <a href={privacyPath} target="_blank" rel="noopener noreferrer">{privacy('meta.title')}</a>
        </header>
        <Signing copy={copy} version={DPA_VERSION} mode={mode} path={path} locale={locale} />
        <p className="dpa-sign-contact">
          {copy.other} <a href="mailto:privacy@mcpemails.com">privacy@mcpemails.com</a>
        </p>
      </main>
      <Footer />
    </>
  );
}
