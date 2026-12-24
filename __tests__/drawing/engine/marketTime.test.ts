/**
 * Counting time only while gold trades: weekdays of the broker's server clock,
 * 01:00 to 24:00, the server being UTC+2, or UTC+3 during US daylight saving.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';

import {
  addOpenSeconds,
  openSecondsBetween,
} from '@/components/charts/drawing/engine/marketTime';

const M5 = 5 * 60;
const M15 = 15 * 60;

/** Unix seconds of a UTC moment, month 1-12. */
const utc = (
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0
): number => Date.UTC(year, month - 1, day, hour, minute) / 1000;

describe('the bar after a closure', () => {
  it('follows the daily halt in winter', () => {
    expect(addOpenSeconds(utc(2026, 12, 15, 21, 45), M15)).toBe(
      utc(2026, 12, 15, 23)
    );
  });

  it('follows the daily halt an hour earlier in US daylight saving', () => {
    expect(addOpenSeconds(utc(2026, 6, 16, 20, 45), M15)).toBe(
      utc(2026, 6, 16, 22)
    );
  });

  it('is on Sunday evening after the Friday close', () => {
    expect(addOpenSeconds(utc(2026, 12, 18, 21, 45), M15)).toBe(
      utc(2026, 12, 20, 23)
    );
  });

  it('counts a weekend the server clock changes over', () => {
    expect(addOpenSeconds(utc(2026, 10, 30, 20, 45), M15)).toBe(
      utc(2026, 11, 1, 23)
    );
  });
});

describe('counting back', () => {
  it('steps over the weekend to the Friday close', () => {
    expect(addOpenSeconds(utc(2026, 12, 20, 23), -M15)).toBe(
      utc(2026, 12, 18, 21, 45)
    );
  });
});

describe('the open time between two moments', () => {
  it('leaves the weekend out, in either direction', () => {
    const friday = utc(2026, 12, 18, 21, 45);
    const sunday = utc(2026, 12, 20, 23);

    expect(openSecondsBetween(friday, sunday)).toBe(M15);
    expect(openSecondsBetween(sunday, friday)).toBe(-M15);
  });

  it('gives a time inside a closure the same place as the reopening', () => {
    expect(
      openSecondsBetween(utc(2026, 12, 19, 12), utc(2026, 12, 20, 23))
    ).toBe(0);
  });
});

describe("the gateway's market-hours rule", () => {
  // Generated from the collector's own Python gate, minute by minute.
  const fixture = JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'railway-gateway/test/fixtures/market-hours-parity.json'
      ),
      'utf8'
    )
  ) as {
    rangeStart: number;
    rangeEnd: number;
    initialOpen: boolean;
    openFlips: number[];
  };

  it('agrees on every five-minute bar', () => {
    let open = fixture.initialOpen;
    let flip = 0;
    const disagreements: string[] = [];
    for (let time = fixture.rangeStart; time < fixture.rangeEnd; time += M5) {
      while (
        flip < fixture.openFlips.length &&
        fixture.openFlips[flip]! <= time
      ) {
        open = !open;
        flip += 1;
      }
      const counted = openSecondsBetween(time, time + M5) === M5;
      // The gate starts a cycle from 01:01; the first bar opens at 01:00.
      const dayOpeningBar = counted && !open && new Date(time * 1000);
      if (dayOpeningBar && [22, 23].includes(dayOpeningBar.getUTCHours())) {
        if (dayOpeningBar.getUTCMinutes() === 0) continue;
      }
      if (counted !== open && disagreements.length < 5) {
        disagreements.push(new Date(time * 1000).toISOString());
      }
    }

    expect(disagreements).toEqual([]);
  });
});
