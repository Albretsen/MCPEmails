export const reviewCopy = {
  "en": {
    "fields": {
      "all_day": "All day (end date excluded)",
      "weekdays": "Weekdays",
      "until": "Through",
      "exclude_dates": "Skipped dates",
      "exclude_norwegian_holidays": "Skip Norwegian public holidays",
      "future": "This and following occurrences",
      "recurrence_text": "Repeat rule"
    },
    "overlap": "Conflicting times",
    "clear": "No conflicts found",
    "checked": "Calendars checked",
    "partial": "Only the first 31 days were checked. Later occurrences may overlap.",
    "affected": "Affected occurrences"
  },
  "nb": {
    "fields": {
      "all_day": "Hele dagen (sluttdato ikke inkludert)",
      "weekdays": "Ukedager",
      "until": "Til og med",
      "exclude_dates": "Utelatte datoer",
      "exclude_norwegian_holidays": "Hopp over norske helligdager",
      "future": "Denne og senere forekomster",
      "recurrence_text": "Gjentakelsesregel"
    },
    "overlap": "Tidskonflikter",
    "clear": "Ingen konflikter funnet",
    "checked": "Kalendere sjekket",
    "partial": "Bare de første 31 dagene ble sjekket. Senere forekomster kan overlappe.",
    "affected": "Berørte forekomster"
  },
  "es": {
    "fields": {
      "all_day": "Todo el día (fecha final excluida)",
      "weekdays": "Días de la semana",
      "until": "Hasta",
      "exclude_dates": "Fechas omitidas",
      "exclude_norwegian_holidays": "Omitir festivos noruegos",
      "future": "Esta y las siguientes repeticiones",
      "recurrence_text": "Regla de repetición"
    },
    "overlap": "Conflictos de horario",
    "clear": "Sin conflictos",
    "checked": "Calendarios revisados",
    "partial": "Solo se comprobaron los primeros 31 días. Puede haber conflictos posteriores.",
    "affected": "Repeticiones afectadas"
  },
  "fr": {
    "fields": {
      "all_day": "Journée entière (date de fin exclue)",
      "weekdays": "Jours",
      "until": "Jusqu’au",
      "exclude_dates": "Dates exclues",
      "exclude_norwegian_holidays": "Ignorer les jours fériés norvégiens",
      "future": "Cette occurrence et les suivantes",
      "recurrence_text": "Règle de récurrence"
    },
    "overlap": "Conflits horaires",
    "clear": "Aucun conflit détecté",
    "checked": "Agendas vérifiés",
    "partial": "Seuls les 31 premiers jours ont été vérifiés. Des conflits ultérieurs sont possibles.",
    "affected": "Occurrences concernées"
  },
  "de": {
    "fields": {
      "all_day": "Ganztägig (Enddatum ausgeschlossen)",
      "weekdays": "Wochentage",
      "until": "Bis einschließlich",
      "exclude_dates": "Ausgelassene Tage",
      "exclude_norwegian_holidays": "Norwegische Feiertage überspringen",
      "future": "Dieser und folgende Termine",
      "recurrence_text": "Wiederholungsregel"
    },
    "overlap": "Terminkonflikte",
    "clear": "Keine Konflikte gefunden",
    "checked": "Geprüfte Kalender",
    "partial": "Nur die ersten 31 Tage wurden geprüft. Spätere Termine können sich überschneiden.",
    "affected": "Betroffene Termine"
  }
};

export function formatReviewTime(value, zone, locale) {
  // An all-day date has no time zone. Turning it into UTC would move it
  // to the previous day in western time zones.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  return new Intl.DateTimeFormat(locale, {
    timeZone: zone, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    second: '2-digit', timeZoneName: 'shortOffset',
  }).format(new Date(value));
}
