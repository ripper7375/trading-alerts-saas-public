# Reseller ratings and customer reviews (Stage 2)

Branch `feat/reseller-reviews-stage2`, from `origin/main` `48ed8371`. **Merged and deployed on 2026-12-26**
([PR #685](https://github.com/ripper7375/trading-alerts-saas-public/pull/685), merge commit `8e625add`); the
migration is applied and `reseller_reviews_enabled` is off. Design, contract amendment draft and plan are in
`D:\SaaS\davintrade-reseller-program\` (untracked):
`reseller-claim-activation-and-reviews-design.md`, `reseller-agreement-v3.4-amendments-draft.md`,
`plans/2026-12-25-reseller-ratings-stage2.md`.

## What it does

- A customer rates a reseller once: 1 to 5 stars with a redeemed code; 1 to 3 when the claim was closed
  or not paid inside the window; 1 to 3, held for the admin, after a genuine code that could not be
  used. 1 to 3 stars need a comment of at least 10 characters.
- A comment with contact details or a link is held. A reseller reply with them is refused.
- `/reseller/directory/<handle>` is a public page with the card and the published reviews. The
  directory shows count, average (from 3 reviews), share of claims paid in time (from 5 claims) and
  can sort by rating.
- The redeem screen and the plan pages invite the rating. The reseller dashboard has a Reviews tab
  (reply, report).
- Admins work three queues at `/admin/resellers/reviews` (held, reported, hidden). A review is hidden
  only for personal data, abuse, off-topic content or proven fakery.
- The admin's reseller pages show rating criteria for a raised ceiling and list raised resellers whose
  rating fell under the minimum. Nothing is lowered automatically.
- Reviews and recorded failed codes of a deleted account are removed by the daily reseller retention
  job.
- Everything a customer can see is behind `reseller_reviews_enabled` (default off). Moderation stays
  available while it is off.

## Database

`prisma/migrations/20261227000000_reseller_reviews/migration.sql` was applied to Production on 2026-12-26
(`prisma db execute`, then `migrate resolve --applied`). Additive: tables
`ResellerReview` and `ResellerCodeAttempt`, and the columns `ratingCount`, `ratingSum`, `ratingRank`
on `ResellerProfile`. No grant is added. `money_svc` can already read `ResellerProfile` as a whole, so
it can see the three new columns. `money-service` and `operation-service` have no source change.

Read-only check before applying: `prisma migrate status`, and both of
`to_regclass('public."ResellerReview"')` and `to_regclass('public."ResellerCodeAttempt"')` are NULL.
Rollback SQL is in the migration file.

## Settings added (admin reseller settings page)

| Setting                        | Default |
| ------------------------------ | ------- |
| `reseller_reviews_enabled`     | off     |
| `reseller_trusted_min_rating`  | 4       |
| `reseller_trusted_min_reviews` | 10      |

## Rollout order (merging to `main` deploys production)

1. Stage 1 is deployed (2026-12-25, PR 672).
2. Davin applies `20261227000000_reseller_reviews` (done 2026-12-26).
3. Merge (monolith only; follow `.claude/protocols/merge-preflight.md`). Done 2026-12-26: Vercel deployed,
   all Railway services skipped.
4. A lawyer checks the review rules, the privacy line, contract clause 4.5, the keeping of claim data
   and code reports after account deletion, and the record of failed code attempts (defamation, Thai
   Computer Crime Act, PDPA). The privacy line is in `app/(marketing)/privacy/page.tsx` and shows only
   while reviews are on, so show the lawyer the text from the code.
5. No reseller had signed v3.3 on 2026-12-25. Sign every reseller on v3.4, which has clause 4.5, so no
   addendum is needed.
6. Turn `reseller_reviews_enabled` on.

## Checks run (2026-12-26)

- `TZ=UTC npm run test:ci`, `tsc --noEmit`, `npm run lint` (one warning that predates this branch, in
  `waiting-claim-banner.tsx`), `npm run build`: pass.
- All migrations apply to an empty PostgreSQL 18. `prisma migrate diff` against the schema shows no
  Reseller difference.
- `reviews.pg.spec.ts` passes; without the row lock its concurrency case fails.
- PR 686 (merged 2026-12-26) fixed the two specs described in the next two points.
- The other reseller `*.pg.spec.ts` pass with the setup each one documents, except
  `application.pg.spec.ts`: it fails as committed on `main`, because its test wallet has no valid
  TRC-20 checksum.
- `reseller-migration.pg.spec.ts` passes only on the five migrations its header lists: its table list
  does not know the later Reseller tables.

## Local walk-through (2026-12-26)

`next dev` with a scratch PostgreSQL and Redis, program, claim and reviews on, Thai interface.
`money-service` was not running: the payment and its confirmation were written with SQL, and
`/api/cron/reseller-claims` then activated the claim.

| Step                                          | Seen                                                                     |
| --------------------------------------------- | ------------------------------------------------------------------------ |
| Invented code                                 | Fake-code warning, link to the reviews page, no invitation to rate       |
| Unpaid code registered                        | "Waiting"; reviews page says when rating opens                           |
| Claim moved back 3 days                       | Form opens, 4 and 5 stars disabled                                       |
| 3 stars, comment with a phone number          | Held; listed in the admin Held queue; approved; public, "Not activated"  |
| Payment confirmed, claim activated            | Same review reads "Activated"; raised to 5 stars; published              |
| Reseller reply with a phone number            | Refused with the reason                                                  |
| Clean reply, report "not about this reseller" | Saved; "being checked"; in the admin Reported queue                      |
| Admin hides it with a note                    | Gone from the public page; in the Hidden queue with Restore              |
| Second account enters the used code           | Invitation to rate, up to 3 stars, checked first                         |
| 1 star with a comment                         | Held; the queue shows "USED, now REDEEMED, tried by 1 account"; approved |
| 375 px wide, Arabic                           | Right to left, no sideways scrolling                                     |

Not seen locally: the average and the on-time share (they need 3 reviews and 5 claims; covered by
tests), a suspended reseller's page, the dashboard's raised-ceiling list, and the money-service
confirm screen.

## Choices made while building

- The review month is shown as `YYYY-MM`, as the directory card shows "verified since".
- A reseller's `raisedBelowRating` flag needs at least one review, not the minimum number of reviews.
- A redeem that loses the race for a code now answers with the seller's card and, with reviews on,
  records the attempt.
- With the claim switch off, a customer holding an unpaid code cannot register it, so they cannot rate
  until it is redeemed.

## After the merge (2026-12-26)

`/`, `/redeem`, `/reseller/directory` and `/reseller/directory/<handle>` answered 200; the review API and admin
routes refused a signed-out caller; no error or fatal log on the new Vercel deployment when checked. The public
directory API answered `RESELLER_PROGRAM_DISABLED`, so no customer flow was tried on Production.

## Self-review only

The author reviewed the branch's source diff (not the tests or dictionaries line by line). No fresh
reviewer has read it. Found and fixed: an absurd
`?page=` on the public reviews page reached the database; "tried by 1 accounts"; the star buttons sat on
the wrong side in right-to-left languages.
