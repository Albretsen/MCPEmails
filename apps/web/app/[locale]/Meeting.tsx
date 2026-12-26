import type { Locale } from '@/i18n/routing';
import { organizerLocales } from '@/lib/organizer/routes.mjs';
import { meeting } from './meeting-copy';
import s from './meeting.module.css';

export default function Meeting({ locale }: { locale: Locale }) {
  const t = meeting[locale];
  // The two pages exist only in these languages; the others link the English ones.
  const prefix = locale !== 'en' && organizerLocales.includes(locale) ? '/' + locale : '';
  return (
    <section className={s.meeting}>
      <div>
        <h2>{t.title}</h2>
        <p>{t.access}</p>
        <div className={s.links}>
          <a href={prefix + '/calendar'}>{t.calendar} →</a>
          <a href={prefix + '/contacts'}>{t.contacts} →</a>
        </div>
      </div>
      <figure className={s.exchange}>
        <blockquote>{t.prompt}</blockquote>
        <figcaption>{t.reply}</figcaption>
      </figure>
    </section>
  );
}
