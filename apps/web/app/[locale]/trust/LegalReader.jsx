import ReaderIndex from './ReaderIndex';
import { Children } from 'react';
import { getTranslations } from 'next-intl/server';
import { airJourney } from '@/lib/experiments/air-journey';

export async function TableScroll({ className, children }) {
  return <div className={className} tabIndex={(await airJourney()) ? 0 : undefined}>{children}</div>;
}

export function LegalSection({ id, title, children, className = 'legal-section' }) {
  return (
    <div className={className} id={id}>
      <h2>{title}</h2>
      {children}
    </div>
  );
}

// Each direct child is a LegalSection. Read the same translated titles and
// fragment IDs that appear in the document, including the English-only DPA.
export default async function LegalReader({ children, className = 'legal-body', lang, reader = false }) {
  const body = <div className={className} lang={lang}>{children}</div>;
  if (!reader && !(await airJourney())) {
    return <div className="container" style={{ maxWidth: 800 }}>{body}</div>;
  }

  const t = await getTranslations('blog.post');
  const label = t('toc');
  const links = (
    <ul lang={lang}>
      {Children.map(children, (section) => section && (
        <li key={section.props.id}>
          <a href={`#${section.props.id}`}>{section.props.title}</a>
        </li>
      ))}
    </ul>
  );
  if (reader) return (
    <div className="container reader-document">
      <ReaderIndex label={label}>{links}</ReaderIndex>
      {body}
    </div>
  );
  return (
    <div className="container legal-reader">
      <nav className="legal-index" aria-label={label}>
        <div className="legal-index-wide">
          <strong>{label}</strong>
          {links}
        </div>
        <details>
          <summary>{label}</summary>
          {links}
        </details>
      </nav>
      {body}
    </div>
  );
}
