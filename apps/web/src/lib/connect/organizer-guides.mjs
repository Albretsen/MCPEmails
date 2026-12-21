const providers = {
  icloud: 'icloud',
  fastmail: 'fastmail',
  outlook: 'outlook',
  office365: 'outlook',
  gmail: 'google',
  'google-workspace': 'google',
  yahoo: 'yahoo',
};

const labels = {
  en: ['Separate setup guides', 'Calendar', 'Contacts'],
  nb: ['Egne oppsettveiledninger', 'Kalender', 'Kontakter'],
  es: ['Guías de configuración independiente', 'Calendario', 'Contactos'],
  fr: ['Guides de configuration distincts', 'Calendrier', 'Contacts'],
};

export function organizerGuides(slug, locale) {
  const provider = providers[slug];
  if (!provider || !labels[locale]) return null;
  const [intro, calendar, contacts] = labels[locale];
  return {
    intro,
    links: [
      ...(provider === 'yahoo' ? [] : [{ href: `/connect/${provider}/calendar`, label: calendar }]),
      { href: `/connect/${provider}/contacts`, label: contacts },
    ],
  };
}
