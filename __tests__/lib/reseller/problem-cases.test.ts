/**
 * @jest-environment node
 */

/**
 * A buyer's problem case (steps 4.5 and 6.5). The appeal date is set once, when the case opens, so
 * a reseller cannot push it back by handing out another unpaid code.
 */

const mockSession = jest.fn();
const mockRateLimit = jest.fn();
const mockSellerCard = jest.fn();
const mockPublicCard = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));
jest.mock('@/lib/rate-limit', () => ({
  checkRateLimit: (...a: unknown[]) => mockRateLimit(...a),
}));
jest.mock('@/lib/reseller/seller-card', () => ({
  sellerCardForCode: (...a: unknown[]) => mockSellerCard(...a),
  sellerCardForTypedHandle: (...a: unknown[]) => mockPublicCard(...a),
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerProblemCase: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    resellerCode: {
      updateMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
    },
    resellerAuditLog: { create: jest.fn() },
    $queryRaw: jest.fn(),
    user: { findMany: jest.fn() },
    outboxEvent: { create: jest.fn() },
    $transaction: jest.fn(),
  },
}));

import { NextRequest } from 'next/server';

import { POST as reopenPost } from '@/app/api/reseller/problem-cases/[caseId]/reopen/route';
import { POST as appealPost } from '@/app/api/reseller/problem-cases/[caseId]/appeal/route';
import { GET as listGet } from '@/app/api/reseller/problem-cases/route';
import { prisma } from '@/lib/db/prisma';
import {
  appealDateFor,
  fileAppeal,
  listCasesForUser,
  openCase,
  openCaseForHeldCode,
  reopenCase,
  resolveCasesOnRedemption,
} from '@/lib/reseller/problem-cases';

const mockDb = prisma as any;

const tx = {
  $queryRaw: jest.fn(),
  resellerProblemCase: { findFirst: jest.fn(), create: jest.fn() },
};

const NOW = new Date('2027-01-05T01:00:00.000Z'); // 08:00 ICT

const open = (over: Record<string, unknown> = {}) =>
  openCase(tx as never, {
    buyerUserId: 'buyer-1',
    resellerId: 'res-1',
    kind: 'LOCKED',
    codeId: 'code-1',
    codeLast4: 'GHJK',
    handle: 'TON',
    remittanceSlaHours: 48,
    now: NOW,
    ...over,
  });

beforeEach(() => {
  jest.resetAllMocks();
  tx.resellerProblemCase.findFirst.mockResolvedValue(null);
  tx.resellerProblemCase.create.mockResolvedValue({ id: 'case-1' });
});

describe('appealDateFor', () => {
  it('is the 10:00 ICT round after the payment window', () => {
    expect(appealDateFor(NOW, 48).toISOString()).toBe(
      '2027-01-07T03:00:00.000Z'
    );
  });

  it('moves to the next day when the window ends after the 09:00 cutoff', () => {
    expect(
      appealDateFor(new Date('2027-01-05T03:00:00.000Z'), 48).toISOString()
    ).toBe('2027-01-08T03:00:00.000Z');
  });
});

describe('openCase', () => {
  it('creates a case with its appeal date', async () => {
    await expect(open()).resolves.toEqual({ caseId: 'case-1' });
    expect(tx.resellerProblemCase.create).toHaveBeenCalledWith({
      data: {
        buyerUserId: 'buyer-1',
        resellerId: 'res-1',
        kind: 'LOCKED',
        codeId: 'code-1',
        codeLast4: 'GHJK',
        handle: 'TON',
        openedAt: NOW,
        appealFrom: new Date('2027-01-07T03:00:00.000Z'),
      },
      select: { id: true },
    });
  });

  it("returns the buyer's open case for that reseller and changes nothing", async () => {
    tx.resellerProblemCase.findFirst.mockResolvedValue({ id: 'case-0' });
    await expect(open({ codeId: 'code-2' })).resolves.toEqual({
      caseId: 'case-0',
    });
    expect(tx.resellerProblemCase.create).not.toHaveBeenCalled();
    expect(tx.resellerProblemCase.findFirst).toHaveBeenCalledWith({
      where: {
        buyerUserId: 'buyer-1',
        resellerId: 'res-1',
        status: { in: ['OPEN', 'APPEALED'] },
      },
      select: { id: true },
    });
  });

  it('keeps cases with no reseller apart by the code entered', async () => {
    await open({ resellerId: null, codeId: null, kind: 'NOT_FOUND' });
    expect(tx.resellerProblemCase.findFirst).toHaveBeenCalledWith({
      where: {
        buyerUserId: 'buyer-1',
        resellerId: null,
        codeLast4: 'GHJK',
        status: { in: ['OPEN', 'APPEALED'] },
      },
      select: { id: true },
    });
  });

  it('locks the buyer before looking, so two requests open one case', async () => {
    await open();
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.resellerProblemCase.findFirst.mock.invocationCallOrder[0] as number
    );
  });
});

const APPEAL_FROM = new Date('2027-01-07T03:00:00.000Z');
const AFTER = new Date('2027-01-07T03:00:01.000Z');
const MESSAGE = 'I paid on Monday and my code is still locked.';

const caseRow = (over: Record<string, unknown> = {}) => ({
  id: 'case-1',
  kind: 'LOCKED',
  status: 'OPEN',
  resellerId: 'res-1',
  codeId: 'code-1',
  handle: 'TON',
  codeLast4: 'GHJK',
  appealFrom: APPEAL_FROM,
  slipKey: 'reseller-problem-slips/case-1/0123456789abcdef.png',
  replacementCode: null,
  replacementRedeemedAt: null,
  decisionReason: null,
  ...over,
});

function arrangeDb(): void {
  mockDb.resellerProblemCase.findFirst.mockResolvedValue(caseRow());
  mockDb.resellerProblemCase.findMany.mockResolvedValue([caseRow()]);
  mockDb.resellerProblemCase.updateMany.mockResolvedValue({ count: 1 });
  mockDb.user.findMany.mockResolvedValue([
    { id: 'admin-1' },
    { id: 'admin-2' },
  ]);
  mockDb.outboxEvent.create.mockResolvedValue({});
  mockDb.$transaction.mockImplementation(
    async (cb: (inner: typeof mockDb) => unknown) => cb(mockDb)
  );
  mockSellerCard.mockResolvedValue(null);
  mockSession.mockResolvedValue({ user: { id: 'buyer-1' } });
  mockRateLimit.mockResolvedValue({ success: true, reset: 0 });
}

const appeal = (over: Record<string, unknown> = {}) =>
  fileAppeal({
    caseId: 'case-1',
    userId: 'buyer-1',
    message: MESSAGE,
    now: AFTER,
    ...over,
  });

describe('fileAppeal', () => {
  beforeEach(arrangeDb);

  it('records the appeal and tells every admin', async () => {
    await appeal();
    expect(mockDb.resellerProblemCase.updateMany).toHaveBeenCalledWith({
      where: { id: 'case-1', buyerUserId: 'buyer-1', status: 'OPEN' },
      data: { status: 'APPEALED', appealMessage: MESSAGE, appealedAt: AFTER },
    });
    expect(mockDb.outboxEvent.create).toHaveBeenCalledTimes(2);
    expect(mockDb.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        aggregateType: 'User',
        aggregateId: 'admin-1',
        eventType: 'RESELLER_APPEAL_FILED',
        payload: { partnerHandle: 'TON' },
      },
    });
  });

  it.each([
    [
      'before the appeal date',
      { now: new Date('2027-01-07T02:59:59.000Z') },
      {},
      'TOO_EARLY',
    ],
    ['without a slip', {}, { slipKey: null }, 'SLIP_REQUIRED'],
    ['twice', {}, { status: 'APPEALED' }, 'ALREADY_APPEALED'],
    ['on a closed case', {}, { status: 'RESOLVED' }, 'CASE_CLOSED'],
  ])('refuses %s', async (_name, input, row, code) => {
    mockDb.resellerProblemCase.findFirst.mockResolvedValue(caseRow(row));
    await expect(appeal(input)).rejects.toMatchObject({ status: 409, code });
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
  });

  it.each(['too short', 'x'.repeat(1001), '          '])(
    'refuses the message %#',
    async (message) => {
      await expect(appeal({ message })).rejects.toMatchObject({ status: 400 });
    }
  );

  it("answers 404 for someone else's case", async () => {
    mockDb.resellerProblemCase.findFirst.mockResolvedValue(null);
    await expect(appeal()).rejects.toMatchObject({ status: 404 });
  });

  it('queues nothing when another request appealed first', async () => {
    mockDb.resellerProblemCase.updateMany.mockResolvedValue({ count: 0 });
    await expect(appeal()).rejects.toMatchObject({ code: 'ALREADY_APPEALED' });
    expect(mockDb.outboxEvent.create).not.toHaveBeenCalled();
  });
});

describe('listCasesForUser', () => {
  beforeEach(arrangeDb);

  it('shows the buyer no price, debt or reseller id', async () => {
    const [dto] = await listCasesForUser('buyer-1', AFTER);
    expect(dto).toEqual({
      id: 'case-1',
      kind: 'LOCKED',
      status: 'OPEN',
      codeLast4: 'GHJK',
      appealFrom: APPEAL_FROM.toISOString(),
      canAppeal: true,
      hasSlip: true,
      replacementCode: null,
      replacementRedeemed: false,
      replacementDays: null,
      decisionReason: null,
      seller: null,
      sellerTyped: false,
      canReopen: false,
    });
  });

  it('cannot be appealed before its date', async () => {
    const [dto] = await listCasesForUser('buyer-1', NOW);
    expect(dto?.canAppeal).toBe(false);
  });

  it('asks only for this buyer, and drops old closed cases', async () => {
    await listCasesForUser('buyer-1', AFTER);
    const since = new Date(AFTER.getTime() - 30 * 86_400_000);
    expect(mockDb.resellerProblemCase.findMany.mock.calls[0][0].where).toEqual({
      buyerUserId: 'buyer-1',
      OR: [
        { status: { in: ['OPEN', 'APPEALED'] } },
        { status: 'GRANTED', replacementRedeemedAt: null },
        { status: 'GRANTED', replacementRedeemedAt: { gte: since } },
        { status: 'REJECTED', decidedAt: { gte: since } },
        { status: 'RESOLVED', resolvedAt: { gte: since } },
      ],
    });
  });
});

describe('the buyer routes', () => {
  beforeEach(arrangeDb);

  const get = () =>
    listGet(new NextRequest('https://x.test/api/reseller/problem-cases'));
  const post = (body: unknown) =>
    appealPost(
      new NextRequest(
        'https://x.test/api/reseller/problem-cases/case-1/appeal',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      ),
      { params: Promise.resolve({ caseId: 'case-1' }) }
    );

  it('need a signed-in buyer', async () => {
    mockSession.mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect((await post({ message: MESSAGE })).status).toBe(401);
  });

  it("lists the signed-in buyer's cases without caching", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect((await res.json()).cases).toHaveLength(1);
  });

  it('refuse an appeal with a short message, and keep a budget', async () => {
    expect((await post({ message: 'no' })).status).toBe(400);
    mockRateLimit.mockResolvedValue({ success: false, reset: 60 });
    expect((await post({ message: MESSAGE })).status).toBe(429);
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
  });
});

describe('resolveCasesOnRedemption', () => {
  beforeEach(arrangeDb);

  const resolve = () =>
    resolveCasesOnRedemption(mockDb, {
      buyerUserId: 'buyer-1',
      resellerId: 'res-1',
      codeId: 'code-new',
      now: AFTER,
    });

  it("closes the buyer's live case for that reseller and frees the old code", async () => {
    mockDb.resellerProblemCase.findMany.mockResolvedValue([
      { id: 'case-1', codeId: 'code-old' },
    ]);
    mockDb.resellerCode.updateMany.mockResolvedValue({ count: 1 });
    await expect(resolve()).resolves.toEqual(['case-1']);
    expect(mockDb.resellerProblemCase.findMany).toHaveBeenCalledWith({
      where: {
        buyerUserId: 'buyer-1',
        resellerId: 'res-1',
        status: { in: ['OPEN', 'APPEALED'] },
      },
      select: { id: true, codeId: true },
    });
    expect(mockDb.resellerProblemCase.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['case-1'] }, status: { in: ['OPEN', 'APPEALED'] } },
      data: {
        status: 'RESOLVED',
        resolvedAt: AFTER,
        resolvedByCodeId: 'code-new',
      },
    });
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'code-old',
        status: 'PENDING_PAYMENT',
        claimedByUserId: 'buyer-1',
      },
      data: { claimedByUserId: null, claimedAt: null, claimedCountry: null },
    });
  });

  it('leaves the code that just activated alone', async () => {
    mockDb.resellerProblemCase.findMany.mockResolvedValue([
      { id: 'case-1', codeId: 'code-new' },
    ]);
    await resolve();
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it('does nothing without a live case', async () => {
    mockDb.resellerProblemCase.findMany.mockResolvedValue([]);
    await expect(resolve()).resolves.toEqual([]);
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
  });
});

describe('reopenCase', () => {
  const resolved = (over: Record<string, unknown> = {}) => ({
    status: 'RESOLVED',
    resolvedByCodeId: 'code-new',
    resellerId: 'res-1',
    codeId: 'code-old',
    appealedAt: null,
    ...over,
  });
  const reopen = () =>
    reopenCase({ caseId: 'case-1', userId: 'buyer-1', now: AFTER });

  beforeEach(() => {
    arrangeDb();
    mockDb.resellerProblemCase.findFirst.mockReset();
    mockDb.resellerProblemCase.findFirst
      .mockResolvedValueOnce(resolved())
      .mockResolvedValue(null);
    mockDb.resellerCode.updateMany.mockResolvedValue({ count: 1 });
  });

  it('opens it again with the same appeal date and registers the old code again', async () => {
    await reopen();
    expect(mockDb.resellerProblemCase.updateMany).toHaveBeenCalledWith({
      where: { id: 'case-1', buyerUserId: 'buyer-1', status: 'RESOLVED' },
      data: { status: 'OPEN', resolvedAt: null, reopenedAt: AFTER },
    });
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'code-old',
        status: 'PENDING_PAYMENT',
        claimedByUserId: null,
      },
      data: { claimedByUserId: 'buyer-1', claimedAt: AFTER },
    });
  });

  it('goes back to the admin queue if it had been appealed', async () => {
    mockDb.resellerProblemCase.findFirst.mockReset();
    mockDb.resellerProblemCase.findFirst
      .mockResolvedValueOnce(resolved({ appealedAt: NOW }))
      .mockResolvedValue(null);
    await reopen();
    expect(
      mockDb.resellerProblemCase.updateMany.mock.calls[0][0].data.status
    ).toBe('APPEALED');
  });

  it("answers 404 for someone else's case", async () => {
    mockDb.resellerProblemCase.findFirst.mockReset();
    mockDb.resellerProblemCase.findFirst.mockResolvedValue(null);
    await expect(reopen()).rejects.toMatchObject({ status: 404 });
  });

  it.each(['OPEN', 'GRANTED', 'REJECTED'])(
    'refuses a %s case',
    async (status) => {
      mockDb.resellerProblemCase.findFirst.mockReset();
      mockDb.resellerProblemCase.findFirst.mockResolvedValue(
        resolved({ status })
      );
      await expect(reopen()).rejects.toMatchObject({ status: 409 });
      expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
    }
  );

  it('refuses while another case with that reseller is live', async () => {
    mockDb.resellerProblemCase.findFirst.mockReset();
    mockDb.resellerProblemCase.findFirst
      .mockResolvedValueOnce(resolved())
      .mockResolvedValue({ id: 'case-9' });
    await expect(reopen()).rejects.toMatchObject({ code: 'CASE_ALREADY_OPEN' });
  });

  it('is offered to the signed-in buyer over its route', async () => {
    const res = await reopenPost(
      new NextRequest(
        'https://x.test/api/reseller/problem-cases/case-1/reopen',
        { method: 'POST' }
      ),
      { params: Promise.resolve({ caseId: 'case-1' }) }
    );
    expect(res.status).toBe(200);
  });
});

const caseRowWithCode = { codeId: 'code-1' };

describe('what the buyer sees about the seller', () => {
  beforeEach(arrangeDb);

  it('shows the genuine-code card for a case about a real code', async () => {
    mockDb.resellerProblemCase.findMany.mockResolvedValue([
      caseRow(caseRowWithCode),
    ]);
    const [dto] = await listCasesForUser('buyer-1', AFTER);
    expect(mockSellerCard).toHaveBeenCalledWith('res-1', AFTER);
    expect(dto?.sellerTyped).toBe(false);
    expect(mockPublicCard).not.toHaveBeenCalled();
  });

  it('shows only the public card for a name somebody typed: it proves nothing', async () => {
    mockDb.resellerProblemCase.findMany.mockResolvedValue([
      caseRow({ codeId: null, kind: 'NOT_FOUND' }),
    ]);
    const [dto] = await listCasesForUser('buyer-1', AFTER);
    expect(mockPublicCard).toHaveBeenCalledWith('TON', AFTER);
    expect(mockSellerCard).not.toHaveBeenCalled();
    expect(dto?.sellerTyped).toBe(true);
  });

  it.each([
    ['a different code closed it', 'code-new', true],
    ["the case's own code activated", 'code-1', false],
  ])('offers to reopen when %s: %s', async (_name, closedBy, offered) => {
    mockDb.resellerProblemCase.findMany.mockResolvedValue([
      caseRow({
        ...caseRowWithCode,
        status: 'RESOLVED',
        resolvedByCodeId: closedBy,
      }),
    ]);
    const [dto] = await listCasesForUser('buyer-1', AFTER);
    expect(dto?.canReopen).toBe(offered);
  });
});

describe('a code the buyer already holds', () => {
  const held = (over: Record<string, unknown> = {}) => ({
    code: 'DAVIN-TON-AAAAAAMNPQ',
    status: 'PENDING_PAYMENT',
    claimedByUserId: 'buyer-1',
    claimedAt: NOW,
    resellerId: 'res-1',
    reseller: { partnerHandle: 'TON' },
    contract: { remittanceSlaHours: 48 },
    ...over,
  });
  const open = () =>
    openCaseForHeldCode(tx as never, {
      buyerUserId: 'buyer-1',
      codeId: 'code-2',
      now: AFTER,
    });
  const txCodes = { findUnique: jest.fn() };

  beforeEach(() => {
    Object.assign(tx, { resellerCode: txCodes });
    txCodes.findUnique.mockResolvedValue(held());
  });

  it('opens a case whose appeal date counts from when it was registered', async () => {
    await open();
    expect(tx.resellerProblemCase.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        codeId: 'code-2',
        codeLast4: 'MNPQ',
        kind: 'LOCKED',
        openedAt: AFTER,
        appealFrom: appealDateFor(NOW, 48),
      }),
      select: { id: true },
    });
  });

  it.each([
    ['paid', { status: 'ACTIVE' }],
    ['held by somebody else', { claimedByUserId: 'u9' }],
  ])('opens nothing for a code that is %s', async (_name, over) => {
    txCodes.findUnique.mockResolvedValue(held(over));
    await open();
    expect(tx.resellerProblemCase.create).not.toHaveBeenCalled();
  });
});

describe('closing with another locked code still held', () => {
  beforeEach(arrangeDb);

  it('opens a case for it, so the buyer keeps a way to appeal', async () => {
    mockDb.resellerProblemCase.findMany.mockResolvedValue([
      { id: 'case-1', codeId: 'code-new' },
    ]);
    mockDb.resellerCode.findFirst.mockResolvedValue({ id: 'code-2' });
    mockDb.resellerCode.findUnique.mockResolvedValue(null);
    await resolveCasesOnRedemption(mockDb, {
      buyerUserId: 'buyer-1',
      resellerId: 'res-1',
      codeId: 'code-new',
      now: AFTER,
    });
    expect(mockDb.resellerCode.findFirst).toHaveBeenCalledWith({
      where: {
        resellerId: 'res-1',
        claimedByUserId: 'buyer-1',
        status: 'PENDING_PAYMENT',
        id: { not: 'code-new' },
      },
      orderBy: { claimedAt: 'asc' },
      select: { id: true },
    });
    expect(mockDb.resellerCode.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'code-2' } })
    );
  });
});

describe('reopening is recorded', () => {
  it("writes who reopened, and refuses when the case's own code activated", async () => {
    arrangeDb();
    mockDb.resellerProblemCase.findFirst.mockReset();
    mockDb.resellerProblemCase.findFirst
      .mockResolvedValueOnce({
        status: 'RESOLVED',
        resellerId: 'res-1',
        codeId: 'code-old',
        resolvedByCodeId: 'code-new',
        appealedAt: null,
      })
      .mockResolvedValue(null);
    await reopenCase({ caseId: 'case-1', userId: 'buyer-1', now: AFTER });
    expect(mockDb.resellerAuditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'CASE_REOPENED',
      actorRole: 'USER',
      actorId: 'buyer-1',
    });

    mockDb.resellerProblemCase.findFirst.mockReset();
    mockDb.resellerProblemCase.findFirst.mockResolvedValue({
      status: 'RESOLVED',
      resellerId: 'res-1',
      codeId: 'code-old',
      resolvedByCodeId: 'code-old',
      appealedAt: null,
    });
    await expect(
      reopenCase({ caseId: 'case-1', userId: 'buyer-1', now: AFTER })
    ).rejects.toMatchObject({ status: 409, code: 'NOTHING_TO_REOPEN' });
  });
});
