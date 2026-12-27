-- A cancelled Wise batch releases its commissions: the payout row is kept as history, with
-- its commission moved to "releasedCommissionId" so the unique "commissionId" is free again.
-- Only loosens and adds, so code already on main keeps working. Apply before deploying.
ALTER TABLE "DisbursementTransaction" ALTER COLUMN "commissionId" DROP NOT NULL;
ALTER TABLE "DisbursementTransaction" ADD COLUMN "releasedCommissionId" TEXT;
CREATE INDEX "DisbursementTransaction_releasedCommissionId_idx" ON "DisbursementTransaction"("releasedCommissionId");
