/**
 * Server-side read for the PRO countdown (design doc §4.9): two explicit
 * `select` reads (the trial grant, and for a free-sample trial the transfer
 * slip in review, only when they can matter), the resolver, and one structured
 * warning when a code plan looks wrong. Display-only (AD-14): a failure here
 * must never block a page, so callers catch and render without the meter.
 *
 * Not gated on `sample_code_program_enabled`: turning the programme off must
 * not hide the time left on a sample already redeemed.
 *
 * @module lib/billing/pro-countdown/read
 */
import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { logger } from '@/lib/logger';
import type { RateLimitConfig } from '@/lib/rate-limit';
import {
  SAMPLE_TRIAL_PATH,
  isUnpaidTrial,
  resolveProCountdown,
} from './resolve';
import type { ProCountdownSnapshot } from './types';

/** Per user; the route fails open when the limiter itself throws. */
export const PRO_COUNTDOWN_RATE_LIMIT: RateLimitConfig = {
  limit: 30,
  windowSeconds: 60,
  prefix: 'ratelimit:pro-countdown',
};

/** Kill switch: off only when the variable is exactly 'false'. */
export function isProCountdownEnabled(): boolean {
  return process.env['PRO_COUNTDOWN_ENABLED'] !== 'false';
}

/**
 * Push switch (Phase 3): whether the meter listens for the server's "re-read
 * now" signal. Off only when the variable is exactly 'false'; polling stays on
 * either way.
 */
export function isProCountdownPushEnabled(): boolean {
  return process.env['PRO_COUNTDOWN_PUSH_ENABLED'] !== 'false';
}

export async function readProCountdownSnapshot(
  userId: string,
  now: Date = new Date()
): Promise<ProCountdownSnapshot> {
  const [user, subscription] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { tier: true, trialStatus: true },
    }),
    prisma.subscription.findUnique({
      where: { userId },
      select: {
        status: true,
        billingProvider: true,
        dLocalPaymentId: true,
        stripeSubscriptionId: true,
        expiresAt: true,
      },
    }),
  ]);

  const trial = isUnpaidTrial(user, subscription)
    ? await prisma.trialGrant.findUnique({
        where: { userId },
        select: { path: true, endsAt: true },
      })
    : null;
  const slip =
    trial?.path === SAMPLE_TRIAL_PATH
      ? await prisma.transferOrder.findFirst({
          where: {
            userId,
            status: 'PENDING_REVIEW',
            submittedAt: { not: null },
          },
          orderBy: { submittedAt: 'desc' },
          select: { submittedAt: true },
        })
      : null;

  const { snapshot, anomaly } = resolveProCountdown({
    user,
    subscription,
    trial,
    pendingSlipSubmittedAt: slip?.submittedAt ?? null,
    nowMs: now.getTime(),
  });
  if (anomaly) logger.warn('[ProCountdown] anomaly', { anomaly });
  return snapshot;
}
