/**
 * @jest-environment node
 */

/**
 * The payment slip on a problem case: the buyer's own case only, an image only, stored privately,
 * and never an object that no row points to.
 */

const mockPut = jest.fn();
const mockDelete = jest.fn();
const mockSession = jest.fn();
const mockRateLimit = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockRateLimit(...a),
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerProblemCase: { findFirst: jest.fn(), updateMany: jest.fn() },
  },
}));
jest.mock('@/lib/storage/r2', () => ({
  putPrivateObject: (...a: unknown[]) => mockPut(...a),
  deleteObject: (...a: unknown[]) => mockDelete(...a),
  getSignedObjectUrl: jest.fn(),
}));

import { NextRequest } from 'next/server';

import { POST } from '@/app/api/reseller/problem-cases/[caseId]/slip/route';
import { prisma } from '@/lib/db/prisma';
import { attachSlip } from '@/lib/reseller/problem-slips';
import { MAX_SLIP_BYTES } from '@/lib/transfer/slip-image';

const mockDb = prisma as any;
const NOW = new Date('2027-01-05T01:00:00.000Z');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
const OLD_KEY = 'reseller-problem-slips/case-1/0123456789abcdef.png';

const row = (over: Record<string, unknown> = {}) => ({
  status: 'OPEN',
  slipKey: null,
  slipSha256: null,
  slipUploadedAt: null,
  ...over,
});

const attach = (bytes: Uint8Array = PNG) =>
  attachSlip({ caseId: 'case-1', userId: 'buyer-1', bytes, now: NOW });

beforeEach(() => {
  jest.resetAllMocks();
  mockDb.resellerProblemCase.findFirst.mockResolvedValue(row());
  mockDb.resellerProblemCase.updateMany.mockResolvedValue({ count: 1 });
  mockPut.mockResolvedValue(undefined);
  mockDelete.mockResolvedValue(undefined);
  mockSession.mockResolvedValue({ user: { id: 'buyer-1' } });
  mockRateLimit.mockResolvedValue({ success: true, reset: 0 });
});

describe('attachSlip', () => {
  it('stores the image under the case and records its hash', async () => {
    await attach();
    const [{ data, where }] =
      mockDb.resellerProblemCase.updateMany.mock.calls[0];
    expect(data.slipKey).toMatch(
      /^reseller-problem-slips\/case-1\/[0-9a-f]{16}\.png$/
    );
    expect(data.slipSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(data.slipUploadedAt).toEqual(NOW);
    expect(data.slipPurgedAt).toBeNull();
    // only while the slip is still the one just read: no upload can lose an object
    expect(where).toEqual({
      id: 'case-1',
      buyerUserId: 'buyer-1',
      status: 'OPEN',
      slipKey: null,
    });
    expect(mockPut).toHaveBeenCalledWith(
      expect.objectContaining({ key: data.slipKey, contentType: 'image/png' })
    );
  });

  it("answers 404 for someone else's case and stores nothing", async () => {
    mockDb.resellerProblemCase.findFirst.mockResolvedValue(null);
    await expect(attach()).rejects.toMatchObject({ status: 404 });
    expect(mockDb.resellerProblemCase.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'case-1', buyerUserId: 'buyer-1' },
      })
    );
    expect(mockPut).not.toHaveBeenCalled();
  });

  it.each([
    ['a PDF', new TextEncoder().encode('%PDF-1.7')],
    ['a text file', new TextEncoder().encode('hello')],
  ])('refuses %s', async (_name, bytes) => {
    await expect(attach(bytes)).rejects.toMatchObject({
      status: 400,
      code: 'UNSUPPORTED_FILE',
    });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('refuses a file over 4 MB', async () => {
    const big = new Uint8Array(MAX_SLIP_BYTES + 1);
    big.set(PNG);
    await expect(attach(big)).rejects.toMatchObject({ status: 413 });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it.each(['RESOLVED', 'GRANTED', 'REJECTED'])(
    'refuses a %s case',
    async (status) => {
      mockDb.resellerProblemCase.findFirst.mockResolvedValue(row({ status }));
      await expect(attach()).rejects.toMatchObject({
        status: 409,
        code: 'CASE_CLOSED',
      });
      expect(mockPut).not.toHaveBeenCalled();
    }
  );

  it('refuses once the appeal is sent, so what the admin reads cannot be swapped', async () => {
    mockDb.resellerProblemCase.findFirst.mockResolvedValue(
      row({ status: 'APPEALED' })
    );
    await expect(attach()).rejects.toMatchObject({
      status: 409,
      code: 'SLIP_LOCKED',
    });
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('deletes the replaced image once the new one is stored', async () => {
    mockDb.resellerProblemCase.findFirst.mockResolvedValue(
      row({ slipKey: OLD_KEY })
    );
    await attach();
    expect(mockDelete).toHaveBeenCalledWith(OLD_KEY);
    expect(mockPut.mock.invocationCallOrder[0]).toBeLessThan(
      mockDelete.mock.invocationCallOrder[0] as number
    );
  });

  it('puts the row back when the image cannot be stored', async () => {
    mockDb.resellerProblemCase.findFirst.mockResolvedValue(
      row({ slipKey: OLD_KEY, slipSha256: 'old', slipUploadedAt: NOW })
    );
    mockPut.mockRejectedValue(new Error('storage down'));
    await expect(attach()).rejects.toThrow('storage down');
    expect(mockDb.resellerProblemCase.updateMany).toHaveBeenLastCalledWith({
      where: {
        id: 'case-1',
        slipKey: expect.stringContaining('case-1/'),
      },
      data: { slipKey: OLD_KEY, slipSha256: 'old', slipUploadedAt: NOW },
    });
    expect(mockDelete).not.toHaveBeenCalled();
  });
});

describe('POST /api/reseller/problem-cases/[caseId]/slip', () => {
  const post = (body: FormData | null) =>
    POST(
      new NextRequest('https://x.test/api/reseller/problem-cases/case-1/slip', {
        method: 'POST',
        ...(body && { body }),
      }),
      { params: Promise.resolve({ caseId: 'case-1' }) }
    );
  const form = () => {
    const data = new FormData();
    data.set('file', new File([PNG], 'slip.png', { type: 'image/png' }));
    data.set('consent', 'true');
    return data;
  };

  it('needs a signed-in buyer', async () => {
    mockSession.mockResolvedValue(null);
    expect((await post(form())).status).toBe(401);
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('needs a file', async () => {
    expect((await post(null)).status).toBe(400);
  });

  it('stores nothing without consent to keep the image', async () => {
    const data = form();
    data.delete('consent');
    const res = await post(data);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'CONSENT_REQUIRED' });
    expect(mockPut).not.toHaveBeenCalled();
  });

  it('stores the file of the signed-in buyer', async () => {
    expect((await post(form())).status).toBe(201);
    expect(mockPut).toHaveBeenCalled();
  });

  it('keeps a budget per account', async () => {
    mockRateLimit.mockResolvedValue({ success: false, reset: 60 });
    expect((await post(form())).status).toBe(429);
    expect(mockPut).not.toHaveBeenCalled();
  });
});
