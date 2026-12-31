/**
 * @jest-environment node
 */

/**
 * Who owes DavinTrade what: exact decimal sums, paid and unpaid apart, and every reseller with a
 * case still open.
 */

jest.mock('server-only', () => ({}));
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    resellerProblemCase: { findMany: jest.fn() },
    resellerProfile: { findMany: jest.fn() },
  },
}));

import { prisma } from '@/lib/db/prisma';
import { listResellerObligations } from '@/lib/reseller/obligation-ops';

const mockDb = prisma as any;
const DECIDED = new Date('2027-01-09T00:00:00.000Z');

const debt = (
  id: string,
  resellerId: string,
  amount: string,
  settled: Date | null = null
) => ({
  id,
  resellerId,
  status: 'GRANTED',
  codeLast4: 'GHJK',
  debtUsd: { toString: () => amount },
  decidedAt: DECIDED,
  debtSettledAt: settled,
});

const open = (id: string, resellerId: string) => ({
  id,
  resellerId,
  status: 'OPEN',
  codeLast4: 'MNPQ',
  debtUsd: null,
  decidedAt: null,
  debtSettledAt: null,
});

const profile = (id: string, handle: string) => ({
  id,
  partnerHandle: handle,
  fullLegalName: `${handle} Legal`,
  status: 'ACTIVE',
});

beforeEach(() => {
  jest.resetAllMocks();
  mockDb.resellerProblemCase.findMany.mockResolvedValue([
    debt('c1', 'res-1', '0.10'),
    debt('c2', 'res-1', '0.20'),
    debt('c3', 'res-1', '19.50', DECIDED),
    open('c4', 'res-2'),
    debt('c5', 'res-3', '40.00'),
    open('c6', 'res-3'),
  ]);
  mockDb.resellerProfile.findMany.mockResolvedValue([
    profile('res-1', 'TON'),
    profile('res-2', 'BEE'),
    profile('res-3', 'CAT'),
  ]);
});

describe('listResellerObligations', () => {
  it('asks only for debts and open cases of known resellers', async () => {
    await listResellerObligations();
    expect(mockDb.resellerProblemCase.findMany.mock.calls[0][0].where).toEqual({
      resellerId: { not: null },
      OR: [
        { debtUsd: { not: null } },
        { status: { in: ['OPEN', 'APPEALED'] } },
      ],
    });
  });

  it('adds exactly, keeps paid apart and lists the largest first', async () => {
    const list = await listResellerObligations();
    expect(
      list.map((r) => [
        r.partnerHandle,
        r.outstandingUsd,
        r.unpaidCount,
        r.settledUsd,
        r.openCaseCount,
      ])
    ).toEqual([
      ['CAT', '40.00', 1, '0.00', 1],
      ['TON', '0.30', 2, '19.50', 0],
      ['BEE', '0.00', 0, '0.00', 1],
    ]);
  });

  it('lists each debt, unpaid ones first', async () => {
    const [, ton] = await listResellerObligations();
    expect(ton?.debts.map((d) => [d.caseId, d.amountUsd, d.settledAt])).toEqual(
      [
        ['c1', '0.10', null],
        ['c2', '0.20', null],
        ['c3', '19.50', DECIDED.toISOString()],
      ]
    );
    expect(ton?.fullName).toBe('TON Legal');
  });
});
