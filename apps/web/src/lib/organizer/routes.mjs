export const organizerLocales = ['en', 'nb', 'es', 'fr'];
export const organizerPaths = [
  '/calendar', '/contacts', '/connect/caldav', '/connect/carddav', '/connect/yahoo/contacts',
  ...['icloud', 'outlook', 'google', 'fastmail', 'nextcloud'].flatMap(provider =>
    ['calendar', 'contacts'].map(feature => '/connect/' + provider + '/' + feature)),
];
