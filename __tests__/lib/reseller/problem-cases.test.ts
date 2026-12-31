/**
 * @jest-environment node
 */

/**
 * A buyer's problem case (steps 4.5 and 6.5). The appeal date is set once, when the case opens, so
 * a reseller cannot push it back by handing out another unpaid code.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({ prisma: {} }));

import { appealDateFor, openCase } from '@/lib/reseller/problem-cases';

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
