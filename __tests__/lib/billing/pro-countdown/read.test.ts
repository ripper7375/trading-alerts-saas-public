/**
 * @jest-environment node
 */
jest.mock('server-only', () => ({}));

const mockUserFind = jest.fn();
const mockSubFind = jest.fn();
const mockGrantFind = jest.fn();
const mockSlipFind = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFind(...a) },
    subscription: { findUnique: (...a: unknown[]) => mockSubFind(...a) },
    trialGrant: { findUnique: (...a: unknown[]) => mockGrantFind(...a) },
    transferOrder: { findFirst: (...a: unknown[]) => mockSlipFind(...a) },
  },
}));

const mockWarn = jest.fn();
jest.mock('@/lib/logger', () => ({
  logger: { warn: (...a: unknown[]) => mockWarn(...a) },
}));

import {
  PRO_COUNTDOWN_RATE_LIMIT,
  isProCountdownEnabled,
  isProCountdownPushEnabled,
  readProCountdownSnapshot,
} from '@/lib/billing/pro-countdown/read';

const NOW = new Date('2026-12-21T05:44:18.000Z');
const runningRow = {
  status: 'ACTIVE',
  billingProvider: 'RESELLER_CODE',
  dLocalPaymentId: null,
  stripeSubscriptionId: null,
  expiresAt: new Date('2027-04-08T18:00:00.000Z'),
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUserFind.mockResolvedValue({ tier: 'PRO' });
  mockSubFind.mockResolvedValue(runningRow);
  mockGrantFind.mockResolvedValue(null);
  mockSlipFind.mockResolvedValue(null);
});

describe('readProCountdownSnapshot', () => {
  it('reads only the allowlisted columns', async () => {
    await readProCountdownSnapshot('u1', NOW);
    expect(mockUserFind).toHaveBeenCalledWith({
      where: { id: 'u1' },
      select: { tier: true, trialStatus: true },
    });
    expect(mockSubFind).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      select: {
        status: true,
        billingProvider: true,
        dLocalPaymentId: true,
        stripeSubscriptionId: true,
        expiresAt: true,
      },
    });
  });

  it('returns the resolved snapshot using the supplied clock', async () => {
    await expect(readProCountdownSnapshot('u1', NOW)).resolves.toEqual({
      version: 1,
      serverNow: '2026-12-21T05:44:18.000Z',
      state: 'ACTIVE',
      endsAt: '2027-04-08T18:00:00.000Z',
      expiringAt: '2027-04-05T18:00:00.000Z',
      accessEndsAt: '2027-04-08T18:50:00.000Z',
    });
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it('logs one structured warning with the anomaly code only', async () => {
    mockSubFind.mockResolvedValue({ ...runningRow, status: 'CANCELED' });
    const snapshot = await readProCountdownSnapshot('u1', NOW);
    expect(snapshot.state).toBe('NONE');
    expect(mockWarn).toHaveBeenCalledTimes(1);
    expect(mockWarn).toHaveBeenCalledWith('[ProCountdown] anomaly', {
      anomaly: 'CODE_PLAN_NOT_ACTIVE',
    });
  });

  it('lets a database failure reject', async () => {
    mockUserFind.mockRejectedValue(new Error('db down'));
    await expect(readProCountdownSnapshot('u1')).rejects.toThrow();
  });
});

describe('isProCountdownEnabled', () => {
  const original = process.env['PRO_COUNTDOWN_ENABLED'];
  afterEach(() => {
    if (original === undefined) delete process.env['PRO_COUNTDOWN_ENABLED'];
    else process.env['PRO_COUNTDOWN_ENABLED'] = original;
  });

  it.each([
    [undefined, true],
    ['true', true],
    ['', true],
    ['FALSE', true],
    ['false', false],
  ])('with %p the meter is enabled: %p', (value, expected) => {
    if (value === undefined) delete process.env['PRO_COUNTDOWN_ENABLED'];
    else process.env['PRO_COUNTDOWN_ENABLED'] = value;
    expect(isProCountdownEnabled()).toBe(expected);
  });
});

it('the throttle constant is 30 per minute', () => {
  expect(PRO_COUNTDOWN_RATE_LIMIT).toEqual({
    limit: 30,
    windowSeconds: 60,
    prefix: 'ratelimit:pro-countdown',
  });
});

describe('isProCountdownPushEnabled', () => {
  const original = process.env['PRO_COUNTDOWN_PUSH_ENABLED'];
  afterEach(() => {
    if (original === undefined)
      delete process.env['PRO_COUNTDOWN_PUSH_ENABLED'];
    else process.env['PRO_COUNTDOWN_PUSH_ENABLED'] = original;
  });

  it.each([
    [undefined, true],
    ['true', true],
    ['', true],
    ['FALSE', true],
    ['false', false],
  ])('with %p the push is enabled: %p', (value, expected) => {
    if (value === undefined) delete process.env['PRO_COUNTDOWN_PUSH_ENABLED'];
    else process.env['PRO_COUNTDOWN_PUSH_ENABLED'] = value;
    expect(isProCountdownPushEnabled()).toBe(expected);
  });
});

describe('readProCountdownSnapshot for a free-sample trial (D-4)', () => {
  const sampleGrant = {
    path: 'sample_code',
    endsAt: new Date('2026-12-28T05:44:00.000Z'),
  };

  beforeEach(() => {
    mockUserFind.mockResolvedValue({ tier: 'PRO', trialStatus: 'ACTIVE' });
    mockSubFind.mockResolvedValue(null);
    mockGrantFind.mockResolvedValue(sampleGrant);
  });

  it('reads the grant and the slip in review with allowlisted columns', async () => {
    mockSlipFind.mockResolvedValue({
      submittedAt: new Date('2026-12-27T20:00:00.000Z'),
    });
    const snapshot = await readProCountdownSnapshot('u1', NOW);
    expect(snapshot.state).toBe('ACTIVE');
    expect(snapshot.endsAt).toBe('2026-12-28T05:44:00.000Z');
    expect(snapshot.accessEndsAt).toBe('2026-12-28T20:10:00.000Z');
    expect(mockGrantFind).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      select: { path: true, endsAt: true },
    });
    expect(mockSlipFind).toHaveBeenCalledWith({
      where: {
        userId: 'u1',
        status: 'PENDING_REVIEW',
        submittedAt: { not: null },
      },
      orderBy: { submittedAt: 'desc' },
      select: { submittedAt: true },
    });
    expect(mockWarn).not.toHaveBeenCalled();
  });

  it.each(['no_card', 'card'])(
    'gives a %s trial no meter and reads no slip',
    async (path) => {
      mockGrantFind.mockResolvedValue({ ...sampleGrant, path });
      const snapshot = await readProCountdownSnapshot('u1', NOW);
      expect(snapshot.state).toBe('NONE');
      expect(mockSlipFind).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['a FREE user', { tier: 'FREE', trialStatus: 'ACTIVE' }, null],
    ['a PRO user with no trial', { tier: 'PRO', trialStatus: null }, null],
    ['a subscriber', { tier: 'PRO', trialStatus: 'ACTIVE' }, runningRow],
  ])('reads neither grant nor slip for %s', async (_name, user, row) => {
    mockUserFind.mockResolvedValue(user);
    mockSubFind.mockResolvedValue(row);
    await readProCountdownSnapshot('u1', NOW);
    expect(mockGrantFind).not.toHaveBeenCalled();
    expect(mockSlipFind).not.toHaveBeenCalled();
  });

  it('lets a failed grant read reject, so the caller drops the meter', async () => {
    mockGrantFind.mockRejectedValue(new Error('db down'));
    await expect(readProCountdownSnapshot('u1', NOW)).rejects.toThrow();
  });
});

it('the read does not depend on the free-sample programme switch', () => {
  const fs = jest.requireActual<typeof import('fs')>('fs');
  for (const file of ['read.ts', 'resolve.ts', 'top-ups.ts']) {
    const source = fs.readFileSync(`lib/billing/pro-countdown/${file}`, 'utf8');
    expect(source).not.toMatch(/sample-code\/config|systemConfig/);
  }
});
