/**
 * @jest-environment node
 */

/**
 * The private monthly offer's rules: who may hold it, and what makes an offer usable at the door.
 * A fake database stands in for Prisma, so each rule is read off one input.
 */

import {
  canBeSentOffer,
  cancelledDuringTrial,
  findActiveOffer,
  findValidOffer,
  hasEverPaid,
  meetsAccountRules,
  offerPriceOf,
  type OfferDb,
} from '@/lib/offers/offer-rules';

const NOW = new Date('2026-12-20T00:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

interface World {
  user?: Partial<{
    role: string;
    tier: string;
    isActive: boolean;
    deletedAt: Date | null;
  }> | null;
  subscription?: { status: string; cancelRequestedAt: Date | null } | null;
  trial?: {
    path: string;
    startedAt: Date;
    endsAt: Date;
    excluded: string | null;
  } | null;
  paidInvoices?: number;
  completedPayments?: number;
  redeemed?: number;
  liveOffers?: number;
  offer?: { id: string; priceUsd: unknown; expiresAt: Date } | null;
}

function fakeDb(world: World): {
  db: OfferDb;
  calls: Record<string, unknown[]>;
} {
  const calls: Record<string, unknown[]> = {};
  const note = (name: string, args: unknown): void => {
    (calls[name] ??= []).push(args);
  };
  const user =
    world.user === null
      ? null
      : {
          role: 'USER',
          tier: 'FREE',
          isActive: true,
          deletedAt: null,
          ...world.user,
        };
  const db: OfferDb = {
    user: {
      findUnique: async (args) => {
        note('user.findUnique', args);
        return user;
      },
    },
    subscription: {
      findUnique: async () => world.subscription ?? null,
    },
    trialGrant: { findUnique: async () => world.trial ?? null },
    invoice: {
      count: async (args) => {
        note('invoice.count', args);
        return world.paidInvoices ?? 0;
      },
    },
    payment: {
      count: async (args) => {
        note('payment.count', args);
        return world.completedPayments ?? 0;
      },
    },
    privateOffer: {
      count: async (args) => {
        const status = (args.where as { status?: string }).status;
        return status === 'REDEEMED'
          ? (world.redeemed ?? 0)
          : (world.liveOffers ?? 0);
      },
      findFirst: async (args) => {
        note('privateOffer.findFirst', args);
        return world.offer ?? null;
      },
    },
  };
  return { db, calls };
}

const trial = (startOffsetDays: number, lengthDays = 7): World['trial'] => ({
  path: 'card',
  startedAt: new Date(NOW.getTime() + startOffsetDays * DAY),
  endsAt: new Date(NOW.getTime() + (startOffsetDays + lengthDays) * DAY),
  excluded: null,
});

describe('offerPriceOf', () => {
  it.each([
    [20, 20],
    ['19.50', 19.5],
    ['20.00', 20],
  ])('%p is %p', (input, expected) => {
    expect(offerPriceOf(input)).toBe(expected);
  });

  it.each([0, -1, 'abc', null, undefined, NaN, Infinity])(
    '%p is not a price',
    (input) => {
      expect(offerPriceOf(input)).toBeNull();
    }
  );
});

describe('hasEverPaid', () => {
  it('counts only a paid invoice above zero', async () => {
    const { db, calls } = fakeDb({ paidInvoices: 1 });
    await expect(hasEverPaid(db, 'u1')).resolves.toBe(true);
    expect(calls['invoice.count']?.[0]).toEqual({
      where: { userId: 'u1', paidAt: { not: null }, amountTotal: { gt: 0 } },
    });
  });

  it('counts a completed payment above zero when there is no invoice', async () => {
    const { db, calls } = fakeDb({ completedPayments: 2 });
    await expect(hasEverPaid(db, 'u1')).resolves.toBe(true);
    expect(calls['payment.count']?.[0]).toEqual({
      where: { userId: 'u1', status: 'COMPLETED', amountUSD: { gt: 0 } },
    });
  });

  it('is false for an account that never paid', async () => {
    await expect(hasEverPaid(fakeDb({}).db, 'u1')).resolves.toBe(false);
  });
});

describe('meetsAccountRules', () => {
  it('accepts an ordinary active FREE account that never paid', async () => {
    await expect(meetsAccountRules(fakeDb({}).db, 'u1')).resolves.toBe(true);
  });

  it.each([
    ['a missing user', { user: null }],
    ['staff', { user: { role: 'ADMIN' } }],
    ['a PRO user', { user: { tier: 'PRO' } }],
    ['an inactive account', { user: { isActive: false } }],
    ['a deleted account', { user: { deletedAt: NOW } }],
    ['a user who redeemed an offer before', { redeemed: 1 }],
    ['a user who paid an invoice', { paidInvoices: 1 }],
    ['a user with a completed payment', { completedPayments: 1 }],
  ] as [string, World][])('refuses %s', async (_label, world) => {
    await expect(meetsAccountRules(fakeDb(world).db, 'u1')).resolves.toBe(
      false
    );
  });
});

describe('cancelledDuringTrial', () => {
  it('accepts a cancellation requested on day 3 of a 7-day card trial', async () => {
    const world: World = {
      subscription: {
        status: 'CANCELED',
        cancelRequestedAt: new Date(NOW.getTime() - 4 * DAY),
      },
      trial: trial(-7),
    };
    await expect(cancelledDuringTrial(fakeDb(world).db, 'u1')).resolves.toBe(
      true
    );
  });

  it.each([
    ['no subscription', { subscription: null, trial: trial(-7) }],
    [
      'a subscription not cancelled',
      {
        subscription: { status: 'ACTIVE', cancelRequestedAt: null },
        trial: trial(-7),
      },
    ],
    [
      'a trial left to lapse (no cancellation requested)',
      {
        subscription: { status: 'CANCELED', cancelRequestedAt: null },
        trial: trial(-7),
      },
    ],
    [
      'a cancellation after the trial ended (a subscriber who paid)',
      {
        subscription: {
          status: 'CANCELED',
          cancelRequestedAt: new Date(NOW.getTime() - 1 * DAY),
        },
        trial: trial(-20),
      },
    ],
    [
      'no trial grant',
      {
        subscription: {
          status: 'CANCELED',
          cancelRequestedAt: new Date(NOW.getTime() - 4 * DAY),
        },
        trial: null,
      },
    ],
    [
      'a no-card trial',
      {
        subscription: {
          status: 'CANCELED',
          cancelRequestedAt: new Date(NOW.getTime() - 4 * DAY),
        },
        trial: { ...trial(-7)!, path: 'no_card' },
      },
    ],
    [
      'a duplicate-card trial that ended at once',
      {
        subscription: {
          status: 'CANCELED',
          cancelRequestedAt: new Date(NOW.getTime() - 4 * DAY),
        },
        trial: { ...trial(-7)!, excluded: 'duplicate' },
      },
    ],
  ] as [string, World][])('refuses %s', async (_label, world) => {
    await expect(cancelledDuringTrial(fakeDb(world).db, 'u1')).resolves.toBe(
      false
    );
  });
});

describe('canBeSentOffer', () => {
  const cancelled: World = {
    subscription: {
      status: 'CANCELED',
      cancelRequestedAt: new Date(NOW.getTime() - 4 * DAY),
    },
    trial: trial(-7),
  };

  it('TRIAL_CANCELLED sends to a trial cancelled in time', async () => {
    await expect(
      canBeSentOffer(fakeDb(cancelled).db, 'u1', 'TRIAL_CANCELLED', NOW)
    ).resolves.toBe(true);
  });

  it('TRIAL_CANCELLED refuses a user who never started a trial', async () => {
    await expect(
      canBeSentOffer(fakeDb({}).db, 'u1', 'TRIAL_CANCELLED', NOW)
    ).resolves.toBe(false);
  });

  it('EMAILS sends to a named FREE account without the trial history', async () => {
    await expect(
      canBeSentOffer(fakeDb({}).db, 'u1', 'EMAILS', NOW)
    ).resolves.toBe(true);
  });

  it('EMAILS still refuses an account that paid', async () => {
    await expect(
      canBeSentOffer(fakeDb({ paidInvoices: 1 }).db, 'u1', 'EMAILS', NOW)
    ).resolves.toBe(false);
  });

  it('refuses a user who already holds an open offer (a repeated send delivers nothing twice)', async () => {
    await expect(
      canBeSentOffer(
        fakeDb({ ...cancelled, liveOffers: 1 }).db,
        'u1',
        'TRIAL_CANCELLED',
        NOW
      )
    ).resolves.toBe(false);
  });
});

describe('findValidOffer / findActiveOffer', () => {
  const offer = {
    id: 'o1',
    priceUsd: '20.00',
    expiresAt: new Date(NOW.getTime() + 3 * DAY),
  };

  it('looks the offer up by id, owner, ACTIVE and not expired', async () => {
    const { db, calls } = fakeDb({ offer });
    const found = await findValidOffer(db, 'u1', 'o1', NOW);
    expect(found).toEqual({
      id: 'o1',
      priceUsd: 20,
      expiresAt: offer.expiresAt,
    });
    expect(calls['privateOffer.findFirst']?.[0]).toMatchObject({
      where: {
        id: 'o1',
        userId: 'u1',
        status: 'ACTIVE',
        expiresAt: { gt: NOW },
      },
    });
  });

  it('is null when no row matches (wrong owner, expired, used, revoked)', async () => {
    await expect(
      findValidOffer(fakeDb({ offer: null }).db, 'u1', 'o1', NOW)
    ).resolves.toBeNull();
  });

  it('is null when the owner has paid since the offer was sent', async () => {
    await expect(
      findValidOffer(fakeDb({ offer, paidInvoices: 1 }).db, 'u1', 'o1', NOW)
    ).resolves.toBeNull();
  });

  it('is null when the owner has become PRO since', async () => {
    await expect(
      findValidOffer(
        fakeDb({ offer, user: { tier: 'PRO' } }).db,
        'u1',
        'o1',
        NOW
      )
    ).resolves.toBeNull();
  });

  it('is null for an unusable stored price', async () => {
    await expect(
      findValidOffer(
        fakeDb({ offer: { ...offer, priceUsd: 0 } }).db,
        'u1',
        'o1',
        NOW
      )
    ).resolves.toBeNull();
  });

  it('findActiveOffer applies the same account rules for the banner', async () => {
    const { db } = fakeDb({ offer });
    await expect(findActiveOffer(db, 'u1', NOW)).resolves.toMatchObject({
      id: 'o1',
      priceUsd: 20,
    });
    await expect(
      findActiveOffer(fakeDb({ offer, redeemed: 1 }).db, 'u1', NOW)
    ).resolves.toBeNull();
  });
});
