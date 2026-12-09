/**
 * @jest-environment node
 */

/**
 * WP-B2: creating a transfer order, reading it back, and attaching the slip.
 * The database, SystemConfig prices and R2 are mocked; the quote, the image
 * check and the reference are real.
 */

const mockFindFirst = jest.fn();
const mockFindUnique = jest.fn();
const mockCreate = jest.fn();
const mockUpdateMany = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    transferOrder: {
      findFirst: (...a: unknown[]) => mockFindFirst(...a),
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
      create: (...a: unknown[]) => mockCreate(...a),
      updateMany: (...a: unknown[]) => mockUpdateMany(...a),
    },
  },
}));

jest.mock('@/lib/affiliate/db', () => ({
  __esModule: true,
  getFourMonthPriceUsd: jest.fn().mockResolvedValue(95),
  getAnnualPriceUsd: jest.fn().mockResolvedValue(205),
}));

const mockPutObject = jest.fn();
jest.mock('@/lib/storage/r2', () => ({
  __esModule: true,
  putPrivateObject: (...a: unknown[]) => mockPutObject(...a),
}));

import {
  ORDER_LIFETIME_MS,
  attachSlip,
  createTransferOrder,
  effectiveStatus,
  getOrderForOwner,
} from '@/lib/transfer/orders';

const NOW = new Date('2026-12-12T10:00:00.000Z');
const LIVE_TABLE = {
  source: 'live' as const,
  provider: 'currencybeacon' as const,
  fetchedAt: NOW.toISOString(),
  rateUpdatedAt: NOW.toISOString(),
  rates: { USD: 1, THB: 35 },
};
const CONFIG = {
  promptPayId: '0812345678',
  payeeName: 'Payee Name',
  bank: null,
};

function order(patch: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'ord-1',
    reference: 'DT23456789AB',
    userId: 'user-1',
    planType: 'FOUR_MONTH',
    priceUsd: 95,
    amountThb: 3325,
    fxRate: 35,
    fxAsOf: NOW,
    expiresAt: new Date(NOW.getTime() + ORDER_LIFETIME_MS),
    status: 'AWAITING_SLIP',
    payeeNameShown: 'Payee Name',
    slipKey: null,
    slipSha256: null,
    submittedAt: null,
    ...patch,
  };
}

const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(60, 7),
]);

beforeEach(() => {
  jest.clearAllMocks();
  mockFindFirst.mockResolvedValue(null);
  mockFindUnique.mockResolvedValue(null);
  mockCreate.mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => ({
      id: 'ord-new',
      ...data,
    })
  );
  mockUpdateMany.mockResolvedValue({ count: 1 });
  mockPutObject.mockResolvedValue(undefined);
});

describe('createTransferOrder', () => {
  const create = (planType: string = 'FOUR_MONTH', table = LIVE_TABLE) =>
    createTransferOrder({
      userId: 'user-1',
      planType,
      country: 'TH',
      rateTable: table,
      config: CONFIG,
      now: NOW,
    });

  it('snapshots the SystemConfig price and the live rate, rounded up, for 48 hours', async () => {
    const result = await create();

    expect(result).toMatchObject({ ok: true, created: true });
    const data = mockCreate.mock.calls[0]![0].data;
    expect(data).toMatchObject({
      userId: 'user-1',
      planType: 'FOUR_MONTH',
      priceUsd: 95,
      amountThb: 3325, // 95 * 35
      fxRate: 35,
      country: 'TH',
      payeeNameShown: 'Payee Name',
      status: 'AWAITING_SLIP',
    });
    expect(data.reference).toMatch(/^DT[2-9A-Z]{10}$/);
    expect(data.expiresAt).toEqual(
      new Date(NOW.getTime() + 48 * 60 * 60 * 1000)
    );
  });

  it('prices a yearly order from the annual price', async () => {
    await create('YEARLY');
    expect(mockCreate.mock.calls[0]![0].data).toMatchObject({
      planType: 'YEARLY',
      priceUsd: 205,
      amountThb: 7175,
    });
  });

  it.each(['MONTHLY', 'THREE_DAY', 'garbage', ''])(
    'refuses the plan %p as not available',
    async (planType) => {
      expect(await create(planType)).toEqual({
        ok: false,
        reason: 'PLAN_NOT_AVAILABLE',
      });
      expect(mockCreate).not.toHaveBeenCalled();
    }
  );

  it('refuses without a live rate, and creates nothing', async () => {
    const result = await create('FOUR_MONTH', {
      ...LIVE_TABLE,
      source: 'fallback' as never,
    });
    expect(result).toEqual({ ok: false, reason: 'NO_LIVE_RATE' });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('returns the open order again instead of making a second one (same plan)', async () => {
    mockFindFirst.mockResolvedValue(order());
    const result = await create();
    expect(result).toMatchObject({ ok: true, created: false });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('refuses a new order while a slip is in review', async () => {
    mockFindFirst.mockResolvedValue(order({ status: 'PENDING_REVIEW' }));
    expect(await create()).toEqual({ ok: false, reason: 'ORDER_IN_REVIEW' });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('expires an old unpaid order of another plan and makes the new one', async () => {
    mockFindFirst.mockResolvedValue(order({ planType: 'YEARLY' }));
    const result = await create('FOUR_MONTH');
    expect(result).toMatchObject({ ok: true, created: true });
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: 'ord-1', status: 'AWAITING_SLIP' },
      data: { status: 'EXPIRED' },
    });
  });

  it('expires a lapsed unpaid order and makes a fresh one', async () => {
    mockFindFirst.mockResolvedValue(
      order({ expiresAt: new Date(NOW.getTime() - 1) })
    );
    const result = await create();
    expect(result).toMatchObject({ ok: true, created: true });
    expect(mockUpdateMany).toHaveBeenCalled();
  });

  it('retries a reference collision', async () => {
    mockCreate
      .mockRejectedValueOnce(
        Object.assign(new Error('unique'), { code: 'P2002' })
      )
      .mockImplementation(
        async ({ data }: { data: Record<string, unknown> }) => ({
          id: 'x',
          ...data,
        })
      );
    expect(await create()).toMatchObject({ ok: true, created: true });
    expect(mockCreate).toHaveBeenCalledTimes(2);
  });

  it('lets an unexpected database error through', async () => {
    mockCreate.mockRejectedValue(new Error('connection lost'));
    await expect(create()).rejects.toThrow('connection lost');
  });
});

describe('effectiveStatus', () => {
  it('shows an unpaid order past its time as EXPIRED, even before the job runs', () => {
    expect(
      effectiveStatus(
        order({ expiresAt: new Date(NOW.getTime() - 1) }) as never,
        NOW
      )
    ).toBe('EXPIRED');
  });

  it('leaves an unexpired one, and a reviewed one, as stored', () => {
    expect(effectiveStatus(order() as never, NOW)).toBe('AWAITING_SLIP');
    expect(
      effectiveStatus(
        order({
          status: 'PENDING_REVIEW',
          expiresAt: new Date(NOW.getTime() - 1),
        }) as never,
        NOW
      )
    ).toBe('PENDING_REVIEW');
  });
});

describe('getOrderForOwner', () => {
  it('returns the owner their order', async () => {
    mockFindUnique.mockResolvedValue(order());
    expect(await getOrderForOwner('DT23456789AB', 'user-1')).toMatchObject({
      id: 'ord-1',
    });
  });

  it("answers null for someone else's order, as if it did not exist", async () => {
    mockFindUnique.mockResolvedValue(order({ userId: 'someone-else' }));
    expect(await getOrderForOwner('DT23456789AB', 'user-1')).toBeNull();
  });

  it('answers null for an unknown or malformed reference without asking the database', async () => {
    expect(await getOrderForOwner('nope', 'user-1')).toBeNull();
    expect(mockFindUnique).not.toHaveBeenCalled();
    mockFindUnique.mockResolvedValue(null);
    expect(await getOrderForOwner('DT23456789ZZ', 'user-1')).toBeNull();
  });
});

describe('attachSlip', () => {
  const attach = (patch: Record<string, unknown> = {}) =>
    attachSlip({
      reference: 'DT23456789AB',
      userId: 'user-1',
      bytes: JPEG,
      consent: true,
      now: NOW,
      ...patch,
    } as never);

  beforeEach(() => {
    mockFindUnique.mockImplementation(
      async ({ where }: { where: Record<string, string> }) =>
        where['reference'] ? order() : null
    );
  });

  it('stores the image privately, records hash and consent, and moves the order to review', async () => {
    const result = await attach();

    expect(result).toEqual({ ok: true });
    const put = mockPutObject.mock.calls[0]![0];
    expect(put.key).toMatch(/^transfer-slips\/ord-1\/[0-9a-f]{16}\.jpg$/);
    expect(put.contentType).toBe('image/jpeg');
    expect(put.body).toEqual(JPEG);
    expect(mockUpdateMany).toHaveBeenCalledWith({
      where: { id: 'ord-1', status: 'AWAITING_SLIP', expiresAt: { gt: NOW } },
      data: {
        status: 'PENDING_REVIEW',
        slipKey: put.key,
        slipSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
        slipConsentAt: NOW,
        submittedAt: NOW,
      },
    });
  });

  it("needs the customer's consent before it keeps an image of a bank slip", async () => {
    expect(await attach({ consent: false })).toEqual({
      ok: false,
      reason: 'CONSENT_REQUIRED',
    });
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it("is NOT_FOUND for another user's order or an unknown reference", async () => {
    mockFindUnique.mockResolvedValue(order({ userId: 'someone-else' }));
    expect(await attach()).toEqual({ ok: false, reason: 'NOT_FOUND' });
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it.each([
    ['one already in review', { status: 'PENDING_REVIEW' }],
    ['an approved one', { status: 'APPROVED' }],
    ['one that has lapsed', { expiresAt: new Date(NOW.getTime() - 1) }],
  ])('is NOT_OPEN for %s', async (_label, patch) => {
    mockFindUnique.mockImplementation(
      async ({ where }: { where: Record<string, string> }) =>
        where['reference'] ? order(patch) : null
    );
    expect(await attach()).toEqual({ ok: false, reason: 'NOT_OPEN' });
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it('refuses a file that is not a JPEG, PNG or WebP, and one over 4 MB', async () => {
    expect(await attach({ bytes: Buffer.from('<html></html>') })).toEqual({
      ok: false,
      reason: 'NOT_AN_IMAGE',
    });
    expect(await attach({ bytes: Buffer.alloc(4 * 1024 * 1024 + 1) })).toEqual({
      ok: false,
      reason: 'TOO_LARGE',
    });
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it('refuses a slip that already paid another order, without saying whose', async () => {
    mockFindUnique.mockImplementation(
      async ({ where }: { where: Record<string, string> }) =>
        where['reference'] ? order() : { id: 'other-order' }
    );
    expect(await attach()).toEqual({ ok: false, reason: 'SLIP_REUSED' });
    expect(mockPutObject).not.toHaveBeenCalled();
  });

  it('treats a unique violation on the hash (a race) as SLIP_REUSED', async () => {
    mockUpdateMany.mockRejectedValue(
      Object.assign(new Error('unique'), { code: 'P2002' })
    );
    expect(await attach()).toEqual({ ok: false, reason: 'SLIP_REUSED' });
  });

  it('is NOT_OPEN when the conditional update matches nothing (another upload won)', async () => {
    mockUpdateMany.mockResolvedValue({ count: 0 });
    expect(await attach()).toEqual({ ok: false, reason: 'NOT_OPEN' });
  });

  it('does not touch the order when the upload to storage fails', async () => {
    mockPutObject.mockRejectedValue(new Error('R2 down'));
    await expect(attach()).rejects.toThrow('R2 down');
    expect(mockUpdateMany).not.toHaveBeenCalled();
  });
});
