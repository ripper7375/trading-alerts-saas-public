/**
 * Start a no-card trial (WP-B1).
 *
 * The visitor proved a LINE identity (the caller verified the ID token and
 * hashed the subject). One transaction then:
 *
 *   1. refuses a LINE identity that already had a trial (any account, even one
 *      since deleted: `VerifiedIdentity.userId` may be empty, the row stays);
 *   2. refuses an account that has a Subscription row;
 *   3. conditionally flips the user to PRO. The `where` carries every
 *      eligibility rule, so two concurrent starts cannot both win: only the
 *      one that still finds an eligible FREE account updates it;
 *   4. inserts the identity and the `TrialGrant` (both unique: the loser of a
 *      race fails on the unique index and is refused).
 *
 * No Subscription row is written. The hourly job in money-service returns an
 * expired, unpaid trial to FREE. Any refusal throws inside the transaction, so
 * nothing written before it survives.
 *
 * Why this is in the monolith and not money-service (plan decision D16 says
 * money-service owns writes): eligibility reads a platform header only this
 * service sees, and no monolith -> money-service service credential exists to
 * carry it. The trial touches no Subscription and no payment, so the
 * money-service ownership rule is not at risk. See the session's Deviations.
 *
 * @module lib/trial/start-no-card-trial
 */

import { getPlanTerms } from '@/lib/billing/plan-terms';
import { prisma } from '@/lib/db/prisma';

export type StartNoCardTrialResult =
  | { ok: true; endsAt: Date }
  | { ok: false; reason: 'IDENTITY_USED' | 'NOT_ELIGIBLE' };

export interface StartNoCardTrialInput {
  userId: string;
  /** `hashIdentity('LINE', subject, key)` */
  subjectHash: string;
  /** `trustedCountry(headers)`; kept on the grant for the admin */
  country: string | null;
  /** The clock; tests pass one. */
  now?: Date;
}

type Refusal = 'IDENTITY_USED' | 'NOT_ELIGIBLE';

/** Thrown inside the transaction so it rolls back. */
class TrialRefused extends Error {
  constructor(readonly reason: Refusal) {
    super(`trial refused: ${reason}`);
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

export async function startNoCardTrial(
  input: StartNoCardTrialInput
): Promise<StartNoCardTrialResult> {
  const startedAt = input.now ?? new Date();
  const { trialDays } = await getPlanTerms();
  const endsAt = new Date(
    startedAt.getTime() + trialDays * 24 * 60 * 60 * 1000
  );

  try {
    await prisma.$transaction(async (tx) => {
      const identity = await tx.verifiedIdentity.findUnique({
        where: { subjectHash: input.subjectHash },
      });
      if (identity) throw new TrialRefused('IDENTITY_USED');

      const subscription = await tx.subscription.findUnique({
        where: { userId: input.userId },
        select: { id: true },
      });
      if (subscription) throw new TrialRefused('NOT_ELIGIBLE');

      // Every eligibility rule is in this `where` (X1: a card trial used
      // before also counts). Staff are not eligible: role must be USER.
      const flipped = await tx.user.updateMany({
        where: {
          id: input.userId,
          role: 'USER',
          tier: 'FREE',
          isActive: true,
          deletedAt: null,
          emailVerified: { not: null },
          hasUsedFreeTrial: false,
          hasUsedStripeTrial: false,
        },
        data: {
          tier: 'PRO',
          hasUsedFreeTrial: true,
          trialStatus: 'ACTIVE',
          trialStartDate: startedAt,
          trialEndDate: endsAt,
        },
      });
      if (flipped.count !== 1) throw new TrialRefused('NOT_ELIGIBLE');

      try {
        await tx.verifiedIdentity.create({
          data: {
            provider: 'LINE',
            subjectHash: input.subjectHash,
            userId: input.userId,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new TrialRefused('IDENTITY_USED');
        throw error;
      }

      try {
        await tx.trialGrant.create({
          data: {
            userId: input.userId,
            path: 'no_card',
            startedAt,
            endsAt,
            country: input.country,
          },
        });
      } catch (error) {
        if (isUniqueViolation(error)) throw new TrialRefused('NOT_ELIGIBLE');
        throw error;
      }
    });
  } catch (error) {
    if (error instanceof TrialRefused) {
      return { ok: false, reason: error.reason };
    }
    throw error;
  }

  return { ok: true, endsAt };
}
