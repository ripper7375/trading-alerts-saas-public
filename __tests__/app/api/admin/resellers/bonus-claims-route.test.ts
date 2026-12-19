/**
 * @jest-environment node
 */

/**
 * PATCH /api/admin/resellers/bonus-claims/[claimId] (Reseller Milestone 4): validates, then forwards
 * the VALIDATED body to money-service with the Step-Up token. Behaviour, not just source.
 */

jest.mock('server-only', () => ({}));

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: () => mockRequireAdmin(),
}));
const mockForward = jest.fn();
jest.mock('@/lib/money-service/write-routes', () => {
  class MoneyServiceError extends Error {
    constructor(
      public status: number,
      public body: Record<string, unknown>
    ) {
      super('money');
    }
  }
  return {
    MoneyServiceError,
    forwardWriteRequestToMoneyService: (...a: unknown[]) => mockForward(...a),
  };
});

import { NextRequest } from 'next/server';

import { PATCH } from '@/app/api/admin/resellers/bonus-claims/[claimId]/route';
import { MoneyServiceError } from '@/lib/money-service/write-routes';

const call = (body: unknown, headers: Record<string, string> = {}) =>
  PATCH(
    new NextRequest(
      'http://localhost/api/admin/resellers/bonus-claims/clm%201',
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }
    ),
    { params: Promise.resolve({ claimId: 'clm 1' }) }
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockForward.mockResolvedValue({ claimId: 'clm 1', status: 'PAID' });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('PATCH bonus-claims/[claimId]', () => {
  it('forwards the validated body as a POST to the encoded money-service decide path, with the step-up token', async () => {
    const response = await call(
      {
        action: 'PAY',
        payoutMethod: 'SKRILL',
        payoutReference: 'SK-998877',
        paidAt: '2026-12-16T10:00:00Z',
        verifiedOrganicViews: 8000,
        targetGeoSharePct: 70,
        botCheckPassed: true,
      },
      { 'x-payout-step-up': 'tok', 'idempotency-key': 'idem-1' }
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const [forwarded, path] = mockForward.mock.calls[0] as [Request, string];
    expect(path).toBe('/v1/reseller/bonus-claims/clm%201/decide');
    expect(forwarded.method).toBe('POST');
    expect(forwarded.headers.get('x-payout-step-up')).toBe('tok');
    expect(forwarded.headers.get('idempotency-key')).toBe('idem-1');
    expect(JSON.parse(await forwarded.text())).toEqual({
      action: 'PAY',
      payoutMethod: 'SKRILL',
      payoutReference: 'SK-998877',
      paidAt: '2026-12-16T10:00:00.000Z',
      verifiedOrganicViews: 8000,
      targetGeoSharePct: 70,
      botCheckPassed: true,
    });
  });

  it('answers 400 and forwards nothing for an invalid body, an unknown key or unparseable JSON', async () => {
    for (const body of [
      { action: 'PAY' },
      { action: 'UNDER_REVIEW', adminId: 'evil' },
      {
        action: 'APPROVE',
        verifiedOrganicViews: 1.5,
        targetGeoSharePct: 70,
        botCheckPassed: true,
      },
      '{not json',
    ]) {
      const response = await call(body);
      expect(response.status).toBe(400);
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
    expect(mockForward).not.toHaveBeenCalled();
  });

  it('is refused (and nothing is forwarded) when the caller is not an admin', async () => {
    mockRequireAdmin.mockRejectedValue(
      Object.assign(new Error('no'), {
        name: 'AuthError',
        statusCode: 403,
        code: 'FORBIDDEN',
      })
    );
    const response = await call({ action: 'UNDER_REVIEW' });
    expect([401, 403, 500]).toContain(response.status);
    expect(mockForward).not.toHaveBeenCalled();
  });

  it('passes a money-service refusal straight back (422 TAX_DOC_UNVERIFIED) and never falls back locally', async () => {
    mockForward.mockRejectedValue(
      new MoneyServiceError(422, {
        error: 'W-8BEN',
        code: 'TAX_DOC_UNVERIFIED',
      })
    );
    const response = await call({ action: 'UNDER_REVIEW' });
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      error: 'W-8BEN',
      code: 'TAX_DOC_UNVERIFIED',
    });
    expect(mockForward).toHaveBeenCalledTimes(1);
  });
});
