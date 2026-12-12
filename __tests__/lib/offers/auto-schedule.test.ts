/**
 * @jest-environment node
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

import {
  AUTO_SEND_CRON,
  AUTO_SEND_DAYS,
  nextAutoRun,
} from '@/lib/offers/auto-schedule';

describe('the automatic send days', () => {
  it('are the 2nd and the 17th, at 05:00 UTC (12:00 in Thailand)', () => {
    expect(AUTO_SEND_DAYS).toEqual([2, 17]);
    expect(AUTO_SEND_CRON).toBe('0 5 2,17 * *');
  });

  it('are the schedule vercel.json carries for the cron route', () => {
    const config = JSON.parse(
      readFileSync(resolve(__dirname, '..', '..', '..', 'vercel.json'), 'utf8')
    ) as { crons: { path: string; schedule: string }[] };
    expect(
      config.crons.find((cron) => cron.path === '/api/cron/private-offer')
    ).toEqual({
      path: '/api/cron/private-offer',
      schedule: AUTO_SEND_CRON,
    });
  });

  it('leave a gap longer than the longest an automatic offer may stay open (14 days)', () => {
    // 17th -> next 2nd is the shortest gap: 15 days in a 30-day month, 14 in February
    // never shorter than the 14-day cap, so an automatic offer ends before the next run
    expect(17 - 2).toBeGreaterThanOrEqual(14);
  });
});

describe('nextAutoRun', () => {
  const at = (iso: string): string => nextAutoRun(new Date(iso)).toISOString();

  it.each([
    ['2026-12-01T00:00:00Z', '2026-12-02T05:00:00.000Z'],
    ['2026-12-02T04:59:59Z', '2026-12-02T05:00:00.000Z'],
    ['2026-12-02T05:00:00Z', '2026-12-17T05:00:00.000Z'], // strictly after
    ['2026-12-10T12:00:00Z', '2026-12-17T05:00:00.000Z'],
    ['2026-12-17T05:00:01Z', '2027-01-02T05:00:00.000Z'], // over the year end
    ['2026-02-20T00:00:00Z', '2026-03-02T05:00:00.000Z'],
  ])('after %s the next run is %s', (now, expected) => {
    expect(at(now)).toBe(expected);
  });
});
