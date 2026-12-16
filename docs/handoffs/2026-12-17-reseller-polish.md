# Reseller pre-merge polish: sale reporting and the filled Agreement `.docx` (2026-12-17)

Branch `feat/reseller-architecture` at `57730eb7`, worktree `.claude/worktrees/reseller-architecture`.
**Nothing is committed or staged.** `davintrade-reseller-program/` and
`docs/handoffs/2026-12-15-reseller-architecture*.md` are still untracked. No schema change, no migration, no new
npm package, and none of `lib/auth/*`, `app/api/auth/*`, `lib/security/*`, `lib/email/*`, `operation-service/*`,
`money-service/*`, `.claude/state/*`, the root routers or `next-env.d.ts` was touched.

## What changed

### 1. `soldReportedAt` write path (closes review item L5)

Until now nothing could write `ResellerCode.soldReportedAt`, so the 48 h remittance SLA watchlist
(`buildResellerReport`) and the money-service `reseller-sla-alerts` cron never saw a real timestamp.

- `lib/reseller/inventory-ops.ts` `reportCodesSold({ resellerId, contractId?, codeIds, soldAt?, actorId, actorRole, ipAddress })`.
  1..50 distinct ids; `soldAt` defaults to now, may not be more than 5 minutes ahead, more than 90 days back or before
  the contract start (`400 INVALID_SOLD_AT`). One transaction: profile must be ACTIVE when the actor is the reseller
  (`409 RESELLER_NOT_ACTIVE`); every id must belong to `resellerId` (`404 NOT_FOUND` otherwise, for both actors, so a
  non-owner learns nothing); every code `PENDING_PAYMENT` (`409 INVALID_STATE`) and unreported (`409 ALREADY_REPORTED`);
  `updateMany` on `{ id in, resellerId, status: PENDING_PAYMENT, soldReportedAt: null }` and a count mismatch rolls back.
  Audit `CODES_REPORTED_SOLD` with `actorRole`, count, **sequence labels**, `soldAt` (never a plaintext code).
- `POST /api/reseller/codes/report-sold` (`requireReseller()` first, `PORTAL_BUDGETS.reportSold` = 30 per hour, strict
  zod `{ codeIds, soldAt? }`, `portalJson`) and `POST /api/admin/resellers/[id]/codes/report-sold` (`requireAdmin()` first,
  same schema, `adminJson`). The schema is `reportSoldSchema` in `admin-schemas.ts`, re-exported as `portalReportSoldSchema`.
- `PortalCodeDto.soldReportedAt` (`portal-ops.ts`, selected in the dashboard query).
- Portal Codes tab: pick unpaid, unreported codes, optional collection date and time, **Mark Sold / Report Sale**, a
  "Sale reported" column with a Sold badge, the report time and "Pay by ..." (report time + the contract's SLA hours).
  Paying and reporting share the checkbox column; each button acts only on the codes that qualify for it. 12 new
  `reseller.codes.*` keys in all 20 dictionaries. `scripts/i18n-identical-ok.json` needed no change.
- Admin Codes tab: checkbox on unpaid unreported codes, **Mark sold** dialog (optional date), a "Sale reported" column
  (`CodeDto.soldReportedAt`). The admin console is English-only by design, so no dictionary rows.

### 2. Bundled templates, auto-fill and Schedule A on the admin screen

- `lib/reseller/templates/DavinTrade_LLC_Reseller_Agreement_{EN,TH}-v3.docx`, copied read-only from the main checkout's
  `davintrade-reseller-program/` (the main folder was not modified; the worktree's stale copies were not used).
  `next.config.js` gets `outputFileTracingIncludes` for the draft route so the `.docx` files ship with the serverless function.
- `lib/reseller/agreement-docx.ts`, no dependency, `node:zlib` only: ZIP reader (Stored and Deflate, CRC-32 verified, refuses
  encrypted, ZIP64 and unknown methods), ZIP writer (Deflate or Stored, CRC-32, local headers plus central directory,
  UTF-8 names, fixed timestamp so output is deterministic), a run coalescer that re-joins a `{{token}}` split across
  `<w:r>` / `<w:t>` inside a `<w:p>`, the 18-token replacement from `canonicalizeScheduleA()`, XML escaping of
  `& < > " '` (and a refusal of control characters), and fail-closed checks: an unknown token throws, and any `{{` or `}}`
  left in **any** `.xml` or `.rels` part throws.
- `GET /api/admin/resellers/[id]/contracts/[contractId]/draft-docx` (`requireAdmin()` first, contract scoped to the reseller
  in the path, `404` on mismatch). It recomputes the Schedule A hash from the stored figures and refuses (`409 SCHEDULE_A_MISMATCH`)
  if it differs from `scheduleASha256`, so the hash printed in the document is the one the activation step checks. Audit
  `CONTRACT_DRAFT_DOWNLOADED`; `Cache-Control: no-store`; the `.docx` content type; `attachment; filename="DavinTrade_Reseller_Agreement_<number>_<EN|TH>.docx"`.
- `serializeResellerContract` now carries `scheduleASummary` (`formatScheduleASummary`, empty array if the figures are not a
  valid Schedule A, never an error). Overview tab: **Download Filled Draft (.docx)** on DRAFT / SCHEDULED / ACTIVE contracts,
  an expandable Schedule A summary table, the full hash, and **Copy Schedule A SHA-256** (also in the Activate dialog).

## Deviations from the order (read these)

1. **Date and unit formatting in the document.** The order says `YYYY-MM-DD (UTC)` for `startDate` / `endDate`. The live
   templates already print `{{startDate}} (UTC, YYYY-MM-DD)`, `USD {{...}}` and `{{minGeoSharePct}}%` around the tokens, so
   the values are bare (`2027-01-01`, `8.50`, `55.25`) to avoid "2027-01-01 (UTC) (UTC, YYYY-MM-DD)" and "USD USD". Live document
   wins (non-negotiable 7). `eligibleCountries` is sorted, deduplicated and joined with `, `.
2. **No auto-fill of the hash in the Activate dialog.** Only a Copy button was added. A "use this hash" button would turn the
   admin's comparison against the signed PDF into a formality.
3. **The SLA cron dedupes per reseller and deadline, not per code.** `ReminderSend` is unique on `(userId, kind, periodEndsAt)`.
   Codes reported in one call share one `soldReportedAt`, so a batch yields **one** reminder and one audit row (naming the first
   code); the other codes count as `alreadyAlerted`. The watchlist still lists every overdue code. This is existing money-service
   behaviour, not changed here (money path). If per-code alerts are wanted, the dedupe key needs the code, which is a money-service change for Davin.
4. **Report-sold is allowed after `pendingExpiresAt` while the code is still PENDING_PAYMENT** (cron lag). The expiry cron
   still moves the code to EXPIRED, and an EXPIRED code is then no longer reported or alerted.
5. `reportCodesSold` returns `404` for a foreign code for **both** actors (the order only required it for the reseller).

## Verification (all run from the worktree)

| Check                                                                          | Result                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit`                                                             | exit 0                                                                                                                                                                                                                                                                                                              |
| Temp tsconfig over every new / changed test (deleted afterwards)               | exit 0                                                                                                                                                                                                                                                                                                              |
| ESLint `--max-warnings 0` on every changed `.ts` / `.tsx`                      | exit 0 (`next.config.js` is on the ESLint ignore list)                                                                                                                                                                                                                                                              |
| Prettier `--check --end-of-line auto` on changed files and all 20 dictionaries | clean                                                                                                                                                                                                                                                                                                               |
| `confidentiality-guard` (27), `systemconfig-figures-guard`                     | pass (guard allow-list gained the new portal route)                                                                                                                                                                                                                                                                 |
| Both `route-scan` specs                                                        | pass (admin 21 -> 23 routes, portal 4 -> 5)                                                                                                                                                                                                                                                                         |
| i18n: 13 suites in `__tests__/lib/i18n` + `systemconfig-figures-guard` (14)    | pass                                                                                                                                                                                                                                                                                                                |
| Full root Jest (`--config jest.config.js`)                                     | 830 suites passed, 2 skipped; 25,978 tests passed, 34 skipped, 0 failed                                                                                                                                                                                                                                             |
| `node scripts/agents/check-operating-docs.mjs`                                 | PASS, 52 documents                                                                                                                                                                                                                                                                                                  |
| New unit tests                                                                 | `agreement-docx` 17 (real EN-v3 and TH-v3: all 18 values present, zero `{{` / `}}` in any XML part, `&` in `localCourtVenue`, split-run synthetic cases, corrupt ZIP), `report-codes-sold` 18, admin route behaviour 12, portal route tests, dashboard component +7, admin tabs 12, serializer and portal DTO tests |
| Independent check of the generated files                                       | `python -m zipfile -t` and python-docx both open the EN and TH output (no LibreOffice on this machine; Word itself was not opened)                                                                                                                                                                                  |

**Scratch PostgreSQL 18.7** (`%TEMP%`, port 55438, full monolith DDL from `prisma migrate diff`, the hand-written part of the
M1 migration, the audit retention migration, `money_svc` with the pre-existing grants plus the stripe-write, M3, M4 and M5
grant files). Stopped with `pg_ctl stop -m fast`; the data directory, the scratch `money-service` copy (with a regenerated
Prisma client) and all temp files were deleted.

- `__tests__/lib/reseller/report-sold.pg.spec.ts` (new, gated on `CYCLE_PG_URL` + `CYCLE_PG_ALLOW_WIPE`, 5 tests, run twice): the stamp is
  accepted by `reseller_code_guard` on a PENDING_PAYMENT code and changes nothing else; a foreign code is 404 and untouched; a
  duplicate is 409 and does not move the clock; a mixed batch with a funded code is all-or-nothing; a future date is refused; the
  watchlist lists a code stamped 49 h ago and not one stamped 1 h ago, and lists the 1 h one only after its 48 h deadline.
- The **real** `ResellerCronService.resellerSlaAlerts()` ran as `money_svc` over the codes `reportCodesSold` had stamped (scratch spec, not
  committed): 0 errors, every overdue group alerted exactly once through `ReminderSend` plus a `SLA_ALERT_TRIGGERED` audit row, the 6 codes still
  inside their window were not alerted, and a second run alerted nothing.

## Known gaps

- `npm run build` / a deployed `draft-docx` were not run, so `outputFileTracingIncludes` is configured but unproven on Vercel. Check the function output once on a preview.
- Word and LibreOffice were not available to open the generated files; ZIP integrity and python-docx parsing were verified instead.
- Jest printed its usual "worker process has failed to exit gracefully" line at the end of the full run; every suite passed.
- Lines in this checkout are CRLF, new files are LF and normalize on commit (Git prints the usual warning).
- Environment note for pg specs: `pg` reads `TIMESTAMP(3)` (no zone) in the machine's local zone while Prisma stores UTC; read them back with
  `col AT TIME ZONE 'UTC'` (the new spec does).
- The main checkout's HEAD guard reported computer 1 behind computer 2 (`81641cfc` vs `76c788ce`); no git command that writes was run there.

## File inventory

Source: `lib/reseller/{agreement-docx,inventory-ops,admin-schemas,audit,portal-api,portal-ops,portal-schemas,serializers}.ts`,
`lib/reseller/templates/*.docx` (2), `app/api/reseller/codes/report-sold/route.ts`,
`app/api/admin/resellers/[id]/codes/report-sold/route.ts`,
`app/api/admin/resellers/[id]/contracts/[contractId]/draft-docx/route.ts`, `components/reseller/dashboard/codes-tab.tsx`,
`app/admin/resellers/[id]/_tabs/{codes,overview}.tsx`, `app/admin/resellers/_lib/types.ts`, `next.config.js`, `lib/i18n/dictionaries/*.json` (20).

Tests: new `__tests__/lib/reseller/{agreement-docx,report-codes-sold}.test.ts`, `report-sold.pg.spec.ts`,
`__tests__/app/api/admin/resellers/report-sold-and-draft-docx-routes.test.ts`, `__tests__/app/admin/reseller-polish-tabs.test.tsx`;
edited `__tests__/app/api/admin/resellers/route-scan.test.ts`, `__tests__/app/api/reseller/{route-scan,portal-routes}.test.ts`,
`__tests__/components/reseller/reseller-dashboard.test.tsx`, `__tests__/lib/reseller/{portal-ops,serializers,confidentiality-guard}.test.ts`.

## Next for Davin

1. Review the diff, then commit as one change (or two: sale reporting, then the `.docx` generator).
2. Open the downloaded EN and TH drafts once in Word before the first real signing.
3. Decide whether the SLA reminder should be per code rather than per reseller and deadline (deviation 3); that is a money-service change.
4. No migration or production step is needed for this change.
