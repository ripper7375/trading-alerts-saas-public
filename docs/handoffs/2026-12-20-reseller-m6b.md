# Reseller Program, Milestone 6b: handoff (2026-12-20)

**Order:** a cumulative Binance TH crypto deposit / withdrawal ledger: upload the `.xlsx` exports
repeatedly, store every transaction once, match TXIDs against reseller USDT settlements and View
Bonus payouts, and keep unrelated money apart.
**Worktree / branch:** `D:\SaaS Project\wt-reseller-m6b` (full checkout, outside Syncthing),
`feat/reseller-m6b` from `origin/main` `2880561e` (contains M6a). The branch's upstream was unset.
**State:** **uncommitted**, for review. Nothing staged, committed, pushed, merged or deployed. No
migration applied to `<STAGING_DB>` or `<PROD_DB>`. The main checkout, `.claude/state/*`,
`lib/auth/*`, `app/api/auth/*`, `lib/security/*`, `lib/email/*`, `money-service/*` and
`operation-service/*` were not changed. No new package.

> **Read before merging:** "Rollout", "Limits that affect the books" and "Not verified".

## Rollout (Davin, never the Executor)

1. Apply `prisma/migrations/20261220010000_binance_th_crypto_ledger/migration.sql` (after the M6a
   one) **before** the monolith deploy. A push to `main` deploys the monolith. money-service needs no
   change and no redeploy. `money_svc` gets no grant on the new table.
2. Open `/admin/resellers/crypto-ledger` (button "Crypto ledger" on `/admin/resellers`) and upload
   one real deposit and one real withdrawal export. See "Not verified".

## What was built

| Area    | Change                                                                                                                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Schema  | `BinanceThLedgerEntry`, unique `(direction, txid)`, two indexes; named CHECKs on `direction`, `matchStatus` and (added) lower-case 64-hex `txid`. No relation, no change to existing tables.                                    |
| Parser  | `lib/reseller/binance-th-xlsx.ts`: 5 MB, bounded inflation, no ZIP64 / encryption / formulas / DTD, one sheet, exact header on Excel row 5, inline and shared strings, UTC+7 to UTC, fixed-point decimals, 5,000 rows.          |
| Matcher | `lib/reseller/crypto-ledger-ops.ts`: one transaction per upload; inserts new rows, re-matches all unmatched and flagged rows, audits `CRYPTO_LEDGER_IMPORTED` (with the file's SHA-256, no file name).                          |
| API     | `POST /api/admin/resellers/crypto-ledger/import`, `GET /api/admin/resellers/crypto-ledger` (filters, totals, `format=csv`, CSV audited as `REPORTS_EXPORTED`). Both `requireAdmin()`, `no-store`.                               |
| UI      | `/admin/resellers/crypto-ledger`: two uploads, three summary cards (money in and out shown apart), filters, table, links to the matched reseller's Settlements or Bonuses tab, CSV export.                                      |
| Shared  | `readZip()` takes optional limits (the agreement templates call it unchanged); `ictDayStart` is exported; the reseller detail page reads `?tab=`; three status badge colours; `agreement-docx.ts`, `audit.ts`, `export-ops.ts`. |

Matching never confirms, unlocks or pays. Its only write to reseller data fills an **empty**
`ResellerSettlement.valueThb` / `txSourceAddress` when a deposit matches cleanly.

## Decisions taken (please check)

1. **Binance status.** A status containing pending, processing, failed, rejected, cancelled,
   refunded, returned, frozen, hold or review makes a matched row `NEEDS_REVIEW`; any other word
   passes. A later export with a new status updates an unfinished row. Nothing else is overwritten;
   differing figures for a known TXID are reported on upload.
2. **A TXID only a rejected settlement carries** is `NEEDS_REVIEW`, not personal. A row whose
   settlement is rejected after it matched is re-checked on the next upload.
3. **No registered wallet, or no sender in the export:** the deposit still matches, with a note that
   the sender was not verified. Same for a withdrawal with no payout wallet on file.
4. **Non-USDT** on a reseller TXID is `NEEDS_REVIEW` in both directions.
5. **USD totals are USDT rows only** (1:1). THB totals are Binance's own values; rows without one are
   counted on the card.
6. **`txDateUtc7` holds the UTC instant** of the export's UTC+7 time (the name is from the order).
   Filters and CSV `dateUtc7` show the Bangkok wall clock.
7. **"Trigger check"** was read as: the ledger's write to a CONFIRMED settlement passes the existing
   settlement guard trigger, which still refuses a sealed column. No new trigger was added.

## Limits that affect the books

- **Rows without a 64-hex TXID are not stored** (as ordered): Binance internal ("Off-chain")
  transfers and `0x…` hashes (ERC-20, BEP-20). The upload reports how many. So "Personal Unmatched
  THB" is **not** all unrelated activity, and fiat is not in these two exports at all.
- **A refund sent back to a reseller** is a withdrawal that matches no bonus claim, so it shows as
  `UNMATCHED_PERSONAL`. Check this before using the split for tax.
- **A View Bonus amount is not compared** with the withdrawal (the order asked for the destination
  only).
- **`NEEDS_REVIEW` has no manual resolve.** A short or wrong-wallet deposit stays flagged even after
  you confirm the settlement.
- **Matching runs on upload only.** After a late TXID, upload any export again.
- On Vercel a request body over 4.5 MB is refused by the platform before the 5 MB check. A
  5,000-row export is far smaller.

## Verification (worktree)

| Check                                                                                                                              | Result                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `tsc --noEmit` (root)                                                                                                              | exit 0                                                               |
| ESLint `--max-warnings 0` and Prettier on changed files                                                                            | clean                                                                |
| Admin UI, route, route-scan, confidentiality, schema-sync, parser and matcher suites                                               | passed                                                               |
| Scratch PostgreSQL 18, all migrations with `migrate deploy`, `roles.sql`, new `crypto-ledger.pg.spec.ts` and M6a `usdt.pg.spec.ts` | 2 suites, 18 passed                                                  |
| `prisma migrate diff` old schema to new                                                                                            | only the ledger table; matches the migration's Prisma part           |
| Full root Jest (two shards, `--coverage=false`)                                                                                    | 847 suites, 26,419 tests passed; 3 suites / 67 tests skipped (gated) |
| `npm run build`                                                                                                                    | exit 0; the page and both routes are dynamic                         |

The PostgreSQL run proved: the whole history applies in order; re-upload inserts nothing; an
upper-case TXID matches; `valueThb` and the sender are written to a CONFIRMED settlement without
changing its status; the three CHECKs; and `money_svc` holds no privilege on the ledger. The scratch
cluster was deleted afterwards.

## Checked against real exports (2026-12-20, structure only)

One real deposit and one real withdrawal export were read in place, outside the repo. No parser bug.
No value from them is stored here, in a test or in a fixture.

| Point                     | Deposit export                                       | Withdrawal export    |
| ------------------------- | ---------------------------------------------------- | -------------------- |
| Header on Excel row 5     | exact match                                          | exact match          |
| Banner "Transaction Type" | recognised                                           | recognised           |
| Parsed / skipped rows     | 2 / 0 (plus 2 blank, 2 note rows)                    | 0 / 0 (no data rows) |
| `Date(UTC+7)`             | `YYYY-MM-DD HH:mm:ss`                                | not observed         |
| `Status` / `Coin`         | `Success` / `USDT`                                   | not observed         |
| Cells                     | inline strings, no formulas                          | not observed         |
| Decimals                  | amount 5 and 6, fee 0, THB value 2, THB fee 0        | not observed         |
| Addresses                 | `Address` and `SourceAddress` both plain TRON Base58 | not observed         |

An independent read of the deposit cells agreed with the parser on every date and figure. Added two
synthetic tests: the status `Success` matches, and an export with no rows imports and re-matches
(also run on PostgreSQL 18: ledger spec 9 passed).

## Not verified

- **Withdrawal data rows:** the real withdrawal export had none, so its date and status text, the
  sign and decimals of `Amount`, and the address form are still assumptions. A mismatch in date or
  amount refuses the file with the row number. Check one export that holds a withdrawal.
- **Not seen in either file:** comma-grouped figures, rows without a 64-hex TXID, other coins,
  statuses other than `Success`.
- **No browser check:** it needs a signed-in admin and a database with the migration applied.
