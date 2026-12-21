/**
 * @jest-environment node
 */

/**
 * Milestone 6a: manual settlements (the admin's and the reseller's USDT submission), the admin
 * schemas for USDT, and the sales / bonus CSV export. The database is mocked; the same rules run
 * against a real PostgreSQL in usdt.pg.spec.ts (gated).
 */

jest.mock('server-only', () => ({}));

const mockTx = {
  resellerProfile: { findUnique: jest.fn() },
  resellerContract: { findUnique: jest.fn() },
  resellerCode: { count: jest.fn(), updateMany: jest.fn() },
  resellerSettlement: { create: jest.fn() },
  resellerAuditLog: { create: jest.fn() },
};
const mockDb = {
  $transaction: jest.fn(),
  resellerContract: { findFirst: jest.fn() },
  resellerSettlement: { findMany: jest.fn() },
  resellerViewBonusClaim: { findMany: jest.fn() },
};
jest.mock('@/lib/db/prisma', () => ({
  prisma: new Proxy(
    {},
    { get: (_t, key: string) => (mockDb as Record<string, unknown>)[key] }
  ),
}));
jest.mock('@/lib/storage/r2', () => ({ getSignedObjectUrl: jest.fn() }));

import {
  bonusDecisionSchema,
  confirmSettlementSchema,
  createSettlementSchema,
  onboardResellerSchema,
  patchResellerSchema,
} from '@/lib/reseller/admin-schemas';
import {
  BONUS_HEADER,
  EXPORT_MAX_ROWS,
  SALES_HEADER,
  buildBonusCsv,
  buildSalesCsv,
} from '@/lib/reseller/export-ops';
import {
  createSettlement,
  submitUsdtSettlement,
} from '@/lib/reseller/settlement-ops';

const TXID = 'ab'.repeat(32);
const WALLET = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const OTHER_WALLET = 'TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj';
const NOW = new Date('2026-12-20T02:30:00.000Z'); // 09:30 ICT: after the cutoff

const contract = {
  id: 'ct1',
  resellerId: 'rs1',
  status: 'ACTIVE',
  endDate: new Date('2027-06-01T00:00:00Z'),
  wholesalePriceUsd: { toString: () => '8.00' },
};

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.resetAllMocks();
  mockDb.$transaction.mockImplementation(async (fn) => fn(mockTx));
  mockDb.resellerContract.findFirst.mockResolvedValue({ id: 'ct1' });
  mockTx.resellerProfile.findUnique.mockResolvedValue({
    id: 'rs1',
    status: 'ACTIVE',
    registeredTronWallet: WALLET,
  });
  mockTx.resellerContract.findUnique.mockResolvedValue(contract);
  mockTx.resellerCode.count.mockResolvedValue(3);
  mockTx.resellerCode.updateMany.mockResolvedValue({ count: 3 });
  mockTx.resellerSettlement.create.mockImplementation(async ({ data }) => ({
    ...data,
    id: 'set1',
    totalAmountUsd: { toString: () => data.totalAmountUsd },
    createdAt: NOW,
    amountReceivedUsd: null,
    receivedCurrency: null,
    retentionPurgedAt: null,
    paidAt: null,
    verifiedBy: null,
    verifiedAt: null,
    rejectReason: null,
    refundedAt: null,
    refundReason: null,
    refundNotes: null,
  }));
});
afterEach(() => jest.useRealTimers());

const submit = (over: Record<string, unknown> = {}) =>
  submitUsdtSettlement({
    resellerId: 'rs1',
    actorId: 'u1',
    codeIds: ['c1', 'c2', 'c3'],
    txid: TXID,
    sourceAddress: WALLET,
    ipAddress: null,
    ...over,
  });
const written = () => mockTx.resellerSettlement.create.mock.calls[0]![0].data;

describe('submitUsdtSettlement', () => {
  it('computes the exact total from the contract price and stamps the next batch', async () => {
    const result = await submit();

    expect(written()).toMatchObject({
      paymentMethod: 'USDT_TRC20',
      externalTransactionRef: TXID,
      cryptoNetwork: 'TRC20',
      txSourceAddress: WALLET,
      totalAmountUsd: '24.00',
      codeCount: 3,
      status: 'PENDING_VERIFICATION',
      needsReviewReason: null,
      cutoffBatchDate: new Date('2026-12-21T03:00:00.000Z'),
    });
    expect(result.cutoffBatchDate).toBe('2026-12-21T03:00:00.000Z');
    expect(mockTx.resellerAuditLog.create.mock.calls[0]![0].data).toMatchObject(
      { actorId: 'u1', actorRole: 'RESELLER' }
    );
  });

  it('flags a different sending wallet and still records the transfer', async () => {
    const result = await submit({ sourceAddress: OTHER_WALLET });

    expect(written()).toMatchObject({
      status: 'PENDING_VERIFICATION',
      needsReviewReason: 'SOURCE_WALLET_MISMATCH',
    });
    expect(result.needsReviewReason).toBe('SOURCE_WALLET_MISMATCH');
  });

  it('does not flag when no wallet is registered or none was declared', async () => {
    await submit({ sourceAddress: undefined });
    expect(written()).toMatchObject({
      txSourceAddress: null,
      needsReviewReason: null,
    });
  });

  it('turns the unique index refusal into 409 DUPLICATE_PAYMENT_PROOF', async () => {
    mockTx.resellerSettlement.create.mockRejectedValue({ code: 'P2002' });

    await expect(submit()).rejects.toMatchObject({
      status: 409,
      code: 'DUPLICATE_PAYMENT_PROOF',
    });
  });

  it('refuses without an ACTIVE contract and a transfer date out of range', async () => {
    mockDb.resellerContract.findFirst.mockResolvedValue(null);
    await expect(submit()).rejects.toMatchObject({
      code: 'CONTRACT_NOT_ACTIVE',
    });
    for (const remittedAt of [
      new Date('2026-12-21T00:00:00Z'),
      new Date('2026-09-01T00:00:00Z'),
    ]) {
      await expect(submit({ remittedAt })).rejects.toMatchObject({
        code: 'INVALID_REMITTED_AT',
      });
    }
    expect(mockTx.resellerSettlement.create).not.toHaveBeenCalled();
  });
});

describe('createSettlement (admin) stamps the batch on bank remittances too', () => {
  it.each(['WISE', 'SKRILL'] as const)('%s', async (paymentMethod) => {
    await createSettlement(
      'rs1',
      {
        contractId: 'ct1',
        paymentMethod,
        externalTransactionRef: 'BANK-1',
        codeIds: ['c1', 'c2', 'c3'],
      },
      null,
      'admin',
      null
    );

    expect(written()).toMatchObject({
      cutoffBatchDate: new Date('2026-12-21T03:00:00.000Z'),
      cryptoNetwork: null,
      txSourceAddress: null,
    });
  });
});

describe('the admin schemas', () => {
  const settlement = {
    contractId: 'ct1',
    paymentMethod: 'USDT_TRC20',
    codeIds: ['c1'],
  };

  it('needs a 64-hex TXID for USDT and stores it in lower case', () => {
    expect(
      createSettlementSchema.parse({
        ...settlement,
        externalTransactionRef: TXID.toUpperCase(),
      }).externalTransactionRef
    ).toBe(TXID);
    for (const externalTransactionRef of [undefined, 'BANK-1']) {
      expect(
        createSettlementSchema.safeParse({
          ...settlement,
          externalTransactionRef,
        }).success
      ).toBe(false);
    }
  });

  it('takes a sending wallet for USDT only, and leaves a bank reference as typed', () => {
    const bank = {
      ...settlement,
      paymentMethod: 'WISE',
      externalTransactionRef: 'Ref-ABC',
    };
    expect(createSettlementSchema.parse(bank).externalTransactionRef).toBe(
      'Ref-ABC'
    );
    expect(
      createSettlementSchema.safeParse({ ...bank, sourceAddress: WALLET })
        .success
    ).toBe(false);
  });

  it('pays a USDT bonus only with a TXID, lower-cased', () => {
    const pay = {
      action: 'PAY',
      payoutMethod: 'USDT_TRC20',
      paidAt: '2026-12-20T00:00:00Z',
    };
    expect(
      bonusDecisionSchema.parse({ ...pay, payoutReference: TXID.toUpperCase() })
        .payoutReference
    ).toBe(TXID);
    expect(
      bonusDecisionSchema.safeParse({ ...pay, payoutReference: 'WISE-1' })
        .success
    ).toBe(false);
  });

  it('records an optional THB value with at most 2 decimals', () => {
    const body = {
      expectedUnitPriceUsd: 8,
      amountReceivedUsd: 24,
      paidAt: '2026-12-20T00:00:00Z',
      receivedCurrency: 'USD',
    };
    expect(confirmSettlementSchema.safeParse(body).success).toBe(true);
    expect(
      confirmSettlementSchema.safeParse({ ...body, valueThb: 812.45 }).success
    ).toBe(true);
    for (const valueThb of [0, -1, 1.234, 1e11]) {
      expect(
        confirmSettlementSchema.safeParse({ ...body, valueThb }).success
      ).toBe(false);
    }
  });

  it('validates the wallets an admin sets, and a USDT payout account at onboarding', () => {
    const wallets = { action: 'set_tron_wallets' };
    expect(
      patchResellerSchema.safeParse({
        ...wallets,
        registeredTronWallet: WALLET,
      }).success
    ).toBe(true);
    expect(
      patchResellerSchema.safeParse({ ...wallets, registeredTronWallet: '' })
        .success
    ).toBe(true);
    // a one-character typo has the right shape but not the right checksum
    expect(
      patchResellerSchema.safeParse({
        ...wallets,
        registeredTronWallet: `${WALLET.slice(0, -1)}u`,
      }).success
    ).toBe(false);
    // the View Bonus wallet is NOT editable through this generic PATCH any more: it needs the
    // Step-Up route, so a client that still sends it is refused (strict schema), not ignored
    expect(
      patchResellerSchema.safeParse({
        ...wallets,
        registeredTronWallet: WALLET,
        payoutWalletTrc20: WALLET,
      }).success
    ).toBe(false);
    expect(
      patchResellerSchema.safeParse({ ...wallets, payoutWalletTrc20: WALLET })
        .success
    ).toBe(false);
    expect(patchResellerSchema.safeParse(wallets).success).toBe(false);
    const onboard = {
      userEmail: 'a@example.test',
      partnerHandle: 'TON',
      fullLegalName: 'A B',
      country: 'TH',
      primaryChannelUrl: 'https://example.test/c',
      primaryPlatform: 'TIKTOK',
      contactEmail: 'a@example.test',
      messagingChannel: 'LINE',
      messagingHandle: '@a',
      payoutMethod: 'USDT_TRC20',
    };
    expect(
      onboardResellerSchema.safeParse({ ...onboard, payoutAccount: WALLET })
        .success
    ).toBe(true);
    expect(
      onboardResellerSchema.safeParse({
        ...onboard,
        payoutAccount: 'a@example.test',
      }).success
    ).toBe(false);
  });
});

describe('the CSV export', () => {
  const range = { from: '2026-12-01', to: '2026-12-31' };
  const dec = (value: string) => ({ toString: () => value });
  const sale = {
    reference: 'RS23456789AB',
    status: 'CONFIRMED',
    paymentMethod: 'WISE',
    externalTransactionRef: '=HYPERLINK("http://evil.example")',
    txSourceAddress: null,
    codeCount: 2,
    unitWholesalePriceUsd: dec('8'),
    amountReceivedUsd: dec('16'),
    valueThb: dec('541.20'),
    paidAt: new Date('2026-12-05T04:00:00Z'),
    cutoffBatchDate: new Date('2026-12-05T03:00:00Z'),
    refundedAt: null,
    contract: { contractNumber: 'DT-001' },
    reseller: { partnerHandle: 'TON' },
    unlockedCodes: [{ sequenceLabel: 'TON-001' }, { sequenceLabel: 'TON-002' }],
  };

  it('writes the header and one formula-safe row per settled sale', async () => {
    mockDb.resellerSettlement.findMany.mockResolvedValue([sale]);

    const { csv, rowCount } = await buildSalesCsv(range);

    expect(rowCount).toBe(1);
    const [header, row] = csv.split('\r\n');
    expect(header).toBe(SALES_HEADER.join(','));
    expect(row).toBe(
      'DT-001,TON,RS23456789AB,CONFIRMED,WISE,"\'=HYPERLINK(""http://evil.example"")",,2,8,16,541.20,2026-12-05T04:00:00.000Z,2026-12-05T03:00:00.000Z,,TON-001 TON-002'
    );
  });

  it('takes settlements that received money, between Bangkok midnights, and selects no redeemer or ciphertext', async () => {
    mockDb.resellerSettlement.findMany.mockResolvedValue([]);

    await buildSalesCsv(range);

    const query = mockDb.resellerSettlement.findMany.mock.calls[0]![0];
    expect(query.where).toEqual({
      status: { in: ['CONFIRMED', 'REFUNDED'] },
      paidAt: {
        gte: new Date('2026-11-30T17:00:00.000Z'),
        lt: new Date('2026-12-31T17:00:00.000Z'),
      },
    });
    expect(JSON.stringify(query.select)).not.toMatch(
      /redeem|subscription|Encrypted|"code":/
    );
  });

  it.each([
    [{ from: '2026-12-31', to: '2026-12-01' }],
    [{ from: '2026-02-31', to: '2026-03-31' }],
    [{ from: '2026-13-01', to: '2026-13-02' }],
  ])('refuses the range %j', async (bad) => {
    await expect(buildSalesCsv(bad)).rejects.toMatchObject({ status: 400 });
    expect(mockDb.resellerSettlement.findMany).not.toHaveBeenCalled();
  });

  it('refuses rather than truncating a range over the cap', async () => {
    mockDb.resellerSettlement.findMany.mockResolvedValue(
      Array.from({ length: EXPORT_MAX_ROWS + 1 }, () => sale)
    );

    await expect(buildSalesCsv(range)).rejects.toMatchObject({
      status: 413,
      code: 'EXPORT_TOO_LARGE',
    });
  });

  it('exports PAID bonuses only', async () => {
    mockDb.resellerViewBonusClaim.findMany.mockResolvedValue([
      {
        id: 'bc1',
        verifiedOrganicViews: 12000,
        calculatedBonusUsd: dec('12.00'),
        payoutMethod: 'USDT_TRC20',
        payoutReference: TXID,
        paidAt: new Date('2026-12-09T00:00:00Z'),
        contract: { contractNumber: 'DT-001' },
        reseller: { partnerHandle: 'TON' },
      },
    ]);

    const { csv } = await buildBonusCsv(range);

    expect(
      mockDb.resellerViewBonusClaim.findMany.mock.calls[0]![0].where.status
    ).toBe('PAID');
    expect(csv).toBe(
      `${BONUS_HEADER.join(',')}\r\nDT-001,TON,bc1,12000,12.00,USDT_TRC20,${TXID},2026-12-09T00:00:00.000Z\r\n`
    );
  });
});
