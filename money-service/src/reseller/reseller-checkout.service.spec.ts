/**
 * Milestone 5: the reseller's card-only Stripe Checkout (design 5.3.E, D8 / H-18).
 * Hand-rolled mocks; the real-database behaviour is in reseller.pg.spec.ts.
 */

import type { ConfigService } from '@nestjs/config';

import type { PrismaService } from '../prisma/prisma.service';
import type { StripeService } from '../stripe/stripe.service';

import { ResellerCheckoutService } from './reseller-checkout.service';

const NOW = new Date();
const contract = {
  id: 'ct_1',
  resellerId: 'rs_1',
  status: 'ACTIVE',
  endDate: new Date(NOW.getTime() + 86_400_000 * 30),
  wholesalePriceUsd: { toString: () => '8.50' },
  codeDurationDays: 30,
};

function build(
  overrides: {
    env?: Record<string, string | undefined>;
    switchRow?: { value: string } | null | Error;
    cardRow?: { value: string } | null | Error;
    profile?: { id: string; status: string } | null;
    contract?: unknown;
    available?: number;
    bound?: number;
    openSettlements?: unknown[];
    boundCodesOf?: Record<string, string[]>;
    stripeCreate?: jest.Mock;
    stripeRetrieve?: jest.Mock;
  } = {}
) {
  const env: Record<string, string | undefined> = {
    NEXTAUTH_URL: 'https://app.example.test',
    ...overrides.env,
  };
  const audit: unknown[] = [];
  const tx = {
    resellerCode: {
      count: jest.fn().mockResolvedValue(overrides.available ?? 2),
      updateMany: jest.fn().mockResolvedValue({ count: overrides.bound ?? 2 }),
    },
    resellerSettlement: {
      create: jest.fn().mockImplementation(async ({ data }) => ({
        ...data,
        id: 'set_new',
        createdAt: new Date(),
      })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    resellerAuditLog: {
      create: jest.fn().mockImplementation(async ({ data }) => {
        audit.push(data);
      }),
    },
  };
  const prisma = {
    systemConfig: {
      findUnique: jest.fn().mockImplementation(async ({ where }) => {
        const wanted =
          where.key === 'reseller_stripe_checkout_enabled'
            ? overrides.cardRow
            : overrides.switchRow;
        const row = wanted === undefined ? { value: 'true' } : wanted;
        if (row instanceof Error) throw row;
        return row;
      }),
    },
    resellerProfile: {
      findUnique: jest
        .fn()
        .mockResolvedValue(
          overrides.profile === undefined
            ? { id: 'rs_1', status: 'ACTIVE' }
            : overrides.profile
        ),
    },
    resellerContract: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          overrides.contract === undefined ? contract : overrides.contract
        ),
    },
    resellerSettlement: {
      findMany: jest.fn().mockResolvedValue(overrides.openSettlements ?? []),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    resellerCode: {
      findMany: jest.fn().mockImplementation(async ({ where }) =>
        (overrides.boundCodesOf?.[where.settlementId] ?? []).map((id) => ({
          id,
        }))
      ),
    },
    $transaction: jest.fn().mockImplementation(async (fn) => fn(tx)),
  };
  const stripe = {
    createResellerWholesaleSession:
      overrides.stripeCreate ??
      jest
        .fn()
        .mockResolvedValue({ id: 'cs_new', url: 'https://pay.test/cs_new' }),
    retrieveCheckoutSession:
      overrides.stripeRetrieve ??
      jest
        .fn()
        .mockResolvedValue({ status: 'open', url: 'https://pay.test/open' }),
  };
  const config = { get: (key: string) => env[key] };
  const service = new ResellerCheckoutService(
    prisma as unknown as PrismaService,
    stripe as unknown as StripeService,
    config as unknown as ConfigService
  );
  return { service, prisma, tx, stripe, audit };
}

const input = { userId: 'u_1', email: 'r@example.test', codeIds: ['c1', 'c2'] };

describe('ResellerCheckoutService', () => {
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('creates the settlement, binds the codes, then calls Stripe with the contract price in cents and a settlement-keyed session', async () => {
    const { service, tx, stripe, prisma, audit } = build();

    const result = await service.createCheckout(input);

    expect(result).toEqual({
      checkoutUrl: 'https://pay.test/cs_new',
      settlementId: 'set_new',
      reference: expect.stringMatching(/^RS[2-9A-HJKMNP-Z]{10}$/),
    });
    expect(tx.resellerSettlement.create.mock.calls[0]![0].data).toMatchObject({
      resellerId: 'rs_1',
      contractId: 'ct_1',
      paymentMethod: 'STRIPE_CHECKOUT',
      codeCount: 2,
      totalAmountUsd: '17.00',
      currency: 'USD',
      priceSource: 'CONTRACT_LOCKED',
      status: 'PENDING_VERIFICATION',
    });
    expect(tx.resellerCode.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['c1', 'c2'] },
        resellerId: 'rs_1',
        contractId: 'ct_1',
        status: 'PENDING_PAYMENT',
        settlementId: null,
      },
      data: { settlementId: 'set_new' },
    });
    const call = stripe.createResellerWholesaleSession.mock.calls[0]![0];
    expect(call).toMatchObject({
      settlementId: 'set_new',
      unitAmountCents: 850,
      quantity: 2,
      successUrl:
        'https://app.example.test/reseller/dashboard?checkout=success',
      cancelUrl:
        'https://app.example.test/reseller/dashboard?checkout=cancelled',
    });
    // 23 hours from the settlement's creation, never longer
    expect(call.expiresAtSeconds).toBeGreaterThan(
      Date.now() / 1000 + 22 * 3600
    );
    expect(call.expiresAtSeconds).toBeLessThanOrEqual(
      Date.now() / 1000 + 23 * 3600 + 5
    );
    expect(prisma.resellerSettlement.updateMany).toHaveBeenCalledWith({
      where: { id: 'set_new', status: 'PENDING_VERIFICATION' },
      data: { stripeCheckoutSessionId: 'cs_new' },
    });
    expect(audit).toEqual([
      expect.objectContaining({
        actorRole: 'RESELLER',
        action: 'SETTLEMENT_CREATED',
      }),
    ]);
  });

  it('binds BEFORE it calls Stripe (a Stripe failure can never leave a code unbound-but-paid)', async () => {
    const order: string[] = [];
    const { service, tx, stripe } = build();
    tx.resellerCode.updateMany.mockImplementation(async () => {
      order.push('bind');
      return { count: 2 };
    });
    stripe.createResellerWholesaleSession.mockImplementation(async () => {
      order.push('stripe');
      return { id: 'cs_new', url: 'https://pay.test/x' };
    });

    await service.createCheckout(input);

    expect(order).toEqual(['bind', 'stripe']);
  });

  it('is refused while the program switch is off, missing, or the env kill switch is set', async () => {
    await expect(
      build({ switchRow: { value: 'false' } }).service.createCheckout(input)
    ).rejects.toMatchObject({
      response: { code: 'RESELLER_PROGRAM_DISABLED' },
    });
    await expect(
      build({ switchRow: null }).service.createCheckout(input)
    ).rejects.toMatchObject({
      response: { code: 'RESELLER_PROGRAM_DISABLED' },
    });
    await expect(
      build({
        env: { RESELLER_PROGRAM_ENABLED: 'false' },
      }).service.createCheckout(input)
    ).rejects.toMatchObject({
      response: { code: 'RESELLER_PROGRAM_DISABLED' },
    });
  });

  it('fails closed (503) when the switch cannot be read, and never falls back to a price', async () => {
    const built = build({ switchRow: new Error('db down') });

    await expect(built.service.createCheckout(input)).rejects.toMatchObject({
      response: { code: 'RESELLER_PROGRAM_UNAVAILABLE' },
    });
    expect(built.stripe.createResellerWholesaleSession).not.toHaveBeenCalled();
  });

  it.each([
    ['off', { value: 'false' }],
    ['missing', null],
    ['unreadable', new Error('db down')],
    ['not a boolean', { value: 'yes' }],
  ])(
    'is refused with STRIPE_CHECKOUT_DISABLED while the card switch is %s, writing nothing',
    async (_label, cardRow) => {
      const built = build({ cardRow });

      await expect(built.service.createCheckout(input)).rejects.toMatchObject({
        status: 403,
        response: { code: 'STRIPE_CHECKOUT_DISABLED' },
      });
      expect(built.prisma.$transaction).not.toHaveBeenCalled();
      expect(
        built.stripe.createResellerWholesaleSession
      ).not.toHaveBeenCalled();
    }
  );

  it('refuses a user with no reseller profile (404) and an inactive one (403)', async () => {
    await expect(
      build({ profile: null }).service.createCheckout(input)
    ).rejects.toMatchObject({ response: { code: 'RESELLER_NOT_FOUND' } });
    await expect(
      build({
        profile: { id: 'rs_1', status: 'SUSPENDED' },
      }).service.createCheckout(input)
    ).rejects.toMatchObject({ response: { code: 'RESELLER_NOT_ACTIVE' } });
  });

  it('derives the reseller from the token: the profile lookup is by userId', async () => {
    const { service, prisma } = build();
    await service.createCheckout(input);
    expect(prisma.resellerProfile.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u_1' } })
    );
  });

  it('refuses without an ACTIVE, unexpired contract, and with an unusable sealed price', async () => {
    await expect(
      build({ contract: null }).service.createCheckout(input)
    ).rejects.toMatchObject({ response: { code: 'CONTRACT_NOT_ACTIVE' } });
    await expect(
      build({
        contract: { ...contract, wholesalePriceUsd: { toString: () => '0' } },
      }).service.createCheckout(input)
    ).rejects.toMatchObject({ response: { code: 'RESELLER_PRICING_UNSET' } });
  });

  it('refuses codes that are not available (409) and rolls back when the bind comes up short', async () => {
    await expect(
      build({ available: 1 }).service.createCheckout(input)
    ).rejects.toMatchObject({ response: { code: 'CODES_NOT_AVAILABLE' } });

    const short = build({ bound: 1 });
    await expect(short.service.createCheckout(input)).rejects.toMatchObject({
      response: { code: 'CODES_NOT_AVAILABLE' },
    });
    expect(short.stripe.createResellerWholesaleSession).not.toHaveBeenCalled();
  });

  it('refuses a code listed twice', async () => {
    await expect(
      build().service.createCheckout({ ...input, codeIds: ['c1', 'c1'] })
    ).rejects.toMatchObject({ response: { code: 'DUPLICATE_CODE_ID' } });
  });

  it('a definitive Stripe refusal rejects the settlement and unbinds the codes', async () => {
    const stripeCreate = jest
      .fn()
      .mockRejectedValue(Object.assign(new Error('bad'), { statusCode: 400 }));
    const { service, tx, audit } = build({ stripeCreate });

    await expect(service.createCheckout(input)).rejects.toMatchObject({
      response: { code: 'CHECKOUT_FAILED' },
    });

    expect(tx.resellerSettlement.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'REJECTED',
          rejectReason: 'STRIPE_SESSION_FAILED',
        }),
      })
    );
    expect(tx.resellerCode.updateMany).toHaveBeenLastCalledWith({
      where: { settlementId: 'set_new', status: 'PENDING_PAYMENT' },
      data: { settlementId: null },
    });
    expect(audit).toContainEqual(
      expect.objectContaining({ action: 'SETTLEMENT_CHECKOUT_RELEASED' })
    );
  });

  it('an ambiguous Stripe failure (timeout) keeps the settlement open: a session may exist', async () => {
    const stripeCreate = jest
      .fn()
      .mockRejectedValue(new Error('socket hang up'));
    const { service, tx } = build({ stripeCreate });

    await expect(service.createCheckout(input)).rejects.toMatchObject({
      response: { code: 'CHECKOUT_FAILED' },
    });

    expect(tx.resellerSettlement.updateMany).not.toHaveBeenCalled();
  });

  it('hands back the open session when the same codes are already waiting on a checkout', async () => {
    const settlement = {
      id: 'set_old',
      reference: 'RS23456789AB',
      resellerId: 'rs_1',
      stripeCheckoutSessionId: 'cs_old',
      createdAt: new Date(Date.now() - 3600_000),
    };
    const { service, stripe, tx } = build({
      openSettlements: [settlement],
      boundCodesOf: { set_old: ['c2', 'c1'] },
    });

    const result = await service.createCheckout(input);

    expect(result).toEqual({
      checkoutUrl: 'https://pay.test/open',
      settlementId: 'set_old',
      reference: 'RS23456789AB',
    });
    expect(tx.resellerSettlement.create).not.toHaveBeenCalled();
    expect(stripe.createResellerWholesaleSession).not.toHaveBeenCalled();
  });

  it('releases a settlement whose Stripe session expired, then opens a fresh checkout', async () => {
    const settlement = {
      id: 'set_old',
      reference: 'RS23456789AB',
      resellerId: 'rs_1',
      stripeCheckoutSessionId: 'cs_old',
      createdAt: new Date(Date.now() - 25 * 3600_000),
    };
    const { service, tx, stripe } = build({
      openSettlements: [settlement],
      stripeRetrieve: jest.fn().mockResolvedValue({ status: 'expired' }),
    });

    const result = await service.createCheckout(input);

    expect(tx.resellerSettlement.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'set_old', status: 'PENDING_VERIFICATION' },
        data: expect.objectContaining({
          rejectReason: 'CHECKOUT_SESSION_EXPIRED',
        }),
      })
    );
    expect(stripe.createResellerWholesaleSession).toHaveBeenCalledTimes(1);
    expect(result.settlementId).toBe('set_new');
  });

  it('keeps the codes locked when the session lookup fails (never guesses)', async () => {
    const settlement = {
      id: 'set_old',
      reference: 'RS23456789AB',
      resellerId: 'rs_1',
      stripeCheckoutSessionId: 'cs_old',
      createdAt: new Date(Date.now() - 3600_000),
    };
    const { service, tx } = build({
      openSettlements: [settlement],
      boundCodesOf: { set_old: ['c1', 'c2'] },
      stripeRetrieve: jest.fn().mockRejectedValue(new Error('stripe down')),
    });

    await expect(service.createCheckout(input)).rejects.toBeDefined();
    expect(tx.resellerSettlement.updateMany).not.toHaveBeenCalled();
  });
});
