'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { usePageTheme } from '../usePageTheme';
import { Icon } from '../Primitives';

const icons = {
  'sign-in': 'shield',
  billing: 'invoice',
  workspace: 'users',
  danger: 'alert-triangle',
  internal: 'settings',
};

function SectionIcon({ id }) {
  if (id === 'appearance') return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      <circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 0 0 18Z" fill="currentColor" />
    </svg>
  );
  if (icons[id]) return <Icon name={icons[id]} size={17} />;
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75">
      {id === 'language'
        ? <><circle cx="12" cy="12" r="10" /><ellipse cx="12" cy="12" rx="4" ry="10" /><path d="M2 12h20" /></>
        : <><circle cx="12" cy="7" r="4" /><path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2" /></>}
    </svg>
  );
}

export function DarkModeSwitch() {
  const t = useTranslations('dashboardChrome.app');
  const [dark, chooseTheme] = usePageTheme();

  return (
    <button type="button" role="switch" aria-checked={dark} className="preferences-theme" onClick={() => chooseTheme(!dark)}>
      {t('darkModeLabel')}
      <span aria-hidden="true" />
    </button>
  );
}

function watchHash(update) {
  window.addEventListener('hashchange', update);
  return () => window.removeEventListener('hashchange', update);
}

// Other dashboard pages also link directly to individual controls inside forms.
function readSection() {
  const hash = window.location.hash.slice(1);
  const owner = document.getElementById(hash)?.closest('[data-preferences-section]');
  if (owner) return owner.dataset.preferencesSection;
  if (hash === 'sign-in-methods') return 'sign-in';
  if (hash === 'cloud-storage') return 'workspace';
  return hash.replace(/^settings-/, '');
}

export default function AirSettings({ sections, title, initialSection }) {
  const page = useRef(null);
  const requested = useSyncExternalStore(watchHash, readSection, () => '');
  const active = sections.find(section => section.id === requested)?.id
    ?? sections.find(section => section.id === initialSection)?.id
    ?? sections[0]?.id;

  useEffect(() => {
    const target = document.getElementById(window.location.hash.slice(1));
    const panel = document.getElementById('settings-' + active);
    if (target && target !== panel && panel?.contains(target)) {
      target.scrollIntoView?.({ block: 'nearest' });
    } else {
      page.current.scrollTop = 0;
    }
  }, [active]);

  return (
    <div className="page air-preferences" ref={page}>
      <div className="preferences-layout">
        <header className="preferences-header">
          <h1 className="page-title">{title}</h1>
        </header>
        <nav aria-label={title} className="preferences-nav">
          {sections.map(({ id, label }) => (
            <a key={id} href={'#settings-' + id} aria-current={active === id ? 'page' : undefined}>
              <span aria-hidden="true"><SectionIcon id={id} /></span>
              {label}
            </a>
          ))}
          <select
            aria-label={title}
            value={active}
            onChange={event => { window.location.hash = 'settings-' + event.target.value; }}
          >
            {sections.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </nav>
        {sections.map(({ id, label, content }) => (
          <section
            key={id}
            id={'settings-' + id}
            data-preferences-section={id}
            aria-labelledby={'preferences-heading-' + id}
            hidden={active !== id}
          >
            <h2 id={'preferences-heading-' + id}>{label}</h2>
            {content}
          </section>
        ))}
      </div>
    </div>
  );
}
