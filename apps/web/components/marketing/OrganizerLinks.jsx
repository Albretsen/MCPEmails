import { Link } from '@/i18n/navigation';

const copy = {
  en: ['Calendar', ' and ', 'Contacts', ' are in preview. Connecting email grants access to neither.'],
  nb: ['Kalender', ' og ', 'Kontakter', ' vises som en forhåndsvisning. E-posttilgang gir ikke tilgang til disse tjenestene.'],
  es: ['Calendario', ' y ', 'Contactos', ' están en vista previa. Conectar el correo no da acceso a estos servicios.'],
  fr: ['Calendrier', ' et ', 'Contacts', ' sont en aperçu. La connexion à la messagerie ne donne pas accès à ces services.'],
};

export default function OrganizerLinks({ locale, className }) {
  if (!copy[locale]) return null;
  const [calendar, join, contacts, detail] = copy[locale];
  return (
    <p className={className} style={{ marginTop: 12 }}>
      <Link href="/calendar" style={{ textDecoration: 'underline' }}>{calendar}</Link>
      {join}
      <Link href="/contacts" style={{ textDecoration: 'underline' }}>{contacts}</Link>
      {detail}
    </p>
  );
}
