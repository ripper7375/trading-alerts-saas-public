/**
 * @jest-environment node
 */

/** POST /api/admin/resellers/codes/[codeId]/release-claim */

const mockRequireAdmin = jest.fn();
const mockRelease = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
jest.mock('@/lib/reseller/inventory-ops', () => ({
  releaseClaim: (...a: unknown[]) => mockRelease(...a),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/admin/resellers/codes/[codeId]/release-claim/route';
import { AuthError } from '@/lib/auth/errors';

const call = (body: unknown) =>
  POST(
    new NextRequest(
      'http://localhost/api/admin/resellers/codes/code-1/release-claim',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }
    ),
    { params: Promise.resolve({ codeId: 'code-1' }) }
  );

beforeEach(() => {
  jest.resetAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockRelease.mockResolvedValue(undefined);
});

it('releases with the reason for an admin', async () => {
  expect((await call({ reason: 'wrong account' })).status).toBe(200);
  expect(mockRelease).toHaveBeenCalledWith(
    'code-1',
    'wrong account',
    'admin-1',
    null
  );
});

it('needs an admin and a reason', async () => {
  expect((await call({ reason: 'x' })).status).toBe(400);
  mockRequireAdmin.mockRejectedValue(new AuthError('no', 'FORBIDDEN', 403));
  expect((await call({ reason: 'wrong account' })).status).toBe(403);
  expect(mockRelease).not.toHaveBeenCalled();
});
