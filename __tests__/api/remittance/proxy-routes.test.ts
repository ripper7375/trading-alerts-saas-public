/**
 * @jest-environment node
 */

/**
 * The monolith's remittance routes (Milestone 3) only check who asks and forward to
 * money-service: admin first, the right path and method, the step-up header and nothing else,
 * and no local fallback.
 */

jest.mock('server-only', () => ({}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));

const mockForward = jest.fn();
jest.mock('@/lib/money-service/write-routes', () => {
  class MoneyServiceError extends Error {
    constructor(
      public readonly status: number,
      public readonly body: unknown
    ) {
      super('money-service');
    }
  }
  return {
    MoneyServiceError,
    forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
  };
});

import { NextRequest } from 'next/server';

import * as configRoute from '@/app/api/admin/remittance/config/route';
import * as countryRoute from '@/app/api/admin/remittance/countries/[code]/route';
import * as topupAction from '@/app/api/admin/remittance/topups/[id]/[action]/route';
import * as withdrawalList from '@/app/api/admin/remittance/withdrawals/route';
import * as withdrawalAction from '@/app/api/admin/remittance/withdrawals/[id]/[action]/route';
import * as agentWithdrawals from '@/app/api/remittance/agent/withdrawals/route';
import { AuthError } from '@/lib/auth/errors';
import { MoneyServiceError } from '@/lib/money-service/write-routes';

const request = (method = 'POST', url = 'http://localhost/x') =>
  new NextRequest(url, {
    method,
    ...(method === 'GET' ? {} : { body: '{}' }),
  });
const params = <T>(value: T) => ({ params: Promise.resolve(value) });

const forwarded = () => {
  const [, path, options] = mockForward.mock.calls[0]!;
  return { path, ...(options as object) };
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin' } });
  mockSession.mockResolvedValue({ user: { id: 'agent-user' } });
  mockForward.mockResolvedValue({ ok: true });
});

const STEP_UP = { forwardHeaders: ['X-Payout-Step-Up'] };

describe('admin proxy routes', () => {
  it.each([
    [
      'PATCH config',
      () => configRoute.PATCH(request('PATCH')),
      { path: '/v1/remittance/admin/config', method: 'PATCH' },
    ],
    [
      'PATCH a country',
      () => countryRoute.PATCH(request('PATCH'), params({ code: 'TH/../x' })),
      {
        path: '/v1/remittance/admin/countries/TH%2F..%2Fx',
        method: 'PATCH',
      },
    ],
    [
      'confirm a top-up',
      () =>
        topupAction.POST(request(), params({ id: 't1', action: 'confirm' })),
      { path: '/v1/remittance/admin/topups/t1/confirm', method: 'POST' },
    ],
    [
      'mark a withdrawal paid',
      () =>
        withdrawalAction.POST(
          request(),
          params({ id: 'w1', action: 'mark-paid' })
        ),
      {
        path: '/v1/remittance/admin/withdrawals/w1/mark-paid',
        method: 'POST',
      },
    ],
    [
      'list withdrawals by status',
      () =>
        withdrawalList.GET(
          request('GET', 'http://localhost/x?status=REQUESTED&other=1')
        ),
      {
        path: '/v1/remittance/admin/withdrawals?status=REQUESTED',
        method: 'GET',
      },
    ],
  ])('%s forwards with only the step-up header', async (_l, call, expected) => {
    const response = await call();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(forwarded()).toEqual({ ...expected, ...STEP_UP });
    expect(mockRequireAdmin).toHaveBeenCalled();
  });

  it('forwards nothing for a caller who is not an admin', async () => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('Forbidden', 'FORBIDDEN', 403)
    );

    const response = await configRoute.PATCH(request('PATCH'));

    expect(response.status).toBe(403);
    expect(mockForward).not.toHaveBeenCalled();
  });

  it.each([
    [topupAction, 'approve'],
    [withdrawalAction, 'confirm'],
    [withdrawalAction, '../config'],
  ])(
    '404 for an unknown action, never forwarded (%#)',
    async (route, action) => {
      const response = await route.POST(request(), params({ id: 'x', action }));

      expect(response.status).toBe(404);
      expect(mockForward).not.toHaveBeenCalled();
    }
  );

  it("passes money-service's refusal through", async () => {
    mockForward.mockRejectedValue(
      new MoneyServiceError(403, { code: 'PAYOUT_STEP_UP_REQUIRED' })
    );

    const response = await configRoute.PATCH(request('PATCH'));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: 'PAYOUT_STEP_UP_REQUIRED' });
  });

  it('has no local fallback when money-service cannot be reached', async () => {
    mockForward.mockRejectedValue(new Error('ECONNREFUSED'));

    const response = await configRoute.PATCH(request('PATCH'));

    expect(response.status).toBe(500);
  });
});

describe('agent proxy routes', () => {
  it('forward for a signed-in user without any admin check', async () => {
    await agentWithdrawals.POST(request());

    expect(forwarded()).toEqual({
      path: '/v1/remittance/agent/withdrawals',
      method: 'POST',
      ...STEP_UP,
    });
    expect(mockRequireAdmin).not.toHaveBeenCalled();
  });

  it('401 and nothing forwarded without a session', async () => {
    mockSession.mockResolvedValue(null);

    const response = await agentWithdrawals.POST(request());

    expect(response.status).toBe(401);
    expect(mockForward).not.toHaveBeenCalled();
  });
});
