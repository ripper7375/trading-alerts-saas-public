/**
 * An agent's operating hours, in their own time zone.
 *
 * `operatingHoursJson` is `{ "mon": [["09:00","18:00"]], ... }`: a list of windows per weekday
 * (`sun` to `sat`), each `[start, end)` with `end` after `start` (`24:00` ends a day). A day that is
 * absent or empty is closed, and so is a date in `holidaysJson` (`YYYY-MM-DD`). Anything that cannot
 * be read as this shape is closed too; an agent who takes orders at any hour sets
 * `acceptsOffHours` instead. Pure: no database.
 *
 * The web app's country page uses a copy of the SHARED block (lib/remittance/hours.ts);
 * __tests__/lib/remittance/twins.test.ts fails on any difference.
 *
 * @module remittance/remittance-hours
 */

// SHARED-BEGIN (byte-identical in lib/remittance/hours.ts and money-service/src/remittance)

export const WEEKDAY_KEYS = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
] as const;

export type WeekdayKey = (typeof WEEKDAY_KEYS)[number];

export type OperatingHours = Partial<
  Record<WeekdayKey, Array<[string, string]>>
>;

/** `HH:mm` from 00:00 to 23:59, and 24:00 as an end. */
export const CLOCK_TIME = /^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/;

const minutesOf = (clock: string): number =>
  Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

interface LocalTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

function localTime(at: Date, timezone: string): LocalTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
  };
}

const dateKey = ({ year, month, day }: LocalTime): string =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

/** Closed unless `at` is inside a window of that local weekday and it is not a holiday. */
export function isWithinOperatingHours(
  hours: unknown,
  holidays: unknown,
  timezone: string,
  at: Date
): boolean {
  try {
    const local = localTime(at, timezone);
    if (Array.isArray(holidays) && holidays.includes(dateKey(local))) {
      return false;
    }
    const weekday = new Date(
      Date.UTC(local.year, local.month - 1, local.day)
    ).getUTCDay();
    const windows = (hours as OperatingHours)[WEEKDAY_KEYS[weekday]!];
    if (!Array.isArray(windows)) return false;
    const now = local.hour * 60 + local.minute;
    return windows.some((window) => {
      const [start, end] = window;
      return (
        CLOCK_TIME.test(start) &&
        CLOCK_TIME.test(end) &&
        now >= minutesOf(start) &&
        now < minutesOf(end)
      );
    });
  } catch {
    return false;
  }
}

/** The instant `timezone` shows as midnight on the given local date. */
function instantOfLocalMidnight(
  year: number,
  month: number,
  day: number,
  timezone: string
): Date {
  const wanted = Date.UTC(year, month - 1, day);
  let instant = wanted;
  // Twice, so that a clock change between the guess and the answer is followed.
  for (let pass = 0; pass < 2; pass += 1) {
    const shown = localTime(new Date(instant), timezone);
    const offset =
      Date.UTC(
        shown.year,
        shown.month - 1,
        shown.day,
        shown.hour,
        shown.minute
      ) - instant;
    instant = wanted - offset;
  }
  return new Date(instant);
}

/** The start of the local day and month that contain `at` (receiving limits reset there). */
export function localDayAndMonthStart(
  at: Date,
  timezone: string
): { dayStart: Date; monthStart: Date } {
  const local = localTime(at, timezone);
  return {
    dayStart: instantOfLocalMidnight(
      local.year,
      local.month,
      local.day,
      timezone
    ),
    monthStart: instantOfLocalMidnight(local.year, local.month, 1, timezone),
  };
}

// SHARED-END
