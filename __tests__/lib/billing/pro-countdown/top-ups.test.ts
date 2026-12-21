/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

jest.mock('server-only', () => ({}));

const mockFindMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerCode: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
  },
}));

import {
  TOP_UP_HISTORY_LIMIT,
  readTopUps,
  toTopUpRows,
} from '@/lib/billing/pro-countdown/top-ups';
import { TOP_UP_ROW_KEYS } from '@/lib/billing/pro-countdown/types';

const CODE = 'DAVIN-ACME-7K3QWERT9X';

const dbRow = (over: Record<string, unknown> = {}) => ({
  redeemedAt: new Date('2026-12-21T07:03:00.000Z'),
  durationDays: 30,
  code: CODE,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockFindMany.mockResolvedValue([dbRow()]);
});

describe('readTopUps', () => {
  it("reads only this user's redeemed codes, newest first, at most 50, with an explicit select", async () => {
    await readTopUps('u1');
    expect(TOP_UP_HISTORY_LIMIT).toBe(50);
    expect(mockFindMany).toHaveBeenCalledWith({
      where: { redeemedByUserId: 'u1', status: 'REDEEMED' },
      orderBy: { redeemedAt: 'desc' },
      take: 50,
      select: { redeemedAt: true, durationDays: true, code: true },
    });
  });

  it('never lets the full code, the handle or another column through', async () => {
    mockFindMany.mockResolvedValue([
      dbRow({
        id: 'row-1',
        resellerId: 'reseller-1',
        batchId: 'batch-1',
        settledWholesalePriceUsd: '9.50',
      }),
    ]);
    const rows = await readTopUps('u1');
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0] as object)).toEqual([...TOP_UP_ROW_KEYS]);
    const text = JSON.stringify(rows);
    expect(text).not.toContain('DAVIN-ACME');
    expect(text).not.toContain('7K3QWE');
    expect(text).not.toContain('row-1');
    expect(text).not.toContain('9.50');
  });

  it('lets a database failure reject', async () => {
    mockFindMany.mockRejectedValue(new Error('db down'));
    await expect(readTopUps('u1')).rejects.toThrow();
  });
});

describe('toTopUpRows', () => {
  it('reduces each row to redeemedAt (ISO), days and the last four characters', () => {
    expect(toTopUpRows([dbRow()])).toEqual([
      {
        redeemedAt: '2026-12-21T07:03:00.000Z',
        dayCount: 30,
        codeLast4: 'RT9X',
      },
    ]);
    expect(toTopUpRows([dbRow({ code: 'AB' })])[0]?.codeLast4).toBe('AB');
  });

  it('keeps the order it was given', () => {
    const rows = toTopUpRows([
      dbRow({ redeemedAt: new Date('2026-12-21T07:03:00.000Z'), code: 'AAAA' }),
      dbRow({ redeemedAt: new Date('2026-11-21T02:41:00.000Z'), code: 'BBBB' }),
    ]);
    expect(rows.map((r) => r.codeLast4)).toEqual(['AAAA', 'BBBB']);
  });

  it('drops a row with no readable redeemedAt', () => {
    const rows = toTopUpRows([
      dbRow({ redeemedAt: null, code: 'NULL' }),
      dbRow({ redeemedAt: new Date('not a date'), code: 'BADD' }),
      dbRow({ code: 'GOOD' }),
    ]);
    expect(rows.map((r) => r.codeLast4)).toEqual(['GOOD']);
  });
});

it('repeats the last-four rule redemption writes to the outbox', () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'lib/reseller/redeem.ts'),
    'utf8'
  );
  expect(source).toMatch(
    /export function codeLast4\(code: string\): string \{\s*return code\.slice\(-4\);/
  );
});
