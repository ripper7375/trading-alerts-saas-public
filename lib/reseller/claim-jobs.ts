/**
 * Claim on redeem: the two queued jobs behind the e-mails.
 *
 * - A buyer whose registered code was cancelled or expired is told once.
 * - The admin gets one daily count of payments to verify and buyers waiting.
 *
 * Both only queue outbox events; operation-service writes and sends the mail.
 *
 * @module lib/reseller/claim-jobs
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { getResellerSettings } from './config';

const CLOSED_PER_RUN = 200;

export async function notifyClosedClaims(
  now: Date = new Date()
): Promise<{ notified: number }> {
  const closed = await prisma.resellerCode.findMany({
    where: {
      claimedByUserId: { not: null },
      status: { in: ['EXPIRED', 'REVOKED'] },
      claimClosedNotifiedAt: null,
    },
    select: {
      id: true,
      code: true,
      claimedByUserId: true,
      reseller: { select: { partnerHandle: true } },
    },
    orderBy: { claimedAt: 'asc' },
    take: CLOSED_PER_RUN,
  });

  let notified = 0;
  for (const row of closed) {
    const buyerId = row.claimedByUserId;
    if (!buyerId) continue;
    // The mark and the event commit together: a second run finds the mark.
    notified += await prisma.$transaction(async (tx) => {
      const marked = await tx.resellerCode.updateMany({
        where: {
          id: row.id,
          claimedByUserId: { not: null },
          claimClosedNotifiedAt: null,
        },
        data: { claimClosedNotifiedAt: now },
      });
      if (marked.count !== 1) return 0;
      await tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: buyerId,
          eventType: 'RESELLER_CLAIM_CLOSED',
          payload: {
            codeLast4: row.code.slice(-4),
            partnerHandle: row.reseller.partnerHandle,
          },
        },
      });
      return 1;
    });
  }
  return { notified };
}

export async function queueAdminDigest(): Promise<{ queued: number }> {
  const settings = await getResellerSettings();
  if (
    !settings.effectiveEnabled ||
    settings.settings.claimEnabled.value !== true
  ) {
    return { queued: 0 };
  }

  const [pendingPayments, waitingBuyers] = await Promise.all([
    // A card checkout opened and not paid is pending too, but has no batch and nothing to check.
    prisma.resellerSettlement.count({
      where: {
        OR: [
          { status: 'NEEDS_REVIEW' },
          { status: 'PENDING_VERIFICATION', cutoffBatchDate: { not: null } },
        ],
      },
    }),
    prisma.resellerCode.count({
      where: {
        claimedByUserId: { not: null },
        status: { in: ['PENDING_PAYMENT', 'ACTIVE'] },
      },
    }),
  ]);
  if (pendingPayments === 0 && waitingBuyers === 0) return { queued: 0 };

  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN' },
    select: { id: true },
  });
  for (const admin of admins) {
    await prisma.outboxEvent.create({
      data: {
        aggregateType: 'User',
        aggregateId: admin.id,
        eventType: 'RESELLER_ADMIN_QUEUE',
        payload: { pendingPayments, waitingBuyers },
      },
    });
  }
  return { queued: admins.length };
}
