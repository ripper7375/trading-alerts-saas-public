# PR #614 alignment with the shipped Reseller Program (M6a–M6d) — handoff

Date: 2026-12-21 · Branch: `feat/reseller-program-page` · Worktree: `D:\wt-pr614` (outside `D:\SaaS`)
Status: **edits are uncommitted and unpushed**; nothing was merged. Davin decides what happens next.

## 1. Where the branch stood

- `origin/feat/reseller-program-page` is `120c00eb` ("Merge main into feat/reseller-program-page"). It
  already contains `origin/main` `088a2f65` (PR #620, M6d): `git merge-base HEAD origin/main` equals
  `origin/main`. **No new merge was needed and no conflict had to be resolved this session.**
- Dictionary check (all 20 files): **0 keys from `origin/main` are missing**, so every M6a–M6d key is kept;
  the PR's `reseller.landing.*` keys are all present (48 → 53 in `en-US`).
- The worktree is a detached HEAD at that commit. The local branch ref `feat/reseller-program-page` in
  `D:\SaaS` still points at the older `5ba5c959` (an ancestor, so a fast-forward). Before committing, run
  `git checkout -B feat/reseller-program-page origin/feat/reseller-program-page` in the worktree.

## 2. Conflicts resolved

None this session (see section 1). The earlier `Merge main` commits on the branch are untouched.

## 3. `proxy.ts` routing

Checked against live code and covered by `__tests__/proxy-reseller.test.ts`:

| Path                                                                                                                                                                                                       | Result                                        |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `/reseller`, `/reseller/`, `/th/reseller`                                                                                                                                                                  | public                                        |
| `/reseller/directory`, `/reseller/directory/`, `/th/reseller/directory`, `/api/reseller/directory`                                                                                                         | public                                        |
| `/reseller/apply`, `/reseller/apply/status`, `/reseller/dashboard`, `/reseller/dashboard/codes`, `/reseller/directory/extra`, `/reseller/directory-x`, `/reseller/anything-else`, locale-prefixed variants | protected: 307 to `/login?callbackUrl=<path>` |

**One real fix (in scope):** `/reseller/` (trailing slash) matched the protected prefix `'/reseller/'`, so a
signed-out visitor was sent to login. `'/reseller'` is now in `PUBLIC_EXACT_PATHS`, which is trimmed of a
trailing slash before matching. Next may redirect the slash first; this makes the proxy correct either way.

## 4. Copy and page changes (`app/(marketing)/reseller/page.tsx` + `reseller.landing.*`)

- **Rails:** step 5 and the View Bonus payout text now say USDT (TRC-20), Wise and Skrill, and that card
  checkout is not available at launch.
- **Schedule:** step 6 states the `09:00 ICT (02:00 UTC)` cutoff → `10:00 ICT (03:00 UTC)` activation, in
  Bangkok time (`UTC+7`).
- **Top-up stacking:** new block under the steps: `10 + 30 = 40 days`, up to `365 days`, for reseller-code
  plans and no-card trials, not live card or bank subscriptions (numbers are placeholders, formatted per locale).
- **Figures removed (M-01, M-02):** no `40%–60%`, no `$0.75–$1.50` per 1,000 views, no `$18.75–$37.50`
  example (the `example` key is deleted from all 20 dictionaries). Margin and bonus now say "set in your
  agreement"; `terms_note` points at each partner's **Schedule A** (rate, wholesale price and per-video cap).
  The page does not read `SystemConfig` itself: showing a live wholesale price would breach Agreement 8.2.
- **CTAs:** primary **Apply** → `/reseller/apply`; secondary **Verify an authorized reseller** →
  `/reseller/directory`; text link **Redeem** → `/redeem`; the support-email line stays as a fallback.
  Step 1 now says "apply online and verify your identity" (it was "contact us").
- **Dark launch (M-04):** the page calls `isResellerProgramEnabled()` (fail-closed). While the program is
  off, Apply, Verify and Redeem are replaced by an invite-only notice (`role="status"`) plus the email line.
  The "Already a reseller? Sign in" link stays.
- **Removed:** `components/reseller/contact-support-button.tsx` (no longer used; it opened the chat widget).
- **New keys (6):** `verify`, `redeem`, `unavailable_title`, `unavailable_text`, `topup_title`, `topup_text`.
  **Reworded (11):** `apply`, `apply_email`, `step1_text`, `step5_text`, `step6_text`, `margin_value`,
  `margin_text`, `bonus_value`, `bonus_text`, `terms_note`, `payout`.
- **New test** `__tests__/lib/i18n/reseller-landing-copy.test.ts` runs on the real dictionaries (20 locales):
  no `%` figure, no `$` figure, no `example`, rails and the 09:00/10:00 ICT times present, placeholders intact.
  `__tests__/pages/reseller-program-page.test.tsx` now asserts the three hrefs and the dark-launch notice.

## 5. `/help` check

`/help` **is** the real Support Centre route: `app/(marketing)/help/page.tsx` (public, not in the proxy gate),
linked from the marketing footer and navbar as "Help & Support". M6d's `SUPPORT_CENTRE_PATH = '/help'`
(`components/reseller/directory/directory-view.tsx`) is correct. No fix needed. The page's own comment says
the live chat widget is not wired into it yet, which is why the old Apply button (chat) was replaced.

## 6. Navbar breakpoint (O-09)

Desktop navbar moves from `md` (768px) to `xl` (1280px); the gap is `gap-2.5`, `2xl:gap-6`. Checked in the
browser: at 1280px and 1440px the menu (Language, Features, Pricing, WorldGold, Reseller, Redeem, EconNews,
More) and the Log in / Get Started buttons fit with no clipping (`scrollWidth` = viewport). Below 1280px
(including tablets and small laptops) users get the hamburger drawer, as the risk note says.

## 7. Machine-translated strings needing native-speaker review (M-06)

All 17 keys above in the 18 non-English, non-`en-GB` locales were written by Claude, not by a native speaker:
`ar de es fr hi id it ja ko ms-MY pt-BR pt th tr ur vi zh-TW zh`. Priority for the first recruitment markets:
**th, ms-MY, vi, id, pt-BR, es, tr**. Check the legal-flavoured keys first: `margin_text`, `terms_note`,
`step5_text`, `step6_text`, `topup_text` ("Schedule A" is rendered as the local word for "annex/appendix 'A'").
`en-GB` is identical to `en-US`. The other `reseller.landing.*` keys from the original PR remain machine-translated too.

## 8. Verification (run in `D:\wt-pr614`, `node_modules` is a junction to `D:\SaaS\node_modules`)

| Check                                                                                                 | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx jest __tests__/proxy-reseller.test.ts __tests__/pages __tests__/lib/reseller __tests__/lib/i18n` | **92 suites, 1834 tests, all pass**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `node scripts/agents/check-operating-docs.mjs`                                                        | **pass** (52 documents)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ESLint on `page.tsx`, `proxy.ts` and the 3 test files                                                 | **0 problems**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `prettier --check --end-of-line auto` on every changed file                                           | **pass**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `npx tsc --noEmit`                                                                                    | **14 errors, none in a changed file**: 11 in `lib/reseller/directory.ts`, 3 in `lib/reseller/public-listing-ops.ts` (M6d). Cause: the generated non-market Prisma client in `D:\SaaS\node_modules` predates the `ResellerPublicListing` model (it is in `prisma/non-market-data/schema.prisma`; the client has 0 mentions of `resellerPublicListing`). The session-start hook also flagged "Prisma schema changed since last generate". Re-run `tsc` after `prisma generate` (not done here, because it would rewrite the shared `node_modules`). |

Browser (dev server `next dev --webpack` on `127.0.0.1:3614`, stopped afterwards): `/reseller` rendered in
English desktop (1280 and 1440), mobile 375 (no horizontal overflow) and Arabic RTL (`dir="rtl"`, no overflow).

## 9. Skipped or not verifiable

- **The enabled state (Apply / Verify / Redeem buttons) was not seen in a browser.** The dev server had no
  database, so `isResellerProgramEnabled()` failed closed and every screenshot shows the invite-only notice
  (this did confirm the dark-launch path end to end). The buttons' hrefs are asserted in the Jest page test only.
  To see them: run against a database with `reseller_program_enabled = true`.
- No Thai, Hindi or other non-English locale was visually reviewed beyond Thai (default geo locale) and Arabic.
- M-05 (Affiliate vs Reseller comparison table) is not part of this pass.
- `davintrade-reseller-program/reseller-program-operational-workflow.md` was read only. When this PR lands, its
  section 2 row "Public `/reseller` landing page" and risks M-02, M-03, M-04 can be marked done by the Advisor.

## 10. Housekeeping

- Not touched: `seed-code/**`, `lib/auth/*`, `app/api/auth/*`, `money-service/**`, `.claude/state/*`, `D:\SaaS`.
- `next dev` rewrote `AGENTS.md` and `next-env.d.ts` in the worktree; both were reverted.
- Remove the junction before deleting the worktree, with `cmd /c rmdir D:\wt-pr614\node_modules`
  (never a recursive delete).
- Session-start report from `sync-main` (D:\SaaS, not acted on): stale merged branches
  (`chore/ts-upgrade-step1`, `chore/ts-upgrade-step2`, `claude/festive-wing-ebc9ca`, `feat/reseller-m6a`,
  `feat/reseller-m6b`, `feat/reseller-m6c`, `fix/reseller-trc20-checksum-stepup`), worktree `D:/wt1` needs review
  (live checkpoint), and the root Prisma client needs a `generate`.
