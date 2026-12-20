# Reseller Program, Milestone 6a: handoff (2026-12-20)

**Order:** USDT/TRC-20 for wholesale settlements and View Bonus payouts, the
`reseller_stripe_checkout_enabled` switch, the 09:00 / 10:00 ICT activation queue, and the admin
sales / settlement / tax CSV export (Thai sole proprietorship launch model).
**Worktree / branch:** `D:\SaaS Project\wt-reseller-m6a` (sparse checkout, outside Syncthing),
`feat/reseller-m6a` from `origin/main` `c83d19db`.
**State:** **uncommitted**, for review. Nothing staged, committed, pushed, merged or deployed. No
migration applied to `<STAGING_DB>` or `<PROD_DB>`. The main checkout, `lib/auth/*`,
`app/api/auth/*`, `lib/security/*`, `lib/email/*`, `operation-service/*`, `money-service/src/auth/*`,
`.claude/state/*` and the root routers were not touched. No money column was widened.

> **Read before merging:** "Rollout" and decisions 1 to 4.

## Rollout (Davin, never the Executor)

1. **Apply the migration before any deploy:**
   `prisma/migrations/20261220000000_reseller_m6a_usdt_cutoff/migration.sql`. Both Prisma clients
   select every column of these tables, so new code on the old database fails. A push to `main`
   deploys the monolith, so apply it first. The earlier reseller migrations (M1, M3, M4, M5) must
   be applied too.
2. Deploy **money-service before the monolith is used for it**: the old money-service rejects a
   confirm that carries `valueThb` (400) and a `USDT_TRC20` payout.
3. **Card checkout is off after this deploy** until an admin turns on
   `/admin/settings/reseller` -> "Card (Stripe) checkout enabled".
4. Register each reseller's TRC-20 wallets on `/admin/resellers/[id]` -> Overview -> "Edit
   wallets". A USDT View Bonus cannot be paid without the outbound wallet.

## What was built

| Area          | Change                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Schema        | `ResellerProfile.registeredTronWallet`, `payoutWalletTrc20`; `ResellerSettlement.cryptoNetwork`, `txSourceAddress`, `valueThb Decimal(12,2)`, `cutoffBatchDate`, index `(status, cutoffBatchDate)`; method CHECK adds `USDT_TRC20`; two Base58 CHECKs on the wallets. Mirrored in money-service. No grant change.                                                                                            |
| Kill switch   | `reseller_stripe_checkout_enabled` (default off, 14th key). Monolith route and money-service both answer 403 `STRIPE_CHECKOUT_DISABLED`; a missing row, a read error or any value but `true` is off. The dashboard hides the card button.                                                                                                                                                                    |
| USDT inbound  | `POST /api/reseller/settlements/usdt-submit` (`requireReseller()`, 10/hour, strict zod). TXID lower-cased into `externalTransactionRef`, so the existing partial unique index refuses reuse (409 `DUPLICATE_PAYMENT_PROOF`). A different sending wallet is stored with `needsReviewReason = SOURCE_WALLET_MISMATCH`, status stays `PENDING_VERIFICATION`. Admin "Record wholesale payment" accepts USDT too. |
| USDT outbound | Method added to both services; reference must be the 64-hex TXID; 422 `PAYOUT_WALLET_MISSING` without a registered wallet.                                                                                                                                                                                                                                                                                   |
| Queue         | `lib/reseller/cutoff.ts` (`<= 09:00:00.000` ICT -> same day 03:00Z, else next day). Stamped on USDT, Wise and Skrill settlements. Shown on `/admin/resellers/reports`, the reseller's settlements tab (with a filter) and `/reseller/dashboard`.                                                                                                                                                             |
| Export        | `GET /api/admin/resellers/reports/export?format=csv&from&to[&type=bonuses]`, `requireAdmin()`, `no-store`, `cell()` sanitised, audited `REPORTS_EXPORTED` before the file is returned. Two buttons on the reports page.                                                                                                                                                                                      |
| i18n          | 22 new `reseller.*` keys in all 20 dictionaries; identical-to-English pairs registered. The `en-US` overlay needed no change.                                                                                                                                                                                                                                                                                |

## Decisions taken and deviations (please check)

1. **The dashboard does not show the company's receiving USDT wallet.** The order did not define
   where it comes from, and a money destination is not something to invent. The card says "the USDT
   wallet DavinTrade gave you". If it should be shown, that needs an admin-controlled setting.
2. **`valueThb` needed a source.** The order added the column and the export, not an input. I added
   an optional "Value in THB" field to "Confirm & unlock" (monolith and money-service schemas). It is
   recorded only; no amount or check depends on it. Left empty, the export column is empty.
3. **Wallets are set by the admin, without Step-Up.** Changing `payoutWalletTrc20` changes where
   money goes; it needs an admin session (TOTP) and writes `TRON_WALLETS_SET` (no address in the
   audit row). Put it behind Step-Up if that is not enough. Resellers cannot edit wallets.
4. **Turning card checkout off does not close open Stripe sessions.** One already open can still be
   paid and the webhook will unlock it. Codes bound to an abandoned checkout were released when the
   reseller next opened one; while the switch is off, the admin's "Reject" releases them.
5. **Export content:** `CONFIRMED` and `REFUNDED` sales (extra columns `settlementReference`,
   `status`, `refundedAt`), so a refund is visible instead of the sale disappearing. **Sum
   `amountReceivedUsd` with the status in mind.** `from` / `to` are Bangkok days on `paidAt`;
   timestamps in the file are UTC. More than 10,000 rows is refused, not truncated.
6. **USDT is recorded as USD** on confirm (`receivedCurrency` takes three letters). The dialog says
   to record 1:1.
7. **Nothing checks the chain and nothing runs at 10:00.** The queue is a list; the admin verifies
   each TXID (receiver, amount, sender) and confirms with Step-Up. No reminder is sent.
8. `sourceAddress` is optional, so omitting it raises no mismatch flag. The first reseller to submit
   a TXID holds it until an admin rejects that settlement.
9. Small additions beyond the order: retention now clears both wallets with the payout details; a
   waiting bank or USDT payment reads "Being checked" (not "Waiting for payment" / "in checkout").
10. The Agreement template was not changed; it has no payout-method wording to update in
    `agreement-template.ts`. The signed `.docx` text was not reviewed for USDT.

## Fixed after review: "Paid at (UTC)"

"Confirm & unlock" read the field as browser local time, so from a Bangkok browser `paidAt` was
stored 7 hours early and a sale could cross a day or month boundary in the export. It is now read as
UTC (`utcInputToIso`), and the field shows the matching Bangkok time. Test:
`__tests__/app/admin/reseller-settlements-paid-at.test.tsx` (a Bangkok browser is simulated, so it
bites in any zone).

- **Check existing data:** a settlement confirmed through the old dialog keeps its shifted `paidAt`.
  Nothing rewrites it. Look before the first export used for tax.
- **Left as is:** "Mark sold" on the admin Codes tab also reads local time. Its label does not say
  UTC and it was not part of this fix.

## Follow-up security note: no Step-Up on payout wallet edits

`set_tron_wallets` (`PATCH /api/admin/resellers/[id]`) changes `payoutWalletTrc20`, the address a
USDT View Bonus is sent to, with an admin session only. A hijacked or unattended admin session could
repoint a payout, and the next genuine PAY (which does ask for a fresh code) would send money there.
USDT cannot be recalled. Current mitigations: the `TRON_WALLETS_SET` audit row and the address shown
in the pay dialog. **Follow-up:** require Step-Up 2FA for this edit (the same forward to
money-service as the other privileged calls) before USDT bonuses are paid at any volume. No code
change in this milestone.

## Verification (worktree)

| Check                                                                           | Result                                                                                                                             |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `tsc --noEmit` (root), and a temporary tsconfig over the changed tests          | exit 0                                                                                                                             |
| ESLint `--max-warnings 0` and Prettier on changed files                         | clean                                                                                                                              |
| `check-operating-docs`                                                          | PASS, 52 documents                                                                                                                 |
| Reseller, route-scan, confidentiality, schema-sync, roles suites                | 43 suites, 957 tests passed (rerun after the "Paid at" fix, with `tsc`, ESLint and Prettier)                                       |
| i18n, figures-guard, transfer suites                                            | 34 suites, 698 tests passed                                                                                                        |
| Full root Jest (before the "Paid at" fix)                                       | 840 suites passed, 3 skipped, 1 failed: `report2/consent-bar` "two clicks in the same tick" (untouched area; 23/23 when run alone) |
| money-service in a `%TEMP%` copy: `tsc`, full Jest                              | exit 0; 91 suites, 1,655 tests passed, 1 gated spec skipped                                                                        |
| Scratch PostgreSQL 18, monolith `*.pg.spec.ts` (5, incl. new `usdt.pg.spec.ts`) | 56 passed                                                                                                                          |
| Same, money-service `reseller.pg.spec.ts` as `money_svc`                        | 41 passed                                                                                                                          |

The scratch database was built from the pre-M6a schema plus the reseller grant files, then the M6a
migration file itself; `prisma migrate diff` between the old and new schema matches its Prisma part.
It proved: USDT settlement and exact total; duplicate TXID 409 (also upper-cased and from another
reseller) and reuse after rejection; batches at 09:00:00.000, 09:00:00.001 and 23:30 ICT; 403
`STRIPE_CHECKOUT_DISABLED` with the row absent or `false`; both new CHECKs; and, as `money_svc` with
no new grant, a USDT confirm with `valueThb`, the wallet gate and a duplicate payout TXID.

**Not done:** no browser check (it needs a signed-in admin and reseller with the migration applied).
The 18 translations are machine-drafted and not reviewed by native readers.

## Worktree notes

The sparse checkout leaves out `seed-code/`, `davintrade-ui-design-stack/`,
`davintrade-mcp-connection-with-mt5*/`, `excel-calculation/` and `mql5-indicators/`. Dependencies are
installed in the worktree. The `%TEMP%\m6a` copy and database were removed.
