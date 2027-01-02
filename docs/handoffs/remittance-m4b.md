# Handoff: Remittance Agent Milestone 4b (`/pay/local`, payment proofs, TH coexistence)

- **Date:** 2027-01-02. **Role:** Executor (Claude Code). **Branch:** `claude/remittance-m4b`
  (base `956fcc24d`), worktree `.claude/worktrees/remittance-m4b`.
- **Design:** rev 5.3, §3.3 steps 0-5, §5.3, §9, §11.1 (M4b rows), §11.3, §13.1 M4b.
- **Status:** built and verified locally; in PR review against `main`, **not merged**.
- **Approved by Davin 2027-01-02:** the 12 choices below as built. Late-proof admin visibility and
  `riskTier = 'HIGH'` for editor software and "paid before the order" (over 5 minutes) are M4c.
- **Not in scope, not built:** agent confirm UI, admin UI, 90-day retention cron (M4c).

## Merge notes

- **Needs Davin's explicit sign-off:** merging deploys the web app and money-service, and it
  touches money.
- No migration, no grant. One environment variable is new to the code: `REMITTANCE_TICKET_SECRET`
  (web and money-service). Davin has set it on both; **it must be at least 32 characters and the
  same on both**, or proof upload answers 503.
- `R2_REMITTANCE_BUCKET` and `R2_ACCOUNT_ID` are read at **build** time for the CSP.
- Visible as soon as it is merged, with the program still off: `/pay/local` says local payment is
  not available; `/settings/billing` has the new label for a remittance pass.

## Before `remittance_program_enabled` is switched on (Davin)

1. CORS rule on the remittance R2 bucket: method `PUT`, origin `https://www.davintrade.app`,
   headers `content-type` and `if-none-match`. Without it every upload fails in the browser.
2. R2 lifecycle rule: delete objects under `remittance-staging/` after 1 day (abandoned uploads
   still carry their metadata).

## What changed

| Area               | Files                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Public page        | `app/pay/local/{page,layout}.tsx`, `components/remittance/local-payment.tsx`                                                                                       |
| Sign-in context    | `lib/remittance/context-cookie.ts`, `app/api/remittance/context` (`davin_remit_ctx`, HttpOnly, 30 min)                                                             |
| Proof routes (web) | `app/api/remittance/orders/[reference]/{proof-upload-url,proof,late-proof}`, `lib/remittance/{proof,proof-route,proof-inspect,proof-ticket,proof-contract}.ts`     |
| money-service      | `POST /v1/remittance/orders/:ref/proof-attached`, `remittance-proof.service.ts`, `remittance-proof-ticket.guard.ts`, `computeSlaDeadline` in `remittance-hours.ts` |
| Storage            | `lib/storage/r2.ts` (`getSignedRemittanceUploadUrl`)                                                                                                               |
| Rounding           | THB is whole baht in both quote copies, as `quoteThb` charges                                                                                                      |
| Billing            | "Paid by local bank or wallet transfer" (20 locales) instead of "No payment method on file."                                                                       |
| Registrations      | CSP `connect-src` (`lib/security/csp.ts`, `next.config.js`), `PIXEL_FREE_ROOTS`, `PROTECTED_PREFIXES`, `CRAWL_DISALLOW`, `OBJECT_ROUTES`                           |
| D-4                | No code change: a running remittance pass never blocked a transfer; a test now says so                                                                             |

## Choices made here that the design did not settle (all 12 approved, 2027-01-02)

1. **A proof that loses the race with the expiry job** (or arrives within 24 h after it) is taken as
   a late proof (`DISPUTED`, float stays released), not refused. The customer need not upload twice.
2. **Late proofs start no SLA clock and send no agent e-mail**; an administrator decides.
3. **SLA deadline:** the country's `slaOperatingSeconds` of the agent's open time. Wall clock for an
   agent who takes orders at any hour, and when the schedule cannot be read or never opens.
4. **Duplicates** (`isDuplicateSuspect`, `riskTier = 'HIGH'`): same country + rail + reference, or
   the same stored file (SHA-256).
5. **Editor software and "paid before the order existed" are recorded** in `forensicFlagsJson` but
   do **not** set `riskTier`. Design §9 lists both under HIGH; M4c or M6 should decide.
6. **The staging object is deleted after money-service accepts**, not right after the clean copy, so
   a timeout can be retried.
7. **Reference rule:** 4-64 letters and digits once punctuation is removed; a rail may narrow it
   with `railRulesJson.<railCode>.referencePattern`.
8. **Thailand:** the server redirects to `/checkout/transfer` only for `?country=TH` from a
   signed-in visitor it is open to. A country kept only in the cookie shows a button instead.
9. **PDFs** are also searched outside their streams for the forbidden names, because pdf-lib keeps
   only the last copy of an object and reads only upper-case `#XX` name escapes.
10. **JPEG** keeps Adobe's colour marker. EXIF orientation goes with the metadata, so a photo taken
    sideways shows sideways.
11. Limits per account and hour: 10 upload intents, 15 proof submissions.
12. `/pay/local` is `noindex`.

## Not built / follow-ups

- **Nobody is told about a late proof** until M4c's admin screens exist.
- New registration by e-mail drops `callbackUrl` (as the design says): the cookie keeps the country,
  but the customer has to open `/pay/local` again.
- The M4a admin alert for too few eligible agents is still deferred.
- The 20-locale strings are drafts that no native reader has seen.
- `next dev` adds a "Next.js upgrade reminders" block to `AGENTS.md`; it was left out of this work.

## Verification

| Check                                                                                        | Result                                                                                                   |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Root `npm run test:ci`, `TZ=UTC`                                                             | 32,806 passed, 107 skipped (gated); 0 failed                                                             |
| Root tests touched after that run (page, panel, i18n, figures guard, billing)                | 807 passed                                                                                               |
| money-service Jest, whole suite, `TZ=UTC`                                                    | 2,074 passed, 93 skipped (gated)                                                                         |
| `remittance-orders.pg.spec.ts` + `remittance-money.pg.spec.ts`, PostgreSQL 18 as `money_svc` | 33 passed                                                                                                |
| Root and money-service `tsc --noEmit`, money-service `npm run build`                         | pass                                                                                                     |
| ESLint and Prettier on changed files                                                         | pass                                                                                                     |
| Root `npm run build`, `scripts/ci/bundle-budget.mjs` (Windows)                               | pass; browser JS 4.07 MB of 4.1                                                                          |
| Browser, signed out, dev server on a scratch database                                        | unavailable state, PH panel, TH notice at 375 px with no overflow, sign-in link to `/login?callbackUrl=` |

Mutation checks: disabling the PDF object walk, the plain-text search, the name unescaping, the
JPEG segment removal and the duplicate restart each made a test fail.

**Bundle:** `browserJsGzipMB` was **not** raised. The margin is about 30 KB and CI measures on
Linux; if CI reports more than 4.1, D-1 already approves 4.5.

**Not run:** any call against a deployed service, a real R2 bucket or CORS, a real Redis, the
signed-in payment panel and upload in a browser (component tests only), PostgreSQL 15 (CI).

## Added before merge (2027-01-02, after PR 770 reached main)

- The proof routes' own 429 now calls `reportRateRefusal`, as every web rate refusal must
  (UB-7c3a); the three routes are in `__tests__/api/rate-refusal-reports.test.ts`.
- Route classes: `/api/remittance/context` is `public`, `proof-upload-url` is `upload`.

## Working in this worktree (Windows)

As in the M4a handoff. PG specs: start a scratch PostgreSQL 18, `CREATE ROLE money_svc LOGIN
PASSWORD 'm3test'`, `prisma migrate deploy` with `DIRECT_URL` set to it, then the spec header. To run
the web app against it, add `?sslmode=disable` to the URL.
