import {
  TOP_UP_ROW_KEYS,
  PRO_COUNTDOWN_SNAPSHOT_KEYS,
  isActiveSnapshot,
  type ProCountdownSnapshot,
} from '@/lib/billing/pro-countdown/types';

const none: ProCountdownSnapshot = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'NONE',
  endsAt: null,
  expiringAt: null,
  accessEndsAt: null,
};

const active: ProCountdownSnapshot = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'ACTIVE',
  endsAt: '2027-04-08T18:00:00.000Z',
  expiringAt: '2027-04-05T18:00:00.000Z',
  accessEndsAt: '2027-04-08T18:50:00.000Z',
};

describe('pro-countdown types', () => {
  it('isActiveSnapshot is true only for an ACTIVE snapshot', () => {
    expect(isActiveSnapshot(active)).toBe(true);
    expect(isActiveSnapshot(none)).toBe(false);
    expect(isActiveSnapshot(null)).toBe(false);
    expect(isActiveSnapshot(undefined)).toBe(false);
  });

  it('the top-up row key list is the three allowed keys', () => {
    expect([...TOP_UP_ROW_KEYS]).toEqual([
      'redeemedAt',
      'dayCount',
      'codeLast4',
    ]);
  });

  it('the snapshot key list is the six contract keys', () => {
    expect([...PRO_COUNTDOWN_SNAPSHOT_KEYS]).toEqual([
      'version',
      'serverNow',
      'state',
      'endsAt',
      'expiringAt',
      'accessEndsAt',
    ]);
  });
});
