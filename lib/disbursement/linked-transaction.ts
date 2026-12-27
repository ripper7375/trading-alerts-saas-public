/**
 * A payout row whose commission was released (its Wise batch was cancelled) is
 * history only: `commissionId` is NULL and it is never sent or paid. Twin:
 * money-service/src/disbursement/linked-transaction.ts.
 */
export function hasCommission<T extends { commissionId: string | null }>(
  txn: T
): txn is T & { commissionId: string } {
  return txn.commissionId !== null;
}
