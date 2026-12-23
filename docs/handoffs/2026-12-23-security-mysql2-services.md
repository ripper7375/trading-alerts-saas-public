# Handoff: mysql2 advisory in the three NestJS services (2026-12-23)

**Advisory:** `GHSA-f763-mv98-7rv9` (high; vulnerable `<= 3.24.6`, patched `>= 3.25.0`). Root was fixed in PR 636.

**State:** committed on branch `fix/security-mysql2-services` (from `origin/main` `4f61cb52`), worktree
`.claude/worktrees/mysql2-services`, and offered as a draft PR (approved by Davin for commit, push and draft PR only).
Not merged, not deployed, no migration.

## Cause and fix

The only parent in each service is `prisma@7.10.1`, which pins `mysql2` to exactly `3.24.4`. No 7.x release newer than
7.10.1 is published as stable, and no `mysql2` override existed, so a lockfile-only lift was not possible. Each service
`package.json` gets one line, `overrides.mysql2: ^3.27.0`. The reason is recorded in
`.claude/rules/security-overrides.md`.

No file under `src/` or `railway-gateway/scripts/` imports `mysql2`; it arrives through the Prisma package only.

## Versions (identical in all three services)

| Package              | Before | After   |
| -------------------- | ------ | ------- |
| `mysql2`             | 3.24.4 | 3.27.0  |
| `sql-escaper`        | 1.5.2  | 1.10.5  |
| `named-placeholders` | 1.1.6  | removed |

## Lockfile diff

In each `package-lock.json` only the three entries above differ (compared entry by entry against `HEAD`).
`mysql2` also raises its ranges for `lru.min` (`^1.1.5`) and `sql-escaper` (`^1.10.0`).

`npm install --package-lock-only` also dropped a `devOptional` flag on `cross-spawn` in `money-service` and
`operation-service`. A control run without the override did the same, so it is unrelated; the line was restored by hand.
`npm ci` accepts the restored lockfiles.

## Exit codes

Local Node 24.22.3 and npm 11.19.1 (the images use Node 24.24.0).

| Step                                      | money-service | operation-service | railway-gateway |
| ----------------------------------------- | ------------- | ----------------- | --------------- |
| `npm ci`                                  | 0             | 0                 | 0               |
| `npm audit --omit=dev --audit-level=high` | 1             | 1                 | 0               |
| `npx prisma generate`                     | 0             | 0                 | 0               |
| `npm run build`                           | 0             | 0                 | 0               |
| `npm test`                                | 0             | 0                 | 0               |
| Test suites passed / skipped              | 93 / 2        | 83 / 1            | 69 / 13         |
| Tests passed / skipped                    | 1785 / 53     | 1381 / 8          | 2747 / 488      |

`node scripts/agents/check-operating-docs.mjs`: exit 0.

## Audit

`GHSA-f763-mv98-7rv9` no longer appears in any of the three reports. The exit 1 results come from other advisories that
are also reported on the unchanged `HEAD` lockfiles. This repository is public, so they are counted here and not named
(the same rule as the CI services audit).

| Vulnerable packages (high / moderate) | money-service | operation-service | railway-gateway |
| ------------------------------------- | ------------- | ----------------- | --------------- |
| Before                                | 3 / 10        | 8 / 10            | 2 / 9           |
| After                                 | 1 / 10        | 6 / 10            | 0 / 9           |

To list them: run the audit command in the service folder.

## Before merge

- Open the PR with the label `security-override`. `check-overrides.yml` watches only the root `package.json` and
  `security/`, so it does not check these three manifests: review the override lines by eye.
- All three image jobs (_money-service-image_, _operation-service-image_, _railway-gateway-image_) must pass.
  They were not run locally.
- **Davin must sign off on the `money-service` runtime change before merge**
  (`docs/runbooks/railway-services-deploy.md` A.6). The general approval of this task does not cover it.
- Merging deploys `operation-service`, `operation-service-worker` and `railway-gateway` through their watch paths;
  `money-service` waits for Davin to start it. Confirm in the Railway dashboard that it is still on manual deploys.
- No Prisma migration and no event or payload change is part of this work.

## Later

Remove the three overrides when Prisma pins `mysql2 >= 3.25.0`.
