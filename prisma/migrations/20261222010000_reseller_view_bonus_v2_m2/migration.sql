-- ═══════════════════════════════════════════════════════════════════════════
-- Reseller View Bonus v2, Milestone 2: screen-recording evidence and its AI
-- pre-screen
-- (davintrade-reseller-program/reseller-view-bonus-v2-architecture-addendum.md §3.2)
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does:
--   1. ResellerViewBonusClaim: reportedOrganicViews becomes nullable (a video
--      claim carries no typed figure) and gains evidenceType, evidenceMime and
--      evidenceBytes. screenshotKey / screenshotSha256 are reused for both kinds,
--      so the partial unique index on the hash, retention and the key guards
--      keep working. Existing rows become evidenceType 'IMAGE'; the DEFAULT is
--      KEPT so the monolith build that is still live between this migration and
--      the next deploy can go on filing image claims.
--   2. New table ResellerBonusEvidenceUpload (upload intents).
--   3. New table ResellerBonusAiReview (one AI review per video claim).
--
-- Grants: none. money_svc holds table-level SELECT / UPDATE on the claim table,
-- which covers the new claim columns; it gets NOTHING on the two new tables.
--
-- Rollout order: apply this migration FIRST, then deploy money-service (it must
-- read a NULL reportedOrganicViews), then the monolith (Vercel). Keep
-- RESELLER_VIDEO_EVIDENCE_ENABLED unset until money-service is live: a NULL
-- reportedOrganicViews would break the old money-service client.
--
-- Before applying (read-only), for the record:
--   SELECT "status", count(*) FROM "ResellerViewBonusClaim" GROUP BY 1;
--   SELECT to_regclass('public."ResellerBonusEvidenceUpload"'),
--          to_regclass('public."ResellerBonusAiReview"');   -- expect NULL, NULL
--
-- Rollback (only while no VIDEO claim exists; roll the code back first):
--   DROP TABLE "ResellerBonusAiReview", "ResellerBonusEvidenceUpload";
--   ALTER TABLE "ResellerViewBonusClaim"
--     DROP CONSTRAINT "ResellerViewBonusClaim_image_views_chk",
--     DROP COLUMN "evidenceType", DROP COLUMN "evidenceMime",
--     DROP COLUMN "evidenceBytes",
--     ALTER COLUMN "reportedOrganicViews" SET NOT NULL;
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. The claim.
ALTER TABLE "ResellerViewBonusClaim"
  ADD COLUMN "evidenceType" TEXT NOT NULL DEFAULT 'IMAGE',
  ADD COLUMN "evidenceMime" TEXT,
  ADD COLUMN "evidenceBytes" INTEGER,
  ALTER COLUMN "reportedOrganicViews" DROP NOT NULL;

ALTER TABLE "ResellerViewBonusClaim"
  ADD CONSTRAINT "ResellerViewBonusClaim_evidence_type_chk"
  CHECK ("evidenceType" IN ('IMAGE', 'VIDEO')),
  ADD CONSTRAINT "ResellerViewBonusClaim_evidence_bytes_chk"
  CHECK ("evidenceBytes" IS NULL OR "evidenceBytes" > 0),
  ADD CONSTRAINT "ResellerViewBonusClaim_image_views_chk"
  CHECK ("evidenceType" = 'VIDEO' OR "reportedOrganicViews" IS NOT NULL);

-- 2. Upload intents.
CREATE TABLE "ResellerBonusEvidenceUpload" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "videoSubmissionId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "declaredBytes" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResellerBonusEvidenceUpload_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ResellerBonusEvidenceUpload_objectKey_key"
  ON "ResellerBonusEvidenceUpload"("objectKey");
CREATE INDEX "ResellerBonusEvidenceUpload_consumedAt_createdAt_idx"
  ON "ResellerBonusEvidenceUpload"("consumedAt", "createdAt");
CREATE INDEX "ResellerBonusEvidenceUpload_resellerId_createdAt_idx"
  ON "ResellerBonusEvidenceUpload"("resellerId", "createdAt");

ALTER TABLE "ResellerBonusEvidenceUpload"
  ADD CONSTRAINT "ResellerBonusEvidenceUpload_bytes_chk"
  CHECK ("declaredBytes" > 0),
  ADD CONSTRAINT "ResellerBonusEvidenceUpload_content_type_chk"
  CHECK ("contentType" IN ('video/mp4', 'video/quicktime', 'video/webm'));

-- 3. AI reviews.
CREATE TABLE "ResellerBonusAiReview" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "triageLane" TEXT,
    "confidence" DECIMAL(4,3),
    "extractedViews" INTEGER,
    "extractedGeoPct" DECIMAL(5,2),
    "analysisJson" JSONB,
    "modelName" TEXT,
    "errorCode" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "purgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerBonusAiReview_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ResellerBonusAiReview_claimId_key"
  ON "ResellerBonusAiReview"("claimId");
CREATE INDEX "ResellerBonusAiReview_status_updatedAt_idx"
  ON "ResellerBonusAiReview"("status", "updatedAt");
CREATE INDEX "ResellerBonusAiReview_triageLane_idx"
  ON "ResellerBonusAiReview"("triageLane");

ALTER TABLE "ResellerBonusAiReview"
  ADD CONSTRAINT "ResellerBonusAiReview_claimId_fkey"
  FOREIGN KEY ("claimId") REFERENCES "ResellerViewBonusClaim"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ResellerBonusAiReview_status_chk"
  CHECK ("status" IN ('QUEUED', 'PROCESSING', 'DONE', 'FAILED')),
  ADD CONSTRAINT "ResellerBonusAiReview_lane_chk"
  CHECK ("triageLane" IS NULL OR "triageLane" IN ('GREEN', 'AMBER', 'RED')),
  ADD CONSTRAINT "ResellerBonusAiReview_confidence_chk"
  CHECK ("confidence" IS NULL OR "confidence" BETWEEN 0 AND 1),
  ADD CONSTRAINT "ResellerBonusAiReview_attempts_chk"
  CHECK ("attempts" >= 0);
