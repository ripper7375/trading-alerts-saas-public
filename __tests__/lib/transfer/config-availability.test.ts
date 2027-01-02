/**
 * @jest-environment node
 */

/**
 * WP-B2: who may be shown the bank-transfer option, and with what receiving
 * details. The PromptPay id and the payee name come from server environment
 * variables, never from git or the client bundle, and nothing is returned to a
 * visitor who fails the Thai check.
 */

const mockUserFindUnique = jest.fn();
const mockSubscriptionFindUnique = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    user: { findUnique: (...a: unknown[]) => mockUserFindUnique(...a) },
    subscription: {
      findUnique: (...a: unknown[]) => mockSubscriptionFindUnique(...a),
    },
  },
}));

import { isTransferAvailable } from '@/lib/transfer/availability';
import { transferConfigFrom } from '@/lib/transfer/config';

const ENV = {
  TH_TRANSFER_ENABLED: 'true',
  TH_TRANSFER_PROMPTPAY_ID: '0812345678',
  TH_TRANSFER_PAYEE_NAME: 'Payee Name',
};
const THAI = new Headers({ 'x-vercel-ip-country': 'TH' });
const USER = {
  role: 'USER',
  isActive: true,
  deletedAt: null,
  emailVerified: new Date('2026-01-01T00:00:00.000Z'),
};

describe('transferConfigFrom', () => {
  it('needs the PromptPay id and the payee name', () => {
    expect(transferConfigFrom(ENV)).toEqual({
      promptPayId: '0812345678',
      payeeName: 'Payee Name',
      bank: null,
    });
  });

  it.each(['TH_TRANSFER_PROMPTPAY_ID', 'TH_TRANSFER_PAYEE_NAME'])(
    'is null without %s',
    (name) => {
      expect(transferConfigFrom({ ...ENV, [name]: undefined })).toBeNull();
      expect(transferConfigFrom({ ...ENV, [name]: '   ' })).toBeNull();
    }
  );

  it('refuses a PromptPay id that is not a phone, 13-digit or 15-digit id', () => {
    expect(
      transferConfigFrom({ ...ENV, TH_TRANSFER_PROMPTPAY_ID: 'not-a-number' })
    ).toBeNull();
  });

  it('adds bank details only when all three are set', () => {
    expect(
      transferConfigFrom({
        ...ENV,
        TH_TRANSFER_BANK_NAME: 'Some Bank',
        TH_TRANSFER_BANK_ACCOUNT_NO: '123-4-56789-0',
        TH_TRANSFER_BANK_ACCOUNT_NAME: 'Account Name',
      })?.bank
    ).toEqual({
      bankName: 'Some Bank',
      accountNumber: '123-4-56789-0',
      accountName: 'Account Name',
    });
    expect(
      transferConfigFrom({ ...ENV, TH_TRANSFER_BANK_NAME: 'Some Bank' })?.bank
    ).toBeNull();
  });
});

describe('isTransferAvailable', () => {
  const ask = (
    patch: { headers?: Headers; env?: Record<string, string | undefined> } = {}
  ) =>
    isTransferAvailable({
      userId: 'user-1',
      headers: patch.headers ?? THAI,
      env: patch.env ?? ENV,
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockUserFindUnique.mockResolvedValue(USER);
    mockSubscriptionFindUnique.mockResolvedValue(null);
  });

  it('is yes for a verified user in Thailand with everything configured', async () => {
    await expect(ask()).resolves.toBe(true);
  });

  it('is no with the flag off, outside Thailand, or on a spoofed header, and reads nothing', async () => {
    await expect(
      ask({ env: { ...ENV, TH_TRANSFER_ENABLED: 'false' } })
    ).resolves.toBe(false);
    await expect(
      ask({ headers: new Headers({ 'x-vercel-ip-country': 'MY' }) })
    ).resolves.toBe(false);
    await expect(
      ask({ headers: new Headers({ 'cf-ipcountry': 'TH' }) })
    ).resolves.toBe(false);
    expect(mockUserFindUnique).not.toHaveBeenCalled();
  });

  it('is no when the receiving details are not configured', async () => {
    await expect(
      ask({ env: { ...ENV, TH_TRANSFER_PAYEE_NAME: undefined } })
    ).resolves.toBe(false);
  });

  it.each([
    ['an admin', { role: 'ADMIN' }],
    ['an inactive account', { isActive: false }],
    ['a deleted account', { deletedAt: new Date() }],
    ['an unverified e-mail', { emailVerified: null }],
  ])('is no for %s', async (_label, patch) => {
    mockUserFindUnique.mockResolvedValue({ ...USER, ...patch });
    await expect(ask()).resolves.toBe(false);
  });

  it('is no for an unknown user', async () => {
    mockUserFindUnique.mockResolvedValue(null);
    await expect(ask()).resolves.toBe(false);
  });

  it.each(['ACTIVE', 'TRIALING', 'PAST_DUE'])(
    'is no while a live Stripe subscription is %s (card and transfer must not overlap)',
    async (status) => {
      mockSubscriptionFindUnique.mockResolvedValue({
        status,
        stripeSubscriptionId: 'sub_1',
      });
      await expect(ask()).resolves.toBe(false);
    }
  );

  it.each(['CANCELED', 'INACTIVE'])(
    'is yes when the Stripe subscription is %s (nothing live)',
    async (status) => {
      mockSubscriptionFindUnique.mockResolvedValue({
        status,
        stripeSubscriptionId: 'sub_1',
      });
      await expect(ask()).resolves.toBe(true);
    }
  );

  it('is yes for a prepaid row with no Stripe subscription (a renewal)', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      status: 'ACTIVE',
      stripeSubscriptionId: null,
    });
    await expect(ask()).resolves.toBe(true);
  });

  it('is yes for a running bank-transfer plan (an early renewal stacks, no day is lost)', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      status: 'ACTIVE',
      stripeSubscriptionId: null,
      billingProvider: 'BANK_TRANSFER',
      expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    });
    await expect(ask()).resolves.toBe(true);
  });

  it('is yes over a running local-payment pass (D-4: the transfer stacks on it)', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      status: 'ACTIVE',
      stripeSubscriptionId: null,
      billingProvider: 'REMITTANCE_AGENT',
      expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    });
    await expect(ask()).resolves.toBe(true);
  });

  it("is no while a partner's complimentary plan is running (a payment would only overlap it)", async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      status: 'ACTIVE',
      stripeSubscriptionId: null,
      billingProvider: 'RESELLER_COMP',
      expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    });
    await expect(ask()).resolves.toBe(false);
  });

  it('is yes once the partner plan has ended', async () => {
    mockSubscriptionFindUnique.mockResolvedValue({
      status: 'ACTIVE',
      stripeSubscriptionId: null,
      billingProvider: 'RESELLER_COMP',
      expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
    });
    await expect(ask()).resolves.toBe(true);
  });

  it('is yes for an account in a running trial (no subscription row: it may subscribe before the trial ends)', async () => {
    mockSubscriptionFindUnique.mockResolvedValue(null);
    await expect(ask()).resolves.toBe(true);
  });
});
