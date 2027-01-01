/**
 * @jest-environment node
 */
/**
 * UB-6c1: the four admin APIs that check the role themselves tell detection when they refuse a
 * signed-in account that is not an administrator, and answer exactly as before.
 */

import { NextRequest } from 'next/server';

const mockGetServerSession = jest.fn();
const mockReport = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('next-auth', () => ({
  __esModule: true,
  getServerSession: (...a: unknown[]) => mockGetServerSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({
  __esModule: true,
  authOptions: {},
}));
jest.mock('@/lib/db/prisma', () => ({ __esModule: true, prisma: {} }));
jest.mock('@/lib/security/user-ban/privileged-route', () => ({
  __esModule: true,
  reportInlineAdminDenial: (...a: unknown[]) => mockReport(...a),
}));

import { GET as analytics } from '@/app/api/admin/analytics/route';
import { GET as apiUsage } from '@/app/api/admin/api-usage/route';
import { GET as errorLogs } from '@/app/api/admin/error-logs/route';
import { GET as users } from '@/app/api/admin/users/route';

const request = (path: string): NextRequest =>
  new NextRequest(`http://localhost${path}`);

const ROUTES: Array<[string, () => Promise<Response>]> = [
  ['/api/admin/analytics', () => analytics()],
  ['/api/admin/api-usage', () => apiUsage(request('/api/admin/api-usage'))],
  ['/api/admin/error-logs', () => errorLogs(request('/api/admin/error-logs'))],
  ['/api/admin/users', () => users(request('/api/admin/users'))],
];

beforeEach(() => {
  jest.clearAllMocks();
  mockReport.mockReset();
  mockReport.mockResolvedValue(undefined);
});

describe.each(ROUTES)('%s', (_path, call) => {
  const refused = async (): Promise<[number, unknown]> => {
    const response = await call();
    return [response.status, await response.json()];
  };

  it('reports a signed-in account that is not an administrator', async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', role: 'USER' },
    });
    await expect(refused()).resolves.toEqual([
      403,
      { error: 'Forbidden: Admin access required' },
    ]);
    expect(mockReport).toHaveBeenCalledWith('user-1');
  });

  it('refuses the same way when the report fails', async () => {
    mockGetServerSession.mockResolvedValue({
      user: { id: 'user-1', role: 'USER' },
    });
    mockReport.mockRejectedValue(new Error('no'));
    await expect(refused()).resolves.toEqual([
      403,
      { error: 'Forbidden: Admin access required' },
    ]);
  });

  it('does not report a visitor who is not signed in', async () => {
    mockGetServerSession.mockResolvedValue(null);
    await expect(refused()).resolves.toEqual([401, { error: 'Unauthorized' }]);
    expect(mockReport).not.toHaveBeenCalled();
  });
});
