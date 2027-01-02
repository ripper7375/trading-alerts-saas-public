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

// ─── The confirmation deadline (money-service only; section 8.1) ──────────────

/** How many calendar dates ahead open time is looked for before the wall clock is used. */
const DEADLINE_HORIZON = 60;

/** The instant `timezone` shows as `minutes` after midnight on the given local date. */
function instantOfLocalTime(
  year: number,
  month: number,
  day: number,
  minutes: number,
  timezone: string
): number {
  const wanted = Date.UTC(year, month - 1, day, 0, minutes);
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
  return instant;
}

/** The milliseconds at which the agent's open time since `from` adds up to `needed`. */
function openTimeDeadline(
  from: number,
  needed: number,
  schedule: {
    operatingHoursJson: unknown;
    holidaysJson: unknown;
    timezone: string;
  }
): number | null {
  const { operatingHoursJson, holidaysJson, timezone } = schedule;
  const today = localTime(new Date(from), timezone);
  let remaining = needed;
  let cursor = from;
  for (let day = 0; day < DEADLINE_HORIZON; day += 1) {
    const date = new Date(
      Date.UTC(today.year, today.month - 1, today.day + day)
    );
    const local = {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: 0,
      minute: 0,
    };
    if (Array.isArray(holidaysJson) && holidaysJson.includes(dateKey(local))) {
      continue;
    }
    const windows = (operatingHoursJson as OperatingHours)[
      WEEKDAY_KEYS[date.getUTCDay()]!
    ];
    if (!Array.isArray(windows)) continue;
    const spans = windows
      .filter(([start, end]) => CLOCK_TIME.test(start) && CLOCK_TIME.test(end))
      .map(([start, end]) =>
        [start, end].map((clock) =>
          instantOfLocalTime(
            local.year,
            local.month,
            local.day,
            minutesOf(clock),
            timezone
          )
        )
      )
      .sort((a, b) => a[0]! - b[0]!);
    for (const [start, end] of spans) {
      // The cursor keeps overlapping windows from being counted twice.
      const open = Math.max(start!, cursor);
      if (end! <= open) continue;
      if (end! - open >= remaining) return open + remaining;
      remaining -= end! - open;
      cursor = end!;
    }
  }
  return null;
}

/**
 * When the agent must have answered a proof that arrived at `now`: `seconds` of their open time
 * later. An agent who takes orders at any hour is held to the wall clock, and so is a schedule that
 * cannot be read or never opens, so that no proof is left without a deadline.
 */
export function computeSlaDeadline(
  now: Date,
  schedule: {
    operatingHoursJson: unknown;
    holidaysJson: unknown;
    timezone: string;
    acceptsOffHours: boolean;
  },
  seconds: number
): Date {
  const wallClock = new Date(now.getTime() + seconds * 1000);
  if (schedule.acceptsOffHours) return wallClock;
  try {
    const at = openTimeDeadline(now.getTime(), seconds * 1000, schedule);
    return at === null ? wallClock : new Date(at);
  } catch {
    return wallClock;
  }
}
