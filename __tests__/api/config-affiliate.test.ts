/**
 * Tests for the public GET /api/config/affiliate (SystemConfig path)
 *
 * Spec §8A.2 / DECISION-LOG F83: the response gains `minimumPayoutUsd` and
 * ONLY that payout setting — pause switch, batch size, approval window and
 * provider are operational and must never reach this unauthenticated
 * endpoint. The existing 5 fields and the 5-minute cache are unchanged.
 *
 * M1.0 (davintrade.com public contracts): the response also carries
 * `schemaVersion`, `source` and the public program terms; a fallback is
 * `no-store` so a database outage is never cached as current figures.
 *
 * No price is written in code: a price with no row is `null`, and with the
 * database down the answer is the last real figures or none.
 */

import { NextRequest } from 'next/server';

const findMany = jest.fn();
const shared = new Map<string, unknown>();

jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    systemConfig: { findMany: (...args: unknown[]) => findMany(...args) },
  },
}));
jest.mock('@/lib/cache/cache-manager', () => ({
  getCache: async (key: string) => shared.get(key) ?? null,
  setCache: async (key: string, value: unknown) => {
    shared.set(key, value);
  },
}));

let GET: typeof import('@/app/api/config/affiliate/route').GET;

/** The prices an admin has saved. */
const PRICES: Row[] = [
  { key: 'affiliate_discount_percent', value: '10' },
  { key: 'affiliate_base_price', value: '21' },
  { key: 'affiliate_three_day_price', value: '3' },
  { key: 'affiliate_annual_price', value: '123' },
  { key: 'affiliate_four_month_price', value: '81' },
];

function databaseDown(): jest.SpyInstance {
  findMany.mockRejectedValue(new Error('db down'));
  return jest.spyOn(console, 'error').mockImplementation(() => {});
}

type Row = { key: string; value: string; updatedAt?: Date };

/** Route the two findMany calls (affiliate keys, payout keys) by `where.key.in`. */
function seed(rows: Row[]): void {
  findMany.mockImplementation(
    async (args: { where: { key: { in: string[] } } }) =>
      rows
        .filter((r) => args.where.key.in.includes(r.key))
        .map((r) => ({ updatedAt: new Date('2026-09-01'), ...r }))
  );
}

async function getBody(): Promise<{
  status: number;
  headers: Headers;
  body: Record<string, unknown>;
}> {
  const response = await GET(
    new NextRequest('http://localhost:3000/api/config/affiliate')
  );
  return {
    status: response.status,
    headers: response.headers,
    body: (await response.json()) as Record<string, unknown>,
  };
}

describe('GET /api/config/affiliate', () => {
  beforeEach(async () => {
    // a fresh module each time: no test sees another's last real value
    jest.resetModules();
    jest.clearAllMocks();
    shared.clear();
    seed([]);
    ({ GET } = await import('@/app/api/config/affiliate/route'));
  });

  it('invents no price: a price with no row is null', async () => {
    const { status, body } = await getBody();

    expect(status).toBe(200);
    expect(body).toMatchObject({
      discountPercent: null,
      regularPrice: null,
      threeDayPrice: null,
      annualPrice: null,
      fourMonthPrice: null,
      minimumPayoutUsd: 50,
      // what commissions and code distribution apply without a row
      commissionPercent: 20,
      codesPerMonth: 15,
    });
    expect(typeof body['lastUpdated']).toBe('string');
  });

  it('serves the stored prices', async () => {
    seed(PRICES);

    expect((await getBody()).body).toMatchObject({
      discountPercent: 10,
      regularPrice: 21,
      threeDayPrice: 3,
      annualPrice: 123,
      fourMonthPrice: 81,
    });
  });

  describe('four-month price and the public plans (WP-A2)', () => {
    const saved = process.env['PRICING_V2_ENABLED'];
    afterEach(() => {
      if (saved === undefined) delete process.env['PRICING_V2_ENABLED'];
      else process.env['PRICING_V2_ENABLED'] = saved;
    });

    it('returns fourMonthPrice = null while no row exists, and the stored value when set', async () => {
      expect((await getBody()).body['fourMonthPrice']).toBeNull();

      seed([{ key: 'affiliate_four_month_price', value: '95' }]);
      expect((await getBody()).body['fourMonthPrice']).toBe(95);
    });

    it('flag off: the public plans are monthly and yearly, as today', async () => {
      delete process.env['PRICING_V2_ENABLED'];
      expect((await getBody()).body['publicPlans']).toEqual([
        'monthly',
        'yearly',
      ]);
    });

    it('flag on: the public plans are four_month and yearly', async () => {
      process.env['PRICING_V2_ENABLED'] = 'true';
      expect((await getBody()).body['publicPlans']).toEqual([
        'four_month',
        'yearly',
      ]);
    });

    it('with the database down the plans still follow the flag', async () => {
      process.env['PRICING_V2_ENABLED'] = 'true';
      const errorSpy = databaseDown();
      const { body } = await getBody();
      expect(body['source']).toBe('fallback');
      expect(body['publicPlans']).toEqual(['four_month', 'yearly']);
      errorSpy.mockRestore();
    });
  });

  it('returns the DB minimum when set, and the existing fields are unchanged', async () => {
    seed([
      { key: 'disbursement_minimum_payout_usd', value: '75' },
      { key: 'affiliate_commission_percent', value: '25' },
    ]);

    const { body } = await getBody();

    expect(body['minimumPayoutUsd']).toBe(75);
    expect(body['commissionPercent']).toBe(25);
  });

  it('serves the admin annual price from SystemConfig', async () => {
    seed([{ key: 'affiliate_annual_price', value: '240' }]);

    const { body } = await getBody();

    expect(body['annualPrice']).toBe(240);
  });

  it('never exposes the other payout settings or the provider', async () => {
    seed([
      { key: 'disbursement_enabled', value: 'false' },
      { key: 'disbursement_max_batch_size', value: '10' },
      { key: 'affiliate_commission_approval_days', value: '30' },
    ]);

    const { body } = await getBody();

    expect(Object.keys(body).sort()).toEqual(
      [
        'codesPerMonth',
        'commissionPercent',
        'discountPercent',
        'lastUpdated',
        'annualPrice',
        'fourMonthPrice',
        'publicPlans',
        'minimumPayoutUsd',
        'regularPrice',
        'threeDayPrice',
        'schemaVersion',
        'source',
        'trialDays',
        'maxCommissionMonths',
        'codeExpiry',
        'payoutMethod',
        'payoutFrequency',
        'maxAlertsFree',
        'maxAlertsPro',
      ].sort()
    );
    const text = JSON.stringify(body);
    for (const forbidden of [
      'enabled',
      'maxBatchSize',
      'batch',
      'commissionApprovalDays',
      'approval',
      'provider',
      'envKillSwitch',
    ]) {
      expect(text).not.toContain(forbidden);
    }
  });

  it('lets the CDN keep an answer for one minute', async () => {
    const { headers } = await getBody();
    expect(headers.get('Cache-Control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=30'
    );
  });

  it('answers 503 with no figure at all when the database fails and nothing was ever read', async () => {
    const errorSpy = databaseDown();

    const { status, headers, body } = await getBody();

    expect(status).toBe(503);
    expect(headers.get('Cache-Control')).toBe('no-store');
    expect(Object.keys(body).sort()).toEqual(
      ['error', 'publicPlans', 'schemaVersion', 'source'].sort()
    );
    errorSpy.mockRestore();
  });

  it('answers the last real figures, unstored by the CDN, when the database then fails', async () => {
    seed(PRICES);
    await getBody();
    const errorSpy = databaseDown();

    const { status, headers, body } = await getBody();

    expect(status).toBe(200);
    expect(headers.get('Cache-Control')).toBe('no-store');
    expect(body).toMatchObject({
      source: 'fallback',
      fourMonthPrice: 81,
      annualPrice: 123,
    });
    errorSpy.mockRestore();
  });

  it('answers what another instance read, for 24 hours and no longer', async () => {
    seed(PRICES);
    await getBody();
    const stored = shared.values().next().value as { at: number };
    const errorSpy = databaseDown();

    // another instance: nothing in memory, only the shared store
    jest.resetModules();
    ({ GET } = await import('@/app/api/config/affiliate/route'));
    expect((await getBody()).body['fourMonthPrice']).toBe(81);

    stored.at -= 24 * 60 * 60 * 1000 + 1;
    jest.resetModules();
    ({ GET } = await import('@/app/api/config/affiliate/route'));
    expect((await getBody()).status).toBe(503);
    errorSpy.mockRestore();
  });

  it('adds the public program and tier terms, marked as live', async () => {
    const { body } = await getBody();

    expect(body).toMatchObject({
      schemaVersion: 1,
      source: 'live',
      trialDays: 7,
      maxCommissionMonths: 24,
      codeExpiry: 'END_OF_ISSUE_MONTH',
      payoutMethod: 'WISE',
      payoutFrequency: 'MONTHLY',
      maxAlertsFree: 0,
      maxAlertsPro: 100,
    });
  });
});
