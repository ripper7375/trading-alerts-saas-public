/**
 * Slip retention (WP-B6, decision D12). A payment slip shows a customer's name
 * and bank account, so its image is deleted 90 days after the order's last
 * decision. The order record stays for the accounts, with the slip's hash: the
 * same image still cannot pay a second order.
 *
 * Runs in the web app, which holds the storage credentials. Server only.
 *
 * @module lib/transfer/slip-retention
 */

import { prisma } from '@/lib/db/prisma';
import { logger } from '@/lib/logger';
import { deleteObject } from '@/lib/storage/r2';

export const SLIP_RETENTION_DAYS = 90;
/** One run's worth; what is left is taken the next day. */
const BATCH = 200;
const DECIDED = ['APPROVED', 'REJECTED', 'REFUNDED'];

export async function deleteExpiredSlips(
  now: Date = new Date()
): Promise<{ deleted: number; failed: number }> {
  const orders = await prisma.transferOrder.findMany({
    where: {
      slipKey: { not: null },
      status: { in: DECIDED },
      updatedAt: {
        lte: new Date(
          now.getTime() - SLIP_RETENTION_DAYS * 24 * 60 * 60 * 1000
        ),
      },
    },
    select: { id: true, slipKey: true },
    take: BATCH,
  });

  let deleted = 0;
  let failed = 0;
  for (const order of orders) {
    if (!order.slipKey) continue;
    try {
      // The object first: a key kept after a failure is tried again, while a
      // key forgotten first would leave the image behind for good.
      await deleteObject(order.slipKey);
      await prisma.transferOrder.update({
        where: { id: order.id },
        data: { slipKey: null },
      });
      deleted += 1;
    } catch (error) {
      failed += 1;
      logger.error('Could not delete an expired payment slip', {
        orderId: order.id,
        error: error instanceof Error ? error.message : 'Unknown error',
      });
    }
  }
  return { deleted, failed };
}
