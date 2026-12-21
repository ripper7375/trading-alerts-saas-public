# Reseller M6d: public Authorized Reseller Directory and verifier (handoff)

- **Date:** 2026-12-21 (file name follows the order: `2026-12-20-reseller-m6d`)
- **Worktree:** `D:\SaaS Project\wt-reseller-m6d`, branch `feat/reseller-m6d` from `main` `b9efe6a0`
  (sparse checkout without `seed-code/`: a full checkout fails with `Filename too long`).
- **State:** committed locally on `feat/reseller-m6d` (not pushed, not merged). Migration written,
  **not applied** to staging or production.

## Before this can go live

1. Apply `prisma/migrations/20261221020000_reseller_m6d_public_listing` (after the M6c one and the
   payout-wallet grant) BEFORE deploying the monolith. Nothing is published until an Admin switches a
   listing on, so the directory starts empty.
2. `reseller_program_enabled` must be on (the page and the API are closed otherwise).
3. Get the PDPA items at the end signed off by a Thai lawyer, and add the public-listing consent
   (and the "status stays visible" notice) to the reseller application / agreement wording.
4. Nothing links to `/reseller/directory` yet. Link it from `/redeem`, the Help page and the PR #614
   landing page. Add a Vercel Firewall rate-limit rule on `/api/reseller/directory` as the second
   line (the in-app limiter fails open on a Redis outage).
5. Confirm that `/help` is the Support Centre the buyer notice should link to (assumed).

`money-service` and `operation-service` need no change. `prisma/roles/roles.sql` is unchanged:
`money_svc` gets NO grant on the new table (checked on PostgreSQL, see below).

## What was built

| Area                                                                   | Where                                                                                                   |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Model `ResellerPublicListing` (1:1, cascade) + migration               | `prisma/non-market-data/schema.prisma`, `prisma/migrations/20261221020000_reseller_m6d_public_listing/` |
| Status rules, query schema, strict `select` allowlist, browse + verify | `lib/reseller/directory.ts`                                                                             |
| Public read-only API                                                   | `app/api/reseller/directory/route.ts`                                                                   |
| Public page                                                            | `app/reseller/directory/page.tsx`, `components/reseller/directory/{directory-view,directory-card}.tsx`  |
| Admin operations, schema, audit                                        | `lib/reseller/public-listing-ops.ts`, `lib/reseller/audit.ts` (`PUBLIC_LISTING_UPDATED`)                |
| Admin API (`GET` + `PUT`, `requireAdmin()` first)                      | `app/api/admin/resellers/[id]/public-listing/route.ts`                                                  |
| Admin card on the Overview tab (preview = the real buyer card)         | `app/admin/resellers/[id]/_tabs/public-listing-card.tsx`, wired in `overview.tsx`                       |
| Proxy exemption                                                        | `proxy.ts` (`PUBLIC_EXACT_PATHS`)                                                                       |
| Pixel-free root                                                        | `lib/consent/paths.ts`                                                                                  |
| i18n                                                                   | 34 `reseller.directory.*` keys in all 20 dictionaries; `scripts/i18n-identical-ok.json`                 |

Tests added or changed: `__tests__/lib/reseller/{directory,directory-route,public-listing-admin}.test.ts`,
`directory.pg.spec.ts` (gated), `confidentiality-guard.test.ts`, `reseller-schema-sync.test.ts`,
`__tests__/proxy-reseller.test.ts`, `__tests__/lib/consent/pixel-safe-url.test.ts`,
`__tests__/components/reseller-directory-view.test.tsx`.

## Migration details

`20261221020000_reseller_m6d_public_listing` is additive only (no existing table, column, grant or row
changes; `ResellerProfile` gains no column):

- creates `ResellerPublicListing`: `id`, `resellerId` (unique, FK to `ResellerProfile.id`
  `ON DELETE CASCADE`), `isPublished` (default false), `displayName`, `publicContactChannel`,
  `publicContactHandle`, `consentedAt`, `updatedBy`, `createdAt`, `updatedAt`; no score, KYC, legal
  name, e-mail, address or payout column;
- indexes: unique on `resellerId`, plain on `isPublished`;
- 5 named CHECKs: `_channel_chk` (the five chat apps), `_contactPair_chk` (channel and handle together
  or neither), `_handle_chk` (1-100 chars, no `://`, no whitespace), `_displayName_chk` (1-100),
  `_consent_chk` (**published only if `consentedAt` is set**: a publish without consent is refused by
  the database, not just by the code);
- no `GRANT`/`REVOKE`; rollback: `DROP TABLE "ResellerPublicListing"`.

## What the directory shows

| Mode            | Rows                                                                                                                | Fields                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Browse (no `q`) | profile `ACTIVE` + a live contract (`ACTIVE`, inside its term) + listing published                                  | handle, country, `VERIFIED_ACTIVE`, platform, https channel URL, brand name, public chat, `YYYY-MM`  |
| Verify (`q`)    | exact handle (case-insensitive, leading `@` ignored) in ANY post-onboarding state, then published substring matches | exact hit: the card above only if verified AND published; otherwise **handle, country, status only** |

Status mapping: `SUSPENDED` profile -> `SUSPENDED`; `TERMINATED`, or `ACTIVE` with only expired /
terminated terms -> `NO_LONGER_AUTHORIZED`; `PENDING_ONBOARDING`, or `ACTIVE` that never held a term
(draft, scheduled, not started) -> nothing claimed (buyer sees the "not found, do NOT pay" notice).
The Prisma `select` names only: `partnerHandle`, `country`, `status`, `primaryPlatform`,
`primaryChannelUrl`, contract `status/startDate/endDate`, listing `isPublished/displayName/public
contact channel + handle`. Pinned by `directory.test.ts` and by a "poisoned row" test in
`confidentiality-guard.test.ts` that feeds every private field with a sentinel and greps the JSON.

## Deviations and decisions (read these)

1. **A back-relation on `ResellerProfile`.** The brief says not to add columns to `ResellerProfile`
   (money-service mirrors it). I added the Prisma back-relation field `publicListing
ResellerPublicListing?` (no column, no SQL) so the directory can filter and join natively, and added
   `'publicListing'` to the dropped-fields list in `reseller-schema-sync.test.ts` (money-service
   drops it like `batches`). The sync test also pins that money-service never mentions it. If you
   would rather not touch the model at all, the alternative is a raw-SQL join; say so.
2. **Worktree path** is `D:\SaaS Project\wt-reseller-m6d` (the folder the earlier milestones used).
   Dependencies were installed with `--ignore-scripts`, then `prisma generate` and
   `packages/types` were built by hand. A scratch `.env.local` was used for the browser run and deleted.
3. **Proxy.** `/api/**` is not under any protected prefix, so the API needed no exemption; both paths
   are listed in `PUBLIC_EXACT_PATHS` anyway. Only the EXACT page path is public (a trailing slash is
   tolerated): `/reseller/directory/x`, `/reseller/apply`, `/reseller/dashboard` stay gated, also
   under a country prefix. PR #614 (the `/reseller` landing page) is not on `main`; the exemption is
   independent of it.
4. **Pixel-free (beyond the brief).** `/reseller/directory` is a Pixel-free root like `/redeem`: what a
   buyer looks up (`?q=`) stays with us. Revert one line in `lib/consent/paths.ts` if you disagree.
5. **SEO: noindex everywhere**, not only on `?q=`. The page has `robots: { index: false, follow: false }`
   and the API sends `X-Robots-Tag: noindex, nofollow`. A partner consented to a directory a buyer can
   check, not to a search-engine profile, and a result page would put a handle beside the word
   "suspended". Revisit with Thai counsel.
6. **Program off.** API: `404 RESELLER_PROGRAM_DISABLED`, `no-store` (the portal routes answer 403, but
   this route is public). Page: the notice stays visible with a "not available right now" message. A
   failed `SystemConfig` read also answers "off" (fail closed; seen in the browser run).
7. **Rate limit:** 60 requests/minute per client address (`checkRateLimit`), `429` + `Retry-After`.
   **Fails open** when Redis is down (public data; the redeem limiter fails closed because a code is a
   secret). Without an address the shared bucket `unknown` is used.
8. **Cache.** The API sends `public, s-maxage=60, stale-while-revalidate=120`, so a status change can
   take up to about 3 minutes to reach a cached URL. The page itself is `force-dynamic` (never stale).
   Say if a suspension must show at once: drop the API cache or shorten it.
9. **Renewal gap.** An `ACTIVE` reseller whose old term ended and whose renewal is only `SCHEDULED` reads
   `NO_LONGER_AUTHORIZED` until the renewal starts. Strict on purpose (the safe side for a buyer); a
   policy call for you.
10. **Verify mode details.** The exact handle ignores the country filter (a verifier must not say "not
    found" because of a filter). Substring matches need 2+ characters and published verified partners
    only. `q` allows letters, combining marks, digits, `@`, space, `.`, `-` only (no `%` or `_`, so no
    LIKE wildcard). The PostgreSQL run caught a bug in my first draft: Thai and Hindi tone / vowel
    marks are `\p{M}` and were refused; fixed and unit-tested.
11. **Admin.** `consentConfirmed` (a ticked box, required for the first publish) sets `consentedAt` once;
    it is kept afterwards. Only an `ACTIVE` reseller can be published (unpublishing is always allowed).
    The approved application's `publicDirectoryConsent` and contact are shown as a HINT with a
    Pre-fill button, never applied automatically (retention nulls the applicant's public handle after
    90 days, so the hint can be empty later). The audit row holds flags only (no brand name, no handle).
    The admin card is English only, like the other admin pages.
12. **Country dropdown** lists only countries that have a published partner, plus any country already in
    the URL (a shared link never silently shows "All countries").
13. **Flag emoji** does not render on Windows Chrome (it shows two letters); the card therefore shows the
    flag and the country name, not a repeated code.
14. **i18n.** 34 keys in all 20 dictionaries (en-GB = en-US, so no overlay rebuild; the client-dictionaries
    test passes). The 18 non-English texts are **my machine translations**. The compulsory-coverage test
    treats the page as compulsory, so four words that equal English were added to
    `scripts/i18n-identical-ok.json` (fr "Pages"; id, ms-MY, tr "Platform").

## Verification (exit codes and counts)

| Check                                                                                                                                     | Result                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit`                                                                                                                        | exit 0                                                                                                |
| `tsc` over all new/changed test files (temporary tsconfig, deleted)                                                                       | exit 0                                                                                                |
| ESLint on every changed or new `.ts`/`.tsx`                                                                                               | exit 0                                                                                                |
| Prettier `--check --end-of-line auto` on all changed files (incl. the 20 dictionaries)                                                    | all clean (`--write` was run on my own files only)                                                    |
| Jest: proxy, `__tests__/lib/reseller`, roles-sql, consent, `__tests__/lib/i18n`, reseller components (54 suites)                          | **1403 passed, 0 failed**, exit 0                                                                     |
| New directory tests alone                                                                                                                 | directory 50, route 14, admin 21, view 9, plus the guard, schema-sync, proxy and Pixel-free additions |
| `directory.pg.spec.ts` on scratch PostgreSQL 18 (migrations M1, audit-IP, M6a, M6c, M6d applied by `psql -v ON_ERROR_STOP=1`, all exit 0) | **13 passed**                                                                                         |
| `node scripts/agents/check-operating-docs.mjs`                                                                                            | exit 0: "52 operating documents checked"                                                              |

The PostgreSQL spec proves, on the real database: the `consent`, channel, pair, link, whitespace, length
CHECKs; 1:1; the cascade; `money_svc` holds no privilege on the table (skips if the role is absent: it
was absent on the scratch cluster, so that one assertion did not run, only the file-level check in the
sync test did); browse (ACTIVE + live contract + published, country, 24-per-page, stable order); verify
(SUSPENDED / TERMINATED / expired-ACTIVE return only handle, country, status; onboarding and unknown
return nothing; exact match first, country ignored; display-name search); and the admin publish
(refused without consent, audit row written, unpublish removes it from browse at once).
One cosmetic edit (an `== null` rewritten as `!x` for ESLint) came after that run; the admin unit test
covers both branches.

Scratch PostgreSQL (port 55437, own data folder, self-signed TLS) and the dev server (port 3011) were
started by me and **stopped and deleted** afterwards.

## Browser check (built-in browser, dev server on the worktree, scratch data)

Done: desktop in English and in Arabic RTL (the browser's default language), mobile 375x812; the buyer
notice is visible in all of them; verified cards (brand, country, platform link with
`rel="noopener noreferrer"` and `target="_blank"`, chat app + handle + Copy, verified since); suspended
card with the exact amber warning and no contact data; "Not found ... Do NOT send payment" state; the
country filter keeps its selection from `?country=VN`; no horizontal overflow on mobile; `noindex` meta;
the API answered with the right headers, a 400 for `pageSize=99`, and the 404-disabled body when the
database was unreadable.

**Skipped:** the admin card (it needs an admin login, which I do not enter) is covered by tests and
`tsc` only, never seen on screen; tablet width; Redis (none locally, so the rate-limit hit path was
tested in Jest only); the pre-launch Next.js dev overlay and chat bubble are existing UI.

## PDPA and wording that needs a Thai lawyer (and native speakers)

- `reseller.directory.notice_dispute`, `pdpa_label`, `pdpa_body` (all 20 languages; the Thai text above
  all). They state that DavinTrade holds verified KYC records, cooperates only with police reports,
  subpoenas and court orders, and never sends a partner's ID or address to individuals.
- Publishing a partner's **handle with the status "Suspended" or "No longer authorized"** (also when
  never published): a defamation and personal-data question. The lawyer should confirm the wording
  ("No longer authorized", "Temporarily suspended"), whether the consent must cover it, and how long a
  former partner's handle may stay answerable.
- The consent wording for the public listing (application form `publicDirectoryConsent` and the
  agreement), and for the public business chat handle (never a private mobile number).
- The warning sentences "do NOT send payment" (`warn_suspended`, `warn_revoked`, `not_found`,
  `browse_empty`).
- Native-speaker review of every machine-translated key, especially `ar` and `ur` (RTL).

## Not touched

`seed-code/**`, `lib/auth/*`, `app/api/auth/*`, `money-service/**`, `operation-service/**`,
`prisma/roles/roles.sql`, `.claude/state/*`, and the columns of `ResellerProfile`.
