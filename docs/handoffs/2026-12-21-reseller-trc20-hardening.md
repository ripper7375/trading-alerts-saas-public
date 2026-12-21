# Reseller hardening: real TRON checksum + Step-Up for `payoutWalletTrc20` edits (2026-12-21)

Scope: one small hardening PR, one session. **Everything is uncommitted** in the worktree
`D:\SaaS Project\wt-reseller-trc20-hardening` (branch `fix/reseller-trc20-checksum-stepup`, from
`origin/main` at `7f05457a`). No push, no commit, nothing applied to any database.

## Needs Davin's decision before anything is applied

**One new database grant.** money-service held only `SELECT` on `"ResellerProfile"`. The Step-Up spend
happens in money-service (`StepUpGuard` + Redis), so the wallet write must happen there too, which
needs:

```sql
GRANT UPDATE ("payoutWalletTrc20") ON TABLE "ResellerProfile" TO money_svc;
```

- A **column** grant on one column. No table-level UPDATE, no INSERT/DELETE, no other column
  (`payoutDetailsEncrypted`, `status`, `notes`, `registeredTronWallet`, tax fields stay monolith-only).
- Files: `prisma/roles/roles.sql` (the mirror line, after the REVOKE) and
  `prisma/migrations/20261221010000_grant_money_svc_reseller_payout_wallet/migration.sql` (guarded by
  `pg_roles`, states "NOT APPLIED by the Executor", has the exact apply, check and rollback commands).
  Same pattern as the M3/M4/M5 grant migrations. This is a migration **folder** but it changes no
  schema and touches no row.
- **Rollout order:** apply the grant first, push `main`, deploy money-service **last**. Until the grant
  is applied the endpoint fails closed with a permission error (the Step-Up token is spent, the wallet
  is unchanged). Until money-service is deployed the monolith route returns money-service's 404.
- Rollback: `REVOKE UPDATE ("payoutWalletTrc20") ON TABLE "ResellerProfile" FROM money_svc;`

If you would rather not add a grant, the alternative is a money-service endpoint that only spends the
token and writes the audit row, with the monolith writing the wallet afterwards. I did not do that: it
is two steps that can disagree (token spent, no write, or write without a recorded Step-Up), which is
weaker than one transaction.

## What changed

### 1. Real Base58Check checksum

- `lib/reseller/tron-address.ts` (new): `isValidTronAddress`, `decodeBase58`, `sha256`. Checks the
  `T` + 33 Base58 shape, decodes to exactly **25 bytes**, version byte **0x41**, and
  `checksum == first 4 bytes of SHA256(SHA256(first 21 bytes))`.
- `lib/reseller/usdt.ts`: `tronAddressSchema` is now `trim().refine(isValidTronAddress)`.
  `TRON_ADDRESS_PATTERN` keeps its `.test(value)` call shape (it is now an object, not a `RegExp`; every
  caller only calls `.test`), so all callers enforce the checksum with no edit: M6a wholesale `sourceAddress`,
  M6c `/reseller/apply` (`registeredTronWallet`), admin onboarding (`payoutAccount` for USDT), the admin
  wallet forms, the ledger import, and the Admin Overview `walletValid`.
- `money-service/src/reseller/tron-address.ts` (new): the same check on `createHash`. money-service did
  **not** validate TRC-20 addresses before this (it only reads `payoutWalletTrc20` as "is it set"), so
  nothing there changed except the new endpoint, which validates the address itself (it never trusts
  its caller).
- Test fixtures: every `T...` fixture already in the repo was checked. The made-up ones were fixed:
  `application-flow.test.ts` (`T1111...`, now `makeTronAddress(n)`), `application-scoring.test.ts`
  (`T` + 33 `a`) and the Binance TH helper's `COMPANY_WALLET`. New helper `__tests__/helpers/tron-address.ts`
  (a real Base58Check encoder) builds valid addresses. The USDT contract
  `TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t` and the two other public addresses used elsewhere were already valid.

### 2. Step-Up for the View Bonus wallet

- New money-service route `POST /v1/reseller/resellers/:id/payout-wallet`
  (`JwtAuthGuard` + `AdminGuard` + `StepUpGuard` + `@RequireStepUp(PAYOUT_STEP_UP_AUDIENCE_APPROVAL)`,
  same audience as reveal / bonus decide). Body `{ payoutWalletTrc20: string | null }`, strict, key
  required (an empty body can never mean "clear"), `''`/`null` clears. No idempotency interceptor
  (re-sending the stored value is a no-op).
- `ResellerAdminService.setPayoutWallet`: one transaction: read, compare, `update`, audit row
  `PAYOUT_WALLET_UPDATED` (`metadata: { cleared, hadPrevious }`, **no address, no code, no token**). If the audit
  insert fails the transaction rolls back, so a wallet never changes unrecorded. Same value re-sent:
  no write, no audit.
- Monolith: new `POST /api/admin/resellers/[id]/payout-wallet`
  (`requireAdmin` -> `parseJsonBody(payoutWalletUpdateSchema)` -> `forwardPrivileged`, **no local
  fallback**, like the reveal and bonus routes).
- The generic `PATCH /api/admin/resellers/[id]` `set_tron_wallets` now takes **only**
  `registeredTronWallet`. The schema is strict, so a client that still sends `payoutWalletTrc20` gets
  400 instead of a silent unprotected write. `profile-ops.ts` no longer writes that column after
  onboarding.
- Admin Overview "Edit wallets" dialog: the authenticator-code field appears **only when the View Bonus
  wallet field differs** from what is on file; editing only the inbound wallet needs no code and works
  as before. When both change, the bonus wallet goes first (a refused code then changes nothing); if the
  inbound save then fails the message says the bonus wallet _was_ saved and the page reloads.
- `route-scan.test.ts` knows the new route (35 routes).

## Deviations from the order (and why)

1. **SHA-256 is hand-written in the monolith module instead of `crypto.createHash`.** `usdt.ts` is
   imported by browser components (`overview.tsx`, `settlements.tsx`, `usdt-card.tsx`) and its header
   says "Pure: safe in the browser"; `node:crypto` would break the client bundle. Still zero new npm
   packages. It is checked against `createHash` on the two NIST vectors and on random inputs of every
   length 0..200, and a parity test runs the monolith and the money-service copies on the same samples.
   money-service uses `createHash` as ordered.
2. **A dedicated route instead of changing `PATCH`'s contract in place.** Step-Up routes in this codebase
   are POST-forwarders (`forwardPrivileged` always POSTs); folding a forwarded call into a PATCH that
   also does local writes would have made a half-protected route.
3. `registeredTronWallet` (the wallet the reseller _pays from_) stays Step-Up-free, as ordered: it only
   matches incoming transfers and cannot redirect money. It does get the checksum.
4. Onboarding (`onboardReseller`) still sets `payoutWalletTrc20` on creation for a USDT payout method.
   That is creating a profile, not editing one, and the address is checksum-checked, but it is not
   behind a Step-Up. Say if you want that too.

## Verification

- `npx tsc --noEmit` (root): **50 errors, all from the shared generated Prisma client being stale**
  (`D:\SaaS\node_modules\.prisma\non-market-client` has no `registeredTronWallet`, `ResellerApplication`,
  `BinanceThLedgerEntry`...). The only two in files I touched are `profile-ops.ts:86` (unchanged line) and
  `:184` (same `registeredTronWallet` field the old code wrote). Nothing in the new or test files. Rerun
  after `prisma generate` for a clean result; I did not regenerate into the shared `node_modules`.
- `money-service`: `npx tsc --noEmit` clean.
- ESLint on the changed root files: clean (money-service files are in the repo's eslint ignore list).
- Prettier (`--end-of-line auto`) run on the changed `.ts`/`.tsx` files only.
- Jest (root): the `reseller`, `roles-sql` and `confidentiality` patterns: 851 suites passed, 3 skipped,
  26,560 tests passed (includes `confidentiality-guard.test.ts`, `roles-sql.test.ts`,
  `reseller-schema-sync.test.ts`, `route-scan.test.ts`).
- Jest (`money-service`, `src/reseller`): 8 suites passed, 195 tests; 1 suite skipped (the PostgreSQL one).
- **Not run:** `money-service/src/reseller/reseller.pg.spec.ts` and `__tests__/lib/reseller/*.pg.spec.ts`
  need a scratch PostgreSQL. I extended `reseller.pg.spec.ts` (applies the new grant migration; asserts
  `UPDATE payoutWalletTrc20` is allowed and `UPDATE registeredTronWallet` / `notes` are 42501). Unrun,
  so treat as unverified.

New tests prove, as asked:

| Claim                                                                                                         | Where                                                                                         |
| ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Known valid TRON address passes                                                                               | `tron-address.test.ts` (USDT contract + 2 public addresses + 50 generated)                    |
| 1-character typo, same length, fails (every position)                                                         | `tron-address.test.ts`                                                                        |
| Non-0x41 prefix, wrong decoded length, `0` `O` `I` `l` fail                                                   | `tron-address.test.ts`                                                                        |
| No Step-Up token / garbage / wrong audience / other admin: rejected, nothing written                          | `reseller-payout-wallet.stepup.spec.ts` (real `StepUpGuard` + real controller + real service) |
| Valid code: wallet written + one `PAYOUT_WALLET_UPDATED` row, no address in it; token is single-use           | same                                                                                          |
| Monolith route validates, forwards the validated body, never falls back locally, PATCH can't reach the wallet | `payout-wallet-route.test.ts`                                                                 |
| The route can't be added without a Step-Up                                                                    | `reseller-admin.controller.spec.ts` (metadata table, now 6 routes)                            |

## Follow-ups (not done)

- **Existing stored wallets were never checksum-checked.** Already-saved `payoutWalletTrc20` /
  `registeredTronWallet` values with a bad checksum are not touched. A read-only script over the
  production rows (Davin runs it) would find them before the first USDT bonus is paid.
- The DB `CHECK` on those two columns is still the shape regex (a Base58Check in SQL is not worth it).
- Worktree note: `node_modules` and `money-service/node_modules` here are **junctions** to `D:\SaaS`.
  Remove them with `cmd /c rmdir "<path>"` (never a recursive delete) before removing the worktree. The
  checkout is sparse (no `seed-code/`, which breaks on Windows with "Filename too long").
