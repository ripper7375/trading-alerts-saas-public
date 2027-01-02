/**
 * @jest-environment node
 */

/**
 * Account deletion vs the Remittance Agent program (Milestone 3, D-3): 409 for an agent with
 * anything open and for a customer whose payment proof is being checked, on BOTH the request and
 * the confirmation, checked BEFORE either goes to operation-service.
 */

jest.mock('server-only', () => ({}));

const mockSession = jest.fn();
jest.mock('next-auth', () => ({
  getServerSession: (...a: unknown[]) => mockSession(...a),
}));
jest.mock('@/lib/auth/auth-options', () => ({ authOptions: {} }));

const mockPrisma = {
  remittanceAgent: { findUnique: jest.fn() },
  remittanceAgentWallet: { findUnique: jest.fn() },
  remittanceAgentTopup: { count: jest.fn() },
  remittanceAgentWithdrawal: { count: jest.fn() },
  remittanceOrder: { count: jest.fn() },
  remittanceDisputeAppeal: { count: jest.fn() },
  accountDeletionRequest: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  user: { findUnique: jest.fn() },
  $transaction: jest.fn(),
};
jest.mock('@/lib/db/prisma', () => ({
  get prisma() {
    return mockPrisma;
  },
}));
jest.mock('@/lib/reseller/account-guard', () => ({
  RESELLER_ACCOUNT_ACTIVE_BODY: {},
  resellerBlocksDeletion: async () => false,
}));

const mockReleaseUnpaidOrders = jest.fn();
jest.mock('@/lib/remittance/release-unpaid', () => ({
  releaseUnpaidOrdersQuietly: (...a: unknown[]) =>
    mockReleaseUnpaidOrders(...a),
}));

const mockForward = jest.fn();
const mockForwardOptional = jest.fn();
const mockFlag = jest.fn();
jest.mock('@/lib/operation-service/flags', () => ({
  shouldUseOperationServiceForUserProfile: () => mockFlag(),
}));
jest.mock('@/lib/operation-service/write-routes', () => ({
  forwardRequestToOperationService: (...a: unknown[]) => mockForward(...a),
  forwardRequestToOperationServiceOptionalAuth: (...a: unknown[]) =>
    mockForwardOptional(...a),
  OperationServiceError: class extends Error {},
}));

import { NextRequest } from 'next/server';

import { POST as confirmDeletion } from '@/app/api/user/account/deletion-confirm/route';
import { POST as requestDeletion } from '@/app/api/user/account/deletion-request/route';
import { remittanceDeletionBlock } from '@/lib/remittance/account-guard';

const askToDelete = () =>
  new NextRequest('http://localhost/api/user/account/deletion-request', {
    method: 'POST',
  });

const confirm = (body: string) =>
  new NextRequest('http://localhost/api/user/account/deletion-confirm', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });

const EMPTY_WALLET = {
  lockedDepositUsdt: '0',
  availableFloatUsdt: '0',
  pendingReservedUsdt: '0',
  unpaidCommissionMemoUsd: '0',
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockSession.mockResolvedValue({ user: { id: 'user-1' } });
  mockFlag.mockReturnValue(true);
  mockForward.mockResolvedValue({ status: 200, body: { success: true } });
  mockForwardOptional.mockResolvedValue({
    status: 200,
    body: { success: true },
  });
  mockPrisma.remittanceAgent.findUnique.mockResolvedValue(null);
  mockPrisma.remittanceAgentWallet.findUnique.mockResolvedValue(EMPTY_WALLET);
  mockPrisma.remittanceAgentTopup.count.mockResolvedValue(0);
  mockPrisma.remittanceAgentWithdrawal.count.mockResolvedValue(0);
  mockPrisma.remittanceOrder.count.mockResolvedValue(0);
  mockPrisma.remittanceDisputeAppeal.count.mockResolvedValue(0);
  mockPrisma.accountDeletionRequest.findUnique.mockResolvedValue({
    id: 'req-1',
    userId: 'user-1',
    status: 'PENDING',
    expiresAt: new Date(Date.now() + 60_000),
  });
});

const agentWith = (status: string) =>
  mockPrisma.remittanceAgent.findUnique.mockResolvedValue({
    id: 'agent-1',
    status,
  });

describe('remittanceDeletionBlock', () => {
  it('does not block a user with no agent row and no proof in progress', async () => {
    expect(await remittanceDeletionBlock('user-1')).toBeNull();
    expect(mockPrisma.remittanceAgentWallet.findUnique).not.toHaveBeenCalled();
  });

  it.each(['ACTIVE', 'TERMINATING'])(
    'blocks an agent that is %s, whatever the wallet holds',
    async (status) => {
      agentWith(status);
      expect(await remittanceDeletionBlock('user-1')).toMatchObject({
        code: 'REMITTANCE_AGENT_ACTIVE',
      });
    }
  );

  it.each(['APPLICANT', 'SUSPENDED', 'TERMINATED'])(
    'lets a %s agent with nothing open go',
    async (status) => {
      agentWith(status);
      expect(await remittanceDeletionBlock('user-1')).toBeNull();
    }
  );

  it.each([
    'lockedDepositUsdt',
    'availableFloatUsdt',
    'pendingReservedUsdt',
    'unpaidCommissionMemoUsd',
  ])('blocks a terminated agent still holding %s', async (field) => {
    agentWith('TERMINATED');
    mockPrisma.remittanceAgentWallet.findUnique.mockResolvedValue({
      ...EMPTY_WALLET,
      [field]: '0.000001',
    });
    expect(await remittanceDeletionBlock('user-1')).toMatchObject({
      code: 'REMITTANCE_AGENT_ACTIVE',
    });
  });

  it.each([
    ['an unverified top-up', 'remittanceAgentTopup'],
    ['an unpaid withdrawal', 'remittanceAgentWithdrawal'],
    ['a held order', 'remittanceOrder'],
    ['an open dispute', 'remittanceDisputeAppeal'],
  ] as const)('blocks a suspended agent with %s', async (_label, model) => {
    agentWith('SUSPENDED');
    mockPrisma[model].count.mockResolvedValueOnce(1);
    expect(await remittanceDeletionBlock('user-1')).toMatchObject({
      code: 'REMITTANCE_AGENT_ACTIVE',
    });
  });

  it('blocks a customer once a proof is in, but not while only waiting to pay', async () => {
    mockPrisma.remittanceOrder.count.mockResolvedValue(1);

    expect(await remittanceDeletionBlock('user-1')).toMatchObject({
      code: 'REMITTANCE_ORDER_IN_PROGRESS',
    });
    expect(mockPrisma.remittanceOrder.count).toHaveBeenCalledWith({
      where: {
        userId: 'user-1',
        status: {
          in: [
            'UNDER_REVIEW',
            'PENDING_CLEARING',
            'DISPUTED',
            'URGENT_DISPUTE',
          ],
        },
      },
    });
  });
});

describe.each([
  ['forwarding to operation-service', true],
  ['running locally', false],
])('the deletion routes, %s', (_label, flag) => {
  beforeEach(() => mockFlag.mockReturnValue(flag));

  it('refuse the request of an active agent with 409, creating nothing', async () => {
    agentWith('ACTIVE');

    const response = await requestDeletion(askToDelete());

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'REMITTANCE_AGENT_ACTIVE',
    });
    expect(mockForward).not.toHaveBeenCalled();
    expect(mockPrisma.accountDeletionRequest.create).not.toHaveBeenCalled();
  });

  it('refuse a confirmation link asked for before the account became an agent', async () => {
    agentWith('ACTIVE');

    const response = await confirmDeletion(
      confirm(JSON.stringify({ token: 'tok' }))
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'REMITTANCE_AGENT_ACTIVE',
    });
    expect(mockForwardOptional).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuse a confirmation once a proof was submitted after the request', async () => {
    mockPrisma.remittanceOrder.count.mockResolvedValue(1);

    const response = await confirmDeletion(
      confirm(JSON.stringify({ token: 'tok' }))
    );

    expect(response.status).toBe(409);
    expect(mockForwardOptional).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(['token=tok', '', '{"token":""}', '{"tok":"x"}', 'null'])(
    'answer 400 and forward nothing for a body with no readable token (%p)',
    async (body) => {
      agentWith('ACTIVE');

      const response = await confirmDeletion(confirm(body));

      expect(response.status).toBe(400);
      expect(mockForwardOptional).not.toHaveBeenCalled();
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    }
  );

  it('do not go ahead when the remittance check cannot be read', async () => {
    mockPrisma.remittanceAgent.findUnique.mockRejectedValue(new Error('down'));

    const response = await confirmDeletion(
      confirm(JSON.stringify({ token: 'tok' }))
    );

    expect(response.status).toBe(500);
    expect(mockForwardOptional).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });
});

describe('an unpaid remittance order when a deletion is confirmed (D-3)', () => {
  const ok = () => confirm(JSON.stringify({ token: 'tok' }));

  it('ends once operation-service confirmed, not when it refused', async () => {
    await confirmDeletion(ok());
    expect(mockReleaseUnpaidOrders).toHaveBeenCalledWith(
      'user-1',
      'ACCOUNT_DELETION'
    );

    mockReleaseUnpaidOrders.mockClear();
    mockForwardOptional.mockResolvedValue({ status: 400, body: {} });
    await confirmDeletion(ok());
    expect(mockReleaseUnpaidOrders).not.toHaveBeenCalled();
  });

  it('ends after the local confirmation commits, not when another click won', async () => {
    mockFlag.mockReturnValue(false);
    mockPrisma.$transaction.mockResolvedValueOnce(true);

    expect((await confirmDeletion(ok())).status).toBe(200);
    expect(mockReleaseUnpaidOrders).toHaveBeenCalledWith(
      'user-1',
      'ACCOUNT_DELETION'
    );

    mockReleaseUnpaidOrders.mockClear();
    mockPrisma.$transaction.mockResolvedValueOnce(false);
    await confirmDeletion(ok());
    expect(mockReleaseUnpaidOrders).not.toHaveBeenCalled();
  });
});

describe('what is forwarded', () => {
  it('is exactly the body that was checked', async () => {
    const body = '{"token":"first","token":"tok"}';

    await confirmDeletion(confirm(body));

    expect(mockPrisma.accountDeletionRequest.findUnique).toHaveBeenCalledWith({
      where: { token: 'tok' },
    });
    expect(mockForwardOptional).toHaveBeenCalledWith(
      expect.anything(),
      '/user/account/deletion-confirm',
      { body }
    );
  });
});
