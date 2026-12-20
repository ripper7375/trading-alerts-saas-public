/**
 * @jest-environment node
 */

/**
 * Milestone 6b routes: `POST /api/admin/resellers/crypto-ledger/import` and
 * `GET /api/admin/resellers/crypto-ledger` (JSON and CSV). The ops are mocked.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
jest.mock('@/lib/money-service/write-routes', () => ({
  MoneyServiceError: class extends Error {},
  forwardWriteRequestToMoneyService: jest.fn(),
}));
const mockAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({ requireAdmin: () => mockAdmin() }));
const mockImport = jest.fn();
const mockList = jest.fn();
const mockCsv = jest.fn();
jest.mock('@/lib/reseller/crypto-ledger-ops', () => ({
  importCryptoLedger: (...a: unknown[]) => mockImport(...a),
  listCryptoLedger: (...a: unknown[]) => mockList(...a),
  buildCryptoLedgerCsv: (...a: unknown[]) => mockCsv(...a),
}));
const mockAudit = jest.fn();
jest.mock('@/lib/reseller/audit', () => ({
  RESELLER_ADMIN_ACTION: { REPORTS_EXPORTED: 'REPORTS_EXPORTED' },
  writeResellerAudit: (...a: unknown[]) => mockAudit(...a),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/admin/resellers/crypto-ledger/import/route';
import { GET } from '@/app/api/admin/resellers/crypto-ledger/route';
import { AuthError } from '@/lib/auth/errors';

const BASE = 'http://localhost/api/admin/resellers/crypto-ledger';

function uploadRequest(fields: Record<string, string>, withFile = true) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  if (withFile) {
    form.set('file', new File([new Uint8Array([1, 2, 3])], 'export.xlsx'));
  }
  return new NextRequest(`${BASE}/import`, { method: 'POST', body: form });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockImport.mockResolvedValue({ inserted: 1 });
  mockList.mockResolvedValue({ entries: [] });
  mockCsv.mockResolvedValue({ csv: 'a,b\r\n', rowCount: 0 });
});

describe('POST /import', () => {
  it('passes the file, direction and admin to the import, uncached', async () => {
    const response = await POST(uploadRequest({ direction: 'WITHDRAWAL' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockImport).toHaveBeenCalledWith({
      bytes: new Uint8Array([1, 2, 3]),
      direction: 'WITHDRAWAL',
      adminId: 'admin-1',
      ipAddress: null,
    });
  });

  it('lets the parser detect the direction when none is sent', async () => {
    await POST(uploadRequest({}));
    expect(mockImport.mock.calls[0][0].direction).toBeUndefined();
  });

  it('refuses a bad direction, a missing file and a non-multipart body', async () => {
    for (const request of [
      uploadRequest({ direction: 'SIDEWAYS' }),
      uploadRequest({}, false),
      new NextRequest(`${BASE}/import`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      }),
    ]) {
      expect((await POST(request)).status).toBe(400);
    }
    expect(mockImport).not.toHaveBeenCalled();
  });

  it('refuses a non-admin before reading anything', async () => {
    mockAdmin.mockRejectedValue(new AuthError('Forbidden', 'FORBIDDEN', 403));
    expect((await POST(uploadRequest({}))).status).toBe(403);
    expect((await GET(new NextRequest(BASE))).status).toBe(403);
    expect(mockImport).not.toHaveBeenCalled();
    expect(mockList).not.toHaveBeenCalled();
  });
});

describe('GET', () => {
  it('lists with the filters and paging, uncached', async () => {
    const response = await GET(
      new NextRequest(
        `${BASE}?direction=DEPOSIT&matchStatus=NEEDS_REVIEW&from=2026-12-01&page=2&pageSize=500`
      )
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockList).toHaveBeenCalledWith({
      direction: 'DEPOSIT',
      matchStatus: 'NEEDS_REVIEW',
      from: '2026-12-01',
      page: 2,
      pageSize: 50,
    });
  });

  it('refuses an unknown filter or value', async () => {
    for (const query of ['matchStatus=ALL', 'from=yesterday', 'sql=1']) {
      expect((await GET(new NextRequest(`${BASE}?${query}`))).status).toBe(400);
    }
    expect(mockList).not.toHaveBeenCalled();
  });

  it('returns CSV as an attachment, audited before it leaves', async () => {
    const response = await GET(
      new NextRequest(`${BASE}?format=csv&to=2026-12-20`)
    );
    expect(response.headers.get('content-type')).toContain('text/csv');
    expect(response.headers.get('content-disposition')).toContain(
      'attachment; filename="binance-th-ledger.csv"'
    );
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(mockCsv).toHaveBeenCalledWith({ to: '2026-12-20' });
    expect(mockAudit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        action: 'REPORTS_EXPORTED',
        entityId: 'crypto-ledger',
      })
    );
  });

  it('refuses a download it cannot audit', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockAudit.mockRejectedValue(new Error('down'));
    const response = await GET(new NextRequest(`${BASE}?format=csv`));
    expect(response.status).toBe(500);
  });
});
