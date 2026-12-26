---
type: Handoff
status: active
updated_at: 2026-11-29
---

# Handoff: supply-chain hardening Wave 2 (NestJS services) / merged and deployed

**Current state is under "After the merge" at the end.** The sections before it record the pre-merge review.

Date: 2026-11-29, Asia/Bangkok (the file name keeps the date the task specified)
From / to: Claude Code (Executor) to Davin and Advisor
Task / order: Wave 2 task pasted by Davin; Rule 5 sign-off given on 2026-11-28 for code and config changes to
`operation-service/`, `railway-gateway/`, `money-service/` and the NestJS CI workflow. On 2026-11-29 Davin
authorized the npm 9 check, a commit on a feature branch and a pull request to `main`. Merging, pushing to
`main` and deploying are **not** authorized. Previous wave: [Wave 0/1](2026-11-28-supply-chain-wave0-wave1.md).
Phase/session: unchanged (ad-hoc)
Source: `D:\SaaS Project\trading-alerts-saas-public`, branch `main`, HEAD = `origin/main` =
`6827b0e5027a5e907970621167229e09ea8d9a87`; Node v24.22.3, npm 11.19.1. The tree already held many unrelated
dirty and untracked files at entry; none was in the three service folders or `.github/`. They are untouched.
Committed from a separate clean worktree on branch `claude/supply-chain-wave2-nestjs`, off the same SHA.
Review snapshot: the nine paths under "Changed and verified" (6 modified: 19 insertions, 11 deletions; 3 new)
plus this handoff.
Status: completed (deployed); first real webhook delivery still to be observed

## Needs from Davin

None. The first real webhook delivery after launch closes runbook B.4.

## Changed and verified

Behaviour: in all three services `npm ci` / `npm install` no longer runs any dependency or lifecycle script, and
`npm run build` generates the Prisma client itself. Railway installs strictly from the lockfile for
`operation-service` and `railway-gateway` (`money-service` already did).

| Path                                       | Change                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| `operation-service/.npmrc` (new)           | `ignore-scripts=true` plus a comment                                                            |
| `railway-gateway/.npmrc` (new)             | same                                                                                            |
| `money-service/.npmrc` (new)               | same                                                                                            |
| `operation-service/package.json`           | `prebuild` removed; `build` = types build, then `prisma:generate`, then `nest build`            |
| `railway-gateway/package.json`             | `build` = `npm run prisma:generate && nest build`                                               |
| `money-service/package.json`               | same                                                                                            |
| `operation-service/nixpacks.toml`          | install: `npm ci --include=dev`                                                                 |
| `railway-gateway/nixpacks.toml`            | first install command: `npm ci --include=dev` (Python venv lines unchanged)                     |
| `.github/workflows/nestjs-services-ci.yml` | `Generate Prisma client` step after `npm ci` in all three jobs; stale postinstall comments gone |

Decisions:

- `prebuild` was removed: under `ignore-scripts` it never runs, so keeping it would only mislead. Its step is
  now written into `build`.
- `postinstall: prisma generate` was kept in all three. It is inert while `.npmrc` applies and is a fallback if
  scripts are ever enabled. Remove it later if a dead entry is unwanted.
- **No `money-service/nixpacks.toml` was added**, and `railway.toml` is unchanged. The build log of deploy
  `4d991c9f` (2026-11-20) shows Nixpacks' default install is already `npm ci`, with devDependencies installed
  (980 packages, the full lockfile; `nest build` succeeded). Service variables were not listed, so this rests on
  the log. If `NODE_ENV=production` or `NPM_CONFIG_PRODUCTION=true` ever reaches that install phase, npm omits
  devDependencies and the build fails; that was already true before this change.

### Dry run before editing (stop condition not triggered)

Clean copy of HEAD outside the repository. In all three services `npm ci --ignore-scripts`,
`npm run prisma:generate`, `npx tsc --noEmit` and `npm run build` exited 0; no client existed after `ci`, and
`generate` produced it (Prisma 7.10.1). The Prisma client with the `PrismaPg` adapter loaded in all three (the
only error was the expected "cannot reach database server" against a closed local port), and `msgpackr-extract`
loaded. The lockfiles carry the linux-x64 binaries.

Packages with `hasInstallScript` differ from the task's list: `operation-service` and `money-service` have
`@prisma/engines`, `prisma`, `msgpackr-extract`, `protobufjs`, `unrs-resolver`, plus `@scarf/scarf@1.4.0` and the
optional `fsevents`. `railway-gateway` has **no** `protobufjs` or `unrs-resolver`.

### Verification of the edited tree

Main checkout (`<service>` = each of the three):

| Command                                 | Cwd                 | Exit | Result                                      |
| --------------------------------------- | ------------------- | ---- | ------------------------------------------- |
| `npm ci --ignore-scripts`               | `<service>`         | 0    | no generated client afterwards              |
| `npm run prisma:generate`               | `<service>`         | 0    | client generated                            |
| `npm run build --prefix packages/types` | `operation-service` | 0    |                                             |
| `npx tsc --noEmit`                      | `<service>`         | 0    |                                             |
| `npm test -- --ci`                      | `operation-service` | 1    | 5 suites crashed (note A); 888 tests passed |
| `npm test -- --ci --maxWorkers=2`       | `operation-service` | 0    | 70 suites + 1 skipped; 960 passed, 8 skip   |
| `npm test -- --ci`                      | `money-service`     | 1    | 2 suites crashed (note A); 1249 passed      |
| `npm test -- --ci --maxWorkers=2`       | `money-service`     | 0    | 82 suites; 1312 passed                      |
| `npm test -- --ci`                      | `railway-gateway`   | 1    | 5 tests failed in 3 suites (note B)         |
| `npm run test:e2e -- --ci`              | `railway-gateway`   | 0    | 8 suites; 162 passed                        |
| `npm run check:sensor-kit`              | `railway-gateway`   | 0    |                                             |
| `npm run build`                         | `<service>`         | 0    |                                             |

Clean LF copy of the edited `railway-gateway`:

| Command                    | Cwd                    | Exit | Result                                           |
| -------------------------- | ---------------------- | ---- | ------------------------------------------------ |
| `npm ci --ignore-scripts`  | copy `railway-gateway` | 0    |                                                  |
| `npm run prisma:generate`  | copy `railway-gateway` | 0    |                                                  |
| `npx tsc --noEmit`         | copy `railway-gateway` | 0    |                                                  |
| `npm test -- --ci`         | copy `railway-gateway` | 0    | 71 suites + 11 skipped; 2839 passed, 396 skip    |
| `npm run test:e2e -- --ci` | copy `railway-gateway` | 0    | 162 passed (Python `yaml`, `jsonschema` present) |
| `npm run check:sensor-kit` | copy `railway-gateway` | 0    |                                                  |
| `npm run build`            | copy `railway-gateway` | 0    |                                                  |

Railway-like sequence on a clean LF copy, using only `.npmrc` (no `--ignore-scripts` flag, empty user npmrc):

| Service             | Install                    | `NODE_ENV`    | Then                | Client before / after build | `dist/main.js` |
| ------------------- | -------------------------- | ------------- | ------------------- | --------------------------- | -------------- |
| `operation-service` | `npm ci --include=dev` (0) | `production`  | `npm run build` (0) | absent / present            | present        |
| `railway-gateway`   | `npm ci --include=dev` (0) | `production`  | `npm run build` (0) | absent / present            | present        |
| `money-service`     | `npm ci` (0)               | `development` | `npm run build` (0) | absent / present            | present        |

In each service `npm config get ignore-scripts` returns `true` inside the folder and `false` outside it, with an
empty user config. So the repository's `.npmrc` is what takes effect, not this machine's global setting.

Also: `node --test scripts/security/shift-left-*.test.mjs` (repo root) 47/47, exit 0.

npm 9 (Railway's major): npm 9.9.4 through `npx --yes npm@9`, Node v24.22.3, Windows, clean LF copy.

| Command                                        | Cwd                      | `NODE_ENV`   | Exit | Lockfile  | devDependencies |
| ---------------------------------------------- | ------------------------ | ------------ | ---- | --------- | --------------- |
| `npx npm@9 ci --include=dev --ignore-scripts`  | copy `operation-service` | `production` | 0    | unchanged | installed       |
| `npx npm@9 ci --include=dev --ignore-scripts`  | copy `railway-gateway`   | `production` | 0    | unchanged | installed       |
| `npx npm@9 ci` (`.npmrc` alone blocks scripts) | copy `money-service`     | unset        | 0    | unchanged | installed       |

Note A: `Jest worker ran out of memory and crashed`, plus one `UNKNOWN: unknown error, read` while loading a
module. No assertion failed. The same suites passed with `--maxWorkers=2` on the same tree.

Note B: `sensors-synthesis-rows`, `sensors-disabled-consumes-nothing` and `sensors-replay` expect LF files, and
this checkout is CRLF (`core.autocrlf=true`). The same failures appeared before any edit and disappear in the LF
copy. Pre-existing and local only.

## Review findings

No defect found in the change. No separate or independent review was run.

## Unconfirmed / found

- **npm 9 was checked on Windows only.** Railway's exact `npm-9_x` patch release is not known. For
  `operation-service` and `railway-gateway`, `npm ci` is new on Railway; if it fails there, the build fails and
  the previous deployment keeps serving.
- **Nothing was run on Linux locally** (Docker daemon off, no Linux Node in WSL). The pull request's CI is the
  first Linux run, with npm 11, not npm 9; read its checks, which are not recorded here.
- `operation-service-worker` builds from `operation-service` (`npm install --include=dev`, `prebuild`). Its last
  deploy seen was 2026-10-19, still Prisma 7.9.1. Its `build` would still work through `npm run build`, but any
  Railway build or install command override on it was not checked.
- Documents disagree: the [deploy runbook](../runbooks/railway-services-deploy.md) section B says every push
  redeploys all three services; [infrastructure.md](../../.claude/architecture/infrastructure.md) (2026-11-21)
  says `money-service` is deployed by hand and the other two have Watch Paths. Reported, not changed.
- The [verification checklist](../../.claude/protocols/verification-checklist.md) NestJS test baselines are
  outdated.
- The two `nixpacks.toml` edits also trigger `security-containers-iac.yml` (informative Trivy scan).
- Side effect: `node_modules` and build output of the three services in the main checkout were reinstalled and
  rebuilt. The main checkout also still holds the same nine changes uncommitted; syncing it after a merge needs
  care.
- The temporary clean copy `D:\w2sc` (outside the repository, with `node_modules`) is still on disk: this
  session's delete command was blocked. It can be deleted by hand.
- Production state: nothing deployed, no migration, no variable or flag changed. Railway was only read
  (deployment lists and build logs).

## Railway pre-push gates ([runbook](../runbooks/railway-services-deploy.md) section A)

| Gate | Owner | What                                                                                         | State                                                                 |
| ---- | ----- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| A.1  | Agent | Only the intended commits                                                                    | Branch holds the nine paths and this handoff only                     |
| A.2  | Agent | `engines.node` is `24.x`                                                                     | Not changed by this work                                              |
| A.3  | Davin | No `NIXPACKS_NODE_VERSION` / `RAILPACK_NODE_VERSION` override on any service                 | Open (log of 2026-11-20 showed `nodejs_24`)                           |
| A.4  | Davin | Which services may deploy with this push; whether to hold `money-service`                    | Open                                                                  |
| A.5  | Agent | Build and tests pass on Node 24                                                              | Done locally (v24.22.3), with notes A and B                           |
| A.6  | Davin | Explicit `money-service` sign-off **before the push** (the 2026-11-28 sign-off covers edits) | Open                                                                  |
| A.7  | Davin | Production database matches the code                                                         | No migration here; the migration check is expected to stay at `24/25` |
| A.8  | Davin | Outbox publisher                                                                             | No event type or payload change                                       |

After the push (B): confirm Node 24 in each build log, that install shows `npm ci`, that each deployment reaches
Active with a passing health check, and the gateway's Python venv step. B.4, `money-service`: push at low
traffic and watch webhook logs (2xx, no 5xx, no piling retries); the app has not launched, so there may be no
real delivery, and that should be reported instead of waited for.

## Next action and ownership

Davin and Advisor review the pull request. The Executor merges only when told. Rollback after a merge is a
revert of that merge. Shared state files were not updated; ownership of these paths stays with this session
until acknowledged.

## After the merge (2026-11-29)

Davin approved all three services to deploy, cleared gate A.3 (no Node version override on any of the four
services) and confirmed `operation-service-worker` is not connected to GitHub auto-deploy. Pull request 547 was
merged at 10:42:12 UTC as `5dde9d779303cf521e8685216def3d65b8cc95fc` with all 50 checks successful. The remote
and local feature branches and the worktree are gone; the main checkout was fast-forwarded to the merge.

| Service                    | Deployment | Result                                                                   |
| -------------------------- | ---------- | ------------------------------------------------------------------------ |
| `operation-service`        | `31d2e912` | Success, online; `nodejs-24.10.0`, npm 9.9.4; `/health` 200, database up |
| `railway-gateway`          | `829a3122` | Success, online; `nodejs_24`, `npm-9_x`; `/api/v1/health` 200, all up    |
| `money-service`            | `4f9325d0` | Success, online; `nodejs-24.10.0`, npm 9.9.4; `/health` 200, database up |
| `operation-service-worker` | `2baaccba` | Unchanged (2026-10-19)                                                   |

- Both new build logs show `npm ci --include=dev`, then `npm run build` running `prisma generate` (7.10.1). The
  gateway log also shows `/opt/venv` created with Python 3.11 and the pip packages installed. The gateway's exact
  Node patch was not found in its log. The logs were filtered for these lines, not read in full.
- Error-level runtime lines of both new deployments: only npm's warning
  ``config production Use `--omit=dev` instead``.
- `pgbouncer`: no deployment needed. Vercel production also built from the merge and succeeded.
- `money-service` was deployed by hand by Davin (10:59:49 UTC, success 11:01:53). Its build log shows the default
  `npm ci` (980 packages), then `npm run build` running `prisma generate`; the application started and mapped the
  webhook routes. Its only error-level line is the same npm warning.
- B.4: no webhook delivery was in the HTTP log when checked at about 11:05 UTC (the only request was the health
  check). The app has not launched, so this was not waited for. The launch-day 415 check stays open.
- The Node 24 item in `waiting-on.md` was not updated: that file holds other uncommitted edits.
- This section is not committed.
