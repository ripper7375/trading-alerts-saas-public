/**
 * The daily 09:00 ICT cutoff -> 10:00 ICT activation batch (Milestone 6a).
 *
 * A manual remittance (USDT, Wise, Skrill) submitted at or before 09:00:00 Asia/Bangkok joins the
 * 10:00 batch of that same Bangkok day; a later one joins the next day's. The batch is a queue for
 * the admin: nothing is confirmed or unlocked by the clock (the Step-Up confirm still does that).
 *
 * Bangkok has no daylight saving time, so UTC+7 is a fixed offset. Pure: safe in the browser.
 */

export const ICT_TIME_ZONE = 'Asia/Bangkok';
export const ICT_OFFSET_HOURS = 7;
export const CUTOFF_HOUR_ICT = 9;
export const ACTIVATION_HOUR_ICT = 10;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const ICT_OFFSET_MS = ICT_OFFSET_HOURS * HOUR_MS;

/** The Bangkok calendar day of an instant, as `YYYY-MM-DD`. */
export function ictDateOf(instant: Date): string {
  return new Date(instant.getTime() + ICT_OFFSET_MS).toISOString().slice(0, 10);
}

/** The activation batch (a UTC instant, 03:00Z) a submission made at `submittedAt` belongs to. */
export function computeIctCutoffBatch(submittedAt: Date): Date {
  const time = submittedAt.getTime();
  if (Number.isNaN(time)) {
    throw new RangeError('submittedAt is not a valid date');
  }
  // the instant shifted so that its UTC fields read as Bangkok wall-clock time
  const wall = time + ICT_OFFSET_MS;
  const dayStart = Math.floor(wall / DAY_MS) * DAY_MS;
  const day =
    wall - dayStart <= CUTOFF_HOUR_ICT * HOUR_MS ? dayStart : dayStart + DAY_MS;
  return new Date(day + ACTIVATION_HOUR_ICT * HOUR_MS - ICT_OFFSET_MS);
}
