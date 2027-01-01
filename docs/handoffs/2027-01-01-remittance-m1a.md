# Handoff: Remittance Agent Milestone 1a (tables, grants, seed, mirror)

- **Date:** 2027-01-01. **Role:** Executor (Claude Code). **Branch:** `claude/remittance-m1a-schema` (base `872d7847e`).
- **Design:** `davintrade-remittance-agent/remittance-agent-architecture-design.md` rev 5.2 (SHA-256 `755391b1...bc65`),
  Milestone M1a only. **Approved by Davin 2027-01-01 with the six changes below.**
- **Status:** built and verified locally. **No migration is applied** to staging or production.
- **Effect on the live site:** none. No code reads these tables, and the program switch does not exist yet, which means off.

## What changed

| Area        | File                                                                                                                 |
| ----------- | -------------------------------------------------------------------------------------------------------------------- |
| Schema      | `prisma/non-market-data/schema.prisma`: 16 new models, nothing existing edited                                       |
| Migration 1 | `20270102000000_add_remittance_tables`: tables, CHECKs, 6 unique indexes, 4 guard functions, 6 triggers              |
| Migration 2 | `20270102010000_grant_money_svc_remittance`: 15 tables, never DELETE                                                 |
| Migration 3 | `20270102020000_seed_remittance_defaults`: price `20.00`, duration `30`. **The fee is not seeded**                   |
| Mirror      | `money-service/prisma/schema.prisma`: 15 models, identical                                                           |
| Role script | `prisma/roles/roles.sql`, `__tests__/prisma/roles-sql.test.ts`                                                       |
| Tests (new) | `__tests__/lib/remittance/remittance-schema-sync.test.ts`, `remittance-migration.pg.spec.ts` (gated, needs local PG) |

## The six approved changes

1. **One transfer, one credit.** USDT needs a `network` and nothing else may have one; references are compared without regard to letter
   case and may hold no spaces. The same rules hold for the treasury table.
2. **Credited amounts are sealed** once a top-up is `CONFIRMED`: net, both allocations, fee, variance, local amount, rate and KYT result.
3. **Every status and type column has a CHECK.** A test compares each CHECK with the values listed in the schema.
4. **Order rules.** `URGENT_DISPUTE` may go to `DISPUTED`; `AUTO_VERIFY` needs no person; a new row must start `WAITING_PAYMENT`, `HELD` and unconfirmed.
5. **Treasury ledger: no grant and no mirror.** Milestone 3 brings both with the import.
6. **`provisionalHours` is gone.** D-6 replaced it with the appeal deadline.

## Differences from rev 5.2, for Antigravity to fold in

- **A hole in the design's own CHECK is closed.** A CHECK whose result is NULL passes, so an order could be `CONFIRMED` with no
  `confirmedByType`. It must now be present.
- **Foreign keys inside the domain.** The design draws the links but names no keys. They are real, `ON DELETE RESTRICT`, as in the Reseller tables. Ids of
  `User`, `Subscription` and `Payment` stay plain. Adding a ledger entry or an order therefore takes a share lock on the agent row, which fits the lock order
  (`Wallet` before `Agent`); Milestone 4a's concurrency test should include it.
- **`railCode` has no CHECK on purpose:** a country's rails live in `railRulesJson`.
- **Value lists taken from rev 4**, because rev 5.2 gives none: `reviewType`, `decision`, `raisedByRole`, `matchStatus`, `actorRole`.
- **`uniqueCodeOffset` is sealed** with the rest of the quote.
- **Defaults exist only** on starting statuses, on/off flags, counters and the queue weight (`1`).
- All names given in §10.3 are kept.

## Verification

| Check                                                                                                     | Result                                         |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Full history (78 migrations) on an empty PostgreSQL 18, with and without the `money_svc` role             | applied                                        |
| Database rules (`remittance-migration.pg.spec.ts`)                                                        | 14 of 14                                       |
| Live tables against `schema.prisma`                                                                       | no difference in the new tables                |
| `prisma db execute`, one file at a time, as in production                                                 | 3 of 3                                         |
| Rollback text in the header                                                                               | removes every table and function               |
| Seed run again after an admin changed the price                                                           | the admin's price stays                        |
| `roles.sql` run in full                                                                                   | same grants as the migration, none on treasury |
| 10 deliberate breaks of the SQL, grants, seed, mirror and schema                                          | all caught by the file tests                   |
| Every root test that reads the schema, migrations or roles; figures guard; CI script tests; `tsc`; ESLint | pass                                           |

**Not run:** the full root suite, money-service's own suite, and PostgreSQL 15. CI runs all three on the pull request.

## Before the merge (Davin)

Open the pull request as a Draft titled "MIGRATE FIRST". From its branch, apply each migration on its own, in this order, then merge.
The merge redeploys money-service, because its schema file changes, so it needs Davin's explicit sign-off.

1. `20270102000000_add_remittance_tables`
2. `20270102010000_grant_money_svc_remittance`
3. `20270102020000_seed_remittance_defaults`

The two commands for each are in its header. Never a bare `migrate deploy`.

## Next

**M1b:** the fail-closed config readers in both services and the remittance block of the figures guard. The readers must check the range and, for the
duration, a whole number: the existing money-service pattern uses `parseFloat`, which reads `20abc` as 20.
