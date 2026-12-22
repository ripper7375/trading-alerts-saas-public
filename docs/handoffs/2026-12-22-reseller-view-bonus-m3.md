# Reseller View Bonus v2: Milestone 3 completion handoff (2026-12-22)

**Status (updated 2026-12-23):** M3 **merged** as
[PR #640](https://github.com/ripper7375/trading-alerts-saas-public/pull/640) (`02cabbd0`); the Vercel deploy
is live and the Railway deploy was skipped (no `money-service` change). Migration
`20261222020000_reseller_view_bonus_v2_m3` is **applied to `<PROD_DB>`** (by Davin, 2026-12-22); the
only migration still pending there is the held `20261114000000_add_trendline_context_tables`. All
five new variables are **deliberately unset** (no `YOUTUBE*` name on Vercel, checked 2026-12-22), so
the feature is off. **Pre-M3 is not finished.** No `money-service` deploy is needed.

- Spec: addendum v2.0 §3.3, §4, §5 (untracked, in `D:\SaaS`); review Item 7, Item 10, R10, R14, R15.
- **Migration:** `20261222020000_reseller_view_bonus_v2_m3` (after M2's).
- No `money-service` change, no new dependency, no new cron.

## Decided (Davin, 2026-12-22): pay on the API figure, amend the contract first

Batch approval **keeps paying on the YouTube API figure** for API-verified YouTube Shorts.

**Before `RESELLER_YOUTUBE_API_ENABLED` or v3.3 goes on, M0 must** amend the v3.3 templates (EN and
TH) and the privacy policy:

- **Clause 5.2** now counts "the organic views shown in the platform's analytics at the time of
  Reseller's recording, made within the claim period". The API counts views up to the end of the
  **bonus window** only, which can be lower.
- **Clause 5.5** names recordings and AI processing, not YouTube API access.
- **Privacy policy:** the YouTube API Services disclosures (Pre-M3 checklist, item 5).

## New environment variables (Vercel only, never money-service)

| Variable                       | Meaning                                                                |
| ------------------------------ | ---------------------------------------------------------------------- |
| `RESELLER_YOUTUBE_API_ENABLED` | `true` turns the feature on; anything else is off                      |
| `YOUTUBE_OAUTH_CLIENT_ID`      | web client of the **separate** Google Cloud project                    |
| `YOUTUBE_OAUTH_CLIENT_SECRET`  | its secret                                                             |
| `YOUTUBE_OAUTH_REDIRECT_URI`   | `https://<app-origin>/api/reseller/integrations/youtube/callback`      |
| `YOUTUBE_OAUTH_ENCRYPTION_KEY` | 64 hex characters (`openssl rand -hex 32`); changing it orphans tokens |

With the switch on and anything missing, nothing is connected, encrypted or sent (fail closed). The
app also refuses the sign-in client (`GOOGLE_CLIENT_ID` / `_SECRET`) and
`PAYMENT_DETAILS_ENCRYPTION_KEY`.

## Pre-M3 checklist (Google Cloud, all Davin's)

1. Create a **new** Google Cloud project, separate from customer sign-in.
2. Enable **YouTube Data API v3** and **YouTube Analytics API**.
3. OAuth consent screen (External): app name, support email, `davintrade.app` as authorized domain,
   privacy policy and terms URLs.
4. Scopes: `yt-analytics.readonly` and `youtube.readonly` only. **Not** the monetary scope.
5. Privacy policy must say the app uses YouTube API Services, link the
   [YouTube Terms of Service](https://www.youtube.com/t/terms) and the
   [Google Privacy Policy](http://www.google.com/policies/privacy), explain revocation at
   `https://security.google.com/settings/security/permissions`, and say what is kept and for how
   long. The policy pages were **not** changed in M3.
6. Web OAuth client with the redirect URI above (add the staging origin's if used).
7. Submit for **verification**. In Testing mode refresh tokens expire after 7 days.
8. Re-read the YouTube API Services Developer Policies (III.A, III.D.2, III.E.4) before launch.
9. Generate the encryption key and set the variables.

## Rollout order

1. `20261222020000`: **done on `<PROD_DB>`**; apply to `<STAGING_DB>` before testing there. It must
   precede the build: the new client reads the new review columns even with the switch off.
2. Merge the PR (Vercel auto-deploys). The merge gate checks production for the migration and the
   PR body for the five unset variables.
3. Keep the switch off until Pre-M3 and the M0 wording close.
4. Set the variables, set `RESELLER_YOUTUBE_API_ENABLED=true`, redeploy.
5. On staging first: connect a real channel, file a claim, run `/api/cron/reseller-ai-review`,
   batch-approve, disconnect; then revoke from Google's permissions page and check the daily job
   wipes the token.

## What M3 does

- **Connect:** `GET .../integrations/youtube/connect` mints a single-use `state` (Redis, 10 min,
  bound to the reseller); `.../callback` consumes it, exchanges the code, checks both scopes, reads
  the channel and stores the refresh token AES-256-GCM. `DELETE .../integrations/youtube` revokes,
  wipes and clears the API figures. A card in the View Bonus tab (20 dictionaries).
- **Check** (`lib/reseller/youtube-api.ts`, `youtube-verification.ts`): video ownership, publish
  date, public view count; 48 h wait; two `reports.query` calls ending on the window's last day;
  organic = everything except `ADVERTISING` (`PROMOTED` is documented as unpaid, `CAMPAIGN_CARD`
  is content-owner only). Only derived figures are stored.
- **Triage:** API figures are authoritative. A verified, clean desktop or mobile-browser recording
  may be GREEN. Recording vs API beyond 5 % is AMBER; more than 50 % higher is RED. Ownership
  mismatch or missing video is RED. Pending data is AMBER, never a failed claim.
- **Retry:** the existing daily cron finishes pending checks (`apiChecked`) from the stored reading,
  without a new model call; admin Retry re-runs everything.
- **Cleanup** (`/api/cron/reseller-retention`): ends connections, re-verifies authorization after
  25 days, drops API figures after 30 days and with the 90-day purge.

Expect a claim filed right after its window to be AMBER for about 2 to 3 days (48 h lag plus the
daily cron).

## Deviations and decisions to review

1. **`endDate`** is the Pacific calendar day of `publishedAt + window` (the API reports whole
   Pacific days). It can include a few hours after the exact instant, never a later day.
   `publishedAt` is the stored one; the API date may differ by up to 2 days before it is RED.
2. **Country share** divides by all views (never only the listed countries): YouTube omits small
   countries, so the share errs low.
3. **50 % RED threshold** and the 10-check retry batch are new figures in `evidence-config.ts`.
4. **Stricter deletion than asked:** disconnect also clears the channel id, title and the API
   figures of decided claims (the decision record stays); figures expire 30 days after
   verification; no YouTube data is written to the audit log.
5. **Connections also end** for a deactivated account. After expiry or convenience termination they
   end once nothing is left to claim; breach and `TERMINATED` end at the next daily run. There is no
   instant hook in the deletion route (daily is inside YouTube's 7 days).
6. **Disconnect works with the switch off** (a revocation is always honoured). It still needs an
   active reseller and the program on; otherwise the person revokes at Google.
7. **Recording claims only.** v3.1 / v3.2 screenshot claims have no review row and get no API check.
8. Admin **Retry with the AI off** now re-runs the API check of a Shorts claim, and clears any
   earlier AI reading of that claim.
9. Claims filed while the switch was off stay `NOT_APPLICABLE` until an admin presses Retry.
10. `/api/reseller/integrations` added to the Pixel-free roots (the callback carries `code`/`state`).

## Verification

| Check                                                                    | Exit    | Result                                               |
| ------------------------------------------------------------------------ | ------- | ---------------------------------------------------- |
| Prisma generate: root non-market-data, root market-data, `money-service` | 0, 0, 0 |                                                      |
| `npm run validate:types`                                                 | 0       |                                                      |
| `npm run validate:lint`                                                  | 0       |                                                      |
| `pnpm audit --prod --audit-level=high`                                   | 0       | 8 reported: 7 moderate (2 ignored), 1 high (ignored) |
| Root Jest, whole suite (`--coverage=false`)                              | 0       | 898 suites, 27911 passed, 67 skipped                 |
| `compulsory-translation-coverage.test.ts`                                | 0       |                                                      |
| `route-scan`, `reseller-schema-sync`, `confidentiality-guard`            | 0       | in the root suite                                    |
| `reseller-migration.pg.spec.ts`, scratch PostgreSQL 18                   | 0       | 41 passed                                            |
| `prisma migrate deploy` on an empty PostgreSQL 18                        | 0       | no drift on the M3 table or columns                  |
| `check-operating-docs.mjs`                                               | 0       |                                                      |

In a new worktree run `npm run build --prefix packages/types` before Jest: the first full run had 55
failing suites because that package was not built.

A temporary end-to-end spec ran connect, pending retry, GREEN in the queue, disconnect and the daily
cleanup on the real schema (Google and Redis faked), passed, and was deleted. It ran before the
last change (disconnect now also clears the channel id and title), which unit tests cover.

**After rebasing onto `origin/main` `5fa4e2e8` (PRs #638, #639; no conflicts):** Prisma generate 0,
`validate:types` 0, lint 0, audit 0, root Jest 0 (905 suites, 28059 passed, 89 skipped), i18n coverage
0, migration spec 0 (41 passed), `migrate deploy` on an empty database 0. The table above is from
before the rebase.

**Not checked:** nothing ran against real Google or Vercel; no screen was viewed in a browser (no
`.env` in the worktree; the card and the queue line have component tests); `next build` not run;
`money-service` suites not run (no change there); the other reseller PG specs not re-run. The 18
non-English translations are drafts no native reader has seen.

## Files

**New:** the migration; `lib/reseller/youtube-{api,config,connection-ops,verification}.ts`;
`app/api/reseller/integrations/youtube/{route.ts,connect/route.ts,callback/route.ts}`;
`components/reseller/dashboard/youtube-card.tsx`; this file; tests
`__tests__/lib/reseller/{youtube-api,youtube-connection,youtube-review-flow,ai-video-triage-youtube}.test.ts`,
`__tests__/app/api/reseller/youtube-routes.test.ts`,
`__tests__/components/reseller/youtube-card.test.tsx`.

**Changed:** `prisma/non-market-data/schema.prisma`; `lib/reseller/` (`ai-video-review`,
`ai-video-triage`, `audit`, `bonus-queue-ops`, `evidence-config`, `portal-api`, `retention`);
`lib/consent/paths.ts`; `app/api/reseller/dashboard/route.ts`, `app/api/cron/reseller-ai-review`;
`app/admin/resellers/bonus-queue/page.tsx`; `components/reseller/dashboard/{bonus-tab,reseller-dashboard,types}`;
20 dictionaries; `.env.example`; guard tests (`reseller-schema-sync`, `reseller-migration.pg`,
`confidentiality-guard`, `route-scan`, `pixel-safe-url`, `meta-pixel`, admin queue); state docs.
