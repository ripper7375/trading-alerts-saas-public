/**
 * @jest-environment node
 */

/**
 * The web routes of the agent's decisions and of the proof links (Remittance Agent M4c): they only
 * check who asks, forward to money-service as sent, and hand out a 60-second link to the assigned
 * agent or an administrator. Another agent's order is a reported 404.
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

const mockOrigin = jest.fn();
jest.mock('@/lib/csrf', () => ({
  validateOrigin: (...a: unknown[]) => mockOrigin(...a),
  csrfErrorResponse: () => new Response(null, { status: 403 }),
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

const mockReport = jest.fn();
jest.mock('@/lib/security/user-ban/object-signal', () => ({
  reportObjectRefusal: (...a: unknown[]) => mockReport(...a),
}));

const mockAgent = jest.fn();
jest.mock('@/lib/remittance/agent-access', () => ({
  findActiveRemittanceAgent: (...a: unknown[]) => mockAgent(...a),
}));

const mockFindFirst = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    remittanceOrder: {
      findFirst: (...a: unknown[]) => mockFindFirst(...a),
    },
  },
}));

const mockSigned = jest.fn();
jest.mock('@/lib/storage/r2', () => ({
  getSignedObjectUrl: (...a: unknown[]) => mockSigned(...a),
}));

import { NextRequest } from 'next/server';

import * as adminProof from '@/app/api/admin/remittance/orders/[reference]/proof-url/route';
import * as resolve from '@/app/api/admin/remittance/orders/[reference]/resolve/route';
import * as action from '@/app/api/remittance/agent/orders/[reference]/[action]/route';
import * as agentProof from '@/app/api/remittance/agent/orders/[reference]/proof-url/route';
import { AuthError } from '@/lib/auth/errors';
import { MoneyServiceError } from '@/lib/money-service/write-routes';

const REFERENCE = 'RMT-PH-20270102-ABCD2345';
const post = () =>
  new NextRequest('http://localhost/x', { method: 'POST', body: '{}' });
const get = () => new NextRequest('http://localhost/x');
const params = <T>(value: T) => ({ params: Promise.resolve(value) });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockSession.mockResolvedValue({ user: { id: 'agent-user', role: 'USER' } });
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin' } });
  mockOrigin.mockResolvedValue(true);
  mockForward.mockResolvedValue({ reference: REFERENCE, status: 'CONFIRMED' });
  mockAgent.mockResolvedValue({ agentId: 'agent-1' });
  mockFindFirst.mockResolvedValue({
    reference: REFERENCE,
    proofs: [{ r2Key: 'remittance-proofs/x.png', mimeType: 'image/png' }],
  });
  mockSigned.mockResolvedValue('https://storage.example.test/signed');
});

describe('agent decisions', () => {
  const decide = (name: string, reference = REFERENCE) =>
    action.POST(post(), params({ reference, action: name }));

  it.each(['confirm', 'pending-clearing', 'reject', 'amount-mismatch'])(
    'forwards %s to money-service',
    async (name) => {
      expect((await decide(name)).status).toBe(200);
      expect(mockForward.mock.calls[0]![1]).toBe(
        `/v1/remittance/agent/orders/${REFERENCE}/${name}`
      );
    }
  );

  it('forwards nothing without a session, from another site or for an unknown action', async () => {
    mockSession.mockResolvedValueOnce(null);
    expect((await decide('confirm')).status).toBe(401);
    mockOrigin.mockResolvedValueOnce(false);
    expect((await decide('confirm')).status).toBe(403);
    expect((await decide('release')).status).toBe(404);
    expect(mockForward).not.toHaveBeenCalled();
  });

  it('reports a malformed reference and an order that is not theirs, not other refusals', async () => {
    expect((await decide('confirm', '../x')).status).toBe(404);
    expect(mockForward).not.toHaveBeenCalled();
    expect(mockReport).toHaveBeenCalledTimes(1);

    mockForward.mockRejectedValueOnce(
      new MoneyServiceError(404, { code: 'NOT_FOUND' })
    );
    expect((await decide('confirm')).status).toBe(404);
    expect(mockReport).toHaveBeenCalledTimes(2);

    mockForward.mockRejectedValueOnce(
      new MoneyServiceError(409, { code: 'REMITTANCE_HIGH_RISK' })
    );
    const refused = await decide('confirm');
    expect(refused.status).toBe(409);
    await expect(refused.json()).resolves.toMatchObject({
      code: 'REMITTANCE_HIGH_RISK',
    });
    expect(mockReport).toHaveBeenCalledTimes(2);
  });
});

describe('proof links', () => {
  const asAgent = () => agentProof.GET(get(), params({ reference: REFERENCE }));

  it('gives the assigned agent a 60-second link to the stored file', async () => {
    const response = await asAgent();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      url: 'https://storage.example.test/signed',
      expiresInSeconds: 60,
    });
    expect(mockFindFirst.mock.calls[0]![0].where).toEqual({
      reference: REFERENCE,
      assignedAgentId: 'agent-1',
    });
    expect(mockSigned).toHaveBeenCalledWith('remittance-proofs/x.png', {
      store: 'remittance',
      expiresInSeconds: 60,
    });
  });

  it('downloads a PDF instead of showing it', async () => {
    mockFindFirst.mockResolvedValue({
      reference: REFERENCE,
      proofs: [{ r2Key: 'k.pdf', mimeType: 'application/pdf' }],
    });

    await asAgent();

    expect(mockSigned.mock.calls[0]![1]).toMatchObject({
      attachmentFilename: `${REFERENCE}.pdf`,
    });
  });

  it('refuses a non-agent, hides another agent’s order and says when the file is gone', async () => {
    mockAgent.mockResolvedValueOnce(null);
    expect((await asAgent()).status).toBe(403);
    mockFindFirst.mockResolvedValueOnce(null);
    expect((await asAgent()).status).toBe(404);
    expect(mockReport).toHaveBeenCalledTimes(1);
    mockFindFirst.mockResolvedValueOnce({
      reference: REFERENCE,
      proofs: [],
    });
    expect((await asAgent()).status).toBe(410);
    expect(mockSigned).not.toHaveBeenCalled();
  });

  it('gives an administrator a link for any order, and nobody else', async () => {
    const call = () => adminProof.GET(get(), params({ reference: REFERENCE }));

    expect((await call()).status).toBe(200);
    expect(mockFindFirst.mock.calls[0]![0].where).toEqual({
      reference: REFERENCE,
    });

    mockRequireAdmin.mockRejectedValueOnce(
      new AuthError('Admin only', 'FORBIDDEN', 403)
    );
    expect((await call()).status).toBe(403);
    expect(mockSigned).toHaveBeenCalledTimes(1);
  });
});

it('forwards an administrator’s decision only after the admin check', async () => {
  const call = () => resolve.POST(post(), params({ reference: REFERENCE }));

  expect((await call()).status).toBe(200);
  expect(mockForward.mock.calls[0]![1]).toBe(
    `/v1/remittance/admin/orders/${REFERENCE}/resolve`
  );

  mockRequireAdmin.mockRejectedValueOnce(
    new AuthError('Admin only', 'FORBIDDEN', 403)
  );
  expect((await call()).status).toBe(403);
  expect(mockForward).toHaveBeenCalledTimes(1);
});
