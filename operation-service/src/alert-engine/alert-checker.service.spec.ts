/**
 * Alert Checker Job Tests
 *
 * Ported from __tests__/lib/jobs/alert-checker.test.ts (Session 4B-2, File
 * 9/13) — assertions unchanged. Restructured from the source's
 * jest.mock('@/lib/db/prisma')/jest.mock('@/lib/db/market-prisma') module
 * singleton mocking to DI-based construction (new AlertCheckerService(mock))
 * — operation-service's port is @Injectable() with a single unified
 * PrismaService (both alert and marketDataV6 live on it, unlike the
 * monolith's separate prisma/marketPrisma clients), same pattern as File
 * 7's dispatcher.service.spec.ts. checkAlertCondition stays a plain
 * exported function (pure, no DI needed), matching source exactly.
 */

import {
  AlertCheckerService,
  checkAlertCondition,
} from './alert-checker.service';

type Deps = ConstructorParameters<typeof AlertCheckerService>;

interface Row {
  id: string;
  userId: string;
  symbol: string;
  timeframe: string;
  condition: string;
  isActive: boolean;
  lastTriggered: Date | null;
  triggerCount: number;
}

const above2050 = JSON.stringify({ type: 'price_above', targetValue: 2050 });
const storedAt = new Date('2026-12-08T10:00:00.000Z');

const priceAlert = (overrides: Partial<Row> = {}): Row => ({
  id: 'alert-1',
  userId: 'user-1',
  symbol: 'XAUUSD',
  timeframe: 'M5',
  condition: above2050,
  isActive: true,
  lastTriggered: null,
  triggerCount: 0,
  ...overrides,
});

/**
 * An in-memory stand-in for the two tables a fire writes. `updateMany` honours
 * its `where`, and a transaction that throws puts the alerts and notifications
 * back, so the tests assert on what was stored rather than on call lists.
 */
function makeStore(rows: Row[], close = 2051.2) {
  const alerts = new Map(rows.map((row) => [row.id, { ...row }]));
  const notifications: Array<Record<string, unknown>> = [];

  const updateMany = jest.fn(
    async ({
      where,
      data,
    }: {
      where: { id: string; isActive: boolean; condition: string };
      data: {
        isActive: boolean;
        lastTriggered: Date;
        triggerCount: { increment: number };
      };
    }) => {
      const row = alerts.get(where.id);
      if (
        !row ||
        row.isActive !== where.isActive ||
        row.condition !== where.condition
      ) {
        return { count: 0 };
      }
      row.isActive = data.isActive;
      row.lastTriggered = data.lastTriggered;
      row.triggerCount += data.triggerCount.increment;
      return { count: 1 };
    }
  );
  const create = jest.fn(
    async ({ data }: { data: Record<string, unknown> }) => {
      const id = `notification-${notifications.length + 1}`;
      notifications.push({ id, ...data });
      return { id, createdAt: storedAt };
    }
  );
  const tx = { alert: { updateMany }, notification: { create } };
  const findMany = jest.fn(async () =>
    [...alerts.values()]
      .filter((row) => row.isActive)
      .map((row) => ({ ...row }))
  );
  const prisma = {
    alert: { findMany },
    marketDataV6: { findFirst: jest.fn().mockResolvedValue({ close }) },
    $transaction: jest.fn(async (run: (client: typeof tx) => unknown) => {
      const before = [...alerts.values()].map((row) => ({ ...row }));
      const stored = notifications.length;
      try {
        return await run(tx);
      } catch (error) {
        before.forEach((row) => alerts.set(row.id, row));
        notifications.length = stored;
        throw error;
      }
    }),
  } as unknown as Deps[0];

  const publishNotification = jest.fn().mockResolvedValue(undefined);
  const bridge = { publishNotification } as unknown as Deps[1];

  return {
    alerts,
    notifications,
    updateMany,
    create,
    findMany,
    publishNotification,
    service: () => new AlertCheckerService(prisma, bridge),
  };
}

describe('Alert Checker Job', () => {
  describe('checkAlertCondition', () => {
    describe('price_above condition', () => {
      it('should return true when current price is above target', () => {
        expect(checkAlertCondition(1950.5, 'price_above', 1900)).toBe(true);
      });

      it('should return false when current price is below target', () => {
        expect(checkAlertCondition(1850.0, 'price_above', 1900)).toBe(false);
      });

      it('should return false when current price equals target', () => {
        expect(checkAlertCondition(1900.0, 'price_above', 1900)).toBe(false);
      });

      it('should handle small differences correctly', () => {
        expect(checkAlertCondition(1900.01, 'price_above', 1900)).toBe(true);
        expect(checkAlertCondition(1899.99, 'price_above', 1900)).toBe(false);
      });
    });

    describe('price_below condition', () => {
      it('should return true when current price is below target', () => {
        expect(checkAlertCondition(1850.0, 'price_below', 1900)).toBe(true);
      });

      it('should return false when current price is above target', () => {
        expect(checkAlertCondition(1950.5, 'price_below', 1900)).toBe(false);
      });

      it('should return false when current price equals target', () => {
        expect(checkAlertCondition(1900.0, 'price_below', 1900)).toBe(false);
      });

      it('should handle small differences correctly', () => {
        expect(checkAlertCondition(1899.99, 'price_below', 1900)).toBe(true);
        expect(checkAlertCondition(1900.01, 'price_below', 1900)).toBe(false);
      });
    });

    describe('price_equals condition', () => {
      it('should return true when price equals target exactly', () => {
        expect(checkAlertCondition(1900.0, 'price_equals', 1900)).toBe(true);
      });

      it('should return true within 0.5% tolerance', () => {
        // 0.5% of 1900 = 9.5
        expect(checkAlertCondition(1905.0, 'price_equals', 1900)).toBe(true);
        expect(checkAlertCondition(1895.0, 'price_equals', 1900)).toBe(true);
      });

      it('should return false outside 0.5% tolerance', () => {
        // More than 9.5 away from 1900
        expect(checkAlertCondition(1915.0, 'price_equals', 1900)).toBe(false);
        expect(checkAlertCondition(1885.0, 'price_equals', 1900)).toBe(false);
      });

      it('should handle edge cases at tolerance boundary', () => {
        // Exactly at 0.5% boundary (9.5)
        expect(checkAlertCondition(1909.5, 'price_equals', 1900)).toBe(true);
        expect(checkAlertCondition(1890.5, 'price_equals', 1900)).toBe(true);
        // Just outside
        expect(checkAlertCondition(1909.51, 'price_equals', 1900)).toBe(false);
        expect(checkAlertCondition(1890.49, 'price_equals', 1900)).toBe(false);
      });
    });

    describe('unknown condition type', () => {
      it('should return false for unknown condition types', () => {
        expect(checkAlertCondition(1900, 'price_crosses', 1900)).toBe(false);
        expect(checkAlertCondition(1900, 'invalid', 1900)).toBe(false);
        expect(checkAlertCondition(1900, '', 1900)).toBe(false);
      });
    });

    describe('XAUUSD price source (v6 Gateway pipeline)', () => {
      const mockAlert = {
        id: 'alert-1',
        userId: 'user-1',
        symbol: 'XAUUSD',
        timeframe: 'M5',
        condition: JSON.stringify({ type: 'price_above', targetValue: 1900 }),
        isActive: true,
        lastTriggered: null,
        triggerCount: 0,
      };

      let fetchSpy: jest.SpyInstance;
      let findMany: jest.Mock;
      let updateMany: jest.Mock;
      let marketDataFindFirst: jest.Mock;
      let service: AlertCheckerService;

      beforeEach(() => {
        fetchSpy = jest.spyOn(global, 'fetch');
        findMany = jest.fn().mockResolvedValue([mockAlert]);
        updateMany = jest.fn().mockResolvedValue({ count: 1 });
        marketDataFindFirst = jest.fn();
        const tx = {
          alert: { updateMany },
          notification: {
            create: jest
              .fn()
              .mockResolvedValue({ id: 'n-1', createdAt: storedAt }),
          },
        };
        const prisma = {
          alert: { findMany },
          marketDataV6: { findFirst: marketDataFindFirst },
          $transaction: jest.fn(async (run: (client: unknown) => unknown) =>
            run(tx)
          ),
        } as unknown as Deps[0];
        service = new AlertCheckerService(prisma, {
          publishNotification: jest.fn(),
        } as unknown as Deps[1]);
      });

      afterEach(() => {
        fetchSpy.mockRestore();
      });

      it('uses market_data_v6 and never calls Flask when a synced row exists', async () => {
        marketDataFindFirst.mockResolvedValue({ close: 1950.5 });

        await service.checkAlerts();

        expect(marketDataFindFirst).toHaveBeenCalledWith({
          where: { symbol: 'XAUUSD', timeframe: 'M5' },
          orderBy: { timestamp: 'desc' },
          select: { close: true },
        });
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({ id: 'alert-1' }),
          })
        );
      });

      it('falls back to Flask when market_data_v6 has no synced row yet', async () => {
        marketDataFindFirst.mockResolvedValue(null);
        fetchSpy.mockResolvedValue({
          ok: true,
          json: () =>
            Promise.resolve({
              success: true,
              data: { ohlcv: [{ close: 1949.0 }, { close: 1950.5 }] },
            }),
        } as Response);

        await service.checkAlerts();

        expect(marketDataFindFirst).toHaveBeenCalled();
        // Real Flask route: /api/indicators/{symbol}/{timeframe} (there is no
        // /api/mt5/price endpoint in mt5-service — 2026-07-05 audit fix).
        expect(fetchSpy).toHaveBeenCalledWith(
          expect.stringContaining('/api/indicators/XAUUSD/M5'),
          expect.objectContaining({
            headers: expect.objectContaining({ 'X-User-Tier': 'PRO' }),
          })
        );
        // Latest bar's close is used as the current price.
        expect(updateMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({ id: 'alert-1' }),
          })
        );
      });

      it('falls back to Flask when market_data_v6 query throws', async () => {
        marketDataFindFirst.mockRejectedValue(new Error('db unreachable'));
        fetchSpy.mockResolvedValue({
          ok: true,
          json: () =>
            Promise.resolve({
              success: true,
              data: { ohlcv: [{ close: 1950.5 }] },
            }),
        } as Response);

        await service.checkAlerts();

        expect(fetchSpy).toHaveBeenCalled();
      });
    });

    describe('edge cases', () => {
      it('should handle zero values', () => {
        expect(checkAlertCondition(0, 'price_above', 0)).toBe(false);
        expect(checkAlertCondition(0, 'price_below', 0)).toBe(false);
        expect(checkAlertCondition(0, 'price_equals', 0)).toBe(true);
      });

      it('should handle negative values', () => {
        expect(checkAlertCondition(-10, 'price_above', -20)).toBe(true);
        expect(checkAlertCondition(-30, 'price_below', -20)).toBe(true);
      });

      it('should handle very large numbers', () => {
        expect(checkAlertCondition(1000000, 'price_above', 999999)).toBe(true);
        expect(checkAlertCondition(999998, 'price_below', 999999)).toBe(true);
      });

      it('should handle decimal precision', () => {
        expect(checkAlertCondition(1.23456789, 'price_above', 1.23456788)).toBe(
          true
        );
        expect(checkAlertCondition(1.23456787, 'price_below', 1.23456788)).toBe(
          true
        );
      });
    });
  });
});

describe('a triggered price alert', () => {
  it('stores one ALERT notification and deactivates the alert', async () => {
    const store = makeStore([priceAlert()]);

    await store.service().checkAlerts();

    expect(store.notifications).toEqual([
      {
        id: 'notification-1',
        userId: 'user-1',
        type: 'ALERT',
        priority: 'HIGH',
        title: 'XAUUSD M5 alert',
        body: 'Price 2051.2 is above your target of 2050',
        link: '/alerts',
      },
    ]);
    expect(store.alerts.get('alert-1')).toMatchObject({
      isActive: false,
      triggerCount: 1,
      lastTriggered: expect.any(Date),
    });
  });

  it('claims the alert only while it is still active and unchanged', async () => {
    const store = makeStore([priceAlert()]);

    await store.service().checkAlerts();

    expect(store.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'alert-1', isActive: true, condition: above2050 },
      })
    );
  });

  it.each([
    ['price_below', 2048.7, 'Price 2048.7 is below your target of 2050'],
    [
      'price_equals',
      2051.2,
      'Price 2051.2 is within 0.5% of your target of 2050',
    ],
    ['price_above', 2051.23456, 'Price 2051.23 is above your target of 2050'],
  ])('words a %s fire at %p', async (type, close, body) => {
    const condition = JSON.stringify({ type, targetValue: 2050 });
    const store = makeStore([priceAlert({ condition })], close);

    await store.service().checkAlerts();

    expect(store.notifications.map((n) => n['body'])).toEqual([body]);
  });

  it('pushes the stored notification to its owner, with no chart marker', async () => {
    const store = makeStore([priceAlert()]);

    await store.service().checkAlerts();

    expect(store.publishNotification).toHaveBeenCalledTimes(1);
    expect(store.publishNotification).toHaveBeenCalledWith('user-1', {
      id: 'notification-1',
      type: 'ALERT',
      title: 'XAUUSD M5 alert',
      body: 'Price 2051.2 is above your target of 2050',
      priority: 'HIGH',
      link: '/alerts',
      createdAt: storedAt.toISOString(),
    });
  });

  it.each([
    [
      'paused',
      (rows: Map<string, Row>) => {
        rows.get('alert-1')!.isActive = false;
      },
    ],
    [
      'edited',
      (rows: Map<string, Row>) => {
        rows.get('alert-1')!.condition = JSON.stringify({
          type: 'price_above',
          targetValue: 2100,
        });
      },
    ],
    [
      'deleted',
      (rows: Map<string, Row>) => {
        rows.delete('alert-1');
      },
    ],
  ])(
    'notifies nobody when the alert is %s during the tick',
    async (_, change) => {
      const store = makeStore([priceAlert()]);
      store.findMany.mockImplementationOnce(async () => {
        const read = [{ ...store.alerts.get('alert-1')! }];
        change(store.alerts);
        return read;
      });

      await store.service().checkAlerts();

      expect(store.updateMany).toHaveBeenCalledTimes(1);
      expect(store.notifications).toEqual([]);
      expect(store.publishNotification).not.toHaveBeenCalled();
    }
  );

  it('writes nothing while the condition is not met', async () => {
    const store = makeStore([priceAlert()], 2049);

    await store.service().checkAlerts();

    expect(store.updateMany).not.toHaveBeenCalled();
    expect(store.notifications).toEqual([]);
  });

  it('leaves the alert active when the row cannot be stored, carries on, and fires on the next tick', async () => {
    const store = makeStore([
      priceAlert(),
      priceAlert({ id: 'alert-2', userId: 'user-2' }),
    ]);
    store.create.mockRejectedValueOnce(new Error('db down'));
    const service = store.service();

    await service.checkAlerts();

    expect(store.notifications.map((n) => n['userId'])).toEqual(['user-2']);
    expect(store.publishNotification).toHaveBeenCalledTimes(1);
    expect(store.alerts.get('alert-1')).toMatchObject({
      isActive: true,
      triggerCount: 0,
    });

    await service.checkAlerts();

    expect(store.notifications.map((n) => n['userId'])).toEqual([
      'user-2',
      'user-1',
    ]);
  });

  it('keeps the stored notification and carries on when the live push fails', async () => {
    const store = makeStore([
      priceAlert(),
      priceAlert({ id: 'alert-2', userId: 'user-2' }),
    ]);
    store.publishNotification.mockRejectedValue(new Error('redis down'));

    await expect(store.service().checkAlerts()).resolves.toBeUndefined();

    expect(store.notifications).toHaveLength(2);
    expect(store.alerts.get('alert-1')!.isActive).toBe(false);
  });

  it('does not notify again on the next tick', async () => {
    const store = makeStore([priceAlert()]);
    const service = store.service();

    await service.checkAlerts();
    await service.checkAlerts();

    expect(store.notifications).toHaveLength(1);
  });

  it('notifies once when two workers check the same alert at the same time', async () => {
    const store = makeStore([priceAlert()]);

    await Promise.all([
      store.service().checkAlerts(),
      store.service().checkAlerts(),
    ]);

    expect(store.updateMany).toHaveBeenCalledTimes(2);
    expect(store.notifications).toHaveLength(1);
    expect(store.publishNotification).toHaveBeenCalledTimes(1);
  });

  it('leaves line alerts to the line engine', async () => {
    const store = makeStore([
      priceAlert({
        condition: JSON.stringify({
          targetLevel: 'channel_top',
          direction: 'either',
        }),
      }),
    ]);

    await store.service().checkAlerts();

    expect(store.updateMany).not.toHaveBeenCalled();
    expect(store.notifications).toEqual([]);
  });
});
