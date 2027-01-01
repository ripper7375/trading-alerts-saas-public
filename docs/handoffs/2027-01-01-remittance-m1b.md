# Handoff: Remittance Agent Milestone 1b (fail-closed config readers, figures guard)

- **Date:** 2027-01-01. **Role:** Executor (Claude Code). **Branch:** `claude/remittance-m1b-config` (base `59fc6b999`).
- **Design:** `davintrade-remittance-agent/remittance-agent-architecture-design.md` rev 5.3 (SHA-256 `22d26cce...e4c8`):
  AD-10, §11.1 figures-guard row, §11.2, §13.1 M1b. The file is untracked (main checkout only) and its status line still
  reads PRE-DRAFT; this was built on Davin's direct M1b brief.
- **Status:** built and verified locally. In a pull request to `main`, **not merged**.
- **Effect on the live site:** none. No route, module or page uses the readers yet. No migration, no billing edit.

## What changed

| Area          | File                                                                                   |
| ------------- | -------------------------------------------------------------------------------------- |
| Web reader    | `lib/remittance/config.ts` (new)                                                       |
| money-service | `money-service/src/remittance/remittance-config.rules.ts` (new, hand-synced rules)     |
| money-service | `money-service/src/remittance/remittance-config.service.ts` + `.spec.ts` (new)         |
| Tests         | `__tests__/lib/remittance/config.test.ts`, `remittance-config-parity.test.ts` (new)    |
| Guard         | `__tests__/lib/systemconfig-figures-guard.test.ts` (Remittance `S-2` block, additions) |

Eleven keys. Only the program switch has a code default (off). Every other key is `null` until stored.
`requireRemittancePricing()` / `requirePricing()` answers 503 `REMITTANCE_PRICING_UNSET` unless price, duration and fee are all
valid. Other values answer 503 `REMITTANCE_CONFIG_UNSET`. A failed database read refuses (the switch answers off).

## Decisions taken (bounds and strict parsing approved by Davin, 2027-01-02)

1. **Bounds the design gives only as "e.g." are enforced.** Payment TTL `15..120` minutes, SLA `3600..21600` seconds, appeal
   window `3..7` business days. The design gives none for urgent grace (`1..86400` seconds) or proof retention (`1..3650`
   days). Widening one means editing the shared block in both services.
2. **Parsing is stricter than the Reseller reader.** No trimming: a stored value with a stray space or newline, a sign, an
   exponent or a leading zero is refused. The switch is on only for exactly `true`. Price takes 2 decimals, the fee 4 (the
   `DECIMAL(6,4)` column), whole-number keys none. The admin save route (M2) must write clean values.
3. **Rules in their own file.** The root Jest and CI cannot load a NestJS class, so the logic is an import-free block,
   byte-identical in both services (as the payout settings do). The service only reads rows and maps refusals to 503.
4. **No module stub.** Nothing would import it. M2 adds `remittance.module.ts` with its routes.
5. **money-service keeps key names on the server.** The 503 body has a code and a message only.
6. **Address check:** the treasury TRON address needs a valid Base58Check checksum. It has its own few lines of code, with no
   Reseller import.

## For later milestones

- The per-country `agentFeePctOverride` is **not** read here (design §13.4: timing still open). When M4 adds it, an invalid
  override must refuse, and today's pricing reader requires the global fee even if a country overrides it.
- The admin route (M2) needs key descriptions, SystemConfig history and "refuse to enable while a required key is unset".
- The guard treats any folder named `remittance*` and `/pay/local` as remittance code (Reseller folders excluded).

## Verification

| Check                                                                                | Result                              |
| ------------------------------------------------------------------------------------ | ----------------------------------- |
| Root `tsc --noEmit`                                                                  | pass                                |
| money-service `tsc --noEmit`                                                         | pass                                |
| money-service, full Jest                                                             | 1947 passed, 60 skipped             |
| Root: remittance tests + figures guard                                               | 92 of 92                            |
| Root: every test that walks the source tree (66 suites)                              | 2921 passed, 19 skipped             |
| 5 planted faults (`?? 20`, `placeholder="20.00"`, stray key, fee seed, `31` to `35`) | 7 tests failed; faults then removed |
| ESLint on the web and root test files; Prettier on changed files                     | pass (money-service is not linted)  |

**Not run:** the whole root suite (pre-push and CI run it), `next build`, the gated PostgreSQL spec.

## Before a merge

Run `.claude/protocols/merge-preflight.md` first. This code needs no migration or new environment variable of its own, but it
adds files under `money-service/src`, so expect a money-service redeploy. That needs Davin's explicit sign-off.

## Fresh worktree on Windows

`git -c core.longpaths=true worktree add` (a `seed-code` path is too long), then `pnpm install`,
`pnpm --filter @trading-alerts/types build` (else root `tsc` shows 47 false errors) and `pnpm exec jest` (`npx jest`
resolves the wrong folder here).

## Next

**M2a** per the implementation plan.
