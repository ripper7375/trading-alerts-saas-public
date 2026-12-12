/**
 * When the automatic private offer goes out: the 2nd and the 17th of every month at 05:00 UTC
 * (12:00 in Thailand, 13:00 in Malaysia). The same days are in vercel.json; a test keeps the two
 * together. Import-free, so the admin page can show the next date.
 *
 * @module lib/offers/auto-schedule
 */

/** Days of the month (UTC) on which the automatic send runs. */
export const AUTO_SEND_DAYS: readonly number[] = [2, 17];

/** Hour of the day (UTC) of the run. */
export const AUTO_SEND_HOUR_UTC = 5;

/** The cron expression for these days, as vercel.json carries it. */
export const AUTO_SEND_CRON = `0 ${AUTO_SEND_HOUR_UTC} ${AUTO_SEND_DAYS.join(',')} * *`;

/** The first run strictly after `now`. */
export function nextAutoRun(now: Date): Date {
  for (let monthOffset = 0; monthOffset < 3; monthOffset += 1) {
    for (const day of AUTO_SEND_DAYS) {
      const run = new Date(
        Date.UTC(
          now.getUTCFullYear(),
          now.getUTCMonth() + monthOffset,
          day,
          AUTO_SEND_HOUR_UTC
        )
      );
      if (run.getTime() > now.getTime()) return run;
    }
  }
  // unreachable: the next month always has a run
  throw new Error('No automatic run found');
}
