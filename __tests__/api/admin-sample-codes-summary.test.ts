/**
 * @jest-environment node
 */

/**
 * `GET /api/admin/sample-codes/summary` (M5): admin only, checked before the database, never cached,
 * and a failure never carries a code out.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: () => mockRequireAdmin(),
}));
const mockSummary = jest.fn();
jest.mock('@/lib/sample-code/reporting', () => ({
  getSampleFunnelSummary: () => mockSummary(),
}));
jest.mock('@/lib/money-service/write-routes', () => ({
  MoneyServiceError: class extends Error {},
  forwardWriteRequestToMoneyService: jest.fn(),
}));

import { GET } from '@/app/api/admin/sample-codes/summary/route';
import { AuthError } from '@/lib/auth/errors';

beforeEach(() => {
  jest.resetAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockSummary.mockResolvedValue({ totals: { issued: 3 } });
});

it.each([
  [401, 'UNAUTHORIZED'],
  [403, 'FORBIDDEN'],
])('answers %i before reading anything', async (status, code) => {
  mockRequireAdmin.mockRejectedValue(new AuthError('no', code, status));
  const response = await GET();
  expect(response.status).toBe(status);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(mockSummary).not.toHaveBeenCalled();
});

it('returns the summary, uncached', async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({ totals: { issued: 3 } });
});

it('answers 500 without the database message, and logs no code', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockSummary.mockRejectedValue(new Error('row FREE-TON-ABCDEFGHJK broke'));
  const response = await GET();
  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain('broke');
  expect(JSON.stringify(log.mock.calls)).not.toContain('ABCDEFGHJK');
  log.mockRestore();
});
