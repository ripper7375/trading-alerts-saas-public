-- ═══════════════════════════════════════════════════════════════════════════
-- Reseller View Bonus v2, Milestone 3: YouTube OAuth connections and the API
-- reconciliation fields
-- (davintrade-reseller-program/reseller-view-bonus-v2-architecture-addendum.md §3.3)
--
-- NOT APPLIED by the Executor. Davin applies it, after 20261222010000.
--
-- What it does:
--   1. New table ResellerPlatformConnection: one read-only YouTube connection per
--      reseller. The refresh token is stored encrypted and nulled on revoke.
--   2. ResellerBonusAiReview gains the derived YouTube API decision fields. No raw
--      API payload is ever stored (YouTube API Services policy, addendum R10).
--
-- Grants: none. money_svc gets NOTHING on ResellerPlatformConnection, and it has
-- no grant on ResellerBonusAiReview, so it never sees API metrics or tokens (R14).
--
-- Rollout order: apply this migration BEFORE deploying the M3 monolith build (the
-- M3 Prisma client selects the new review columns, so the admin queue needs them).
-- money-service needs no change. RESELLER_YOUTUBE_API_ENABLED stays unset until
-- Pre-M3 (Google Cloud project, consent verification, keys) is finished.
--
-- Before applying (read-only), for the record:
--   SELECT to_regclass('public."ResellerPlatformConnection"');   -- expect NULL
--   SELECT count(*) FROM "ResellerBonusAiReview";
--
-- Rollback (roll the code back first):
--   DROP TABLE "ResellerPlatformConnection";
--   ALTER TABLE "ResellerBonusAiReview"
--     DROP COLUMN "verificationSource", DROP COLUMN "apiStatus",
--     DROP COLUMN "apiVideoId", DROP COLUMN "apiPublishedAt",
--     DROP COLUMN "apiOrganicViews", DROP COLUMN "apiTargetGeoSharePct",
--     DROP COLUMN "apiPaidViewsDetected", DROP COLUMN "apiVerifiedAt",
--     DROP COLUMN "apiErrorCode";
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. The connection.
CREATE TABLE "ResellerPlatformConnection" (
    "id" TEXT NOT NULL,
    "resellerId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "externalChannelId" TEXT NOT NULL,
    "externalChannelTitle" TEXT,
    "refreshTokenEncrypted" TEXT,
    "scopes" TEXT NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResellerPlatformConnection_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ResellerPlatformConnection_resellerId_platform_key"
  ON "ResellerPlatformConnection"("resellerId", "platform");

ALTER TABLE "ResellerPlatformConnection"
  ADD CONSTRAINT "ResellerPlatformConnection_resellerId_fkey"
  FOREIGN KEY ("resellerId") REFERENCES "ResellerProfile"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "ResellerPlatformConnection_platform_chk"
  CHECK ("platform" IN ('YOUTUBE_SHORTS')),
  -- a revoked connection keeps no token
  ADD CONSTRAINT "ResellerPlatformConnection_revoked_token_chk"
  CHECK ("revokedAt" IS NULL OR "refreshTokenEncrypted" IS NULL);

-- 2. The derived API fields on the review.
ALTER TABLE "ResellerBonusAiReview"
  ADD COLUMN "verificationSource" TEXT NOT NULL DEFAULT 'VIDEO_AI',
  ADD COLUMN "apiStatus" TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN "apiVideoId" TEXT,
  ADD COLUMN "apiPublishedAt" TIMESTAMP(3),
  ADD COLUMN "apiOrganicViews" INTEGER,
  ADD COLUMN "apiTargetGeoSharePct" DECIMAL(5,2),
  ADD COLUMN "apiPaidViewsDetected" BOOLEAN,
  ADD COLUMN "apiVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "apiErrorCode" TEXT;

CREATE INDEX "ResellerBonusAiReview_apiStatus_idx"
  ON "ResellerBonusAiReview"("apiStatus");

ALTER TABLE "ResellerBonusAiReview"
  ADD CONSTRAINT "ResellerBonusAiReview_source_chk"
  CHECK ("verificationSource" IN ('VIDEO_AI', 'YOUTUBE_API_AND_VIDEO')),
  ADD CONSTRAINT "ResellerBonusAiReview_api_status_chk"
  CHECK ("apiStatus" IN ('NOT_APPLICABLE', 'PENDING_DATA', 'VERIFIED', 'FAILED', 'SKIPPED')),
  ADD CONSTRAINT "ResellerBonusAiReview_api_views_chk"
  CHECK ("apiOrganicViews" IS NULL OR "apiOrganicViews" >= 0),
  ADD CONSTRAINT "ResellerBonusAiReview_api_geo_chk"
  CHECK ("apiTargetGeoSharePct" IS NULL OR "apiTargetGeoSharePct" BETWEEN 0 AND 100);
