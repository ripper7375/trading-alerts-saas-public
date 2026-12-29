/**
 * UB-3e against a REAL PostgreSQL: what the in-memory fake of `ban-billing.*.spec.ts` cannot show.
 * The billing record is JSON on the case, and the worker finds its work with JSON path filters.
 * Stripe stays a fake.
 *
 * SKIPPED unless both are set, as `user-ban.pg.spec.ts`:
 *   CYCLE_PG_URL         postgres URL on localhost / 127.0.0.1, as a superuser
 *   CYCLE_PG_ALLOW_WIPE  "yes"
 *
 * Run: npx jest src/user-ban/ban-billing.pg.spec.ts --runInBand
 */

import { randomBytes } from 'crypto';

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import { createFakeStripe } from '../../test/ban-billing-stripe-fake';
import { createFakeRedis } from '../../test/user-ban-db-fake';
import type { PrismaService } from '../prisma/prisma.service';
import type { RedisService } from '../redis/redis.service';

import { BanBillingService } from './ban-billing.service';
import type { BanBillingStripe } from './ban-billing.stripe';
import { BanBillingWorker } from './ban-billing.worker';
import { BanGateService } from './ban-gate.service';
import { ResellerProfileStore } from './reseller-profile.store';
import { UserBanConfigService } from './user-ban-config.service';
import { UserBanService } from './user-ban.service';

jest.mock('../email/email.util', () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !['localhost', '127.0.0.1'].includes(new globalThis.URL(URL).hostname)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}

const run = randomBytes(4).toString('hex');
const HOUR_MS = 3_600_000;

(enabled ? describe : describe.skip)('user-ban billing on PostgreSQL', () => {
  let prisma: PrismaClient;
  let seeded = 0;

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: URL }),
    });
    await prisma.$connect();
    await prisma.$executeRaw`
      INSERT INTO "User" ("id", "email", "role", "updatedAt")
      VALUES (${`adm-${run}`}, ${`adm-${run}@example.com`}, 'ADMIN', now())`;
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  /** A banned PRO user with a Stripe subscription, and the services over a fake Stripe. */
  async function banned() {
    seeded += 1;
    const id = `bill-${run}-${seeded}`;
    const subscriptionId = `sub_${run}_${seeded}`;
    await prisma.$executeRaw`
      INSERT INTO "User" ("id", "email", "tier", "updatedAt")
      VALUES (${id}, ${`${id}@example.com`}, 'PRO', now())`;
    await prisma.$executeRaw`
      INSERT INTO "Subscription"
        ("id", "userId", "amountUsd", "status", "stripeSubscriptionId",
         "stripeCurrentPeriodEnd", "updatedAt")
      VALUES (${`row-${id}`}, ${id}, 29, 'ACTIVE', ${subscriptionId},
        ${new Date(Date.now() + 48 * HOUR_MS)}, now())`;

    const db = prisma as unknown as PrismaService;
    const redis = createFakeRedis().service as unknown as RedisService;
    const stripe = createFakeStripe([{ id: subscriptionId }]);
    const provider = {
      client: () => stripe.client,
    } as unknown as BanBillingStripe;
    const config = new UserBanConfigService(db);
    const billing = new BanBillingService(db, redis, provider, config);
    const service = new UserBanService(
      db,
      config,
      new BanGateService(db, redis),
      new ResellerProfileStore(),
      billing
    );
    const worker = new BanBillingWorker(db, billing, provider, config);
    const { caseRef } = await service.manualBan({
      userId: id,
      adminId: `adm-${run}`,
      reason: 'pg spec',
    });
    const ref = caseRef as string;
    const record = async () => {
      const found = await prisma.userBanCase.findUniqueOrThrow({
        where: { ref },
        select: { priorStatuses: true, version: true },
      });
      return {
        version: found.version,
        billing: (found.priorStatuses as { billing?: unknown }).billing,
      };
    };
    const at = async () => ({
      caseRef: ref,
      adminId: `adm-${run}`,
      expectedVersion: (await record()).version,
    });
    const notices = () =>
      prisma.notification.findMany({
        where: { link: { startsWith: `/admin/user-ban/${ref}` } },
        select: { title: true },
      });
    return {
      id,
      ref,
      stripe,
      sub: () => stripe.get(subscriptionId),
      service,
      billing,
      worker,
      record,
      at,
      notices,
    };
  }

  it('records a pause on the case, and an unban resumes it', async () => {
    const h = await banned();

    await h.billing.pause({ ...(await h.at()), reason: 'pg spec' });

    await expect(h.record()).resolves.toMatchObject({
      billing: { pauseWanted: true, status: 'synced' },
    });
    await h.worker.run();
    await expect(h.notices()).resolves.toEqual([]);

    await h.service.unban(await h.at());
    expect(h.sub().pause_collection).toBeNull();
  });

  it('alerts a renewal once, then cancels a terminated case after the window', async () => {
    const h = await banned();

    await h.worker.run();
    await h.worker.run();
    const alerts = await h.notices();
    expect(alerts.map((n) => n.title)).toContain('Banned account renews soon');
    const perAdmin = alerts.length;
    await h.worker.run();
    await expect(h.notices()).resolves.toHaveLength(perAdmin);

    const at = await h.at();
    await expect(
      h.service.terminate({
        ...at,
        reason: 'pg spec',
        confirmation: `TERMINATE ${h.ref}`,
        stepUpToken: 'proof',
      })
    ).resolves.toMatchObject({ billing: 'scheduled' });

    await h.worker.run();
    expect(h.sub().status).toBe('active');
    await h.worker.run(new Date(Date.now() + 25 * HOUR_MS));
    expect(h.sub().status).toBe('canceled');
    await expect(h.record()).resolves.toMatchObject({
      billing: { status: 'synced' },
    });
  });

  it('the worker finds a change Stripe did not take', async () => {
    const h = await banned();
    h.stripe.failNext('retrieve');
    await h.service.terminate({
      ...(await h.at()),
      reason: 'pg spec',
      confirmation: `TERMINATE ${h.ref}`,
      stepUpToken: 'proof',
    });
    await expect(h.record()).resolves.toMatchObject({
      billing: { status: 'pending', failures: 1 },
    });

    await h.worker.run();

    expect(h.sub().cancel_at_period_end).toBe(true);
  });
});
