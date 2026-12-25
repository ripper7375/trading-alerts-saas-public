/**
 * @jest-environment node
 */

/** The buyer's report route and the admin's two report routes (claim on redeem, Stage 1). */

const mockSession = jest.fn();
const mockRate = jest.fn();
const mockCreate = jest.fn();
const mockList = jest.fn();
const mockDecide = jest.fn();
const mockRequireAdmin = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
jest.mock('@/lib/reseller/portal-api', () => {
  const real = jest.requireActual('@/lib/reseller/admin-api');
  return {
    PORTAL_BUDGETS: { codeReport: { prefix: 'p', limit: 5, windowSeconds: 1 } },
    enforcePortalRateLimit: (...a: unknown[]) => mockRate(...a),
    handlePortalError: real.handleAdminError,
    parseJsonBody: real.parseJsonBody,
    portalJson: real.adminJson,
  };
});
const mockClaimsOn = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  ...jest.requireActual('@/lib/reseller/config'),
  isResellerClaimEnabled: () => mockClaimsOn(),
}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));
jest.mock('@/lib/reseller/code-reports', () => ({
  createCodeReport: (...a: unknown[]) => mockCreate(...a),
  listCodeReports: (...a: unknown[]) => mockList(...a),
  decideCodeReport: (...a: unknown[]) => mockDecide(...a),
}));

import { NextRequest } from 'next/server';

import { GET as listReports } from '@/app/api/admin/resellers/code-reports/route';
import { AuthError } from '@/lib/auth/errors';
import { PATCH } from '@/app/api/admin/resellers/code-reports/[reportId]/route';
import { POST } from '@/app/api/reseller/code-reports/route';

const json = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const send = (body: unknown) =>
  POST(json('/api/reseller/code-reports', 'POST', body));
const decide = (body: unknown) =>
  PATCH(json('/api/admin/resellers/code-reports/rep-1', 'PATCH', body), {
    params: Promise.resolve({ reportId: 'rep-1' }),
  });

beforeEach(() => {
  jest.resetAllMocks();
  mockSession.mockResolvedValue({ user: { id: 'u1' } });
  mockClaimsOn.mockResolvedValue(true);
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
  mockRate.mockResolvedValue(undefined);
  mockCreate.mockResolvedValue({ reportId: 'rep-1' });
  mockList.mockResolvedValue([]);
  mockDecide.mockResolvedValue(undefined);
});

describe('POST /api/reseller/code-reports', () => {
  const valid = { rawCode: 'DAVIN-TON-X', sellerContact: '@seller' };

  it('answers 401 signed out', async () => {
    mockSession.mockResolvedValue(null);
    expect((await send(valid)).status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('takes no report of a typed code while claims are off, but keeps a claimant\u2019s', async () => {
    mockClaimsOn.mockResolvedValue(false);
    expect((await send(valid)).status).toBe(404);
    expect(mockCreate).not.toHaveBeenCalled();
    const own = { codeId: 'code-1', sellerContact: '@seller' };
    expect((await send(own)).status).toBe(201);
  });

  it('counts the request against the account, then records it for that account', async () => {
    const response = await send({ ...valid, channel: 'LINE', note: 'paid' });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ reportId: 'rep-1' });
    expect(mockRate).toHaveBeenCalledWith('u1', expect.anything());
    expect(mockCreate).toHaveBeenCalledWith({
      userId: 'u1',
      rawCode: 'DAVIN-TON-X',
      sellerContact: '@seller',
      channel: 'LINE',
      note: 'paid',
    });
  });

  it('accepts a claim id in place of the typed code', async () => {
    await send({ codeId: 'code-1', sellerContact: '@s' });
    expect(mockCreate).toHaveBeenCalledWith({
      userId: 'u1',
      codeId: 'code-1',
      sellerContact: '@s',
    });
  });

  it.each([
    ['no seller', { rawCode: 'X' }],
    ['an empty seller', { rawCode: 'X', sellerContact: '  ' }],
    ['a long seller', { rawCode: 'X', sellerContact: 'a'.repeat(101) }],
    ['a long note', { ...valid, note: 'a'.repeat(501) }],
    ['an unknown channel', { ...valid, channel: 'EMAIL' }],
    ['both code and id', { ...valid, codeId: 'code-1' }],
    ['neither', { sellerContact: '@s' }],
    ['an extra field', { ...valid, userId: 'someone-else' }],
  ])('refuses %s with 400', async (_l, body) => {
    expect((await send(body)).status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe('the admin routes', () => {
  it('need an admin', async () => {
    mockRequireAdmin.mockRejectedValue(new AuthError('no', 'FORBIDDEN', 403));
    expect((await listReports()).status).toBe(403);
    expect((await decide({ decision: 'UPHELD' })).status).toBe(403);
    expect(mockDecide).not.toHaveBeenCalled();
  });

  it('list the reports and record a decision', async () => {
    expect(await (await listReports()).json()).toEqual({ reports: [] });
    expect((await decide({ decision: 'DISMISSED' })).status).toBe(200);
    expect(mockDecide).toHaveBeenCalledWith(
      'rep-1',
      'DISMISSED',
      'admin-1',
      null
    );
    expect((await decide({ decision: 'DELETE' })).status).toBe(400);
  });
});
