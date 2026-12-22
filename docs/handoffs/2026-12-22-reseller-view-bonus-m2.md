# Reseller View Bonus v2: Milestone 2 completion handoff (2026-12-22)

**Status (updated 2026-12-22):** M2 is **merged** (PR #637, `9c5ad15d`), migration `20261222010000_reseller_view_bonus_v2_m2` is **applied to `<PROD_DB>`**, and Vercel and `money-service` deployed healthy (reported by Davin). Both new switches are off and new contract drafts stay **v3.1**. The sections below describe the state before the merge.

- Worktree `D:\SaaS\.claude\worktrees\reseller-m2`, branch `feat/reseller-view-bonus-m2`, built on `origin/main` `acf03f1e`, rebased on `7480bcf3`.
- Spec: addendum v2.0 §3.2, §4, §5 (untracked, in `D:\SaaS`); ADR: `docs/adr/102-gemini-paid-tier-for-reseller-recording-review.md`.
- **Migration:** `20261222010000_reseller_view_bonus_v2_m2` (after M1's `20261222000000_reseller_view_bonus_v2_m1`).

## Rollout order (read before any deploy)

1. Keep the reseller program off. Leave `RESELLER_VIDEO_EVIDENCE_ENABLED` and `RESELLER_AI_REVIEW_ENABLED` unset.
2. Apply M1's migration if not yet applied (its header), then M2's.
3. Merge the PR. **One merge starts both auto-deploys** (money-service and Vercel), so they cannot be ordered by merging; with both switches off no `NULL` `reportedOrganicViews` is ever written, so either may finish first.
4. Confirm the **money-service** deploy succeeded (it must read a `NULL` `reportedOrganicViews`) before any switch goes on.
5. Only after Pre-M2 closes: create the evidence bucket and CORS, set the variables below, **rebuild** (the CSP host is fixed at build time), then turn the switches on. Flipping new drafts to v3.3 is a separate later change (`DEFAULT_NEW_CONTRACT_TEMPLATE_VERSION`).

The M2 migration keeps a database default `evidenceType = 'IMAGE'`, so the old build can still file claims between steps 2 and 4. (M1's migration has no such window: see its handoff.)

## New environment variables (monolith only, never money-service)

| Variable                          | Meaning                                                                   |
| --------------------------------- | ------------------------------------------------------------------------- |
| `R2_RESELLER_BUCKET`              | dedicated private evidence bucket                                         |
| `R2_RESELLER_ACCESS_KEY_ID`       | its own token, Object Read & Write on that bucket                         |
| `R2_RESELLER_SECRET_ACCESS_KEY`   | the token's secret                                                        |
| `RESELLER_VIDEO_EVIDENCE_ENABLED` | `true` turns on the recording upload                                      |
| `GEMINI_API_KEY`                  | **paid-tier** key                                                         |
| `RESELLER_AI_REVIEW_ENABLED`      | `true` turns on the pre-screen; off = every recording claim goes to AMBER |
| `RESELLER_AI_REVIEW_MODEL`        | optional; default `gemini-4-hydrogen`                                     |

`R2_ACCOUNT_ID` is reused. The app refuses the chart bucket or chart token for evidence; there is no fallback.

## R2 CORS (evidence bucket; full runbook: `docs/runbooks/reseller-evidence-r2-bucket.md`)

```json
[
  {
    "AllowedOrigins": ["https://www.davintrade.app", "<STAGING_ORIGIN>"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type", "If-None-Match"]
  }
]
```

## What M2 does

- **Schema:** claims gain `evidenceType`, `evidenceMime`, `evidenceBytes`; `reportedOrganicViews` is nullable (an image claim still needs it, by CHECK). New monolith-only tables `ResellerBonusEvidenceUpload` and `ResellerBonusAiReview`; no `money_svc` grant.
- **Upload:** `POST .../bonus-claim/upload-url` (own 20/h budget) records an intent and signs a 5-minute PUT with `content-type`, `content-length` and `if-none-match` signed and no empty-body checksum. `POST .../bonus-claim` with `{ uploadId }` checks size and magic bytes, hashes the object as a stream, creates the claim and queues the AI review. Screenshot contracts keep the multipart path; recording contracts refuse screenshots.
- **AI pre-screen:** Files API upload, Interactions API with `store: false`, high resolution at 4 fps, file deleted in `finally`. Triage is deterministic TypeScript (`lib/reseller/ai-video-triage.ts`); it sorts the queue and decides nothing. Three failed attempts → AMBER. Safety nets: daily `/api/cron/reseller-ai-review` and the admin Retry button.
- **Batch approval:** `POST /v1/reseller/bonus-claims/batch-decide` (Step-Up, idempotent, APPROVE only, ≤ 50, one transaction per claim) behind the monolith proxy, which first checks the AI figures still match. Admin page `/admin/resellers/bonus-queue`.
- **Retention:** recordings follow the 90-day rule; AI output is cleared with them; unfiled uploads are deleted after 24 hours.
- **Tuning:** every limit and threshold is in `lib/reseller/evidence-config.ts` (30 MB, 5–15 s target, 4 fps, 0.90 confidence, 10 % audit sample, USD 100 monthly review figure).

## Verification (final run)

| Check                                                                                  | Exit  | Result                                  |
| -------------------------------------------------------------------------------------- | ----- | --------------------------------------- |
| Prisma generate: root non-market-data, root market-data, money-service                 | 0 0 0 |                                         |
| `npm run validate:types`                                                               | 0     |                                         |
| `npm run validate:lint`                                                                | 0     |                                         |
| money-service `tsc --noEmit`                                                           | 0     |                                         |
| Root Jest, whole suite                                                                 | 0     | 891 suites, 27779 passed, 67 skipped    |
| money-service Jest, whole suite                                                        | 0     | 92 suites, 1750 passed, 45 skipped (PG) |
| `csp`, `next-config-headers`, both route-scans, `confidentiality-guard`, i18n coverage | 0     | included in the root suite              |
| PG `reseller-migration.pg.spec.ts`                                                     | 0     | 38 passed                               |
| PG money-service `reseller.pg.spec.ts`                                                 | 0     | 45 passed                               |
| PG crypto-ledger, directory, portal, redeem, report-sold, usdt                         | 0     | 46 passed                               |
| All migrations on an empty PostgreSQL 18 (`prisma migrate deploy`)                     | 0     | no drift on the M2 tables or columns    |
| Prettier check on changed files                                                        | 0     |                                         |
| `pnpm audit --prod --audit-level=high` (after the rebase)                              | 0     | `mysql2` 3.27.0 from PR #636            |

A temporary end-to-end spec also ran the whole flow on the real schema (upload intent, commit, AI review with a fake model, queue, retry, recovery, retention) with R2 faked, passed, and was deleted.

- **`application.pg.spec.ts`** was not re-run; M1 recorded that it fails on a stale wallet fixture.
- **After the rebase** on `7480bcf3`: frozen-lockfile install, audit, client generation, `validate:types`, `validate:lint` and money-service `tsc` all exit 0. The only conflict was in `.claude/state`, so the Jest suites were not re-run locally.

**Not checked:** nothing ran against real R2, Gemini or Vercel; no screen was viewed in a browser (the worktree has no `.env`; the two new screens have component tests); CORS is not applied; model accuracy is unmeasured; the translations are drafts.

## Deviations and decisions to review

1. **`maxDuration` is 300, not 60,** on the claim commit route (and on Retry and the recovery cron): `after()` runs inside the route's limit, so 60 would cut the AI job off.
2. **`evidenceType` keeps its database default** (see Rollout order).
3. **Batch approval takes GREEN recording claims only** (enforced in the monolith proxy). Screenshot claims are approved one at a time.
4. **Only the phone app can be GREEN on every platform,** YouTube and X included, until the YouTube API exists (M3). A clip outside 5–15 s, or a post date not visible on screen, is also never GREEN.
5. **USD 100 monthly review figure** was chosen here: the addendum asks for a configurable threshold but gives none. The 10 % audit sample is a constant, not a `SystemConfig` key.
6. **Recovery cron** `41 4 * * *` runs at most 3 reviews a day. Raise the frequency if the Vercel plan allows; Retry handles one claim at once.
7. **The evidence store is required in every environment** (no dev fallback), which is stricter than the addendum.
8. The regenerated money API client also adds `/v1/reseller/resellers/{id}/payout-wallet`, already on `main` but missing from the committed client.
9. The worktree is a sparse checkout without `seed-code/`; six long-path files there are marked skip-worktree in this worktree only.

## Must be done before the switches go on

- **Pre-M2:** the 3-phone benchmark per platform (then tune `evidence-config.ts`), the bucket and CORS, a paid-tier key.
- On staging: a real PUT, a second PUT answering 412, playback with seeking, and a few real recordings through the pre-screen.
- Privacy notice and v3.3 consent wording for AI processing (R17, the open PDPA review). The portal form shows a short notice; the policy pages and `.docx` templates were not changed in M2.
- A native reader for the 12 new strings in the non-English dictionaries.

## Files changed

**New**

- `prisma/migrations/20261222010000_reseller_view_bonus_v2_m2/migration.sql`
- `lib/reseller/`: `ai-video-model.ts`, `ai-video-review.ts`, `ai-video-triage.ts`, `bonus-queue-ops.ts`, `evidence-config.ts`, `evidence-gates.ts`, `evidence-video.ts`, `gemini-video-adapter.ts`
- `app/api/reseller/videos/[videoId]/bonus-claim/upload-url/route.ts`
- `app/api/admin/resellers/bonus-claims/{batch-decide,queue,[claimId]/retry-ai}/route.ts`
- `app/api/cron/reseller-ai-review/route.ts`, `app/admin/resellers/bonus-queue/page.tsx`
- `components/reseller/dashboard/video-claim-form.tsx`
- `docs/adr/102-gemini-paid-tier-for-reseller-recording-review.md`, `docs/runbooks/reseller-evidence-r2-bucket.md`, this file
- Tests: `__tests__/lib/reseller/{ai-video-review,bonus-evidence,bonus-queue-ops,evidence-video,gemini-video-adapter}.test.ts`, `__tests__/lib/storage/r2-evidence.test.ts`, `__tests__/components/reseller/video-claim-form.test.tsx`, `__tests__/app/admin/reseller-bonus-queue.test.tsx`

**Changed**

- Schema: `prisma/non-market-data/schema.prisma`, `money-service/prisma/schema.prisma`
- `lib/reseller/`: `admin-api`, `admin-schemas`, `audit`, `bonus-ops`, `portal-api`, `portal-ops`, `portal-schemas`, `retention`, `serializers`, `storage`; `lib/storage/r2.ts`, `lib/security/csp.ts`, `next.config.js`
- `app/admin/resellers/`: `page.tsx`, `[id]/_tabs/bonuses.tsx`, `_lib/{api,types}.ts`; `app/api/reseller/videos/[videoId]/bonus-claim/route.ts`; `components/reseller/dashboard/bonus-tab.tsx`
- money-service `src/reseller/`: `reseller-admin.controller.ts`, `reseller-bonus.service.ts`, `reseller.constants.ts`, and their specs plus `reseller.pg.spec.ts`
- 20 dictionaries in `lib/i18n/dictionaries/`; `package.json` + `pnpm-lock.yaml` (`@google/genai` `^3.12.0`, root only); `vercel.json`, `.env.example`, `docs/adr/README.md`; regenerated money API client
- Guard tests: `reseller-schema-sync`, `confidentiality-guard`, both `route-scan`s, `csp`, `next-config-headers`, `retention`, `reseller-migration.pg.spec.ts`
- State: `.claude/state/{current-state.md,waiting-on.md}`, `history/`
