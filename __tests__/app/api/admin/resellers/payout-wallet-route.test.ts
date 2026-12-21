/**
 * @jest-environment node
 */

/**
 * POST /api/admin/resellers/[id]/payout-wallet (reseller hardening, 2026-12-21): validates (shape and
 * Base58Check checksum), then forwards the VALIDATED body to money-service with the Step-Up token.
 * There is no local fallback, and the generic PATCH can no longer change this wallet.
 * Behaviour, not just source.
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
const mockProfileUpdate = jest.fn();
const mockProfileFind = jest.fn();
jest.mock('@/lib/db/prisma', () => {
  const prisma: Record<string, unknown> = {
    resellerProfile: {
      update: (...a: unknown[]) => mockProfileUpdate(...a),
      findUnique: (...a: unknown[]) => mockProfileFind(...a),
    },
    resellerAuditLog: { create: jest.fn() },
  };
  prisma['$transaction'] = (fn: (tx: unknown) => unknown) => fn(prisma);
  return { prisma };
});

import { NextRequest } from 'next/server';

import { PATCH } from '@/app/api/admin/resellers/[id]/route';
import { POST } from '@/app/api/admin/resellers/[id]/payout-wallet/route';
import { MoneyServiceError } from '@/lib/money-service/write-routes';

const WALLET = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TYPO = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u';

const call = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest(
      'http://localhost/api/admin/resellers/res%201/payout-wallet',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }
    ),
    { params: Promise.resolve({ id: 'res 1' }) }
  );

const patch = (body: unknown) =>
  PATCH(
    new NextRequest('http://localhost/api/admin/resellers/res-1', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: 'res-1' }) }
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockForward.mockResolvedValue({
    resellerId: 'res 1',
    changed: true,
    cleared: false,
  });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('POST payout-wallet', () => {
  it('forwards the validated body as a POST to the encoded money-service path, with the Step-Up token', async () => {
    const response = await call(
      { payoutWalletTrc20: `  ${WALLET}  ` },
      { 'x-payout-step-up': 'tok' }
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const [forwarded, path] = mockForward.mock.calls[0] as [Request, string];
    expect(path).toBe('/v1/reseller/resellers/res%201/payout-wallet');
    expect(forwarded.method).toBe('POST');
    expect(forwarded.headers.get('x-payout-step-up')).toBe('tok');
    // the trimmed, validated value is forwarded, never the raw body
    expect(JSON.parse(await forwarded.text())).toEqual({
      payoutWalletTrc20: WALLET,
    });
  });

  it('forwards an empty string to clear the wallet', async () => {
    await call({ payoutWalletTrc20: '' }, { 'x-payout-step-up': 'tok' });
    const [forwarded] = mockForward.mock.calls[0] as [Request];
    expect(JSON.parse(await forwarded.text())).toEqual({
      payoutWalletTrc20: '',
    });
  });

  it('fails closed without a valid Step-Up code: money-service refuses (403) and the route changes nothing itself', async () => {
    mockForward.mockRejectedValue(
      new MoneyServiceError(403, {
        error: 'Fresh authenticator confirmation required',
        code: 'STEP_UP_REQUIRED',
      })
    );
    const response = await call({ payoutWalletTrc20: WALLET });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'STEP_UP_REQUIRED' });

    // no header was invented, and there was no local write
    const [forwarded] = mockForward.mock.calls[0] as [Request];
    expect(forwarded.headers.get('x-payout-step-up')).toBeNull();
    expect(mockProfileUpdate).not.toHaveBeenCalled();
  });

  it('never falls back locally when money-service is unreachable', async () => {
    mockForward.mockRejectedValue(
      new MoneyServiceError(503, { error: 'unavailable' })
    );
    const response = await call(
      { payoutWalletTrc20: WALLET },
      { 'x-payout-step-up': 'tok' }
    );
    expect(response.status).toBe(503);
    expect(mockProfileUpdate).not.toHaveBeenCalled();
  });

  it('answers 400 and forwards nothing for a typo, a shape-only string, a missing key, an unknown key or bad JSON', async () => {
    for (const body of [
      { payoutWalletTrc20: TYPO },
      { payoutWalletTrc20: `T${'a'.repeat(33)}` },
      {},
      { payoutWalletTrc20: WALLET, registeredTronWallet: WALLET },
      { payoutWalletTrc20: 5 },
      '{not json',
    ]) {
      const response = await call(body, { 'x-payout-step-up': 'tok' });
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
    const response = await call({ payoutWalletTrc20: WALLET });
    expect([401, 403, 500]).toContain(response.status);
    expect(mockForward).not.toHaveBeenCalled();
  });
});

describe('the generic PATCH no longer reaches the View Bonus wallet', () => {
  it('refuses payoutWalletTrc20 (400) and writes nothing', async () => {
    for (const body of [
      { action: 'set_tron_wallets', payoutWalletTrc20: WALLET },
      {
        action: 'set_tron_wallets',
        registeredTronWallet: WALLET,
        payoutWalletTrc20: WALLET,
      },
      { action: 'set_tron_wallets', payoutWalletTrc20: '' },
    ]) {
      const response = await patch(body);
      expect(response.status).toBe(400);
    }
    expect(mockProfileUpdate).not.toHaveBeenCalled();
    expect(mockForward).not.toHaveBeenCalled();
  });

  it('still saves the inbound wallet without a Step-Up, and never touches payoutWalletTrc20', async () => {
    mockProfileFind.mockResolvedValue({ id: 'res-1', status: 'ACTIVE' });
    mockProfileUpdate.mockResolvedValue({
      id: 'res-1',
      registeredTronWallet: WALLET,
      payoutWalletTrc20: null,
    });
    await patch({ action: 'set_tron_wallets', registeredTronWallet: WALLET });

    expect(mockProfileUpdate).toHaveBeenCalledTimes(1);
    const args = mockProfileUpdate.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(args.data).toEqual({ registeredTronWallet: WALLET });
    expect(args.data).not.toHaveProperty('payoutWalletTrc20');
  });

  it('refuses an inbound wallet with a bad checksum (400)', async () => {
    const response = await patch({
      action: 'set_tron_wallets',
      registeredTronWallet: TYPO,
    });
    expect(response.status).toBe(400);
    expect(mockProfileUpdate).not.toHaveBeenCalled();
  });
});
