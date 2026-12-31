/**
 * Redeeming a DavinTrade replacement code (`DTR-`), issued when a buyer's appeal is accepted.
 *
 * The same throttle, account check, plan rules and stacked expiry as a reseller code, and the same
 * pass. It works only for the buyer it was issued to, and whatever the reseller program switch
 * says: it is DavinTrade's own promise to that buyer.
 *
 * @module lib/reseller/replacement-redeem
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { normalizeReplacementCode } from './code-generator';
import {
  REDEEM_TRANSACTION_TIMEOUT_MS,
  codeLast4,
  grantResellerPass,
  loadEligibility,
  refuseRedeem,
  startRedeemAttempt,
  type RedeemInput,
  type RedeemResult,
} from './redeem';

export async function redeemReplacementCode(
  input: RedeemInput
): Promise<RedeemResult> {
  const now = input.now ?? new Date();
  const { userId } = input;

  const account = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, isActive: true, deletedAt: true },
  });
  if (!account || account.isActive !== true || account.deletedAt !== null) {
    return refuseRedeem('ACCOUNT_INACTIVE');
  }

  const code = normalizeReplacementCode(input.rawCode);

  const attempt = await startRedeemAttempt(input, now);
  if ('refused' in attempt) return attempt.refused;
  const { finish, release } = attempt;

  if (!code) return finish(refuseRedeem('CODE_INVALID'));

  try {
    const found = await prisma.resellerProblemCase.findUnique({
      where: { replacementCode: code },
      select: {
        id: true,
        buyerUserId: true,
        resellerId: true,
        status: true,
        replacementDays: true,
        replacementRedeemedAt: true,
      },
    });
    // Another account's code reads like no code at all.
    if (
      !found ||
      found.buyerUserId !== userId ||
      found.status !== 'GRANTED' ||
      found.replacementDays === null
    ) {
      return await finish(refuseRedeem('CODE_INVALID'));
    }
    if (found.replacementRedeemedAt !== null) {
      return await finish(
        refuseRedeem('CODE_ALREADY_REDEEMED', { mine: true })
      );
    }
    const days = found.replacementDays;

    const result = await prisma.$transaction(
      async (tx): Promise<RedeemResult> => {
        await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
        const user = await tx.user.findUnique({
          where: { id: userId },
          select: {
            id: true,
            isActive: true,
            deletedAt: true,
            trialStatus: true,
          },
        });
        if (!user || user.isActive !== true || user.deletedAt !== null) {
          return refuseRedeem('ACCOUNT_INACTIVE');
        }

        const eligibility = await loadEligibility(tx, {
          userId,
          resellerUserId: null,
          durationDays: days,
          now,
        });
        if (!eligibility.ok) return eligibility.refusal;
        const { newExpiresAt, carriedDays } = eligibility;

        // The atomic use: two requests leave exactly one winner.
        const used = await tx.resellerProblemCase.updateMany({
          where: {
            id: found.id,
            buyerUserId: userId,
            replacementRedeemedAt: null,
          },
          data: { replacementRedeemedAt: now },
        });
        if (used.count !== 1) {
          return refuseRedeem('CODE_ALREADY_REDEEMED', { mine: true });
        }

        await grantResellerPass(tx, {
          userId,
          trialStatus: user.trialStatus,
          newExpiresAt,
          carriedDays,
          reference: code,
          durationDays: days,
          now,
        });
        await tx.resellerAuditLog.create({
          data: {
            resellerId: found.resellerId,
            actorId: userId,
            actorRole: 'USER',
            action: 'REPLACEMENT_CODE_REDEEMED',
            entityType: 'ResellerProblemCase',
            entityId: found.id,
            ipAddress: input.ip ?? null,
            metadata: {
              codeLast4: codeLast4(code),
              redeemerCountry: input.country ?? null,
            },
          },
        });

        return {
          ok: true,
          tier: 'PRO',
          expiresAt: newExpiresAt,
          durationDays: days,
          stacked: carriedDays > 0,
          carriedDays,
          resellerId: found.resellerId ?? '',
        };
      },
      { timeout: REDEEM_TRANSACTION_TIMEOUT_MS }
    );
    return await finish(result);
  } catch (error) {
    await release();
    throw error;
  }
}
