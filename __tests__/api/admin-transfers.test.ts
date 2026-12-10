/**
 * @jest-environment node
 */

/**
 * WP-B3: the admin transfer routes. Admin only, never cached; the money rules
 * themselves are tested in __tests__/lib/transfer/review.test.ts.
 */

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));

const mockApprove = jest.fn();
const mockReject = jest.fn();
const mockRefund = jest.fn();
jest.mock('@/lib/transfer/review', () => ({
  __esModule: true,
  approveTransfer: (...a: unknown[]) => mockApprove(...a),
  rejectTransfer: (...a: unknown[]) => mockReject(...a),
  refundTransfer: (...a: unknown[]) => mockRefund(...a),
}));

const mockList = jest.fn();
const mockSlipUrl = jest.fn();
const mockCsv = jest.fn();
jest.mock('@/lib/transfer/admin', () => ({
  __esModule: true,
  TRANSFER_STATUSES: [
    'AWAITING_SLIP',
    'PENDING_REVIEW',
    'APPROVED',
    'REJECTED',
    'EXPIRED',
    'REFUNDED',
  ],
  listTransfers: (...a: unknown[]) => mockList(...a),
  slipUrlOf: (...a: unknown[]) => mockSlipUrl(...a),
  exportTransfersCsv: (...a: unknown[]) => mockCsv(...a),
}));

jest.mock('@/lib/logger', () => ({
  __esModule: true,
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { NextRequest } from 'next/server';

import { POST as approve } from '@/app/api/admin/transfers/[id]/approve/route';
import { POST as refund } from '@/app/api/admin/transfers/[id]/refund/route';
import { POST as reject } from '@/app/api/admin/transfers/[id]/reject/route';
import { GET as slip } from '@/app/api/admin/transfers/[id]/slip/route';
import { GET as exportCsv } from '@/app/api/admin/transfers/export/route';
import { GET as list } from '@/app/api/admin/transfers/route';
import { AuthError } from '@/lib/auth/errors';

const params = (id = 'ord-1') => ({ params: Promise.resolve({ id }) });
const request = (url: string, body?: unknown) =>
  new NextRequest(`https://app.example.com${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    ...(body !== undefined && {
      body: typeof body === 'string' ? body : JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    }),
  });

const GOOD_APPROVAL = {
  bankReference: 'BK-1',
  amountReceivedThb: 3325,
  transferredAt: '2026-12-15T09:00:00.000Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockApprove.mockResolvedValue({
    ok: true,
    periodEndsAt: new Date('2027-04-15T00:00:00Z'),
    bonusMonths: 0,
    differenceThb: 0,
  });
  mockReject.mockResolvedValue({ ok: true });
  mockRefund.mockResolvedValue({ ok: true, accessEnded: true });
  mockList.mockResolvedValue([{ id: 'ord-1' }]);
  mockSlipUrl.mockResolvedValue('https://signed.example/slip');
  mockCsv.mockResolvedValue('reference,status\r\n');
});

describe('every admin transfer route is admin only', () => {
  const calls = {
    list: () => list(request('/api/admin/transfers')),
    export: () => exportCsv(request('/api/admin/transfers/export')),
    slip: () => slip(request('/api/admin/transfers/ord-1/slip'), params()),
    approve: () => approve(request('/x', GOOD_APPROVAL), params()),
    reject: () => reject(request('/x', { reason: 'no' }), params()),
    refund: () => refund(request('/x', {}), params()),
  };

  it.each(Object.entries(calls))(
    '%s refuses a non-admin and does nothing',
    async (_name, call) => {
      mockRequireAdmin.mockRejectedValue(
        new AuthError('nope', 'ADMIN_REQUIRED', 403)
      );
      const response = await call();
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'ADMIN_REQUIRED' });
      for (const fn of [
        mockApprove,
        mockReject,
        mockRefund,
        mockList,
        mockSlipUrl,
        mockCsv,
      ]) {
        expect(fn).not.toHaveBeenCalled();
      }
    }
  );

  it.each(Object.entries(calls))('%s is never cached', async (_name, call) => {
    expect((await call()).headers.get('cache-control')).toMatch(/no-store/);
  });
});

describe('GET /api/admin/transfers', () => {
  it('lists, filtering by a known status only', async () => {
    const response = await list(
      request('/api/admin/transfers?status=PENDING_REVIEW')
    );
    expect(await response.json()).toEqual({ transfers: [{ id: 'ord-1' }] });
    expect(mockList).toHaveBeenCalledWith('PENDING_REVIEW');

    await list(request('/api/admin/transfers?status=garbage'));
    expect(mockList).toHaveBeenLastCalledWith(undefined);
  });
});

describe('GET .../{id}/slip', () => {
  it('redirects to the short-lived URL', async () => {
    const response = await slip(request('/x'), params());
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(
      'https://signed.example/slip'
    );
  });

  it('is 404 when there is no slip', async () => {
    mockSlipUrl.mockResolvedValue(null);
    expect((await slip(request('/x'), params())).status).toBe(404);
  });
});

describe('POST .../{id}/approve', () => {
  it('passes the admin id and the parsed values', async () => {
    const response = await approve(request('/x', GOOD_APPROVAL), params());
    expect(response.status).toBe(200);
    expect(mockApprove).toHaveBeenCalledWith({
      orderId: 'ord-1',
      adminId: 'admin-1',
      bankReference: 'BK-1',
      amountReceivedThb: 3325,
      transferredAt: new Date('2026-12-15T09:00:00.000Z'),
    });
    expect(await response.json()).toEqual({
      periodEndsAt: '2027-04-15T00:00:00.000Z',
      bonusMonths: 0,
      differenceThb: 0,
    });
  });

  it.each([
    'not json',
    {},
    { bankReference: 'x', amountReceivedThb: '3325', transferredAt: 'now' },
  ])('is 400 for the body %p', async (body) => {
    const response = await approve(request('/x', body), params());
    expect(response.status).toBe(400);
    expect(mockApprove).not.toHaveBeenCalled();
  });

  it.each([
    ['NOT_FOUND', 404],
    ['NOT_PENDING', 409],
    ['BANK_REFERENCE_USED', 409],
    ['LIVE_CARD_SUBSCRIPTION', 409],
    ['UNDERPAID', 422],
    ['INVALID_INPUT', 400],
  ])('maps %s to %i', async (reason, status) => {
    mockApprove.mockResolvedValue({ ok: false, reason });
    const response = await approve(request('/x', GOOD_APPROVAL), params());
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code: reason });
  });

  it('is 500 with no detail when the database fails', async () => {
    mockApprove.mockRejectedValue(new Error('connection string leaked?'));
    const response = await approve(request('/x', GOOD_APPROVAL), params());
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain(
      'connection string'
    );
  });
});

describe('POST .../{id}/reject', () => {
  it('needs a text reason and passes it on', async () => {
    await reject(request('/x', { reason: 'Wrong amount' }), params());
    expect(mockReject).toHaveBeenCalledWith({
      orderId: 'ord-1',
      adminId: 'admin-1',
      reason: 'Wrong amount',
    });
    expect((await reject(request('/x', {}), params())).status).toBe(400);
  });
});

describe('POST .../{id}/refund', () => {
  it('refunds and says whether access ended', async () => {
    const response = await refund(request('/x', {}), params());
    expect(await response.json()).toEqual({ accessEnded: true });
    expect(mockRefund).toHaveBeenCalledWith({
      orderId: 'ord-1',
      adminId: 'admin-1',
    });
  });

  it('maps NOT_PENDING to 409', async () => {
    mockRefund.mockResolvedValue({ ok: false, reason: 'NOT_PENDING' });
    expect((await refund(request('/x', {}), params())).status).toBe(409);
  });
});

describe('GET /api/admin/transfers/export', () => {
  it('returns a CSV attachment', async () => {
    const response = await exportCsv(request('/x'));
    expect(response.headers.get('content-type')).toMatch(/text\/csv/);
    expect(response.headers.get('content-disposition')).toMatch(
      /attachment; filename="transfers-\d{4}-\d{2}-\d{2}\.csv"/
    );
    expect(await response.text()).toContain('reference,status');
  });
});
