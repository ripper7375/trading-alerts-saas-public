/**
 * @jest-environment node
 */

/**
 * `GET /api/reseller/samples` and `PATCH /api/reseller/samples/[id]` (M5), run against the real
 * guard and reporting module with a stand-in database: the guard comes before any sample read, a
 * reseller reaches only their own codes, and nothing about a redeemer comes back.
 */

jest.mock('server-only', () => ({}));

const mockDb = {
  user: { findUnique: jest.fn(), findMany: jest.fn() },
  resellerProfile: { findUnique: jest.fn() },
  sampleCode: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  trialGrant: { findMany: jest.fn() },
  invoice: { findMany: jest.fn() },
  payment: { findMany: jest.fn() },
  resellerCode: { findMany: jest.fn() },
  resellerAuditLog: { create: jest.fn() },
  $transaction: jest.fn(),
};
// a getter: the imports below run before `mockDb` is assigned
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return mockDb;
  },
}));

const mockRequireAuth = jest.fn();
jest.mock('@/lib/auth/session', () => ({
  requireAuth: () => mockRequireAuth(),
  requireAdmin: jest.fn(),
}));
const mockProgramEnabled = jest.fn();
jest.mock('@/lib/reseller/config', () => ({
  isResellerProgramEnabled: () => mockProgramEnabled(),
  ResellerPricingUnsetError: class extends Error {},
  resellerPricingUnsetBody: jest.fn(),
}));
const mockRateLimit = jest.fn();
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockRateLimit(...a),
}));
jest.mock('@/lib/money-service/write-routes', () => ({
  MoneyServiceError: class extends Error {},
  forwardWriteRequestToMoneyService: jest.fn(),
}));

import { NextRequest } from 'next/server';

import { PATCH } from '@/app/api/reseller/samples/[id]/route';
import { GET } from '@/app/api/reseller/samples/route';
import { AuthError } from '@/lib/auth/errors';

const CODE = 'FREE-TON-ABCDEFGHJK';
const row = {
  id: 'sc1',
  sequenceLabel: 'FS-20270101-TON1-001',
  code: CODE,
  batchId: 'batch-ton',
  holderType: 'RESELLER',
  holderUserId: 'ton-user',
  holderResellerId: 'res-ton',
  status: 'REDEEMED',
  expiresAt: new Date('2027-03-01T00:00:00.000Z'),
  handedOutAt: null,
  handedOutNote: null,
  redeemedByUserId: 'buyer-secret',
  redeemedAt: new Date('2027-01-10T00:00:00.000Z'),
  // columns the route must never return, even when the database hands them over
  redeemerCountry: 'TH',
  redeemerIpHash: 'ip-hash-secret',
  redeemerDeviceHash: 'device-hash-secret',
};

const patch = (body: unknown, id = 'sc1') =>
  PATCH(
    new NextRequest(`http://localhost/api/reseller/samples/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) }
  );

const sampleReads = () =>
  mockDb.sampleCode.findMany.mock.calls.length +
  mockDb.sampleCode.findUnique.mock.calls.length +
  mockDb.sampleCode.update.mock.calls.length;

beforeEach(() => {
  jest.resetAllMocks();
  mockRequireAuth.mockResolvedValue({ user: { id: 'ton-user' } });
  mockDb.user.findUnique.mockResolvedValue({ isActive: true, deletedAt: null });
  mockDb.user.findMany.mockResolvedValue([]);
  mockDb.resellerProfile.findUnique.mockResolvedValue({
    id: 'res-ton',
    userId: 'ton-user',
    status: 'ACTIVE',
  });
  mockProgramEnabled.mockResolvedValue(true);
  mockRateLimit.mockResolvedValue({ success: true, reset: 0 });
  mockDb.sampleCode.findMany.mockResolvedValue([row]);
  mockDb.sampleCode.findUnique.mockResolvedValue({ ...row, status: 'ACTIVE' });
  mockDb.sampleCode.update.mockImplementation(
    async (args: { data: Record<string, unknown> }) => ({
      ...row,
      status: 'ACTIVE',
      ...args.data,
    })
  );
  mockDb.trialGrant.findMany.mockResolvedValue([]);
  mockDb.resellerCode.findMany.mockResolvedValue([]);
  mockDb.invoice.findMany.mockResolvedValue([]);
  mockDb.payment.findMany.mockResolvedValue([]);
  mockDb.$transaction.mockImplementation(
    async (work: (tx: typeof mockDb) => unknown) => work(mockDb)
  );
});

const REFUSALS: Array<[string, () => void, number]> = [
  [
    'signed out',
    () =>
      mockRequireAuth.mockRejectedValue(
        new AuthError('Unauthorized', 'UNAUTHORIZED', 401)
      ),
    401,
  ],
  [
    'not a reseller',
    () => mockDb.resellerProfile.findUnique.mockResolvedValue(null),
    404,
  ],
  [
    'suspended',
    () =>
      mockDb.resellerProfile.findUnique.mockResolvedValue({
        id: 'res-ton',
        status: 'SUSPENDED',
      }),
    403,
  ],
  ['program off', () => mockProgramEnabled.mockResolvedValue(false), 403],
];

describe.each(REFUSALS)('%s', (_name, arrange, status) => {
  it('is refused before any sample read or write, uncached', async () => {
    arrange();
    for (const response of [await GET(), await patch({ note: 'x' })]) {
      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(sampleReads()).toBe(0);
    expect(mockRateLimit).not.toHaveBeenCalled();
  });
});

describe('GET /api/reseller/samples', () => {
  it('returns own codes and counts, uncached, with no redeemer data', async () => {
    const response = await GET();
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(mockDb.sampleCode.findMany.mock.calls[0]?.[0]?.where).toEqual({
      holderType: 'RESELLER',
      holderResellerId: 'res-ton',
    });
    expect(JSON.parse(text)).toMatchObject({
      samples: [{ code: CODE, redeemedAt: '2027-01-10T00:00:00.000Z' }],
      counts: { issued: 1, available: 0, redeemed: 1, convertedWithYou: 0 },
    });
    expect(text).not.toMatch(
      /buyer-secret|ip-hash-secret|device-hash-secret|"TH"|redeemer|redeemedBy/
    );
  });

  it('never echoes a database message or logs a code', async () => {
    const log = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    mockDb.sampleCode.findMany.mockRejectedValue(new Error(`bad row ${CODE}`));

    const response = await GET();

    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('bad row');
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain(CODE);
    log.mockRestore();
  });
});

describe('PATCH /api/reseller/samples/[id]', () => {
  it('marks an own code handed out, audited as the reseller', async () => {
    const response = await patch({ note: '  meetup  ' });
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(JSON.parse(text)).toMatchObject({ handedOutNote: 'meetup' });
    expect(text).not.toMatch(/buyer-secret|ip-hash-secret|redeemer/);
    expect(
      mockDb.resellerAuditLog.create.mock.calls[0]?.[0]?.data
    ).toMatchObject({
      actorRole: 'RESELLER',
      actorId: 'ton-user',
      resellerId: 'res-ton',
      action: 'SAMPLE_CODE_HANDED_OUT',
    });
  });

  it.each([
    ["another reseller's", { holderResellerId: 'res-bee' }],
    ['an admin-held', { holderType: 'ADMIN', holderResellerId: null }],
  ])('answers 404 for %s code and changes nothing', async (_name, change) => {
    mockDb.sampleCode.findUnique.mockResolvedValue({ ...row, ...change });
    const response = await patch({ note: 'x' });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'NOT_FOUND' });
    expect(mockDb.sampleCode.update).not.toHaveBeenCalled();
    expect(mockDb.resellerAuditLog.create).not.toHaveBeenCalled();
  });

  it.each([
    ['a reseller id from the client', { note: 'x', resellerId: 'res-bee' }],
    ['a note over 80 characters', { note: 'x'.repeat(81) }],
    ['a broken body', '{'],
  ])('refuses %s', async (_name, body) => {
    const response = await patch(body);
    expect(response.status).toBe(400);
    expect(sampleReads()).toBe(0);
  });

  it('takes a budget per reseller user and fails closed', async () => {
    mockRateLimit.mockResolvedValueOnce({ success: false, reset: 60 });
    expect((await patch({ note: 'x' })).status).toBe(429);
    mockRateLimit.mockRejectedValueOnce(new Error('redis down'));
    expect((await patch({ note: 'x' })).status).toBe(503);
    expect(mockRateLimit.mock.calls[0]).toEqual([
      'ton-user',
      expect.objectContaining({ prefix: 'reseller:sample-handout' }),
    ]);
    expect(sampleReads()).toBe(0);
  });
});
