/**
 * @jest-environment node
 */

/** `GET /api/admin/resellers/reports/export` (Milestone 6a): guard, query, headers, audit. */

jest.mock('server-only', () => ({}));

const mockAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: () => mockAdmin(),
}));
const mockAudit = jest.fn();
jest.mock('@/lib/reseller/audit', () => ({
  RESELLER_ADMIN_ACTION: { REPORTS_EXPORTED: 'REPORTS_EXPORTED' },
  writeResellerAudit: (...a: unknown[]) => mockAudit(...a),
}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
const mockSales = jest.fn();
const mockBonuses = jest.fn();
jest.mock('@/lib/reseller/export-ops', () => ({
  buildSalesCsv: (...a: unknown[]) => mockSales(...a),
  buildBonusCsv: (...a: unknown[]) => mockBonuses(...a),
}));

import { NextRequest } from 'next/server';

import { GET } from '@/app/api/admin/resellers/reports/export/route';
import { AuthError } from '@/lib/auth/errors';

const get = (query: string) =>
  GET(
    new NextRequest(
      `http://localhost/api/admin/resellers/reports/export${query}`
    )
  );
const range = 'from=2026-12-01&to=2026-12-31';

beforeEach(() => {
  jest.resetAllMocks();
  mockAdmin.mockResolvedValue({ user: { id: 'admin1' } });
  mockSales.mockResolvedValue({ csv: 'a,b\r\n', rowCount: 0 });
  mockBonuses.mockResolvedValue({ csv: 'c,d\r\n', rowCount: 2 });
});

it('refuses a non-admin before building anything', async () => {
  mockAdmin.mockRejectedValue(new AuthError('x', 'FORBIDDEN', 403));

  const response = await get(`?format=csv&${range}`);

  expect(response.status).toBe(403);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(mockSales).not.toHaveBeenCalled();
  expect(mockAudit).not.toHaveBeenCalled();
});

it('serves the sales CSV as an attachment, no-store, and audits it', async () => {
  const response = await get(`?format=csv&${range}`);

  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('text/csv');
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('content-disposition')).toBe(
    'attachment; filename="reseller-sales-2026-12-01-to-2026-12-31.csv"'
  );
  expect(await response.text()).toBe('a,b\r\n');
  expect(mockAudit.mock.calls[0]![1]).toMatchObject({
    action: 'REPORTS_EXPORTED',
    actorId: 'admin1',
    entityId: 'sales',
    metadata: { from: '2026-12-01', to: '2026-12-31', rowCount: 0 },
  });
});

it('serves the bonus payouts with type=bonuses', async () => {
  const response = await get(`?type=bonuses&${range}`);

  expect(await response.text()).toBe('c,d\r\n');
  expect(mockSales).not.toHaveBeenCalled();
});

it.each([
  '',
  '?from=2026-12-01',
  `?format=xlsx&${range}`,
  `?type=everything&${range}`,
  `?${range}&resellerId=rs1`,
  '?from=01/12/2026&to=31/12/2026',
])('answers 400 for the query "%s"', async (query) => {
  const response = await get(query);

  expect(response.status).toBe(400);
  expect(mockSales).not.toHaveBeenCalled();
  expect(mockAudit).not.toHaveBeenCalled();
});

it('does not hand out the file when the audit row cannot be written', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockAudit.mockRejectedValue(new Error('db down'));

  const response = await get(`?${range}`);

  expect(response.status).toBe(500);
});
