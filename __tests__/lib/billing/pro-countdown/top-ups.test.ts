/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

jest.mock('server-only', () => ({}));

const mockFindMany = jest.fn();
const mockSampleFindMany = jest.fn();
const mockCaseFindMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerCode: {
      findMany: (...args: unknown[]) => mockFindMany(...args),
    },
    sampleCode: {
      findMany: (...args: unknown[]) => mockSampleFindMany(...args),
    },
    resellerProblemCase: {
      findMany: (...args: unknown[]) => mockCaseFindMany(...args),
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
  mockSampleFindMany.mockResolvedValue([]);
  mockCaseFindMany.mockResolvedValue([]);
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

const sampleRow = (over: Record<string, unknown> = {}) => ({
  redeemedAt: new Date('2026-12-14T09:00:00.000Z'),
  trialDays: 7,
  code: 'FREE-TON-ABCDE12345',
  ...over,
});

describe('readTopUps with a free sample (D-4)', () => {
  it("reads only this user's redeemed sample, with an explicit select", async () => {
    await readTopUps('u1');
    expect(mockSampleFindMany).toHaveBeenCalledWith({
      where: { redeemedByUserId: 'u1', status: 'REDEEMED' },
      orderBy: { redeemedAt: 'desc' },
      take: 50,
      select: { redeemedAt: true, trialDays: true, code: true },
    });
  });

  it('merges the sample with the passes, newest first', async () => {
    mockFindMany.mockResolvedValue([
      dbRow({ redeemedAt: new Date('2026-12-21T07:03:00.000Z') }),
      dbRow({
        redeemedAt: new Date('2026-12-01T00:00:00.000Z'),
        code: 'DAVIN-ACME-OLDER0001',
      }),
    ]);
    mockSampleFindMany.mockResolvedValue([sampleRow()]);
    await expect(readTopUps('u1')).resolves.toEqual([
      {
        redeemedAt: '2026-12-21T07:03:00.000Z',
        dayCount: 30,
        codeLast4: 'RT9X',
      },
      {
        redeemedAt: '2026-12-14T09:00:00.000Z',
        dayCount: 7,
        codeLast4: '2345',
      },
      {
        redeemedAt: '2026-12-01T00:00:00.000Z',
        dayCount: 30,
        codeLast4: '0001',
      },
    ]);
  });

  it('lists a sample on its own', async () => {
    mockFindMany.mockResolvedValue([]);
    mockSampleFindMany.mockResolvedValue([sampleRow()]);
    await expect(readTopUps('u1')).resolves.toEqual([
      {
        redeemedAt: '2026-12-14T09:00:00.000Z',
        dayCount: 7,
        codeLast4: '2345',
      },
    ]);
  });

  it('caps the merged list at 50, dropping the oldest', async () => {
    mockFindMany.mockResolvedValue(
      Array.from({ length: 50 }, (_, i) =>
        dbRow({ redeemedAt: new Date(Date.UTC(2026, 11, 20, 0, 50 - i)) })
      )
    );
    mockSampleFindMany.mockResolvedValue([sampleRow()]);
    const rows = await readTopUps('u1');
    expect(rows).toHaveLength(50);
    expect(rows.some((row) => row.dayCount === 7)).toBe(false);
  });

  it('never lets the code, holder, campaign or note through', async () => {
    mockFindMany.mockResolvedValue([]);
    mockSampleFindMany.mockResolvedValue([
      sampleRow({
        id: 'sample-row-1',
        holderResellerId: 'reseller-9',
        campaign: 'launch-campaign',
        handedOutNote: 'for a friend',
      }),
    ]);
    const rows = await readTopUps('u1');
    expect(Object.keys(rows[0] as object)).toEqual([...TOP_UP_ROW_KEYS]);
    const text = JSON.stringify(rows);
    for (const secret of [
      'FREE-TON',
      'ABCDE',
      'sample-row-1',
      'reseller-9',
      'launch-campaign',
      'for a friend',
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('lets a failed sample read reject', async () => {
    mockSampleFindMany.mockRejectedValue(new Error('db down'));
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

it('repeats the last-four rule sample redemption writes to the outbox', () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'lib/sample-code/redeem.ts'),
    'utf8'
  );
  expect(source).toMatch(/const codeLast4 = code\.code\.slice\(-4\);/);
});

describe('readTopUps: a DavinTrade replacement code', () => {
  it('lists it with its days and last four only', async () => {
    mockFindMany.mockResolvedValue([]);
    mockCaseFindMany.mockResolvedValue([
      {
        replacementRedeemedAt: new Date('2027-01-09T02:00:00.000Z'),
        replacementDays: 30,
        replacementCode: 'DTR-AB2CD3EF4G',
      },
    ]);
    await expect(readTopUps('u1')).resolves.toEqual([
      {
        redeemedAt: '2027-01-09T02:00:00.000Z',
        dayCount: 30,
        codeLast4: 'EF4G',
      },
    ]);
    expect(mockCaseFindMany).toHaveBeenCalledWith({
      where: { buyerUserId: 'u1', replacementRedeemedAt: { not: null } },
      orderBy: { replacementRedeemedAt: 'desc' },
      take: 50,
      select: {
        replacementRedeemedAt: true,
        replacementDays: true,
        replacementCode: true,
      },
    });
  });
});
