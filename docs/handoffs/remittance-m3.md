# Handoff: Remittance Agent Milestone 3 (agents, wallet ledger, top-ups, withdrawals, treasury import)

- **Date:** 2027-01-02. **Role:** Executor (Claude Code). **Branch:** `claude/remittance-m3` (base `96dfc526c`),
  worktree `.claude/worktrees/remittance-m3`.
- **Design:** `davintrade-remittance-agent/remittance-agent-architecture-design.md` rev 5.3 (§6, §7, §10.2-10.5, §11.1,
  §11.3, §13.1 M3). **D-3 and D-5 approved by Davin 2027-01-01.**
- **Status:** built and verified locally; in a Draft pull request, **not merged**. **No migration is applied** to
  staging or production.
- **Approved by Davin 2027-01-02:** every money and auth choice and addition below, and deferring the
  `LOCKED_DEPOSIT_ALLOCATE` / `MANUAL_ADJUSTMENT` routes.

## Do not merge yet

Merging deploys both the web app and money-service. Preflight, 2027-01-02:
`scripts/ci/deploy-requirements.mjs` says **DO NOT MERGE**.

1. **Apply `20270102030000_grant_money_svc_remittance_treasury`** on its own, from this branch (the two commands are
   in its header).
2. **Set `REMITTANCE_DETAILS_ENCRYPTION_KEY` on money-service** (64 hex, `openssl rand -hex 32`, its own key; keep a
   backup: without it the stored account numbers cannot be read). **Checked 2027-01-02: not set** (Railway variable
   names only). Then tick its line in the pull request.
3. `R2_REMITTANCE_BUCKET` / `_ACCESS_KEY_ID` / `_SECRET_ACCESS_KEY` stay unset on purpose until M4b: nothing outside
   the tests calls the store.
4. The M1a tables, which account deletion now reads, are in production: the merge gate on
   [PR #753](https://github.com/ripper7375/trading-alerts-saas-public/pull/753) read production's migration table and
   passed with all three M1a migrations.
5. money-service deploys on merge, so the merge needs Davin's explicit sign-off.

## What changed

| Area           | Files                                                                                                            |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| Grant          | migration `20270102030000` (`SELECT, INSERT` on the treasury ledger), `prisma/roles/roles.sql`, its test         |
| Mirror         | `money-service/prisma/schema.prisma`: `RemittanceTreasuryLedgerEntry`, `SystemConfigHistory`                     |
| Step-up (D-5)  | audiences `money-service:remittance-admin` and `:remittance-agent` in both services                              |
| money-service  | `src/remittance/`: module, two controllers, agent guard, ledger, agent / config / top-up / withdrawal / treasury |
| Web routes     | `app/api/admin/remittance/**` (14 files, all in `ADMIN_API_ROUTES`), `app/api/remittance/agent/**` (4)           |
| Web libraries  | `lib/remittance/`: `agent-access`, `account-guard`, `proxy`, `tron-address`; `lib/storage/r2.ts` third store     |
| Deletion (D-3) | `deletion-request` and `deletion-confirm`; confirm now reads the body once and forwards exactly what it checked  |

## Money and auth choices (the design did not settle these; approved 2027-01-02)

1. **Withdrawals are float only, up to the whole available float** ("excess" read as "not reserved"). Releasing the
   locked deposit after a termination (`CLAWBACK_RELEASE`) is **not built**: it needs the dispute checks of M5. Until
   then a terminated agent with a deposit cannot be paid out in the app, and cannot delete the account.
2. **`mark-paid` also requires an ACTIVE account** (as ordered). If an account is banned after the transfer was already
   sent, leave the withdrawal `APPROVED`; do **not** reject it, which would return the float to the wallet.
3. **The agent guard passes only `ACTIVE` agents** (not `TERMINATING`).
4. **USDT is TRC-20 only** (the treasury has a TRON address). **Direct Thai bank top-ups are refused** (no setting holds
   a destination).
5. A TRON top-up needs **19 confirmations** and a `CLEAN` KYT result; `FLAGGED` holds it and credits nothing.
6. An admin **cannot decide about their own** agent account (403 `REMITTANCE_SELF_APPROVAL`).
7. Deleting customers with a proof in progress answers 409 **`REMITTANCE_ORDER_IN_PROGRESS`**.
8. The treasury import takes **JSON rows, 200 a request** (the 100 KB body limit). Parsing the export file is the UI's
   job (M4c). A row's match status is set at insert and never changes (no `UPDATE` grant).
9. The encryption helper exists only in money-service: the web app never encrypts or decrypts these values.
10. Both fees must be stated, also when zero: `transferFeeUsd` at top-up confirm, `feeUsdt` at mark-paid (the figures
    guard forbids an assumed figure).

## Not built

- Admin routes for `LOCKED_DEPOSIT_ALLOCATE` and `MANUAL_ADJUSTMENT` (the ledger types exist; no route yet, so a wrong
  allocation at top-up confirm cannot be corrected in the app).
- Agent availability, queue and wallet reads (M4a); daily reconciliation cron (`ledgerDrift` is ready for it).
- `agentFeePctOverride` is validated (10 to 20) and stored, but no pricing reader applies it (design §13.4).
- KYC document upload to R2; the generated API client was not regenerated.
- The deletion guard is in the web app only, like the Reseller one: operation-service's own endpoints and its 24 h
  worker do not check.

## For M4a

- On confirmed deletion, cancel the user's `WAITING_PAYMENT` order: `EXPIRED`, `HELD -> RELEASED`, `ORDER_RELEASE_TTL`,
  reverse the queue deltas.
- `postLedger` is the only writer of the three bucket columns. Take the queue and order locks first, then `lockWallet`,
  before inserting anything that references the agent.

## Verification

| Check                                                                           | Result                                   |
| ------------------------------------------------------------------------------- | ---------------------------------------- |
| Root Jest, whole suite, `TZ=UTC`                                                | 32,490 passed, 107 skipped (gated)       |
| Root `tsc --noEmit`                                                             | pass                                     |
| Root ESLint                                                                     | 0 errors, 1 warning in an untouched file |
| `next build`                                                                    | pass                                     |
| money-service Jest, whole suite                                                 | 1,995 passed, 70 skipped (gated)         |
| money-service `tsc --noEmit`, `nest build`                                      | pass                                     |
| All 79 migrations on an empty scratch PostgreSQL 18 (`migrate deploy`)          | applied                                  |
| `remittance-money.pg.spec.ts`: the real services as `money_svc`                 | 10 of 10                                 |
| `remittance-migration.pg.spec.ts` (treasury expectation now: read and add only) | 14 of 14                                 |

`next build` and ESLint ran before the last fixes, which touched only money-service and one schema comment.
**Not run:** PostgreSQL 15 (CI), any call against a deployed service.

## Working in this worktree (Windows)

Use `pnpm exec` (`npx` resolves the wrong folder). In money-service, delete `tsconfig.tsbuildinfo` after
`tsc --noEmit`, or `nest build` succeeds and writes nothing.
