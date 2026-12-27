/** Times as the pages and the emails write them: always with weekday, year and zone. Pure. */

export function zoneName(zone, template = '{city} time') {
  if (!zone || zone === 'UTC' || zone === 'Etc/UTC') return 'UTC';
  const city = zone.split('/').pop().replace(/_/g, ' ');
  return template.replace('{city}', city);
}

function format(iso, zone, locale, options) {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { timeZone: zone, hourCycle: 'h23', ...options }).format(at);
}

/** `09:00` */
export function clock(iso, zone, locale = 'en-GB') {
  return format(iso, zone, locale, { hour: '2-digit', minute: '2-digit' });
}

/** `8 January` */
export function day(iso, zone, locale = 'en-GB') {
  return format(iso, zone, locale, { day: 'numeric', month: 'long' });
}

/** `Friday 8 January 2027, 09:00 Oslo time` */
export function when(iso, zone, locale = 'en-GB', template) {
  const date = format(iso, zone, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(/^(\p{L}+),/u, '$1');
  return date ? `${date}, ${clock(iso, zone, locale)} ${zoneName(zone, template)}` : '';
}

export function number(value, locale = 'en-GB') {
  return new Intl.NumberFormat(locale === 'en-GB' ? 'en-US' : locale).format(value);
}
