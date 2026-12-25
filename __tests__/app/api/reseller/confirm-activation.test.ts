/**
 * @jest-environment node
 */

/**
 * POST /api/admin/resellers/settlements/[settlementId]/confirm (claim on redeem): once
 * money-service has confirmed, buyers who registered one of the settlement's codes get PRO. A
 * failure there never turns a confirmed payment into an error.
 */

const mockForward = jest.fn();
const mockActivate = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: async () => ({ user: { id: 'admin-1', role: 'ADMIN' } }),
}));
jest.mock('@/lib/reseller/activation', () => ({
  activateClaimsForSettlement: (...a: unknown[]) => mockActivate(...a),
}));
jest.mock('@/lib/reseller/admin-api', () => ({
  forwardPrivileged: (...a: unknown[]) => mockForward(...a),
  parseJsonBody: async (request: Request) => request.json(),
  handleAdminError: () => new Response(null, { status: 409 }),
}));

import { NextRequest, NextResponse } from 'next/server';

import { POST } from '@/app/api/admin/resellers/settlements/[settlementId]/confirm/route';

const call = () =>
  POST(
    new NextRequest(
      'http://localhost/api/admin/resellers/settlements/s1/confirm',
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    ),
    { params: Promise.resolve({ settlementId: 'stl-1' }) }
  );

beforeEach(() => {
  jest.resetAllMocks();
  mockForward.mockResolvedValue(NextResponse.json({ status: 'CONFIRMED' }));
  mockActivate.mockResolvedValue({ activated: 1, blocked: 0 });
});

describe('activation after a confirmed payment', () => {
  it('activates the settlement claims after a 200 from money-service', async () => {
    const response = await call();
    expect(response.status).toBe(200);
    expect(mockActivate).toHaveBeenCalledWith('stl-1');
  });

  it.each([409, 422])(
    'does not activate when money-service answers %s',
    async (status) => {
      mockForward.mockResolvedValue(NextResponse.json({}, { status }));
      expect((await call()).status).toBe(status);
      expect(mockActivate).not.toHaveBeenCalled();
    }
  );

  it('does not activate when the confirm throws', async () => {
    mockForward.mockRejectedValue(new Error('UNDERPAID'));
    await call();
    expect(mockActivate).not.toHaveBeenCalled();
  });

  it('still answers 200 when activation throws', async () => {
    mockActivate.mockRejectedValue(new Error('deadlock'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const response = await call();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'CONFIRMED' });
    log.mockRestore();
  });
});
