/**
 * A payout row whose commission was released (its Wise batch was cancelled) is
 * history only: `commissionId` is NULL and it is never sent or paid. Twin:
 * money-service/src/disbursement/linked-transaction.ts (never a shared package).
 */
export function hasCommission<
  T extends { commissionId: string | null; commission: object | null },
>(
  txn: T
): txn is T & {
  commissionId: string;
  commission: NonNullable<T['commission']>;
} {
  return txn.commissionId !== null && txn.commission !== null;
}
