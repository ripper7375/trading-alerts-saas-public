# Reseller M6c: application form, contact verification, validation score, PDPA KYC (handoff)

- **Date:** 2026-12-20
- **Worktree:** `D:\SaaS Project\wt-reseller-m6c`, branch `feat/reseller-m6c` from `main` `62e2de76`
- **State:** committed locally on `feat/reseller-m6c`, not pushed. Migration written, **not applied** to staging or production.

## Before this can go live

1. Apply `prisma/migrations/20261221000000_reseller_m6c_applications` (after the M6b one), before deploying.
2. Set in the monolith's environment: `RESELLER_KYC_HMAC_KEY` (new, at least 32 characters,
   `openssl rand -hex 32`). The page also needs `PAYMENT_DETAILS_ENCRYPTION_KEY` and the `R2_*` keys;
   Turnstile is used only when its keys are set. Do not change the HMAC key once applications exist.
3. **The form stays closed until `reseller_program_enabled` is on** (`/admin/settings/reseller`) and
   the env kill switch is not set. The gate is the same one the portal uses, so there is no way to
   collect applications while the program is off.
4. Publish DavinTrade's official LINE / Zalo / WhatsApp / Telegram / Messenger accounts. The
   confirmation page tells applicants to send `DT-KYC-XXXX` there but names no handle.
5. Get the legal items at the end signed off by a Thai lawyer.
6. Nothing links to `/reseller/apply` yet. Point the Apply button of PR #614 at it.

`money-service` and `operation-service` need no change or redeploy. `prisma/roles/roles.sql` is
unchanged: neither role gets a grant on the new tables.

## What was built

| Area                                                                 | Where                                                                                    |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Models `ResellerApplication`, `ResellerApplicationUpload`, migration | `prisma/`                                                                                |
| Rubric, hard gates, bands, Thai ID Mod-11, PDF editor flag           | `lib/reseller/application-scoring.ts`                                                    |
| Schemas and browser-safe constants                                   | `application-schemas.ts`, `application-constants.ts`                                     |
| HMAC, code generator, phone mask                                     | `application-crypto.ts`                                                                  |
| Upload + submit / admin actions / duplicate screening                | `application-ops.ts`, `application-admin-ops.ts`, `application-duplicates.ts`            |
| R2 prefixes, audit actions, 90-day purge                             | `storage.ts`, `audit.ts`, `retention.ts` (existing daily cron)                           |
| Applicant page and API                                               | `app/reseller/apply`, `components/reseller/apply`, `app/api/reseller/apply{,/documents}` |
| Admin queue, scoring panel, API                                      | `app/admin/resellers/applications{,/[id]}`, `app/api/admin/resellers/applications/**`    |
| i18n                                                                 | 66 `reseller.apply.*` keys in all 20 dictionaries (admin pages are English only)         |

Also edited: `app/admin/resellers/page.tsx` (Applications button), `app/admin/resellers/_lib/api.ts`
(tier badge colours), `lib/reseller/admin-schemas.ts` (three constants moved, re-exported),
`.env.example`.

## Migration details

`20261221000000_reseller_m6c_applications` is additive only (no existing table, grant or row changes):

- creates `ResellerApplication` (6 indexes) and `ResellerApplicationUpload` (unique `objectKey`, 2 indexes);
- partial unique index `ResellerApplication_open_per_user_key` on `userId` where `SUBMITTED` or
  `UNDER_REVIEW`;
- 11 named CHECKs on the application (status, three chat channels, country, wallet, code format,
  verification method, verified-needs-who-and-how, score 0-100, tier) and 1 on the upload kind;
- the header holds the pre-check and the rollback.

## Files

Edited (13, plus the 20 dictionaries in `lib/i18n/dictionaries/`):

- `.env.example`
- `__tests__/app/api/admin/resellers/route-scan.test.ts`
- `__tests__/app/api/reseller/route-scan.test.ts`
- `__tests__/lib/reseller/confidentiality-guard.test.ts`
- `__tests__/lib/reseller/reseller-schema-sync.test.ts`
- `app/admin/resellers/_lib/api.ts`
- `app/admin/resellers/page.tsx`
- `lib/reseller/admin-schemas.ts`
- `lib/reseller/audit.ts`
- `lib/reseller/retention.ts`
- `lib/reseller/storage.ts`
- `prisma/non-market-data/schema.prisma`
- `scripts/i18n-identical-ok.json`

New (27, plus this handoff):

- `__tests__/helpers/reseller-application-db.ts`
- `__tests__/lib/reseller/application-flow.test.ts`
- `__tests__/lib/reseller/application-scoring.test.ts`
- `__tests__/lib/reseller/application.pg.spec.ts`
- `app/admin/resellers/applications/[id]/page.tsx`
- `app/admin/resellers/applications/page.tsx`
- `app/api/admin/resellers/applications/[id]/checklist/route.ts`
- `app/api/admin/resellers/applications/[id]/decide/route.ts`
- `app/api/admin/resellers/applications/[id]/document/route.ts`
- `app/api/admin/resellers/applications/[id]/onboard/route.ts`
- `app/api/admin/resellers/applications/[id]/reveal/route.ts`
- `app/api/admin/resellers/applications/[id]/route.ts`
- `app/api/admin/resellers/applications/[id]/verify-phone/route.ts`
- `app/api/admin/resellers/applications/route.ts`
- `app/api/reseller/apply/documents/route.ts`
- `app/api/reseller/apply/route.ts`
- `app/reseller/apply/page.tsx`
- `components/reseller/apply/apply-form.tsx`
- `components/reseller/apply/apply-status.tsx`
- `lib/reseller/application-admin-ops.ts`
- `lib/reseller/application-constants.ts`
- `lib/reseller/application-crypto.ts`
- `lib/reseller/application-duplicates.ts`
- `lib/reseller/application-ops.ts`
- `lib/reseller/application-schemas.ts`
- `lib/reseller/application-scoring.ts`
- `prisma/migrations/20261221000000_reseller_m6c_applications/migration.sql`

## Deviations and decisions

1. **Each document uploads in its own request** (`POST /api/reseller/apply/documents`). The monolith
   runs on Vercel, which caps a request body at 4.5 MB, so three 4 MB files cannot travel together.
2. **Second table `ResellerApplicationUpload`** records files not yet submitted, so the retention cron
   can delete abandoned KYC files (after 24 h) by keys this database recorded. It does not sweep the
   bucket by prefix: a database pointing at a shared bucket would delete another environment's files.
3. **Eighth admin route `POST .../[id]/onboard`**: one-click `ResellerProfile` creation
   (`PENDING_ONBOARDING`) through the existing writer and validation. The legal name is decrypted on
   the server (audited) instead of being pre-filled through the browser.
4. **Approval also waits for the three cross-checks.** The order says no `FAIL` on A↔B, A↔C, B↔C. A
   pair nobody has looked at (`PENDING`) is not a failure (it does not make the tier `BLOCKED`) but
   `hardGatesPassed` stays false, so no one can approve without comparing ID and bank names.
5. `userId` is a logical reference with no foreign key, as on `ResellerProfile`. `WITHDRAWN` omitted.
6. An account that is already a reseller, or has an approved application, cannot submit again.
7. **The purge clears more than the order lists:** also `phoneMasked`, the messaging handles (a
   WhatsApp handle is a phone number), the phone note, the decision note and checklist notes. It keeps
   the account e-mail, country, channel links, wallet address, file SHA-256 values and the rejection
   reason. The consent notice says so.
8. M6a's TRC-20 validator is reused. It checks the shape only, **not the Base58Check checksum**, so a
   mistyped address of the right shape still earns the 4 wallet points.
9. The bank duplicate hash is `country:bank name:digits`. A differently spelled bank name evades it;
   the ID hash, wallet and file hashes still apply.
10. The PDF editor flag reads uncompressed document-info and XMP metadata only; images are not
    inspected. It is a soft flag either way.
11. Country consistency starts from the phone prefix against residence; the admin adjusts it after
    seeing the bill.
12. Guard tests updated on purpose: `confidentiality-guard` (one more audited decryptor, new KYC
    block), `reseller-schema-sync` (two new monolith-only models), both `route-scan` suites (new
    routes), `scripts/i18n-identical-ok.json` (`E-mail`, German `optional`).
13. **Phase 2, not built:** Twilio Verify (`O-10`: SMS-pumping hotspots `ID`, `NG`, `VN`, `PH`, `BR`,
    `TR`; needs Turnstile, per-IP and per-number limits, a country allowlist, WhatsApp first) and
    third-party eKYC/OCR (cross-border transfer under PDPA).

## Verification

All run inside the worktree on the finished tree.

| Command                                                                                                                                 | Result                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `npx jest --ci --coverage=false --silent --maxWorkers=3 --shard=1/2`                                                                    | exit 0; suites 424 passed, 2 skipped; tests 12616 passed, 18 skipped |
| same, `--shard=2/2`                                                                                                                     | exit 0; suites 425 passed, 1 skipped; tests 13902 passed, 49 skipped |
| `npx tsc --noEmit -p tsconfig.json`                                                                                                     | exit 0                                                               |
| `npx tsc -p tsconfig.m6c-tmp.json` (new and changed tests; file deleted afterwards)                                                     | exit 0                                                               |
| `npx eslint <36 changed code files>`                                                                                                    | exit 0                                                               |
| `npx prettier --check --end-of-line auto <changed files>` (not `.sql`, `.prisma`, `.env`)                                               | exit 0                                                               |
| `node scripts/agents/check-operating-docs.mjs`                                                                                          | exit 0; 52 documents                                                 |
| `npx next build` (before the last change, a rate-limit number)                                                                          | exit 0                                                               |
| Scratch PostgreSQL 18: `prisma migrate deploy`, `roles.sql`, then `jest --testMatch '**/__tests__/lib/reseller/application.pg.spec.ts'` | exit 0; 18 passed                                                    |
| `prisma migrate diff` of that database against the schema                                                                               | no difference on the two new tables                                  |

The full suite includes `confidentiality-guard`, `roles-sql`, `reseller-schema-sync` and
`__tests__/lib/i18n/**`. The scratch clusters were stopped and deleted.

New tests: `application-scoring` and `application-flow` (route handlers over an in-memory database,
`__tests__/helpers/reseller-application-db.ts`), and the gated `application.pg.spec.ts`.

## Not checked

- **No browser run of the two pages.** They need a signed-in account, a database and Redis; the
  routes are tested through their handlers and the pages compile in `next build`.
- No real R2 upload and no real Turnstile call (both mocked).
- Translations are machine-made and unreviewed by native speakers.
- Staging and production were not touched or queried.

## Worktree note

`seed-code/` is left out of this worktree by sparse checkout (one path there is too long for Windows;
`git worktree add` failed). That turned on `extensions.worktreeConfig` in the repository's git config.

## PDPA items for a Thai lawyer

1. The consent checkbox and the four notice paragraphs (`reseller.apply.pdpa_*`), in every language.
2. **Probably missing from the notice:** the data controller's name and contact, the right to
   withdraw consent, and whether storage outside Thailand (Vercel, database, Cloudflare R2) must be
   disclosed as a cross-border transfer.
3. The 90-day purge of rejected applications, and keeping the items in deviation 7 afterwards.
4. **Applications never decided have no expiry**: decide a limit.
5. Approved partners: retention tied to the contract lifecycle; set the period after contract end.
6. The account-deletion worker does not erase application rows or KYC files; a deletion request is
   manual today.
7. Religion and blood type redaction is only requested in the form text, not enforced.
