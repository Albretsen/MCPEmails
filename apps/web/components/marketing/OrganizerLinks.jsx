import { Link } from '@/i18n/navigation';

const copy = {
  en: ['Calendar', ' and ', 'Contacts', ' each require separate permission from email. Availability depends on your workspace.'],
  nb: ['Kalender', ' og ', 'Kontakter', ' krever egne tillatelser i tillegg til e-posttilgang. Tilgjengeligheten avhenger av arbeidsområdet ditt.'],
  es: ['Calendario', ' y ', 'Contactos', ' requieren permisos independientes del correo. La disponibilidad depende de tu espacio de trabajo.'],
  fr: ['Calendrier', ' et ', 'Contacts', ' nécessitent des autorisations distinctes de celles de la messagerie. Leur disponibilité dépend de votre espace de travail.'],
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
