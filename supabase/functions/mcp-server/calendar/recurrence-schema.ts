export const weekdays = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"];
export const weekdayNames = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];
export const frequencyNames = ["daily", "weekly", "monthly", "yearly"] as const;
export const datePattern = "^\\d{4}-\\d{2}-\\d{2}$";
const date = { type: "string", pattern: datePattern };
export const recurrenceSchema = {
  weekdays: {
    type: "array",
    items: { type: "string", enum: weekdays },
    minItems: 1,
    maxItems: 7,
    uniqueItems: true,
    description:
      "Weekly pattern in the chosen time zone. Start must be one of these weekdays.",
  },
  until: {
    ...date,
    description: "Inclusive last local date instead of count.",
  },
  exclude_dates: {
    type: "array",
    items: date,
    minItems: 1,
    maxItems: 365,
    uniqueItems: true,
    description:
      "Explicit local dates to skip, including holidays. Google and CalDAV. Skips do not extend count.",
  },
  exclude_norwegian_holidays: {
    type: "boolean",
    description:
      "Skip matching Norwegian public holidays within this finite series.",
  },
  recurrence_text: {
    type: "string",
    minLength: 1,
    maxLength: 180,
    description:
      "Alternatively use e.g. every other Monday and Wednesday for 8 occurrences, every weekday until 2028-03-31, or monthly for 6 times. Convert other languages to structured fields.",
  },
};
export const eventRange = {
  all_day: {
    type: "boolean",
    description:
      "Use dates only, e.g. 2027-05-01 to 2027-05-02 for a single day. End is exclusive.",
  },
  start: {
    type: "string",
    description:
      "Inclusive ISO date-time with Z or numeric offset, or YYYY-MM-DD for all-day events.",
  },
  end: {
    type: "string",
    description:
      "Exclusive ISO date-time with Z or numeric offset, or YYYY-MM-DD for all-day events.",
  },
};
export const futureSchema = {
  type: "boolean",
  description:
    "Also change later instances of this bounded CalDAV series. Requires occurrence_id. Available for simple series without existing overrides.",
};
