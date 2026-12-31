/**
 * @jest-environment node
 */

/**
 * The admin's decision on an appeal. Accepting issues one DavinTrade code, records the reseller's
 * debt and cancels the buyer's unpaid codes, all or nothing; it refuses while any of them can still
 * give the buyer PRO, so nobody gets two passes for one payment.
 */

const mockSign = jest.fn();
const mockAttempt = jest.fn();
const mockRequireAdmin = jest.fn();
const mockHeld = jest.fn();

jest.mock('server-only', () => ({}));
jest.mock('@/lib/auth/session', () => ({
  requireAdmin: (...a: unknown[]) => mockRequireAdmin(...a),
}));
jest.mock('@/lib/reseller/config', () => ({
  // the real error classes: the route maps errors with `instanceof`
  ...jest.requireActual('@/lib/reseller/config'),
  getResellerSettings: jest.fn(),
}));
jest.mock('@/lib/reseller/problem-cases', () => ({
  ...jest.requireActual('@/lib/reseller/problem-cases'),
  openCaseForHeldCode: (...a: unknown[]) => mockHeld(...a),
}));
jest.mock('@/lib/reseller/review-attempts', () => ({
  recordCodeAttempt: (...a: unknown[]) => mockAttempt(...a),
}));
jest.mock('@/lib/storage/r2', () => ({
  getSignedObjectUrl: (...a: unknown[]) => mockSign(...a),
}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerProblemCase: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      updateMany: jest.fn(),
    },
    resellerCode: { findMany: jest.fn(), updateMany: jest.fn() },
    resellerContract: { findFirst: jest.fn() },
    resellerAuditLog: { create: jest.fn() },
    outboxEvent: { create: jest.fn() },
    user: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  },
}));

import { NextRequest } from 'next/server';

import { PATCH } from '@/app/api/admin/resellers/problem-cases/[caseId]/route';
import { prisma } from '@/lib/db/prisma';
import {
  decideAppeal,
  listCases,
  markDebtSettled,
  slipUrlForCase,
  waiveDebt,
} from '@/lib/reseller/case-admin-ops';

const mockDb = prisma as any;
const CLAIMED = new Date('2027-01-05T00:00:00.000Z');

const appealed = (over: Record<string, unknown> = {}) => ({
  status: 'APPEALED',
  buyerUserId: 'buyer-1',
  resellerId: 'res-1',
  codeId: 'code-1',
  ...over,
});

const code = (over: Record<string, unknown> = {}) => ({
  id: 'code-1',
  code: 'DAVIN-TON-AAAAAAGHJK',
  status: 'PENDING_PAYMENT',
  resellerId: 'res-1',
  claimedByUserId: 'buyer-1',
  claimedAt: CLAIMED,
  claimedCountry: 'TH',
  redeemedByUserId: null,
  settlementId: null,
  settlement: null,
  contract: { wholesalePriceUsd: { toString: () => '19.50' } },
  ...over,
});

const second = (over: Record<string, unknown> = {}) =>
  code({ id: 'code-2', code: 'DAVIN-TON-AAAAAAMNPQ', ...over });

const codesAre = (...rows: unknown[]) =>
  mockDb.resellerCode.findMany.mockResolvedValue(rows);

const grant = (over: Record<string, unknown> = {}) =>
  decideAppeal({
    caseId: 'case-1',
    adminId: 'admin-1',
    decision: 'GRANT',
    reason: '',
    resellerLiable: true,
    cancelOtherCodes: true,
    ipAddress: null,
    ...over,
  });

const written = () =>
  mockDb.resellerProblemCase.updateMany.mock.calls[0][0].data;

const revokedIds = () =>
  mockDb.resellerCode.updateMany.mock.calls.map(
    (call: [{ where: { id: string } }]) => call[0].where.id
  );

beforeEach(() => {
  jest.resetAllMocks();
  const { getResellerSettings } = jest.requireMock('@/lib/reseller/config');
  getResellerSettings.mockResolvedValue({
    settings: { codeDurationDays: { value: 30 } },
  });
  mockDb.resellerProblemCase.findUnique.mockResolvedValue(appealed());
  mockDb.resellerProblemCase.updateMany.mockResolvedValue({ count: 1 });
  codesAre(code());
  mockDb.resellerCode.updateMany.mockResolvedValue({ count: 1 });
  mockDb.resellerContract.findFirst.mockResolvedValue({
    wholesalePriceUsd: { toString: () => '18.00' },
  });
  mockDb.resellerAuditLog.create.mockResolvedValue({});
  mockDb.outboxEvent.create.mockResolvedValue({});
  mockDb.$queryRaw.mockResolvedValue([]);
  mockDb.$transaction.mockImplementation(
    async (cb: (tx: typeof mockDb) => unknown) => cb(mockDb)
  );
  mockSign.mockResolvedValue('https://signed.test/slip');
  mockRequireAdmin.mockResolvedValue({ user: { id: 'admin-1' } });
});

describe('accepting an appeal', () => {
  it("issues a 30-day DavinTrade code and records the reseller's debt", async () => {
    const { replacementCode } = await grant();
    expect(replacementCode).toMatch(/^DTR-[2-9A-HJKMNP-Z]{10}$/);
    expect(mockDb.resellerProblemCase.updateMany).toHaveBeenCalledWith({
      where: { id: 'case-1', status: 'APPEALED' },
      data: {
        status: 'GRANTED',
        replacementCode,
        replacementDays: 30,
        debtUsd: { toString: expect.any(Function) },
        decidedBy: 'admin-1',
        decidedAt: expect.any(Date),
        decisionReason: null,
      },
    });
    expect(String(written().debtUsd)).toBe('19.50');
    expect(mockDb.outboxEvent.create).toHaveBeenCalledWith({
      data: {
        aggregateType: 'User',
        aggregateId: 'buyer-1',
        eventType: 'RESELLER_APPEAL_DECIDED',
        payload: { decision: 'GRANT', days: 30 },
      },
    });
    const audit = mockDb.resellerAuditLog.create.mock.calls[0][0].data;
    expect(audit.action).toBe('APPEAL_GRANTED');
    expect(JSON.stringify(audit)).not.toContain(replacementCode);
  });

  it('cancels the old unpaid code and takes the registration off it', async () => {
    await grant();
    expect(mockDb.resellerCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'code-1',
        status: 'PENDING_PAYMENT',
        claimedByUserId: 'buyer-1',
        settlementId: null,
      },
      data: {
        status: 'REVOKED',
        revokedAt: expect.any(Date),
        revokedBy: 'admin-1',
        revokeReason: 'Replaced after a buyer appeal',
        claimedByUserId: null,
        claimedAt: null,
        claimedCountry: null,
      },
    });
  });

  it('locks the buyer before reading their codes, as a redemption does', async () => {
    await grant();
    expect(mockDb.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      mockDb.resellerCode.findMany.mock.invocationCallOrder[0]
    );
  });

  it("asks for every code of this reseller the buyer holds, and the case's own", async () => {
    await grant();
    expect(mockDb.resellerCode.findMany.mock.calls[0][0].where).toEqual({
      resellerId: 'res-1',
      OR: [
        {
          claimedByUserId: 'buyer-1',
          status: { in: ['PENDING_PAYMENT', 'ACTIVE'] },
        },
        { id: 'code-1' },
      ],
    });
  });

  it('cancels the replacement codes the buyer registered too, so none activates later', async () => {
    codesAre(code(), second());
    await grant();
    expect(revokedIds()).toEqual(['code-1', 'code-2']);
    expect(mockHeld).not.toHaveBeenCalled();
  });

  it('leaves them when the admin says they were another purchase, with a case of their own', async () => {
    codesAre(code(), second());
    await grant({ cancelOtherCodes: false });
    expect(revokedIds()).toEqual(['code-1']);
    expect(mockHeld).toHaveBeenCalledWith(mockDb, {
      buyerUserId: 'buyer-1',
      codeId: 'code-2',
      now: expect.any(Date),
    });
  });

  it('refuses while another code of theirs is already paid', async () => {
    codesAre(code(), second({ status: 'ACTIVE' }));
    await expect(grant()).rejects.toMatchObject({
      code: 'CODE_ALREADY_WORKS',
    });
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
  });

  it('keeps the buyer able to rate the reseller afterwards', async () => {
    await grant();
    expect(mockAttempt).toHaveBeenCalledWith({
      userId: 'buyer-1',
      codeId: 'code-1',
      resellerId: 'res-1',
      answer: 'UNAVAILABLE',
      country: 'TH',
    });
  });

  it.each([
    ['the admin says the reseller does not owe', {}, { resellerLiable: false }],
    ['no reseller holds the name', { resellerId: null, codeId: null }, {}],
  ])('records no debt when %s', async (_name, row, input) => {
    mockDb.resellerProblemCase.findUnique.mockResolvedValue(appealed(row));
    await grant(input);
    expect(written().debtUsd).toBeNull();
  });

  it('takes the price from the running contract for a fake code', async () => {
    mockDb.resellerProblemCase.findUnique.mockResolvedValue(
      appealed({ codeId: null })
    );
    codesAre();
    await grant();
    expect(String(written().debtUsd)).toBe('18.00');
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });

  it('says so instead of recording no debt when there is no contract price', async () => {
    mockDb.resellerProblemCase.findUnique.mockResolvedValue(
      appealed({ codeId: null })
    );
    codesAre();
    mockDb.resellerContract.findFirst.mockResolvedValue(null);
    await expect(grant()).rejects.toMatchObject({
      status: 409,
      code: 'NO_CONTRACT_PRICE',
    });
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
  });

  it.each(['OPEN', 'GRANTED', 'REJECTED', 'RESOLVED'])(
    'refuses a case that is %s, so a second click changes nothing',
    async (status) => {
      mockDb.resellerProblemCase.findUnique.mockResolvedValue(
        appealed({ status })
      );
      await expect(grant()).rejects.toMatchObject({
        status: 409,
        code: 'NOT_APPEALED',
      });
      expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
    }
  );

  it('gives one code when two admins accept at once', async () => {
    mockDb.resellerProblemCase.updateMany.mockResolvedValue({ count: 0 });
    await expect(grant()).rejects.toMatchObject({ code: 'NOT_APPEALED' });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
    expect(mockDb.outboxEvent.create).not.toHaveBeenCalled();
  });

  it.each([
    ['was paid and waits for the buyer', code({ status: 'ACTIVE' })],
    [
      'was already redeemed by the buyer',
      code({ status: 'REDEEMED', redeemedByUserId: 'buyer-1' }),
    ],
  ])('refuses when the old code %s', async (_name, row) => {
    codesAre(row);
    await expect(grant()).rejects.toMatchObject({
      code: 'CODE_ALREADY_WORKS',
    });
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
  });

  it('undoes everything when the code changed under it', async () => {
    mockDb.resellerCode.updateMany.mockResolvedValue({ count: 0 });
    await expect(grant()).rejects.toMatchObject({ code: 'CODE_CHANGED' });
    expect(mockDb.outboxEvent.create).not.toHaveBeenCalled();
  });

  it.each([
    'PENDING_VERIFICATION', // includes a card checkout opened and not yet paid
    'NEEDS_REVIEW',
  ])(
    'refuses while the code is on a %s payment, or the whole batch would fail',
    async (status) => {
      codesAre(code({ settlementId: 's1', settlement: { status } }));
      await expect(grant()).rejects.toMatchObject({
        code: 'PAYMENT_IN_PROGRESS',
      });
      expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
    }
  );

  it.each([
    [
      'redeemed by another',
      code({
        status: 'REDEEMED',
        redeemedByUserId: 'u9',
        claimedByUserId: null,
      }),
    ],
    ['registered by another', code({ claimedByUserId: 'u9' })],
  ])("accepts a 'used' case and leaves a code %s alone", async (_name, row) => {
    codesAre(row);
    await expect(grant()).resolves.toMatchObject({
      replacementCode: expect.stringMatching(/^DTR-/),
    });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });
});

describe('rejecting an appeal', () => {
  it('needs a reason', async () => {
    await expect(
      grant({ decision: 'REJECT', reason: '  ' })
    ).rejects.toMatchObject({ status: 400 });
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
  });

  it('records the reason, issues nothing and tells the buyer', async () => {
    await expect(
      grant({ decision: 'REJECT', reason: 'The slip is for another seller.' })
    ).resolves.toEqual({ replacementCode: null });
    expect(written()).toEqual({
      status: 'REJECTED',
      decidedBy: 'admin-1',
      decidedAt: expect.any(Date),
      decisionReason: 'The slip is for another seller.',
    });
    expect(mockDb.outboxEvent.create.mock.calls[0][0].data.payload).toEqual({
      decision: 'REJECT',
    });
    expect(mockDb.resellerCode.updateMany).not.toHaveBeenCalled();
  });
});

describe('the debt', () => {
  beforeEach(() => {
    mockDb.resellerProblemCase.findUnique.mockResolvedValue({
      resellerId: 'res-1',
      debtUsd: { toString: () => '19.50' },
    });
  });

  it('is marked paid once', async () => {
    await markDebtSettled('case-1', 'admin-1', null);
    expect(mockDb.resellerProblemCase.updateMany).toHaveBeenCalledWith({
      where: { id: 'case-1', debtUsd: { not: null }, debtSettledAt: null },
      data: { debtSettledAt: expect.any(Date), debtSettledBy: 'admin-1' },
    });
  });

  it('cannot be marked paid when there is none', async () => {
    mockDb.resellerProblemCase.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      markDebtSettled('case-1', 'admin-1', null)
    ).rejects.toMatchObject({ status: 409, code: 'NO_UNPAID_DEBT' });
  });

  it('can be cancelled when recorded by mistake, keeping the amount in the audit log', async () => {
    await waiveDebt('case-1', 'admin-1', null);
    expect(mockDb.resellerProblemCase.updateMany).toHaveBeenCalledWith({
      where: { id: 'case-1', debtUsd: { not: null }, debtSettledAt: null },
      data: { debtUsd: null },
    });
    const audit = mockDb.resellerAuditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({
      action: 'CASE_DEBT_CANCELLED',
      metadata: { debtUsd: '19.50' },
    });
  });
});

describe('slipUrlForCase', () => {
  const key = 'reseller-problem-slips/case-1/0123456789abcdef.png';

  it('signs a short-lived link and records who looked', async () => {
    mockDb.resellerProblemCase.findUnique.mockResolvedValue({
      slipKey: key,
      resellerId: 'res-1',
    });
    await expect(slipUrlForCase('case-1', 'admin-1', null)).resolves.toBe(
      'https://signed.test/slip'
    );
    expect(mockSign).toHaveBeenCalledWith(key, {});
    expect(mockDb.resellerAuditLog.create.mock.calls[0][0].data.action).toBe(
      'SLIP_VIEWED'
    );
  });

  it('is 404 without a slip', async () => {
    mockDb.resellerProblemCase.findUnique.mockResolvedValue({
      slipKey: null,
      resellerId: 'res-1',
    });
    await expect(
      slipUrlForCase('case-1', 'admin-1', null)
    ).rejects.toMatchObject({ status: 404 });
    expect(mockSign).not.toHaveBeenCalled();
  });
});

describe('listCases', () => {
  const row = (over: Record<string, unknown>) => ({
    id: 'case-1',
    kind: 'LOCKED',
    status: 'OPEN',
    buyerUserId: 'buyer-1',
    resellerId: 'res-1',
    codeId: 'code-1',
    handle: 'TON',
    codeLast4: 'GHJK',
    openedAt: new Date('2027-01-05T00:00:00.000Z'),
    appealFrom: new Date('2027-01-07T03:00:00.000Z'),
    appealedAt: null,
    appealMessage: null,
    slipKey: null,
    slipSha256: null,
    decisionReason: null,
    replacementCode: null,
    replacementRedeemedAt: null,
    debtUsd: null,
    debtSettledAt: null,
    reopenedAt: null,
    resolvedByCodeId: null,
    ...over,
  });

  const waiting = row({
    id: 'case-2',
    status: 'APPEALED',
    openedAt: new Date('2027-01-06T00:00:00.000Z'),
    appealedAt: new Date('2027-01-09T00:00:00.000Z'),
    slipKey: 'k',
    slipSha256: 'abc',
    reopenedAt: new Date('2027-01-08T00:00:00.000Z'),
    resolvedByCodeId: 'code-3',
  });

  beforeEach(() => {
    mockDb.resellerProblemCase.findMany
      .mockResolvedValueOnce([waiting])
      .mockResolvedValueOnce([row({})])
      .mockResolvedValueOnce([
        { buyerUserId: 'buyer-1', openedAt: row({}).openedAt },
        { buyerUserId: 'buyer-1', openedAt: waiting.openedAt },
      ])
      .mockResolvedValueOnce([
        { id: 'case-2', slipSha256: 'abc' },
        { id: 'case-9', slipSha256: 'abc' },
      ]);
    mockDb.user.findMany.mockResolvedValue([
      { id: 'buyer-1', email: 'b@example.test' },
    ]);
    codesAre(
      code(),
      second(),
      code({
        id: 'code-3',
        code: 'DAVIN-TON-AAAAAAWXYZ',
        status: 'REDEEMED',
        claimedByUserId: null,
        redeemedByUserId: 'buyer-1',
      })
    );
  });

  it('puts appeals first, with the buyer and their earlier cases', async () => {
    const cases = await listCases();
    expect(cases.map((c) => [c.id, c.earlierCases, c.hasSlip])).toEqual([
      ['case-2', 1, true],
      ['case-1', 0, false],
    ]);
    expect(cases[0]?.buyerEmail).toBe('b@example.test');
    expect(JSON.stringify(cases)).not.toContain('slipKey');
    expect(JSON.stringify(cases)).not.toContain('abc');
  });

  it("shows what a dishonest appeal would hide: the code's state, the buyer's other codes, a reopening and a shared slip", async () => {
    const [appeal] = await listCases();
    expect(appeal).toMatchObject({
      codeStatus: 'PENDING_PAYMENT',
      codeUsedByOther: false,
      buyerCodes: [
        { codeLast4: 'GHJK', status: 'PENDING_PAYMENT' },
        { codeLast4: 'MNPQ', status: 'PENDING_PAYMENT' },
        { codeLast4: 'WXYZ', status: 'REDEEMED' },
      ],
      otherLockedCodes: ['MNPQ'],
      reopenedAt: '2027-01-08T00:00:00.000Z',
      closedByLast4: 'WXYZ',
      slipSharedWith: 1,
    });
  });

  it('says when another account holds or used the code', async () => {
    codesAre(
      code({
        status: 'REDEEMED',
        claimedByUserId: null,
        redeemedByUserId: 'u9',
      })
    );
    const [appeal] = await listCases();
    expect(appeal).toMatchObject({
      codeStatus: 'REDEEMED',
      codeUsedByOther: true,
      buyerCodes: [],
    });
  });
});

describe('PATCH /api/admin/resellers/problem-cases/[caseId]', () => {
  const patch = (body: unknown) =>
    PATCH(
      new NextRequest(
        'https://x.test/api/admin/resellers/problem-cases/case-1',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      ),
      { params: Promise.resolve({ caseId: 'case-1' }) }
    );

  it('takes a decision, a reason, whether the reseller owes and what to cancel', async () => {
    const res = await patch({
      decision: 'GRANT',
      reason: '',
      resellerLiable: true,
      cancelOtherCodes: true,
    });
    expect(res.status).toBe(200);
    expect(written().status).toBe('GRANTED');
  });

  it('refuses any other body', async () => {
    const res = await patch({ decision: 'MAYBE' });
    expect(res.status).toBe(400);
    expect(mockDb.resellerProblemCase.updateMany).not.toHaveBeenCalled();
  });
});
