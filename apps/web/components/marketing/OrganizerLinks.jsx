import { Link } from '@/i18n/navigation';

const copy = {
  en: ['Calendar', ' and ', 'Contacts', ' each require separate permission from email. Review changes to Google Calendar events without guests and search saved Google Contacts with read-only access.'],
  nb: ['Kalender', ' og ', 'Kontakter', ' krever egne tillatelser i tillegg til e-posttilgang. Du kan godkjenne endringer i Google Kalender for avtaler uten gjester og søke i Google-kontakter med lesetilgang.'],
  es: ['Calendario', ' y ', 'Contactos', ' requieren permisos independientes del correo. Puedes aprobar cambios en eventos sin invitados de Google Calendar y buscar en Contactos de Google en modo de solo lectura.'],
  fr: ['Calendrier', ' et ', 'Contacts', ' nécessitent des autorisations distinctes de celles de la messagerie. Validez les modifications d’événements sans invités dans Google Agenda et consultez Google Contacts en lecture seule.'],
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
