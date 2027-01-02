/**
 * Ends a customer's unpaid remittance order when something else has settled the matter: their card
 * checkout completed, or they confirmed deleting the account.
 *
 * Never throws: the card plan or the deletion already stands, and an order left behind still ends
 * when its payment time runs out (the money-service cron).
 *
 * @module lib/remittance/release-unpaid
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { releaseUnpaidRemittanceOrders, type ReleaseCause } from './release';

export async function releaseUnpaidOrdersQuietly(
  userId: string,
  cause: ReleaseCause
): Promise<void> {
  try {
    const released = await releaseUnpaidRemittanceOrders(prisma, userId, cause);
    if (released > 0) {
      console.log('[Remittance] released unpaid orders', { cause, released });
    }
  } catch (error) {
    console.error('[Remittance] could not release unpaid orders', {
      cause,
      userId,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}
