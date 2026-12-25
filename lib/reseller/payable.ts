/**
 * Until when an unpaid reseller code can still be paid for (claim on redeem). A code whose payment
 * has been submitted is not judged by this: it waits for the admin.
 *
 * @module lib/reseller/payable
 */

/** Epoch milliseconds; 0 when the contract no longer sells. */
export function payableUntil(code: {
  pendingExpiresAt: Date;
  contract: { status: string; endDate: Date };
}): number {
  if (code.contract.status !== 'ACTIVE') return 0;
  return Math.min(
    code.pendingExpiresAt.getTime(),
    code.contract.endDate.getTime()
  );
}
