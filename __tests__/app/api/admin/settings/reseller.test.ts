/**
 * @jest-environment node
 */
/**
 * GET/PATCH /api/admin/settings/reseller (Reseller Milestone 1).
 */

import { NextRequest } from 'next/server';

import { GET, PATCH } from '@/app/api/admin/settings/reseller/route';
import { AuthError } from '@/lib/auth/errors';
import { requireAdmin } from '@/lib/auth/session';
import { prisma } from '@/lib/db/prisma';

jest.mock('@/lib/auth/session', () => ({ requireAdmin: jest.fn() }));

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    systemConfig: { findMany: jest.fn(), upsert: jest.fn() },
    systemConfigHistory: { findMany: jest.fn(), create: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const db = prisma as unknown as {
  systemConfig: { findMany: jest.Mock; upsert: jest.Mock };
  systemConfigHistory: { findMany: jest.Mock; create: jest.Mock };
  $transaction: jest.Mock;
};

const ADMIN = { user: { id: 'admin-1', email: 'admin@davintrade.app' } };
const V1 = new Date('2026-12-16T10:00:00.000Z');
const V2 = new Date('2026-12-16T11:00:00.000Z');

const row = (key: string, value: string, updatedAt: Date = V1) => ({
  key,
  value,
  updatedBy: 'admin-1',
  updatedAt,
});

const ALL_MONEY_ROWS = [
  row('reseller_wholesale_price_usd', '8.00'),
  row('reseller_retail_price_usd', '20.00'),
  row('reseller_view_bonus_rate_per_1k_usd', '1.50'),
  row('reseller_view_bonus_cap_usd', '30.00'),
];

const URL = 'http://localhost:3000/api/admin/settings/reseller';

function patchRequest(body: unknown): NextRequest {
  return new NextRequest(URL, {
    method: 'PATCH',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('/api/admin/settings/reseller', () => {
  const originalEnv = process.env['RESELLER_PROGRAM_ENABLED'];

  beforeEach(() => {
    jest.resetAllMocks();
    delete process.env['RESELLER_PROGRAM_ENABLED'];
    (requireAdmin as jest.Mock).mockResolvedValue(ADMIN);
    db.systemConfig.findMany.mockResolvedValue([]);
    db.systemConfigHistory.findMany.mockResolvedValue([]);
    db.$transaction.mockImplementation(
      async (fn: (tx: typeof db) => Promise<unknown>) => fn(db)
    );
  });

  afterAll(() => {
    if (originalEnv === undefined)
      delete process.env['RESELLER_PROGRAM_ENABLED'];
    else process.env['RESELLER_PROGRAM_ENABLED'] = originalEnv;
  });

  describe('GET', () => {
    it.each([
      [new AuthError('Unauthorized', 'UNAUTHORIZED', 401), 401],
      [new AuthError('Admin required', 'ADMIN_REQUIRED', 403), 403],
      [new AuthError('2FA required', 'ADMIN_MFA_REQUIRED', 403), 403],
    ])('refuses a non-admin (%#)', async (error, status) => {
      (requireAdmin as jest.Mock).mockRejectedValueOnce(error);
      const response = await GET(new NextRequest(URL));
      expect(response.status).toBe(status);
      expect(db.systemConfig.findMany).not.toHaveBeenCalled();
    });

    it('with no rows: money keys are unset with null values, program off, version null', async () => {
      const response = await GET(new NextRequest(URL));
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(Object.keys(body.settings)).toHaveLength(27);
      for (const name of [
        'wholesalePriceUsd',
        'retailPriceUsd',
        'viewBonusRatePer1kUsd',
        'viewBonusCapUsd',
      ]) {
        expect(body.settings[name]).toMatchObject({
          value: null,
          default: null,
          source: 'unset',
          money: true,
        });
      }
      expect(body.settings.enabled).toMatchObject({
        value: false,
        source: 'default',
      });
      expect(body.settings.wholesalePriceUsd).toMatchObject({
        min: 0.5,
        max: 500,
      });
      expect(body.moneyUnset).toHaveLength(4);
      expect(body.effective).toEqual({ enabled: false, envKillSwitch: false });
      expect(body.version).toBeNull();
    });

    it('reports stored values, the newest updatedAt as version and the env kill switch', async () => {
      process.env['RESELLER_PROGRAM_ENABLED'] = 'false';
      db.systemConfig.findMany.mockResolvedValue([
        ...ALL_MONEY_ROWS,
        row('reseller_program_enabled', 'true', V2),
        row('reseller_default_batch_size', 'oops'),
      ]);
      const body = await (await GET(new NextRequest(URL))).json();

      expect(body.settings.wholesalePriceUsd).toMatchObject({
        value: 8,
        source: 'database',
      });
      expect(body.settings.defaultBatchSize).toMatchObject({
        value: 10,
        source: 'invalid',
        invalidStoredValue: 'oops',
      });
      expect(body.moneyUnset).toEqual([]);
      expect(body.effective).toEqual({ enabled: false, envKillSwitch: true });
      expect(body.version).toBe(V2.toISOString());
    });
  });

  describe('PATCH', () => {
    it('refuses a non-admin before reading anything', async () => {
      (requireAdmin as jest.Mock).mockRejectedValueOnce(
        new AuthError('Admin required', 'ADMIN_REQUIRED', 403)
      );
      const response = await PATCH(
        patchRequest({
          wholesalePriceUsd: 8,
          reason: 'first price',
          expectedVersion: null,
        })
      );
      expect(response.status).toBe(403);
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['no reason', { wholesalePriceUsd: 8, expectedVersion: null }],
      [
        'a short reason',
        { wholesalePriceUsd: 8, reason: 'x', expectedVersion: null },
      ],
      ['no expectedVersion', { wholesalePriceUsd: 8, reason: 'first price' }],
      ['no setting', { reason: 'first price', expectedVersion: null }],
      [
        'an unknown field',
        { bogus: 1, reason: 'first price', expectedVersion: null },
      ],
      [
        'wholesale below the minimum',
        {
          wholesalePriceUsd: 0.1,
          reason: 'first price',
          expectedVersion: null,
        },
      ],
      [
        '3 decimal places',
        {
          wholesalePriceUsd: 8.005,
          reason: 'first price',
          expectedVersion: null,
        },
      ],
      [
        'batch size 11',
        { defaultBatchSize: 11, reason: 'first price', expectedVersion: null },
      ],
      [
        'code duration 29',
        { codeDurationDays: 29, reason: 'first price', expectedVersion: null },
      ],
      [
        'a lower-case country',
        {
          eligibleCountries: ['th'],
          reason: 'first price',
          expectedVersion: null,
        },
      ],
      [
        'an empty country list',
        { eligibleCountries: [], reason: 'first price', expectedVersion: null },
      ],
    ])('rejects %s with 400', async (_label, body) => {
      const response = await PATCH(patchRequest(body));
      expect(response.status).toBe(400);
      expect(db.systemConfig.upsert).not.toHaveBeenCalled();
    });

    it('rejects a non-JSON body with 400', async () => {
      const request = new NextRequest(URL, {
        method: 'PATCH',
        body: 'not json',
      });
      expect((await PATCH(request)).status).toBe(400);
    });

    it('returns 409 SETTINGS_STALE when expectedVersion is not the current version', async () => {
      db.systemConfig.findMany.mockResolvedValue([
        row('reseller_wholesale_price_usd', '8.00', V2),
      ]);
      const response = await PATCH(
        patchRequest({
          wholesalePriceUsd: 9,
          reason: 'raise the price',
          expectedVersion: V1.toISOString(),
        })
      );
      const body = await response.json();
      expect(response.status).toBe(409);
      expect(body).toMatchObject({
        code: 'SETTINGS_STALE',
        version: V2.toISOString(),
      });
      expect(db.systemConfig.upsert).not.toHaveBeenCalled();
    });

    it('treats expectedVersion null as stale once any row exists', async () => {
      db.systemConfig.findMany.mockResolvedValue(ALL_MONEY_ROWS);
      const response = await PATCH(
        patchRequest({
          wholesalePriceUsd: 9,
          reason: 'raise the price',
          expectedVersion: null,
        })
      );
      expect(response.status).toBe(409);
    });

    it('first write of a key records oldValue "(unset)" in SystemConfigHistory', async () => {
      db.systemConfig.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          row('reseller_wholesale_price_usd', '8.00', V2),
        ]);
      const response = await PATCH(
        patchRequest({
          wholesalePriceUsd: 8,
          reason: 'set the launch wholesale price',
          expectedVersion: null,
        })
      );
      const body = await response.json();

      expect(response.status).toBe(200);
      expect(db.systemConfig.upsert).toHaveBeenCalledWith({
        where: { key: 'reseller_wholesale_price_usd' },
        create: expect.objectContaining({
          key: 'reseller_wholesale_price_usd',
          value: '8.00',
          valueType: 'number',
          category: 'reseller',
          updatedBy: 'admin-1',
        }),
        update: { value: '8.00', updatedBy: 'admin-1' },
      });
      expect(db.systemConfigHistory.create).toHaveBeenCalledWith({
        data: {
          configKey: 'reseller_wholesale_price_usd',
          oldValue: '(unset)',
          newValue: '8.00',
          changedBy: 'admin@davintrade.app',
          reason: 'set the launch wholesale price',
        },
      });
      expect(body.changes).toEqual([
        { setting: 'wholesalePriceUsd', oldValue: '(unset)', newValue: '8.00' },
      ]);
      expect(body.version).toBe(V2.toISOString());
      expect(body.moneyUnset).toHaveLength(3);
    });

    it('later writes record the previous stored value', async () => {
      db.systemConfig.findMany
        .mockResolvedValueOnce(ALL_MONEY_ROWS)
        .mockResolvedValueOnce(ALL_MONEY_ROWS);
      const response = await PATCH(
        patchRequest({
          wholesalePriceUsd: 9.5,
          reason: 'raise the price',
          expectedVersion: V1.toISOString(),
        })
      );
      expect(response.status).toBe(200);
      expect(db.systemConfigHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ oldValue: '8.00', newValue: '9.50' }),
      });
    });

    it('is a no-op (no write, same version) when the value is already stored', async () => {
      db.systemConfig.findMany.mockResolvedValue(ALL_MONEY_ROWS);
      const response = await PATCH(
        patchRequest({
          wholesalePriceUsd: 8,
          reason: 'confirm the price',
          expectedVersion: V1.toISOString(),
        })
      );
      const body = await response.json();
      expect(response.status).toBe(200);
      expect(body.changes).toEqual([]);
      expect(body.version).toBe(V1.toISOString());
      expect(db.systemConfig.upsert).not.toHaveBeenCalled();
      expect(db.systemConfigHistory.create).not.toHaveBeenCalled();
    });

    it('refuses enabled=true while any money key is unset (400 RESELLER_PRICING_UNSET)', async () => {
      db.systemConfig.findMany.mockResolvedValue([
        row('reseller_wholesale_price_usd', '8.00'),
        row('reseller_retail_price_usd', '20.00'),
      ]);
      const response = await PATCH(
        patchRequest({
          enabled: true,
          reason: 'go live',
          expectedVersion: V1.toISOString(),
        })
      );
      const body = await response.json();
      expect(response.status).toBe(400);
      expect(body.code).toBe('RESELLER_PRICING_UNSET');
      expect(body.unsetSettings).toEqual([
        'viewBonusRatePer1kUsd',
        'viewBonusCapUsd',
      ]);
      expect(db.systemConfig.upsert).not.toHaveBeenCalled();
    });

    it('allows enabled=true in the same request that saves the last money keys', async () => {
      db.systemConfig.findMany
        .mockResolvedValueOnce([
          row('reseller_wholesale_price_usd', '8.00'),
          row('reseller_retail_price_usd', '20.00'),
        ])
        .mockResolvedValueOnce(ALL_MONEY_ROWS);
      const response = await PATCH(
        patchRequest({
          enabled: true,
          viewBonusRatePer1kUsd: 1.5,
          viewBonusCapUsd: 30,
          reason: 'go live',
          expectedVersion: V1.toISOString(),
        })
      );
      expect(response.status).toBe(200);
      expect(db.systemConfig.upsert).toHaveBeenCalledTimes(3);
    });

    it('always allows switching the program off, even with money keys unset', async () => {
      db.systemConfig.findMany
        .mockResolvedValueOnce([row('reseller_program_enabled', 'true')])
        .mockResolvedValueOnce([row('reseller_program_enabled', 'false', V2)]);
      const response = await PATCH(
        patchRequest({
          enabled: false,
          reason: 'emergency stop',
          expectedVersion: V1.toISOString(),
        })
      );
      expect(response.status).toBe(200);
    });

    it('refuses wholesale above retail on the merged state', async () => {
      db.systemConfig.findMany.mockResolvedValue(ALL_MONEY_ROWS);
      const response = await PATCH(
        patchRequest({
          wholesalePriceUsd: 25,
          reason: 'raise the price',
          expectedVersion: V1.toISOString(),
        })
      );
      const body = await response.json();
      expect(response.status).toBe(400);
      expect(body.code).toBe('SETTINGS_INVALID');
      expect(body.issues[0].code).toBe('WHOLESALE_ABOVE_RETAIL');
      expect(db.systemConfig.upsert).not.toHaveBeenCalled();
    });

    it('refuses a default batch size above the stored max unpaid codes', async () => {
      db.systemConfig.findMany.mockResolvedValue([
        row('reseller_max_unpaid_codes', '5'),
      ]);
      const response = await PATCH(
        patchRequest({
          defaultBatchSize: 8,
          reason: 'bigger batches',
          expectedVersion: V1.toISOString(),
        })
      );
      const body = await response.json();
      expect(response.status).toBe(400);
      expect(body.issues.map((i: { code: string }) => i.code)).toEqual([
        'BATCH_ABOVE_MAX_UNPAID',
      ]);
    });

    it('runs the read, the checks and the writes inside one $transaction', async () => {
      db.systemConfig.findMany.mockResolvedValue([]);
      await PATCH(
        patchRequest({
          retailPriceUsd: 20,
          reason: 'set the retail floor',
          expectedVersion: null,
        })
      );
      expect(db.$transaction).toHaveBeenCalledTimes(1);
    });

    it('stores the eligible countries as a JSON array string', async () => {
      db.systemConfig.findMany.mockResolvedValue([]);
      await PATCH(
        patchRequest({
          eligibleCountries: ['TH', 'VN'],
          reason: 'narrow the countries',
          expectedVersion: null,
        })
      );
      expect(db.systemConfig.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            value: '["TH","VN"]',
            valueType: 'json',
          }),
        })
      );
    });

    it('stores the View Bonus v2 settings, including a null cap ("no limit")', async () => {
      db.systemConfig.findMany.mockResolvedValue([]);
      const response = await PATCH(
        patchRequest({
          allowedPlatforms: ['TIKTOK', 'X'],
          bonusGeoMode: 'VIEWS_ONLY',
          maxBonusVideosPerContract: null,
          viewBonusWindowDays: 14,
          reason: 'view bonus v2 terms',
          expectedVersion: null,
        })
      );
      expect(response.status).toBe(200);
      const written = Object.fromEntries(
        db.systemConfig.upsert.mock.calls.map((c) => [
          c[0].where.key,
          [c[0].create.value, c[0].create.valueType],
        ])
      );
      expect(written).toEqual({
        reseller_allowed_platforms: ['["TIKTOK","X"]', 'json'],
        reseller_view_bonus_geo_mode: ['VIEWS_ONLY', 'string'],
        reseller_max_bonus_videos_per_contract: ['null', 'number'],
        reseller_view_bonus_window_days: ['14', 'number'],
      });
    });

    it.each([
      ['an unknown platform', { allowedPlatforms: ['SNAP'] }],
      ['an empty platform list', { bonusGeoPlatforms: [] }],
      ['an unknown geo mode', { bonusGeoMode: 'BOTH' }],
      ['a window of 91 days', { viewBonusWindowDays: 91 }],
      ['a grace of 0 days', { viewBonusGraceDays: 0 }],
      ['a null grace', { viewBonusGraceDays: null }],
      ['a cap of 1001', { maxBonusVideosPerContract: 1001 }],
      ['a minimum payout of 501', { bonusMinPayoutUsd: 501 }],
    ])('refuses %s', async (_label, change) => {
      const response = await PATCH(
        patchRequest({
          ...change,
          reason: 'bad value',
          expectedVersion: null,
        })
      );
      expect(response.status).toBe(400);
      expect(db.systemConfig.upsert).not.toHaveBeenCalled();
    });
  });
});
