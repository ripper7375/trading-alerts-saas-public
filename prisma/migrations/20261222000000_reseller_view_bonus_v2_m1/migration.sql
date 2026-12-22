-- ═══════════════════════════════════════════════════════════════════════════
-- Reseller View Bonus v2, Milestone 1: per-contract bonus terms, the claim-level
-- geo stamp and the one-claim-per-post lock
-- (davintrade-reseller-program/reseller-view-bonus-v2-architecture-addendum.md §3.1)
--
-- NOT APPLIED by the Executor. Davin applies it.
--
-- What it does:
--   1. ResellerContract gains eight terms. Every existing row is filled with the
--      terms its signed v3.1 / v3.2 agreement states (three platforms, views and
--      target-country share, no claim deadline, no video cap, payment within seven
--      business days, image screenshot, no minimum payout). Then the fill-in
--      DEFAULTs are dropped: the application writes every term explicitly.
--   2. reseller_contract_guard() is replaced, in this same file, so the new terms
--      are sealed once a contract leaves DRAFT.
--   3. ResellerViewBonusClaim gains the geo mode the claim is decided under.
--   4. ResellerVideoSubmission gains canonicalPostId and a partial unique index,
--      so one published post cannot earn two bonuses.
--
-- Grants: none. money_svc holds table-level SELECT / UPDATE on the contract and
-- claim tables, which cover the new columns; it still has no grant on
-- ResellerVideoSubmission.
--
-- Rollout order: apply this migration FIRST, then deploy the monolith AND
-- money-service right after. Between the two, code from before this change cannot
-- INSERT a contract or a claim (the new columns have no DEFAULT), so draft
-- creation and claim submission fail until the new build is live. Keep
-- reseller_program_enabled off for that window.
--
-- Before applying (read-only), for the record:
--   SELECT "status", "agreementTemplateVersion", count(*) FROM "ResellerContract" GROUP BY 1, 2;
--   SELECT count(*) FROM "ResellerVideoSubmission" WHERE "publishedUrl" IS NOT NULL;
-- A published row that exists before this migration keeps canonicalPostId NULL,
-- so it is not covered by the duplicate-post index.
--
-- Rollback (only while no contract carries v3.3 terms; roll the code back first):
--   DROP INDEX "ResellerVideoSubmission_canonical_post_unique_idx";
--   ALTER TABLE "ResellerVideoSubmission" DROP COLUMN "canonicalPostId";
--   ALTER TABLE "ResellerViewBonusClaim" DROP COLUMN "bonusGeoMode";
--   -- re-run the CREATE OR REPLACE form of reseller_contract_guard() from
--   -- 20261216000000_add_reseller_program_tables, then:
--   ALTER TABLE "ResellerContract"
--     DROP COLUMN "allowedPlatforms", DROP COLUMN "bonusGeoMode",
--     DROP COLUMN "bonusGeoPlatforms", DROP COLUMN "viewBonusGraceDays",
--     DROP COLUMN "maxBonusVideosPerContract", DROP COLUMN "bonusPayoutTerms",
--     DROP COLUMN "bonusEvidenceMode", DROP COLUMN "bonusMinPayoutUsd";
-- ═══════════════════════════════════════════════════════════════════════════

-- 1. Contract terms. The DEFAULT only fills the rows that already exist.
ALTER TABLE "ResellerContract"
  ADD COLUMN "allowedPlatforms" JSONB NOT NULL
    DEFAULT '["INSTAGRAM_REELS","TIKTOK","YOUTUBE_SHORTS"]'::jsonb,
  ADD COLUMN "bonusGeoMode" TEXT NOT NULL DEFAULT 'VIEWS_AND_GEO',
  ADD COLUMN "bonusGeoPlatforms" JSONB NOT NULL
    DEFAULT '["INSTAGRAM_REELS","TIKTOK","YOUTUBE_SHORTS"]'::jsonb,
  ADD COLUMN "viewBonusGraceDays" INTEGER,
  ADD COLUMN "maxBonusVideosPerContract" INTEGER,
  ADD COLUMN "bonusPayoutTerms" TEXT NOT NULL DEFAULT 'PER_CLAIM_7BD',
  ADD COLUMN "bonusEvidenceMode" TEXT NOT NULL DEFAULT 'IMAGE_SCREENSHOT',
  ADD COLUMN "bonusMinPayoutUsd" DECIMAL(10,2) NOT NULL DEFAULT 0.00;

ALTER TABLE "ResellerContract"
  ADD CONSTRAINT "ResellerContract_bonus_geo_mode_chk"
  CHECK ("bonusGeoMode" IN ('VIEWS_ONLY', 'VIEWS_AND_GEO')),
  ADD CONSTRAINT "ResellerContract_bonus_grace_chk"
  CHECK ("viewBonusGraceDays" IS NULL OR "viewBonusGraceDays" BETWEEN 1 AND 60),
  ADD CONSTRAINT "ResellerContract_bonus_max_videos_chk"
  CHECK ("maxBonusVideosPerContract" IS NULL OR "maxBonusVideosPerContract" BETWEEN 1 AND 1000),
  ADD CONSTRAINT "ResellerContract_bonus_payout_terms_chk"
  CHECK ("bonusPayoutTerms" IN ('PER_CLAIM_7BD', 'MONTHLY_5TH_BY_10TH')),
  ADD CONSTRAINT "ResellerContract_bonus_evidence_mode_chk"
  CHECK ("bonusEvidenceMode" IN ('IMAGE_SCREENSHOT', 'VIDEO_RECORDING')),
  ADD CONSTRAINT "ResellerContract_bonus_min_payout_chk"
  CHECK ("bonusMinPayoutUsd" >= 0);

-- 2. Seal the new terms (the trigger itself is unchanged: it calls this function).
CREATE OR REPLACE FUNCTION "reseller_contract_guard"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."status" <> 'DRAFT' THEN
        IF NEW."resellerId" IS DISTINCT FROM OLD."resellerId"
           OR NEW."startDate" IS DISTINCT FROM OLD."startDate"
           OR NEW."endDate" IS DISTINCT FROM OLD."endDate"
           OR NEW."pricingMode" IS DISTINCT FROM OLD."pricingMode"
           OR NEW."wholesalePriceUsd" IS DISTINCT FROM OLD."wholesalePriceUsd"
           OR NEW."retailPriceUsd" IS DISTINCT FROM OLD."retailPriceUsd"
           OR NEW."codeDurationDays" IS DISTINCT FROM OLD."codeDurationDays"
           OR NEW."initialBatchSize" IS DISTINCT FROM OLD."initialBatchSize"
           OR NEW."maxUnpaidCodes" IS DISTINCT FROM OLD."maxUnpaidCodes"
           OR NEW."pendingCodeTtlDays" IS DISTINCT FROM OLD."pendingCodeTtlDays"
           OR NEW."remittanceSlaHours" IS DISTINCT FROM OLD."remittanceSlaHours"
           OR NEW."viewBonusRatePer1kUsd" IS DISTINCT FROM OLD."viewBonusRatePer1kUsd"
           OR NEW."viewBonusCapUsd" IS DISTINCT FROM OLD."viewBonusCapUsd"
           OR NEW."viewBonusWindowDays" IS DISTINCT FROM OLD."viewBonusWindowDays"
           OR NEW."minGeoSharePct" IS DISTINCT FROM OLD."minGeoSharePct"
           OR NEW."eligibleCountries" IS DISTINCT FROM OLD."eligibleCountries"
           OR NEW."allowedPlatforms" IS DISTINCT FROM OLD."allowedPlatforms"
           OR NEW."bonusGeoMode" IS DISTINCT FROM OLD."bonusGeoMode"
           OR NEW."bonusGeoPlatforms" IS DISTINCT FROM OLD."bonusGeoPlatforms"
           OR NEW."viewBonusGraceDays" IS DISTINCT FROM OLD."viewBonusGraceDays"
           OR NEW."maxBonusVideosPerContract" IS DISTINCT FROM OLD."maxBonusVideosPerContract"
           OR NEW."bonusPayoutTerms" IS DISTINCT FROM OLD."bonusPayoutTerms"
           OR NEW."bonusEvidenceMode" IS DISTINCT FROM OLD."bonusEvidenceMode"
           OR NEW."bonusMinPayoutUsd" IS DISTINCT FROM OLD."bonusMinPayoutUsd"
           OR NEW."agreementTemplateVersion" IS DISTINCT FROM OLD."agreementTemplateVersion"
           OR NEW."agreementLanguage" IS DISTINCT FROM OLD."agreementLanguage"
           OR NEW."scheduleASha256" IS DISTINCT FROM OLD."scheduleASha256"
           OR NEW."signedAt" IS DISTINCT FROM OLD."signedAt"
           OR NEW."signedDocumentKey" IS DISTINCT FROM OLD."signedDocumentKey" THEN
            RAISE EXCEPTION 'ResellerContract: UPDATE of sealed term after DRAFT is refused (%)', OLD."id"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    IF OLD."status" <> NEW."status" THEN
        IF NOT (
            (OLD."status" = 'DRAFT' AND NEW."status" IN ('ACTIVE', 'SCHEDULED'))
            OR (OLD."status" = 'SCHEDULED' AND NEW."status" IN ('ACTIVE', 'TERMINATED_CONVENIENCE', 'TERMINATED_BREACH'))
            OR (OLD."status" = 'ACTIVE' AND NEW."status" IN ('EXPIRED', 'TERMINATED_CONVENIENCE', 'TERMINATED_BREACH'))
        ) THEN
            RAISE EXCEPTION 'ResellerContract: invalid transition % -> %', OLD."status", NEW."status"
                USING ERRCODE = 'restrict_violation';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

ALTER TABLE "ResellerContract"
  ALTER COLUMN "allowedPlatforms" DROP DEFAULT,
  ALTER COLUMN "bonusGeoMode" DROP DEFAULT,
  ALTER COLUMN "bonusGeoPlatforms" DROP DEFAULT,
  ALTER COLUMN "bonusPayoutTerms" DROP DEFAULT,
  ALTER COLUMN "bonusEvidenceMode" DROP DEFAULT,
  ALTER COLUMN "bonusMinPayoutUsd" DROP DEFAULT;

-- 3. The geo mode a claim is decided under, stamped by the monolith at creation.
ALTER TABLE "ResellerViewBonusClaim"
  ADD COLUMN "bonusGeoMode" TEXT NOT NULL DEFAULT 'VIEWS_AND_GEO';

ALTER TABLE "ResellerViewBonusClaim"
  ALTER COLUMN "bonusGeoMode" DROP DEFAULT,
  ADD CONSTRAINT "ResellerViewBonusClaim_bonus_geo_mode_chk"
  CHECK ("bonusGeoMode" IN ('VIEWS_ONLY', 'VIEWS_AND_GEO'));

-- 4. One live submission per published post.
ALTER TABLE "ResellerVideoSubmission"
  ADD COLUMN "canonicalPostId" TEXT;

CREATE UNIQUE INDEX "ResellerVideoSubmission_canonical_post_unique_idx"
  ON "ResellerVideoSubmission" ("platform", "canonicalPostId")
  WHERE "canonicalPostId" IS NOT NULL AND "status" NOT IN ('REJECTED');
