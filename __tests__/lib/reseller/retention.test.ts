/**
 * @jest-environment node
 */

/**
 * Reseller retention (Milestone 3): slips deleted 90 days after the decision (object first, then
 * the key, hash kept), audit addresses cleared after 90 days (tolerating the append-only trigger
 * until the retention migration is applied), and the cron route's bearer check.
 */

jest.mock('server-only', () => ({}));

const mockCalls: string[] = [];
const mockFindMany = jest.fn();
const mockSettlementUpdateMany = jest.fn();
const mockAuditUpdateMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerSettlement: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      updateMany: (...a: unknown[]) => {
        mockCalls.push('null-key');
        return mockSettlementUpdateMany(...a);
      },
    },
    resellerAuditLog: {
      updateMany: (...a: unknown[]) => mockAuditUpdateMany(...a),
    },
  },
}));
const mockDeleteObject = jest.fn();
jest.mock('@/lib/storage/r2', () => ({
  deleteObject: (...a: unknown[]) => {
    mockCalls.push('delete-object');
    return mockDeleteObject(...a);
  },
  putPrivateObject: jest.fn(),
  getSignedObjectUrl: jest.fn(),
}));

import { NextRequest } from 'next/server';

import { GET, POST } from '@/app/api/cron/reseller-retention/route';
import {
  RESELLER_RETENTION_DAYS,
  runResellerRetention,
} from '@/lib/reseller/retention';

const NOW = new Date('2026-12-16T00:00:00.000Z');
const DAY = 86_400_000;

beforeEach(() => {
  jest.clearAllMocks();
  mockCalls.length = 0;
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockFindMany.mockResolvedValue([]);
  mockSettlementUpdateMany.mockResolvedValue({ count: 1 });
  mockAuditUpdateMany.mockResolvedValue({ count: 0 });
  mockDeleteObject.mockResolvedValue(undefined);
});

describe('runResellerRetention', () => {
  it('uses a 90-day cutoff from the decision, for decided settlements only', async () => {
    await runResellerRetention(NOW);
    const cutoff = new Date(NOW.getTime() - RESELLER_RETENTION_DAYS * DAY);
    expect(RESELLER_RETENTION_DAYS).toBe(90);
    const where = mockFindMany.mock.calls[0]?.[0]?.where;
    expect(where.status).toEqual({ in: ['CONFIRMED', 'REJECTED', 'REFUNDED'] });
    expect(where.proofSlipKey).toEqual({ not: null });
    expect(where.retentionPurgedAt).toBeNull();
    expect(where.AND[0]).toEqual({ verifiedAt: { lte: cutoff } });
    expect(where.AND[1]).toEqual({
      OR: [{ refundedAt: null }, { refundedAt: { lte: cutoff } }],
    });
    expect(mockAuditUpdateMany).toHaveBeenCalledWith({
      where: { ipAddress: { not: null }, createdAt: { lte: cutoff } },
      data: { ipAddress: null },
    });
  });

  it('deletes the R2 object FIRST, then nulls the key and stamps the purge, keeping the hash', async () => {
    mockFindMany.mockResolvedValue([
      { id: 's1', proofSlipKey: 'reseller-slips/RS1/0123456789abcdef.png' },
    ]);
    const result = await runResellerRetention(NOW);

    expect(mockCalls).toEqual(['delete-object', 'null-key']);
    expect(mockDeleteObject).toHaveBeenCalledWith(
      'reseller-slips/RS1/0123456789abcdef.png'
    );
    expect(mockSettlementUpdateMany).toHaveBeenCalledWith({
      where: {
        id: 's1',
        proofSlipKey: 'reseller-slips/RS1/0123456789abcdef.png',
      },
      data: { proofSlipKey: null, retentionPurgedAt: NOW },
    });
    // the SHA-256 column is never written
    expect(JSON.stringify(mockSettlementUpdateMany.mock.calls)).not.toContain(
      'Sha256'
    );
    expect(result.slipsDeleted).toBe(1);
  });

  it('keeps the key (retries tomorrow) when the object cannot be deleted', async () => {
    mockFindMany.mockResolvedValue([
      { id: 's1', proofSlipKey: 'reseller-slips/RS1/0123456789abcdef.png' },
    ]);
    mockDeleteObject.mockRejectedValue(new Error('r2 down'));
    const result = await runResellerRetention(NOW);
    expect(mockSettlementUpdateMany).not.toHaveBeenCalled();
    expect(result).toMatchObject({ slipsDeleted: 0, slipsFailed: 1 });
  });

  it('never deletes a key outside the reseller-slips prefix', async () => {
    mockFindMany.mockResolvedValue([
      { id: 's1', proofSlipKey: 'transfer-slips/other/x.png' },
    ]);
    const result = await runResellerRetention(NOW);
    expect(mockDeleteObject).not.toHaveBeenCalled();
    expect(mockSettlementUpdateMany).not.toHaveBeenCalled();
    expect(result.slipsFailed).toBe(1);
  });

  it('reports "refused" (not a crash) while the append-only trigger still blocks the address purge', async () => {
    mockAuditUpdateMany.mockRejectedValue(
      new Error('ResellerAuditLog is append-only: UPDATE refused')
    );
    const result = await runResellerRetention(NOW);
    expect(result.ipPurge).toBe('refused');
  });

  it('reports how many addresses it cleared', async () => {
    mockAuditUpdateMany.mockResolvedValue({ count: 12 });
    expect(await runResellerRetention(NOW)).toMatchObject({
      ipsCleared: 12,
      ipPurge: 'done',
    });
  });
});

describe('/api/cron/reseller-retention', () => {
  const OLD = process.env['CRON_SECRET'];
  afterEach(() => {
    if (OLD === undefined) delete process.env['CRON_SECRET'];
    else process.env['CRON_SECRET'] = OLD;
  });
  const req = (auth?: string) =>
    new NextRequest('http://localhost/api/cron/reseller-retention', {
      headers: auth ? { authorization: auth } : {},
    });

  it('503 without CRON_SECRET, 401 for a wrong or missing bearer, 200 for the right one', async () => {
    delete process.env['CRON_SECRET'];
    expect((await GET(req('Bearer x'))).status).toBe(503);

    process.env['CRON_SECRET'] = 'right-secret';
    expect((await GET(req())).status).toBe(401);
    expect((await GET(req('Bearer wrong-secret'))).status).toBe(401);
    expect((await POST(req('Bearer right-secret-and-more'))).status).toBe(401);

    const ok = await POST(req('Bearer right-secret'));
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
    expect(await ok.json()).toMatchObject({ slipsDeleted: 0, ipPurge: 'done' });
  });
});
