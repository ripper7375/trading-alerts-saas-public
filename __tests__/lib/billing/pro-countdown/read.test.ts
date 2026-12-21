/**
 * @jest-environment node
 */
jest.mock('server-only', () => ({}));

const mockUserFind = jest.fn();
const mockSubFind = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFind(...a) },
    subscription: { findUnique: (...a: unknown[]) => mockSubFind(...a) },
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
});

describe('readProCountdownSnapshot', () => {
  it('reads only the allowlisted columns', async () => {
    await readProCountdownSnapshot('u1', NOW);
    expect(mockUserFind).toHaveBeenCalledWith({
      where: { id: 'u1' },
      select: { tier: true },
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
