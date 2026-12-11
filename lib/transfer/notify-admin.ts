/**
 * Tell the operator a payment slip is waiting (WP-B3). Order reference and a
 * link to the review page only: no personal data in the mail. Never throws: a
 * mail failure must not fail the customer's upload. Without
 * `ADMIN_NOTIFY_EMAIL` nothing is sent.
 *
 * Server only.
 *
 * @module lib/transfer/notify-admin
 */

import { sendEmail } from '@/lib/email/email';
import { logger } from '@/lib/logger';

export async function notifyAdminOfSlip(
  reference: string,
  env: Record<string, string | undefined> = process.env
): Promise<void> {
  const to = env['ADMIN_NOTIFY_EMAIL']?.trim();
  if (!to) return;

  const base = (env['NEXT_PUBLIC_APP_URL'] ?? '').trim().replace(/\/+$/, '');
  const url = `${base}/admin/payments/transfers`;
  try {
    const result = await sendEmail(
      to,
      `Transfer slip received: ${reference}`,
      `<p>A payment slip was uploaded for order <strong>${reference}</strong>.</p>` +
        `<p><a href="${url}">Review it</a></p>`
    );
    if (!result.success) {
      logger.warn('Admin slip notification was not accepted', { reference });
    }
  } catch (error) {
    logger.warn('Admin slip notification failed', {
      reference,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
  }
}
