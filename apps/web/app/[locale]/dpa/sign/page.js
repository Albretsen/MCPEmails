import { notFound } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { requireLocale } from '@/i18n/require-locale';
import { Nav, Footer } from '../../../../components/marketing/Sections';
import { DPA_PDF_PATH, DPA_VERSION, dpaPageCopy } from '../content.mjs';
import { signingMode, signingTemplate } from './config.mjs';
import { signingCopy } from './copy.mjs';
import Preview from './Preview';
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
  const copy = signingCopy(locale);
  const template = signingTemplate();
  const agreement = dpaPageCopy(locale);
  return (
    <>
      <Nav />
      <main className="dpa-sign">
        <header>
          <a href={DPA_PDF_PATH} target="_blank" rel="noopener noreferrer">
            {agreement.meta.title} · {DPA_VERSION} (PDF)
          </a>
          <h1>{copy[mode]}</h1>
          <p>{copy.applies}</p>
        </header>
        {mode === 'preview' ? (
          <Preview copy={copy} version={DPA_VERSION} pdf={DPA_PDF_PATH} />
        ) : (
          <div className="dpa-sign-panel">
            <p>{copy.handoff}</p>
            <a className="dpa-sign-primary" href={template.href} rel="noreferrer noopener">
              {copy.proceed} · {template.hostname} ↗
            </a>
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}
