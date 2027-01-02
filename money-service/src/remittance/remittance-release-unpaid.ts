/**
 * Ends a customer's unpaid remittance order after their card checkout completed (money-service's
 * Stripe webhook). Never throws: the card plan already stands, and an order left behind still ends
 * when its payment time runs out. It runs after the plan is written, not inside that transaction, so
 * that a fault here can never stop a paid upgrade.
 *
 * @module remittance/remittance-release-unpaid
 */

import { logger } from '../common/logger.util';
import type { PrismaService } from '../prisma/prisma.service';

import {
  releaseUnpaidRemittanceOrders,
  type ReleaseCause,
} from './remittance-release';

export async function releaseUnpaidOrdersQuietly(
  prisma: PrismaService,
  userId: string,
  cause: ReleaseCause
): Promise<void> {
  try {
    const released = await releaseUnpaidRemittanceOrders(prisma, userId, cause);
    if (released > 0) {
      logger.info('[Remittance] released unpaid orders', { cause, released });
    }
  } catch (error) {
    logger.error('[Remittance] could not release unpaid orders', {
      cause,
      userId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}
