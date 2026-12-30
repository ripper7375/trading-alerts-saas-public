/**
 * @jest-environment node
 */

/**
 * The sample routes under `/api/admin/fraud-alerts/[id]/` (order T2b) and the refusal of Block
 * on a cluster finding.
 */

const mockRequireAdmin = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  __esModule: true,
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
jest.mock('server-only', () => ({}));

const mockFindAlert = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    fraudAlert: { findUnique: (...a: unknown[]) => mockFindAlert(...a) },
    user: { findUnique: jest.fn(async () => null) },
  },
}));

const mockBlock = jest.fn();
const mockUpdate = jest.fn();
jest.mock('@/lib/fraud/fraud-detection.service', () => ({
  __esModule: true,
  blockUserFromFraudAlert: (...a: unknown[]) => mockBlock(...a),
  updateFraudAlertStatus: (...a: unknown[]) => mockUpdate(...a),
}));

const mockRead = jest.fn();
const mockEnd = jest.fn();
const mockRestore = jest.fn();
jest.mock('@/lib/sample-code/cluster-actions', () => ({
  __esModule: true,
  SAMPLE_CLUSTER_PATTERN: 'SAMPLE_CODE_CLUSTER',
  readSampleCluster: (...a: unknown[]) => mockRead(...a),
  endMemberSample: (...a: unknown[]) => mockEnd(...a),
  restoreMemberSample: (...a: unknown[]) => mockRestore(...a),
}));

import { NextRequest, type NextResponse } from 'next/server';

import { PATCH } from '@/app/api/admin/fraud-alerts/[id]/route';
import { POST as endRoute } from '@/app/api/admin/fraud-alerts/[id]/end-sample/route';
import { POST as restoreRoute } from '@/app/api/admin/fraud-alerts/[id]/restore-sample/route';
import { GET as samplesRoute } from '@/app/api/admin/fraud-alerts/[id]/samples/route';
import { AuthError } from '@/lib/auth/errors';
import { AdminApiError } from '@/lib/reseller/admin-api';

const params = { params: Promise.resolve({ id: 'alert-1' }) };

function request(path: string, method = 'GET', body?: unknown): NextRequest {
  return new NextRequest(
    `https://app.example.com/api/admin/fraud-alerts${path}`,
    {
      method,
      ...(body !== undefined && {
        body: JSON.stringify(body),
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': '203.0.113.9',
        },
      }),
    }
  );
}

const VALID = { userId: 'second', reason: 'second free period' };

const CALLS: Array<[string, (body: unknown) => Promise<NextResponse>]> = [
  [
    'end-sample',
    (body) =>
      endRoute(request('/alert-1/end-sample', 'POST', body), {
        params: Promise.resolve({ id: 'alert-1' }),
      }),
  ],
  [
    'restore-sample',
    (body) =>
      restoreRoute(request('/alert-1/restore-sample', 'POST', body), {
        params: Promise.resolve({ id: 'alert-1' }),
      }),
  ],
];

const opFor = (name: string) => (name === 'end-sample' ? mockEnd : mockRestore);

beforeEach(() => {
  jest.clearAllMocks();
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockRead.mockResolvedValue({ exemptReasons: [], members: [] });
  mockEnd.mockResolvedValue(undefined);
  mockRestore.mockResolvedValue(undefined);
});

describe.each(CALLS)('POST %s', (name, call) => {
  it('passes the member, the reason and the admin on', async () => {
    const response = await call(VALID);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(opFor(name)).toHaveBeenCalledWith({
      alertId: 'alert-1',
      userId: 'second',
      reason: 'second free period',
      adminId: 'admin-1',
      ipAddress: '203.0.113.9',
    });
  });

  it.each([
    ['no reason', { userId: 'second' }],
    ['a blank reason', { userId: 'second', reason: '   ' }],
    ['a reason under 10 characters', { userId: 'second', reason: 'because' }],
    ['no member', { reason: 'second free period' }],
  ])('refuses %s', async (_case, body) => {
    const response = await call(body);

    expect(response.status).toBe(400);
    expect(opFor(name)).not.toHaveBeenCalled();
  });

  it('answers a refusal with its status and code', async () => {
    opFor(name).mockRejectedValue(
      new AdminApiError(409, 'CLUSTER_EXEMPT', 'This cluster is exempt')
    );

    const response = await call(VALID);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'CLUSTER_EXEMPT' });
  });

  it.each([
    ['not signed in', new AuthError('Unauthorized', 'UNAUTHORIZED', 401), 401],
    ['not an admin', new AuthError('Forbidden', 'FORBIDDEN', 403), 403],
  ])('refuses a caller who is %s', async (_case, error, status) => {
    mockRequireAdmin.mockRejectedValue(error);

    const response = await call(VALID);

    expect(response.status).toBe(status);
    expect(opFor(name)).not.toHaveBeenCalled();
  });
});

describe('GET samples', () => {
  it('returns the cluster', async () => {
    const response = await samplesRoute(request('/alert-1/samples'), params);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ exemptReasons: [], members: [] });
    expect(mockRead).toHaveBeenCalledWith('alert-1');
  });

  it('refuses a caller who is not an admin before reading', async () => {
    mockRequireAdmin.mockRejectedValue(
      new AuthError('Forbidden', 'FORBIDDEN', 403)
    );

    const response = await samplesRoute(request('/alert-1/samples'), params);

    expect(response.status).toBe(403);
    expect(mockRead).not.toHaveBeenCalled();
  });
});

describe('PATCH BLOCKED', () => {
  const block = () =>
    PATCH(request('/alert-1', 'PATCH', { status: 'BLOCKED' }), {
      params: Promise.resolve({ id: 'alert-1' }),
    });

  it('is refused on a sample cluster finding', async () => {
    mockFindAlert.mockResolvedValue({
      id: 'alert-1',
      userId: 'third',
      pattern: 'SAMPLE_CODE_CLUSTER',
    });

    const response = await block();

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: 'BLOCK_NOT_ALLOWED' });
    expect(mockBlock).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('still works on other alerts', async () => {
    const row = {
      id: 'alert-1',
      userId: 'u1',
      pattern: '3DAY_PLAN_REUSE',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    mockFindAlert.mockResolvedValue(row);

    const response = await block();

    expect(response.status).toBe(200);
    expect(mockBlock).toHaveBeenCalledWith('alert-1', 'admin-1', undefined);
  });
});
