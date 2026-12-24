/**
 * Counting time only while gold (XAUUSD, the one symbol offered) trades.
 *
 * The broker's server clock is UTC+2, or UTC+3 while US daylight saving is in
 * force. Bars open on server weekdays from 01:00 up to 24:00: an hour's halt
 * every night and nothing on the server's Saturday and Sunday. This is the rule
 * of `railway-gateway/src/cycle/market-hours.ts`, whose gate starts a minute
 * later (it decides when to collect, not when a bar opens). The test checks the
 * two against each other. Holidays are in neither.
 *
 * @module components/charts/drawing/engine/marketTime
 */

const HOUR = 3600;
const DAY = 24 * HOUR;
/** Server time of day the first bar opens. */
const DAY_OPEN = HOUR;
const OPEN_PER_DAY = DAY - DAY_OPEN;
/** Unix day 0 was a Thursday: this many days after its week's Monday. */
const EPOCH_WEEKDAY = 3;

/** 00:00 UTC on the nth Sunday of a month (0 = January), unix seconds. */
function nthSunday(year: number, month: number, nth: number): number {
  const first = Date.UTC(year, month, 1) / 1000;
  const weekday = new Date(first * 1000).getUTCDay(); // 0 = Sunday
  return first + (((7 - weekday) % 7) + 7 * (nth - 1)) * DAY;
}

/** Seconds the server clock is ahead of UTC at this moment. */
function serverOffset(time: number): number {
  const year = new Date(time * 1000).getUTCFullYear();
  const daylight =
    nthSunday(year, 2, 2) <= time && time < nthSunday(year, 10, 1);
  return (daylight ? 3 : 2) * HOUR;
}

/** Seconds the market had been open, counted from a fixed moment long ago. */
function openClock(time: number): number {
  const server = time + serverOffset(time);
  const day = Math.floor(server / DAY);
  const week = Math.floor((day + EPOCH_WEEKDAY) / 7);
  const weekday = day + EPOCH_WEEKDAY - week * 7; // 0 = Monday
  const today =
    weekday < 5
      ? Math.max(0, server - day * DAY - DAY_OPEN) // under a day, so capped
      : 0;
  return (week * 5 + Math.min(weekday, 5)) * OPEN_PER_DAY + today;
}

/** The moment `openClock` reads `count`; a reopening, not the close before it. */
function timeOfOpenClock(count: number): number {
  const openDay = Math.floor(count / OPEN_PER_DAY);
  const week = Math.floor(openDay / 5);
  const day = week * 7 + (openDay - week * 5) - EPOCH_WEEKDAY;
  const server = day * DAY + DAY_OPEN + (count - openDay * OPEN_PER_DAY);
  // the clock changes on a Sunday, when nothing opens
  const summer = server - 3 * HOUR;
  return serverOffset(summer) === 3 * HOUR ? summer : server - 2 * HOUR;
}

/** Seconds of trading from one moment to another; negative going back. */
export function openSecondsBetween(from: number, to: number): number {
  return openClock(to) - openClock(from);
}

/** The moment that many seconds of trading after (or before) another. */
export function addOpenSeconds(from: number, seconds: number): number {
  return timeOfOpenClock(openClock(from) + seconds);
}
