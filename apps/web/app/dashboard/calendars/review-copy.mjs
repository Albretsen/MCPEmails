export const reviewCopy = {
  "en": {
    "scope": {"occurrence": "Only this occurrence", "series": "Entire series", "following": "This and all following occurrences", "details": "Recurrence details"},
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
    "scope": {"occurrence": "Bare denne forekomsten", "series": "Hele serien", "following": "Denne og alle påfølgende forekomster", "details": "Gjentakelsesdetaljer"},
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
    "scope": {"occurrence": "Solo esta fecha", "series": "Toda la serie", "following": "Esta fecha y todas las siguientes", "details": "Detalles de repetición"},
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
    "scope": {"occurrence": "Cette occurrence uniquement", "series": "Toute la série", "following": "Cette occurrence et toutes les suivantes", "details": "Détails de la répétition"},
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
    "scope": {"occurrence": "Nur dieser Termin", "series": "Gesamte Serie", "following": "Dieser und alle folgenden Termine", "details": "Seriendetails"},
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
  },
  "zh": {
    "scope": {"occurrence": "仅这一次", "series": "整个系列", "following": "这一次及之后所有", "details": "重复详情"},
    "fields": {
      "all_day": "全天（不含结束日期）",
      "weekdays": "重复的星期",
      "until": "截止日期（含当天）",
      "exclude_dates": "跳过的日期",
      "exclude_norwegian_holidays": "跳过挪威公共假日",
      "future": "这一次及之后",
      "recurrence_text": "重复规则"
    },
    "overlap": "时间冲突",
    "clear": "没有发现冲突",
    "checked": "已检查的日历",
    "partial": "只检查了前 31 天，之后的日程可能有冲突。",
    "affected": "受影响的日程"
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
