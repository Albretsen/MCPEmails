'use client';
import {Sk} from '../../../components/dashboard/Skeletons';
import {useAppLocale} from '../../../components/i18n/AppLocaleProvider';
import {directoryCopy} from './directory-copy.mjs';

export default function ContactSkeleton() {
  const t=directoryCopy(useAppLocale()?.locale);
  return <main className="page contact-page" aria-busy="true" aria-label={t.loading}>
    <div className="ct-wrap">
      <div className="page-header"><h1 className="page-title">{t.contacts}</h1><Sk w={150} h={40}/></div>
      <Sk h={78}/>
      <div className="book-filters"><Sk h={40}/></div>
      <div className="book-list ct-card">
        <div className="book-toolbar">{t.loading}</div>
        {Array.from({length:5},(_,i)=><div className="book-row" key={i}><Sk w={34} h={34} className="sk-circle"/><Sk w="32%" h={12}/></div>)}
      </div>
    </div>
  </main>;
}
