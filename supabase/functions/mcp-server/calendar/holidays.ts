import { Temporal } from "npm:@js-temporal/polyfill@0.5.1";

// Norwegian national holidays in local civil dates. Christmas Eve is not a
// full public holiday. Movable dates use Gregorian Meeus/Jones/Butcher Easter.
export function norwayHolidays(year: number): string[] {
  const floor = Math.floor;
  const a = year % 19, b = floor(year / 100), c = year % 100;
  const h =
    (19 * a + b - floor(b / 4) - floor((b - floor((b + 8) / 25) + 1) / 3) +
      15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * floor(c / 4) - h - c % 4) % 7;
  const n = h + l - 7 * floor((a + 11 * h + 22 * l) / 451) + 114;
  const easter = Temporal.PlainDate.from({
    year,
    month: floor(n / 31),
    day: n % 31 + 1,
  });
  const dates = ["01-01", "05-01", "05-17", "12-25", "12-26"].map((d) =>
    year + "-" + d
  );
  for (const days of [-3, -2, 0, 1, 39, 49, 50]) {
    dates.push(easter.add({ days }).toString());
  }
  return [...new Set(dates)].sort();
}
