/**
 * @jest-environment node
 */

/**
 * `lib/sample-code/reporting.ts` (M5): the funnel numbers by batch, holder and campaign, the
 * conversion windows, what a reseller may see of their own codes, and marking one handed out.
 */

jest.mock('server-only', () => ({}));

const mockDb = {
  sampleCode: {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  sampleCodeBatch: { findMany: jest.fn() },
  resellerProfile: { findMany: jest.fn() },
  user: { findMany: jest.fn() },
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
// `admin-api` reaches the NextAuth session: only its error class is used here
jest.mock('@/lib/reseller/admin-api', () => ({
  AdminApiError: class AdminApiError extends Error {
    constructor(
      readonly status: number,
      readonly code: string,
      message: string
    ) {
      super(message);
    }
  },
}));

import {
  getSampleFunnelSummary,
  listResellerSamples,
  markResellerSampleHandedOut,
} from '@/lib/sample-code/reporting';

const NOW = new Date('2027-03-01T00:00:00.000Z');
const DAY = 86_400_000;
const REDEEMED_AT = new Date('2027-01-10T00:00:00.000Z');
const after = (days: number, ms = 0): Date =>
  new Date(REDEEMED_AT.getTime() + days * DAY + ms);

interface CodeRow {
  id: string;
  sequenceLabel: string;
  code: string;
  batchId: string;
  holderType: 'ADMIN' | 'RESELLER';
  holderUserId: string;
  holderResellerId: string | null;
  status: string;
  expiresAt: Date;
  handedOutAt: Date | null;
  handedOutNote: string | null;
  redeemedByUserId: string | null;
  redeemedAt: Date | null;
}

let seq = 0;
function code(overrides: Partial<CodeRow> = {}): CodeRow {
  seq += 1;
  return {
    id: `sc${seq}`,
    sequenceLabel: `FS-A-${String(seq).padStart(3, '0')}`,
    code: `FREE-TON-AAAAAAAA${String(seq).padStart(2, '0')}`,
    batchId: 'batch-ton',
    holderType: 'RESELLER',
    holderUserId: 'ton-user',
    holderResellerId: 'res-ton',
    status: 'ACTIVE',
    expiresAt: new Date(NOW.getTime() + 30 * DAY),
    handedOutAt: null,
    handedOutNote: null,
    redeemedByUserId: null,
    redeemedAt: null,
    ...overrides,
  };
}

const redeemedBy = (userId: string, overrides: Partial<CodeRow> = {}) =>
  code({
    status: 'REDEEMED',
    redeemedByUserId: userId,
    redeemedAt: REDEEMED_AT,
    ...overrides,
  });

const BATCHES = [
  {
    id: 'batch-ton',
    batchNumber: 'FS-20270101-TON1',
    holderType: 'RESELLER',
    holderUserId: 'ton-user',
    holderResellerId: 'res-ton',
    campaign: 'TikTok-Jan',
    createdAt: new Date('2027-01-01T00:00:00.000Z'),
  },
  {
    id: 'batch-me',
    batchNumber: 'FS-20270102-ME01',
    holderType: 'ADMIN',
    holderUserId: 'admin-1234567',
    holderResellerId: null,
    campaign: null,
    createdAt: new Date('2027-01-02T00:00:00.000Z'),
  },
];

interface World {
  codes: CodeRow[];
  invoices?: Array<{ userId: string; paidAt: Date }>;
  payments?: Array<{ userId: string; paidAt: Date | null; createdAt: Date }>;
  passes?: Array<{
    redeemedByUserId: string;
    redeemedAt: Date;
    resellerId: string;
  }>;
  staff?: string[];
  testers?: string[];
}

function world(w: World): void {
  mockDb.sampleCode.findMany.mockResolvedValue(w.codes);
  mockDb.sampleCodeBatch.findMany.mockResolvedValue(BATCHES);
  mockDb.resellerProfile.findMany.mockResolvedValue([
    { id: 'res-ton', partnerHandle: 'TON' },
  ]);
  mockDb.user.findMany.mockImplementation(
    async (args: { where: { role?: unknown } }) =>
      args.where.role
        ? (w.staff ?? []).map((id) => ({ id }))
        : [{ id: 'admin-1234567', name: 'Davin' }]
  );
  mockDb.trialGrant.findMany.mockResolvedValue(
    (w.testers ?? []).map((userId) => ({ userId }))
  );
  mockDb.invoice.findMany.mockResolvedValue(w.invoices ?? []);
  mockDb.payment.findMany.mockResolvedValue(w.payments ?? []);
  mockDb.resellerCode.findMany.mockResolvedValue(w.passes ?? []);
}

beforeEach(() => {
  jest.resetAllMocks();
  seq = 0;
  mockDb.$transaction.mockImplementation(
    async (work: (tx: typeof mockDb) => unknown) => work(mockDb)
  );
});

describe('getSampleFunnelSummary: counts', () => {
  it('counts issued, available, handed out, redeemed, expired, revoked and the rate', async () => {
    world({
      codes: [
        code(),
        code({ handedOutAt: REDEEMED_AT }),
        code({ expiresAt: NOW }), // expiry is inclusive
        code({ status: 'REVOKED' }),
        redeemedBy('u1', { handedOutAt: REDEEMED_AT }),
      ],
    });

    const { totals } = await getSampleFunnelSummary(NOW);

    expect(totals).toMatchObject({
      issued: 5,
      available: 2,
      handedOut: 2,
      redeemed: 1,
      expired: 1,
      revoked: 1,
      redemptionRatePct: 20,
    });
  });

  it('answers zeros, not NaN, when nothing was issued', async () => {
    world({ codes: [] });
    mockDb.sampleCodeBatch.findMany.mockResolvedValue([]);
    const summary = await getSampleFunnelSummary(NOW);
    expect(summary.totals).toMatchObject({
      issued: 0,
      redemptionRatePct: 0,
      converted: { d7: 0, d14: 0, d30: 0 },
      convertedSameReseller: null,
    });
    expect(summary.byBatch).toEqual([]);
    expect(mockDb.invoice.findMany).not.toHaveBeenCalled();
  });
});

describe('getSampleFunnelSummary: conversion', () => {
  it('counts a payment within 7, 14 and 30 days inclusive, and nothing before the redemption', async () => {
    const users = ['at7', 'past7', 'at14', 'past14', 'at30', 'past30', 'early'];
    world({
      codes: users.map((u) => redeemedBy(u)),
      invoices: [
        { userId: 'at7', paidAt: after(7) },
        { userId: 'past7', paidAt: after(7, 1) },
        { userId: 'at14', paidAt: after(14) },
        { userId: 'past14', paidAt: after(14, 1) },
        { userId: 'at30', paidAt: after(30) },
        { userId: 'past30', paidAt: after(30, 1) },
        { userId: 'early', paidAt: after(0, -1) },
      ],
    });

    const { totals } = await getSampleFunnelSummary(NOW);

    // d7: at7. d14: + past7, at14. d30: + past14, at30
    expect(totals.converted).toEqual({ d7: 1, d14: 3, d30: 5 });
    expect(totals.redeemed).toBe(7);
  });

  it('reads the same paid events as the funnel: card invoice above zero, completed transfer, redeemed pass', async () => {
    world({ codes: [redeemedBy('u1')] });
    await getSampleFunnelSummary(NOW);

    expect(mockDb.invoice.findMany.mock.calls[0]?.[0]?.where).toEqual({
      userId: { in: ['u1'] },
      paidAt: { not: null },
      amountTotal: { gt: 0 },
    });
    expect(mockDb.payment.findMany.mock.calls[0]?.[0]?.where).toEqual({
      userId: { in: ['u1'] },
      provider: { in: ['DLOCAL', 'BANK_TRANSFER', 'REMITTANCE_AGENT'] },
      status: 'COMPLETED',
      amountUSD: { gt: 0 },
    });
    expect(mockDb.resellerCode.findMany.mock.calls[0]?.[0]?.where).toEqual({
      redeemedByUserId: { in: ['u1'] },
      status: 'REDEEMED',
    });
  });

  it('uses the creation date of a payment with no paid date', async () => {
    world({
      codes: [redeemedBy('u1')],
      payments: [{ userId: 'u1', paidAt: null, createdAt: after(3) }],
    });
    const { totals } = await getSampleFunnelSummary(NOW);
    expect(totals.converted).toEqual({ d7: 1, d14: 1, d30: 1 });
  });

  it('tells a pass of the same reseller from another reseller, a card and a transfer', async () => {
    world({
      codes: ['same', 'other', 'card', 'transfer'].map((u) => redeemedBy(u)),
      passes: [
        {
          redeemedByUserId: 'same',
          redeemedAt: after(10),
          resellerId: 'res-ton',
        },
        {
          redeemedByUserId: 'other',
          redeemedAt: after(2),
          resellerId: 'res-bee',
        },
      ],
      invoices: [{ userId: 'card', paidAt: after(1) }],
      payments: [
        { userId: 'transfer', paidAt: after(20), createdAt: after(1) },
      ],
    });

    const { totals } = await getSampleFunnelSummary(NOW);

    expect(totals.converted).toEqual({ d7: 2, d14: 3, d30: 4 });
    expect(totals.resellerRedeemed).toBe(4);
    expect(totals.convertedSameReseller).toEqual({ d7: 0, d14: 1, d30: 1 });
  });

  it('counts one redeemer once, however often they paid', async () => {
    world({
      codes: [redeemedBy('u1')],
      invoices: [
        { userId: 'u1', paidAt: after(1) },
        { userId: 'u1', paidAt: after(2) },
      ],
    });
    const { totals } = await getSampleFunnelSummary(NOW);
    expect(totals.converted).toEqual({ d7: 1, d14: 1, d30: 1 });
  });

  it('leaves staff and tester accounts out of the conversions, as the analytics funnel does', async () => {
    world({
      codes: [redeemedBy('staff'), redeemedBy('tester'), redeemedBy('real')],
      staff: ['staff'],
      testers: ['tester'],
      invoices: [
        { userId: 'staff', paidAt: after(1) },
        { userId: 'tester', paidAt: after(1) },
        { userId: 'real', paidAt: after(1) },
      ],
    });
    const { totals } = await getSampleFunnelSummary(NOW);
    expect(totals.redeemed).toBe(3);
    expect(totals.converted).toEqual({ d7: 1, d14: 1, d30: 1 });
  });
});

describe('getSampleFunnelSummary: groups', () => {
  it('breaks the numbers down by batch, holder and campaign', async () => {
    world({
      codes: [
        code(),
        redeemedBy('u1'),
        redeemedBy('u2', {
          batchId: 'batch-me',
          holderType: 'ADMIN',
          holderUserId: 'admin-1234567',
          holderResellerId: null,
        }),
      ],
      invoices: [{ userId: 'u2', paidAt: after(1) }],
    });

    const summary = await getSampleFunnelSummary(NOW);

    // newest first is the database's order
    expect(mockDb.sampleCodeBatch.findMany.mock.calls[0]?.[0]?.orderBy).toEqual(
      [{ createdAt: 'desc' }, { id: 'desc' }]
    );
    expect(
      summary.byBatch.map((b) => [b.batchNumber, b.holderLabel, b.issued])
    ).toEqual([
      ['FS-20270101-TON1', 'TON', 2],
      ['FS-20270102-ME01', 'Davin', 1],
    ]);
    expect(
      summary.byHolder.map((h) => [
        h.holderType,
        h.holderResellerId,
        h.holderLabel,
        h.issued,
        h.converted.d7,
        h.convertedSameReseller,
      ])
    ).toEqual([
      ['RESELLER', 'res-ton', 'TON', 2, 0, { d7: 0, d14: 0, d30: 0 }],
      ['ADMIN', null, 'Davin', 1, 1, null],
    ]);
    expect(summary.byCampaign.map((c) => [c.campaign, c.issued])).toEqual([
      ['TikTok-Jan', 2],
      [null, 1],
    ]);
  });

  it('carries no code, e-mail, address, device or redeemer', async () => {
    world({ codes: [redeemedBy('secret-user-id')] });
    const text = JSON.stringify(await getSampleFunnelSummary(NOW));
    expect(text).not.toContain('FREE-');
    expect(text).not.toContain('secret-user-id');
    expect(text).not.toMatch(/@|Hash|email|redeemedByUserId/i);
    // the hashes are not even read, and no e-mail is selected for a label
    const selects = JSON.stringify([
      mockDb.sampleCode.findMany.mock.calls,
      mockDb.user.findMany.mock.calls,
    ]);
    expect(selects).not.toMatch(/Hash|"email"|"code":true/);
  });

  it('removes a code someone typed into a campaign name', async () => {
    world({ codes: [code()] });
    mockDb.sampleCodeBatch.findMany.mockResolvedValue([
      { ...BATCHES[0], campaign: 'x FREE-TON-ABCDEFGHJK y' },
    ]);
    const summary = await getSampleFunnelSummary(NOW);
    expect(summary.byCampaign[0]?.campaign).not.toContain('ABCDEFGHJK');
  });
});

describe('listResellerSamples', () => {
  it('reads only the given reseller, and returns the own fields and nothing about the redeemer', async () => {
    world({
      codes: [redeemedBy('secret-user-id', { handedOutNote: 'meetup' })],
    });

    const { samples } = await listResellerSamples('res-ton', NOW);

    expect(mockDb.sampleCode.findMany.mock.calls[0]?.[0]?.where).toEqual({
      holderType: 'RESELLER',
      holderResellerId: 'res-ton',
    });
    expect(Object.keys(samples[0]!).sort()).toEqual([
      'code',
      'expiresAt',
      'handedOutAt',
      'handedOutNote',
      'id',
      'redeemedAt',
      'sequenceLabel',
      'status',
    ]);
    expect(JSON.stringify(samples)).not.toContain('secret-user-id');
    const select = mockDb.sampleCode.findMany.mock.calls[0]?.[0]?.select;
    expect(Object.keys(select).join()).not.toMatch(/Hash|Country/);
  });

  it('derives EXPIRED and counts issued, available, redeemed and converted with you', async () => {
    world({
      codes: [
        code(),
        code({ expiresAt: NOW }),
        code({ status: 'REVOKED' }),
        redeemedBy('same'),
        redeemedBy('other'),
        redeemedBy('card'),
      ],
      passes: [
        // any time after the sample counts, also past 30 days
        {
          redeemedByUserId: 'same',
          redeemedAt: after(45),
          resellerId: 'res-ton',
        },
        {
          redeemedByUserId: 'other',
          redeemedAt: after(1),
          resellerId: 'res-bee',
        },
      ],
      invoices: [{ userId: 'card', paidAt: after(1) }],
    });

    const { samples, counts } = await listResellerSamples('res-ton', NOW);

    expect(counts).toEqual({
      issued: 6,
      available: 1,
      redeemed: 3,
      convertedWithYou: 1,
    });
    expect(samples.map((s) => s.status)).toContain('EXPIRED');
    // never per code
    expect(JSON.stringify(samples)).not.toMatch(/convert/i);
    // the portal read has no use for anyone's payments, so it does not make it
    expect(mockDb.invoice.findMany).not.toHaveBeenCalled();
    expect(mockDb.payment.findMany).not.toHaveBeenCalled();
  });

  it('lists the codes still to give away first', async () => {
    world({ codes: [redeemedBy('u1'), code(), code({ status: 'REVOKED' })] });
    const { samples } = await listResellerSamples('res-ton', NOW);
    expect(samples.map((s) => s.status)).toEqual([
      'ACTIVE',
      'REDEEMED',
      'REVOKED',
    ]);
  });

  it('lists at most 300 codes but counts all of them', async () => {
    world({ codes: Array.from({ length: 301 }, () => code()) });
    const { samples, counts } = await listResellerSamples('res-ton', NOW);
    expect(samples).toHaveLength(300);
    expect(counts.issued).toBe(301);
  });
});

describe('markResellerSampleHandedOut', () => {
  const call = (codeId = 'sc1', note: string | undefined = 'meetup') =>
    markResellerSampleHandedOut({
      codeId,
      note,
      resellerId: 'res-ton',
      actorId: 'ton-user',
      ipAddress: '10.0.0.1',
    });

  it("answers 404 for another reseller's code, an admin-held code and a missing one", async () => {
    for (const row of [
      code({ holderResellerId: 'res-bee' }),
      code({ holderType: 'ADMIN', holderResellerId: null }),
      null,
    ]) {
      mockDb.sampleCode.findUnique.mockResolvedValueOnce(row);
      await expect(call()).rejects.toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });
    }
    expect(mockDb.sampleCode.update).not.toHaveBeenCalled();
    expect(mockDb.resellerAuditLog.create).not.toHaveBeenCalled();
  });

  it('refuses a revoked code', async () => {
    mockDb.sampleCode.findUnique.mockResolvedValue(code({ status: 'REVOKED' }));
    await expect(call()).rejects.toMatchObject({
      status: 409,
      code: 'CODE_REVOKED',
    });
    expect(mockDb.sampleCode.update).not.toHaveBeenCalled();
  });

  it('stamps the code and the note and writes a RESELLER audit row with the label only', async () => {
    const row = code();
    mockDb.sampleCode.findUnique.mockResolvedValue(row);
    mockDb.sampleCode.update.mockImplementation(
      async (args: { data: Record<string, unknown> }) => ({
        ...row,
        ...args.data,
      })
    );

    const result = await call(row.id);

    expect(mockDb.sampleCode.update.mock.calls[0]?.[0]?.data).toEqual({
      handedOutAt: expect.any(Date),
      handedOutNote: 'meetup',
    });
    expect(result).toMatchObject({ id: row.id, handedOutNote: 'meetup' });
    expect(mockDb.resellerAuditLog.create).toHaveBeenCalledWith({
      data: {
        resellerId: 'res-ton',
        actorId: 'ton-user',
        actorRole: 'RESELLER',
        action: 'SAMPLE_CODE_HANDED_OUT',
        entityType: 'SampleCode',
        entityId: row.id,
        metadata: { label: row.sequenceLabel },
        ipAddress: '10.0.0.1',
      },
    });
  });

  it('keeps the first hand-out time, and leaves the note alone when none is sent', async () => {
    const first = new Date('2027-01-05T00:00:00.000Z');
    const row = code({ handedOutAt: first, handedOutNote: 'old' });
    mockDb.sampleCode.findUnique.mockResolvedValue(row);
    mockDb.sampleCode.update.mockResolvedValue(row);

    await markResellerSampleHandedOut({
      codeId: row.id,
      note: undefined,
      resellerId: 'res-ton',
      actorId: 'ton-user',
      ipAddress: null,
    });

    expect(mockDb.sampleCode.update.mock.calls[0]?.[0]?.data).toEqual({
      handedOutAt: first,
    });
  });
});
