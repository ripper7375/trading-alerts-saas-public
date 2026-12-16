/**
 * @jest-environment node
 */

/**
 * The failures-only throttle on `POST /api/reseller/redeem` (Reseller M2, C-02):
 * 5 failures / 15 min per user, 30 per address (IPv6 by /64), reserve-first so a
 * parallel burst cannot beat it, release on a non-failure, FAIL CLOSED when
 * Redis is down, and one deduplicated FraudAlert per user and UTC hour that
 * never holds a code.
 *
 * @module __tests__/lib/reseller/redeem-throttle.test
 */

const mockGetRedisClient = jest.fn();
const mockFraudCreate = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/redis/client', () => ({
  getRedisClient: () => mockGetRedisClient(),
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    fraudAlert: { create: (...a: unknown[]) => mockFraudCreate(...a) },
  },
}));

import {
  REDEEM_FRAUD_ALERT_THRESHOLD,
  REDEEM_FRAUD_PATTERN,
  REDEEM_IP_FAILURE_LIMIT,
  REDEEM_USER_FAILURE_LIMIT,
  REDEEM_WINDOW_SECONDS,
  RedeemThrottleUnavailableError,
  ipThrottleKey,
  recordRedeemFailure,
  redeemThrottleKeys,
  releaseRedeemAttempt,
  reserveRedeemAttempt,
  utcHourBucket,
} from '@/lib/reseller/redeem-throttle';

/** The few Redis commands the throttle uses, in memory. */
function fakeRedis() {
  const store = new Map<string, number>();
  const ttls = new Map<string, number>();
  const strings = new Map<string, string>();
  return {
    store,
    ttls,
    incr: jest.fn(async (key: string) => {
      const next = (store.get(key) ?? 0) + 1;
      store.set(key, next);
      return next;
    }),
    ttl: jest.fn(async (key: string) => ttls.get(key) ?? -1),
    expire: jest.fn(async (key: string, seconds: number) => {
      ttls.set(key, seconds);
      return 1;
    }),
    // DECREMENT_IF_POSITIVE
    eval: jest.fn(async (_script: string, _n: number, key: string) => {
      const n = store.get(key) ?? 0;
      if (n > 0) {
        store.set(key, n - 1);
        return n - 1;
      }
      return 0;
    }),
    set: jest.fn(
      async (key: string, value: string, ..._args: Array<string | number>) => {
        if (strings.has(key)) return null;
        strings.set(key, value);
        return 'OK';
      }
    ),
  };
}

let redis: ReturnType<typeof fakeRedis>;

beforeEach(() => {
  jest.resetAllMocks();
  redis = fakeRedis();
  mockGetRedisClient.mockReturnValue(redis);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('limits', () => {
  it('are 5 per user, 30 per address, 15 minutes', () => {
    expect(REDEEM_USER_FAILURE_LIMIT).toBe(5);
    expect(REDEEM_IP_FAILURE_LIMIT).toBe(30);
    expect(REDEEM_WINDOW_SECONDS).toBe(900);
    expect(REDEEM_FRAUD_ALERT_THRESHOLD).toBe(10);
  });
});

describe('ipThrottleKey', () => {
  it('keys an IPv4 address as it is', () => {
    expect(ipThrottleKey('203.0.113.9')).toBe('v4:203.0.113.9');
  });

  it('keys IPv6 by its /64: two hosts in one /64 share a key', () => {
    const a = ipThrottleKey('2001:db8:aaaa:bbbb:1:2:3:4');
    const b = ipThrottleKey('2001:0db8:aaaa:bbbb:ffff:ffff:ffff:ffff');
    expect(a).toBe('v6:2001:db8:aaaa:bbbb');
    expect(b).toBe(a);
    expect(ipThrottleKey('2001:db8:aaaa:cccc::1')).not.toBe(a);
  });

  it('expands :: before taking the prefix', () => {
    expect(ipThrottleKey('2001:db8::1')).toBe('v6:2001:db8:0:0');
    expect(ipThrottleKey('::1')).toBe('v6:0:0:0:0');
    expect(ipThrottleKey('fe80::1%eth0')).toBe('v6:fe80:0:0:0');
  });

  it('reads an IPv4-mapped IPv6 address as IPv4', () => {
    expect(ipThrottleKey('::ffff:198.51.100.7')).toBe('v4:198.51.100.7');
  });

  it.each([null, undefined, '', 'unknown', '999.1.1.1', '1:2:3', 'abc'])(
    'gives null for %p (the address counter is skipped)',
    (ip) => {
      expect(ipThrottleKey(ip as string | null | undefined)).toBeNull();
    }
  );
});

describe('reserveRedeemAttempt', () => {
  it('lets the first 5 attempts of a user through and refuses the 6th', async () => {
    for (let i = 0; i < REDEEM_USER_FAILURE_LIMIT; i += 1) {
      const verdict = await reserveRedeemAttempt({
        userId: 'u1',
        ip: '203.0.113.9',
      });
      expect(verdict.blocked).toBe(false);
    }
    const sixth = await reserveRedeemAttempt({
      userId: 'u1',
      ip: '203.0.113.9',
    });
    expect(sixth.blocked).toBe(true);
    if (sixth.blocked) {
      expect(sixth.retryAfterSeconds).toBe(REDEEM_WINDOW_SECONDS);
    }
  });

  it('holds under a parallel burst: 20 simultaneous attempts, at most 5 get through', async () => {
    const verdicts = await Promise.all(
      Array.from({ length: 20 }, () =>
        reserveRedeemAttempt({ userId: 'u1', ip: null })
      )
    );
    expect(verdicts.filter((v) => !v.blocked)).toHaveLength(5);
    expect(verdicts.filter((v) => v.blocked)).toHaveLength(15);
  });

  it('counts a user and an address separately: another user is not blocked by the first', async () => {
    for (let i = 0; i < 6; i += 1) {
      await reserveRedeemAttempt({ userId: 'u1', ip: null });
    }
    const other = await reserveRedeemAttempt({ userId: 'u2', ip: null });
    expect(other.blocked).toBe(false);
  });

  it('blocks on the address limit even when every user is fresh (30 per /64)', async () => {
    let blockedAt = 0;
    for (let i = 1; i <= 31; i += 1) {
      const verdict = await reserveRedeemAttempt({
        userId: `user-${i}`,
        ip: '2001:db8:1:2:aaaa::1',
      });
      if (verdict.blocked && blockedAt === 0) blockedAt = i;
    }
    expect(blockedAt).toBe(31);
  });

  it('skips the address counter when the address cannot be read', async () => {
    const verdict = await reserveRedeemAttempt({ userId: 'u1', ip: 'garbage' });
    expect(verdict.reservation.keys).toEqual([redeemThrottleKeys.user('u1')]);
  });

  it('gives a counter without a lifetime the 15-minute window', async () => {
    await reserveRedeemAttempt({ userId: 'u1', ip: null });
    expect(redis.expire).toHaveBeenCalledWith(
      redeemThrottleKeys.user('u1'),
      REDEEM_WINDOW_SECONDS
    );
  });

  it('keeps no code, and nothing like one, in any Redis key', async () => {
    await reserveRedeemAttempt({ userId: 'u1', ip: '203.0.113.9' });
    for (const key of redis.store.keys()) {
      expect(key).not.toMatch(/DAVIN/i);
    }
  });

  it('FAILS CLOSED: any Redis error becomes RedeemThrottleUnavailableError', async () => {
    redis.incr.mockRejectedValueOnce(new Error('ECONNREFUSED'));
    await expect(
      reserveRedeemAttempt({ userId: 'u1', ip: null })
    ).rejects.toBeInstanceOf(RedeemThrottleUnavailableError);
  });

  it('FAILS CLOSED when the client cannot even be created (REDIS_URL unset)', async () => {
    mockGetRedisClient.mockImplementation(() => {
      throw new Error('REDIS_URL environment variable is not set');
    });
    await expect(
      reserveRedeemAttempt({ userId: 'u1', ip: null })
    ).rejects.toBeInstanceOf(RedeemThrottleUnavailableError);
  });
});

describe('releaseRedeemAttempt (failures only count)', () => {
  it('gives the attempt back, so successes never spend the budget', async () => {
    for (let i = 0; i < 20; i += 1) {
      const verdict = await reserveRedeemAttempt({ userId: 'u1', ip: null });
      expect(verdict.blocked).toBe(false);
      await releaseRedeemAttempt(verdict.reservation);
    }
    expect(redis.store.get(redeemThrottleKeys.user('u1'))).toBe(0);
  });

  it('never goes below zero', async () => {
    const reservation = { keys: [redeemThrottleKeys.user('u1')] };
    await releaseRedeemAttempt(reservation);
    await releaseRedeemAttempt(reservation);
    expect(redis.store.get(redeemThrottleKeys.user('u1')) ?? 0).toBe(0);
  });

  it('leaves the attempt counted, without throwing, when Redis fails', async () => {
    redis.eval.mockRejectedValueOnce(new Error('boom'));
    await expect(
      releaseRedeemAttempt({ keys: [redeemThrottleKeys.user('u1')] })
    ).resolves.toBeUndefined();
  });

  it('a kept reservation is a recorded failure: 5 failures block the 6th', async () => {
    for (let i = 0; i < 5; i += 1) {
      const verdict = await reserveRedeemAttempt({ userId: 'u1', ip: null });
      expect(verdict.blocked).toBe(false);
      // not released: the code was wrong
    }
    expect(
      (await reserveRedeemAttempt({ userId: 'u1', ip: null })).blocked
    ).toBe(true);
  });
});

describe('recordRedeemFailure and the FraudAlert', () => {
  const NOW = new Date('2026-12-16T10:30:00.000Z');

  it('formats the UTC hour bucket', () => {
    expect(utcHourBucket(NOW)).toBe('2026121610');
  });

  it('raises no alert below 10 failures in an hour', async () => {
    for (let i = 0; i < 9; i += 1) {
      await recordRedeemFailure({
        userId: 'u1',
        ip: '203.0.113.9',
        kind: 'INVALID',
        now: NOW,
      });
    }
    expect(mockFraudCreate).not.toHaveBeenCalled();
  });

  it('raises ONE MEDIUM alert at the 10th failure and none for the 11th to 30th', async () => {
    for (let i = 0; i < 30; i += 1) {
      await recordRedeemFailure({
        userId: 'u1',
        ip: '203.0.113.9',
        kind: 'INVALID',
        now: NOW,
      });
    }
    expect(mockFraudCreate).toHaveBeenCalledTimes(1);
    const { data } = mockFraudCreate.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(data).toMatchObject({
      userId: 'u1',
      pattern: REDEEM_FRAUD_PATTERN,
      severity: 'MEDIUM',
      ipAddress: '203.0.113.9',
    });
    expect(data['additionalData']).toEqual({
      failureCount: 10,
      windowHourUtc: '2026121610',
      lastFailureKind: 'INVALID',
    });
  });

  it('never writes a code or typed text into the alert', async () => {
    for (let i = 0; i < 10; i += 1) {
      await recordRedeemFailure({
        userId: 'u1',
        ip: null,
        kind: 'NOT_ACTIVATED',
        now: NOW,
      });
    }
    expect(JSON.stringify(mockFraudCreate.mock.calls)).not.toMatch(/DAVIN/i);
  });

  it('writes one alert per user per hour: the next hour may raise another', async () => {
    const next = new Date('2026-12-16T11:05:00.000Z');
    for (let i = 0; i < 10; i += 1) {
      await recordRedeemFailure({ userId: 'u1', kind: 'INVALID', now: NOW });
    }
    for (let i = 0; i < 10; i += 1) {
      await recordRedeemFailure({ userId: 'u1', kind: 'INVALID', now: next });
    }
    expect(mockFraudCreate).toHaveBeenCalledTimes(2);
  });

  it('keeps users apart', async () => {
    for (let i = 0; i < 10; i += 1) {
      await recordRedeemFailure({ userId: 'u1', kind: 'INVALID', now: NOW });
      await recordRedeemFailure({ userId: 'u2', kind: 'INVALID', now: NOW });
    }
    expect(mockFraudCreate).toHaveBeenCalledTimes(2);
  });

  it('is best effort: a Redis or database failure never throws', async () => {
    redis.incr.mockRejectedValueOnce(new Error('down'));
    await expect(
      recordRedeemFailure({ userId: 'u1', kind: 'INVALID', now: NOW })
    ).resolves.toBeUndefined();

    mockFraudCreate.mockRejectedValueOnce(new Error('db down'));
    for (let i = 0; i < 10; i += 1) {
      await expect(
        recordRedeemFailure({ userId: 'u2', kind: 'INVALID', now: NOW })
      ).resolves.toBeUndefined();
    }
  });
});
