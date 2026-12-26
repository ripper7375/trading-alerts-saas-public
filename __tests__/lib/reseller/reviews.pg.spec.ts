/**
 * @jest-environment node
 */

/**
 * Customer reviews against a REAL PostgreSQL (Stage 2): what the unit test cannot show.
 *
 *  - two customers save a review of one reseller AT THE SAME TIME and both are counted, because
 *    every change takes `SELECT ... FOR UPDATE` on the ResellerProfile row first;
 *  - the CHECK constraints of the migration accept what the service writes (also a once hidden
 *    review that is deleted and written again) and refuse a hide without one of the four reasons;
 *  - one failed code is recorded once per customer.
 *
 * Eligibility is stubbed (it has its own test). A plain, non-TLS pool is used, because
 * `lib/db/prisma` forces TLS.
 *
 * SKIPPED unless BOTH are set:
 *   CYCLE_PG_URL         a postgres URL on localhost or 127.0.0.1 (anything else is refused)
 *   CYCLE_PG_ALLOW_WIPE  "yes": it INSERTS rows (every id and email carries a random run id)
 *
 * Scratch database: an empty one, then
 * `prisma migrate deploy --schema=prisma/non-market-data/schema.prisma`.
 * Run: CYCLE_PG_URL=postgres://postgres@127.0.0.1:55433/rs CYCLE_PG_ALLOW_WIPE=yes \
 *   npx jest --testMatch '**\/__tests__/lib/reseller/reviews.pg.spec.ts' --coverage=false
 */

import { randomBytes } from 'crypto';
import { Client } from 'pg';

const URL = process.env['CYCLE_PG_URL'] ?? '';
const enabled = URL !== '' && process.env['CYCLE_PG_ALLOW_WIPE'] === 'yes';
if (
  enabled &&
  !/^postgres(ql)?:\/\/[^@]*@(localhost|127\.0\.0\.1):\d+\//.test(URL)
) {
  throw new Error('CYCLE_PG_URL must point at localhost or 127.0.0.1');
}
const suite = enabled ? describe : describe.skip;

jest.mock('server-only', () => ({}));
jest.mock('@/lib/reseller/review-eligibility', () => ({
  reviewEligibility: async () => ({
    allowed: true,
    maxStars: 5,
    held: false,
    codeId: 'code-1',
    country: 'TH',
  }),
}));
jest.mock('@/lib/db/prisma', () => {
  // A plain pool: the app's own pool forces TLS, the scratch server has none.
  const { PrismaClient } = require('.prisma/non-market-client');
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { Pool } = require('pg');
  return {
    prisma: new PrismaClient({
      adapter: new PrismaPg(
        new Pool({ connectionString: process.env['CYCLE_PG_URL'], max: 10 })
      ),
    }),
  };
});

import { prisma } from '@/lib/db/prisma';
import { recordCodeAttempt } from '@/lib/reseller/review-attempts';
import { deleteMyReview, saveMyReview } from '@/lib/reseller/reviews';
import { purgeDeletedReviewers } from '@/lib/reseller/review-retention';

const RUN = randomBytes(4).toString('hex');
let db: Client;
let seq = 0;
const uid = (kind: string): string => `${RUN}-${kind}-${++seq}`;

async function newUser(): Promise<string> {
  const user = await prisma.user.create({
    data: { email: `${uid('u')}@example.test`, name: 'Somchai Jaidee' },
    select: { id: true },
  });
  return user.id;
}

async function newReseller(): Promise<string> {
  const row = await prisma.resellerProfile.create({
    data: {
      userId: await newUser(),
      partnerHandle: `R${RUN}${++seq}`.toUpperCase().slice(0, 12),
      fullLegalName: 'Test Creator',
      country: 'TH',
      primaryChannelUrl: 'https://example.test/c',
      primaryPlatform: 'TIKTOK',
      contactEmail: 'creator@example.test',
      messagingChannel: 'LINE',
      messagingHandle: '@creator',
      utmUrl: 'https://davintrade.com/?utm_source=t',
      payoutMethod: 'SKRILL',
      createdBy: 'admin-1',
    },
    select: { id: true },
  });
  return row.id;
}

const totals = async (resellerId: string) =>
  prisma.resellerProfile.findUniqueOrThrow({
    where: { id: resellerId },
    select: { ratingCount: true, ratingSum: true, ratingRank: true },
  });

suite('reviews on a real database', () => {
  beforeAll(async () => {
    db = new Client({ connectionString: URL });
    await db.connect();
  });
  afterAll(async () => {
    await db.end();
    await prisma.$disconnect();
  });

  it('counts two reviews saved at the same time', async () => {
    for (let round = 0; round < 5; round += 1) {
      const resellerId = await newReseller();
      const [first, second] = [await newUser(), await newUser()];
      await Promise.all([
        saveMyReview({ userId: first, resellerId, rating: 5, body: null }),
        saveMyReview({ userId: second, resellerId, rating: 4, body: null }),
      ]);
      await expect(totals(resellerId)).resolves.toEqual({
        ratingCount: 2,
        ratingSum: 9,
        ratingRank: 0,
      });
    }
  });

  it('accepts a hidden review that is deleted and written again', async () => {
    const resellerId = await newReseller();
    const userId = await newUser();
    await saveMyReview({ userId, resellerId, rating: 5, body: 'Great' });
    await db.query(
      `UPDATE "ResellerReview" SET "status" = 'HIDDEN', "hiddenBy" = 'admin-1',
         "hiddenAt" = now(), "hiddenReason" = 'ABUSE' WHERE "resellerId" = $1`,
      [resellerId]
    );
    await deleteMyReview(userId, resellerId);
    await expect(
      saveMyReview({ userId, resellerId, rating: 5, body: null })
    ).resolves.toMatchObject({ status: 'HELD' });
    await expect(totals(resellerId)).resolves.toMatchObject({
      ratingCount: 0,
    });
  });

  it('refuses a hide without one of the four reasons', async () => {
    const resellerId = await newReseller();
    const userId = await newUser();
    await saveMyReview({ userId, resellerId, rating: 5, body: null });
    const hide = (reason: string | null) =>
      db.query(
        `UPDATE "ResellerReview" SET "status" = 'HIDDEN', "hiddenBy" = 'a',
           "hiddenAt" = now(), "hiddenReason" = $2 WHERE "resellerId" = $1`,
        [resellerId, reason]
      );
    await expect(hide('NEGATIVE')).rejects.toThrow(/ResellerReview_hidden_chk/);
    await expect(hide(null)).rejects.toThrow(/ResellerReview_hidden_chk/);
    await expect(hide('FAKE')).resolves.toMatchObject({ rowCount: 1 });
  });

  it('removes the review and attempts of a deleted account only', async () => {
    const resellerId = await newReseller();
    const [gone, kept] = [await newUser(), await newUser()];
    await saveMyReview({ userId: gone, resellerId, rating: 5, body: null });
    await saveMyReview({
      userId: kept,
      resellerId,
      rating: 3,
      body: 'ten chars!',
    });
    await recordCodeAttempt({
      userId: gone,
      codeId: uid('code'),
      resellerId,
      answer: 'USED',
      country: null,
    });
    // deactivated, not yet deleted: nothing goes
    await prisma.user.update({
      where: { id: gone },
      data: { isActive: false },
    });
    await purgeDeletedReviewers();
    await expect(totals(resellerId)).resolves.toMatchObject({ ratingCount: 2 });

    await prisma.user.update({
      where: { id: gone },
      data: { deletedAt: new Date() },
    });
    await expect(purgeDeletedReviewers()).resolves.toEqual({
      reviewsDeleted: 1,
      attemptsDeleted: 1,
    });
    await expect(totals(resellerId)).resolves.toMatchObject({
      ratingCount: 1,
      ratingSum: 3,
    });
    await expect(purgeDeletedReviewers()).resolves.toEqual({
      reviewsDeleted: 0,
      attemptsDeleted: 0,
    });
  });

  it('records one attempt per customer and code', async () => {
    const userId = await newUser();
    const attempt = {
      userId,
      codeId: uid('code'),
      resellerId: uid('res'),
      answer: 'USED' as const,
      country: null,
    };
    await recordCodeAttempt(attempt);
    await recordCodeAttempt({ ...attempt, answer: 'UNAVAILABLE' });
    await expect(
      prisma.resellerCodeAttempt.findMany({ where: { userId } })
    ).resolves.toMatchObject([{ answer: 'USED' }]);
  });
});
