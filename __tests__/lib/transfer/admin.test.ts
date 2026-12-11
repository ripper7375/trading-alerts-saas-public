/**
 * @jest-environment node
 */

/**
 * WP-B3: the admin's list, slip link and CSV export. The CSV goes to the
 * accountant and is opened in a spreadsheet, so a cell that begins like a
 * formula is defused.
 */

const mockFindMany = jest.fn();
const mockFindUnique = jest.fn();
const mockUsers = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    transferOrder: {
      findMany: (...a: unknown[]) => mockFindMany(...a),
      findUnique: (...a: unknown[]) => mockFindUnique(...a),
    },
    user: { findMany: (...a: unknown[]) => mockUsers(...a) },
  },
}));
const mockSign = jest.fn();
jest.mock('@/lib/storage/r2', () => ({
  __esModule: true,
  getSignedObjectUrl: (...a: unknown[]) => mockSign(...a),
}));

import {
  exportTransfersCsv,
  listTransfers,
  slipUrlOf,
} from '@/lib/transfer/admin';

const ORDER = {
  id: 'ord-1',
  reference: 'DT23456789AB',
  userId: 'user-1',
  planType: 'FOUR_MONTH',
  status: 'APPROVED',
  priceUsd: 95,
  amountThb: 3325,
  amountReceivedThb: 3400,
  fxRate: 35,
  payeeNameShown: 'Payee, "Name"',
  bankReference: '=HYPERLINK("http://evil")',
  transferredAt: new Date('2026-12-15T09:00:00.000Z'),
  submittedAt: new Date('2026-12-15T09:05:00.000Z'),
  approvedAt: new Date('2026-12-15T10:00:00.000Z'),
  refundedAt: null,
  country: 'TH',
  slipKey: 'transfer-slips/ord-1/a.jpg',
  expiresAt: new Date('2026-12-17T00:00:00.000Z'),
  createdAt: new Date('2026-12-15T00:00:00.000Z'),
  rejectReason: null,
  bonusMonths: 0,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFindMany.mockResolvedValue([ORDER]);
  mockUsers.mockResolvedValue([
    { id: 'user-1', email: 'buyer@example.com', name: 'Buyer' },
  ]);
});

describe('listTransfers', () => {
  it('joins the buyer, and never returns the slip key', async () => {
    const [row] = await listTransfers('PENDING_REVIEW');
    expect(mockFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { status: 'PENDING_REVIEW' } })
    );
    expect(row).toMatchObject({
      id: 'ord-1',
      email: 'buyer@example.com',
      hasSlip: true,
    });
    expect(JSON.stringify(row)).not.toContain('transfer-slips');
  });

  it('with no status lists everything', async () => {
    await listTransfers(undefined);
    expect(mockFindMany.mock.calls[0]![0].where).toEqual({});
  });
});

describe('slipUrlOf', () => {
  it('signs the stored key', async () => {
    mockFindUnique.mockResolvedValue({ slipKey: 'k' });
    mockSign.mockResolvedValue('https://signed');
    expect(await slipUrlOf('ord-1')).toBe('https://signed');
    expect(mockSign).toHaveBeenCalledWith('k');
  });

  it('is null for no order or no slip', async () => {
    mockFindUnique.mockResolvedValue(null);
    expect(await slipUrlOf('x')).toBeNull();
    mockFindUnique.mockResolvedValue({ slipKey: null });
    expect(await slipUrlOf('x')).toBeNull();
    expect(mockSign).not.toHaveBeenCalled();
  });
});

describe('exportTransfersCsv', () => {
  it('has the accountant columns and the difference', async () => {
    const csv = await exportTransfersCsv();
    const [header, line] = csv.split('\r\n');
    expect(header).toBe(
      'reference,status,plan,price_usd,amount_thb,received_thb,difference_thb,fx_rate,payee_name,bank_reference,transferred_at,submitted_at,approved_at,refunded_at,country,email'
    );
    expect(line).toContain(
      'DT23456789AB,APPROVED,FOUR_MONTH,95,3325,3400,75,35'
    );
    expect(line).toContain('2026-12-15T09:00:00.000Z');
    expect(line).toContain('buyer@example.com');
  });

  it('quotes commas and quotes, and defuses formula cells', async () => {
    const csv = await exportTransfersCsv();
    expect(csv).toContain('"Payee, ""Name"""');
    expect(csv).toContain('"\'=HYPERLINK(""http://evil"")"');
  });

  it('leaves the difference empty until money was recorded', async () => {
    mockFindMany.mockResolvedValue([
      { ...ORDER, status: 'PENDING_REVIEW', amountReceivedThb: null },
    ]);
    const line = (await exportTransfersCsv()).split('\r\n')[1]!;
    expect(line).toContain('95,3325,,,35');
  });
});
