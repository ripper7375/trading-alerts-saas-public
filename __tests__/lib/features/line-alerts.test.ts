/**
 * The switch for the line-alert controls. Production has no publisher of
 * `prices:*`, so an alert made today would never fire: the controls stay hidden
 * until the variable is set on purpose.
 */

import { afterEach, describe, expect, it } from '@jest/globals';

import { isLineAlertsEnabled } from '@/lib/features/line-alerts';

const VARIABLE = 'NEXT_PUBLIC_LINE_ALERTS_ENABLED';
const before = process.env[VARIABLE];

afterEach(() => {
  if (before === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = before;
});

describe('isLineAlertsEnabled', () => {
  it('is off when the variable is not set', () => {
    delete process.env[VARIABLE];

    expect(isLineAlertsEnabled()).toBe(false);
  });

  it('is on when the variable is exactly "true"', () => {
    process.env[VARIABLE] = 'true';

    expect(isLineAlertsEnabled()).toBe(true);
  });

  it.each(['', 'false', 'TRUE', '1', 'yes', ' true'])(
    'stays off for %j',
    (value) => {
      process.env[VARIABLE] = value;

      expect(isLineAlertsEnabled()).toBe(false);
    }
  );
});
