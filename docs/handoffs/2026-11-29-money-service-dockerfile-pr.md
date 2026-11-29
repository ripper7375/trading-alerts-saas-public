# `money-service` Dockerfile: draft, pull request and production (Stage 8)

| Field   | Value                                                                                                                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Task ID | 2026-11-29-money-service-dockerfile-draft                                                                                                                                                                                             |
| Date    | 2026-11-30 (local time)                                                                                                                                                                                                               |
| From    | Claude Code (Executor)                                                                                                                                                                                                                |
| To      | Davin (owner), Antigravity (Advisor)                                                                                                                                                                                                  |
| Branch  | `chore/money-service-dockerfile-node-24`, base `7fbac9d0`, worktree `.claude/worktrees/ms-df`                                                                                                                                         |
| Commits | `33027269` gateway closeout docs; `40cf018e` `money-service` change; then the commit of this file and the state files                                                                                                                 |
| State   | **Closed.** [PR #553](https://github.com/ripper7375/trading-alerts-saas-public/pull/553) merged 2026-11-29 17:35:47Z as `3db3cea8`; deployed by Davin and verified (section 8). The first real webhook check (runbook B.4) stays open |

Sections 1 to 6 describe the work as it stood before the push, section 7 the pull request, section 8
production. The Executor's authorisation covered the branch push and the pull request only; Davin merged
and deployed. No migration was run.

## 1. PR #552 cleanup

`origin/main` was `7fbac9d0`. `main` in `D:\SaaS` fast-forwarded from `0d24cd57` with `--ff-only`;
nothing staged; the 53 status entries (52 unrelated ones and the copy of the gateway handoff) were
identical before and after, and the content hashes of the 684 files behind them did not change. The
advisor brief stays untracked. The worktree and local branch of PR #552 are removed.

## 2. Changed files

Gateway closeout (`33027269`):

- `docs/handoffs/2026-11-29-railway-gateway-dockerfile-pr.md` (final CI and production verification)
- `docs/runbooks/railway-services-deploy.md`, `docs/runbooks/deploy-stack-d-step3.md`
- `.claude/architecture/infrastructure.md`, `.claude/state/waiting-on.md`, `.claude/state/current-state.md`
- `.github/workflows/README.md` was checked and not changed: its Nixpacks sentence is general and still
  true (a root `nixpacks.toml` exists)

`money-service` (`40cf018e`):

- `money-service/Dockerfile` (new), `money-service/.dockerignore` (new), `money-service/railway.toml`
- `security/security-inventory.yaml`
- `scripts/security/security-pipeline.test.mjs`, `scripts/security/shift-left-targets.test.mjs`
  (`security-inventory.test.mjs` needed no change)
- `.github/workflows/nestjs-services-ci.yml` (job `money-service-image`),
  `.github/workflows/security-containers-iac.yml`
- `docs/runbooks/railway-services-deploy.md` (table row and a temporary first-deploy section)

Third commit: this file, `.claude/state/` (session entry, waiting-on, rotation to history).

No file under `money-service/src/`, no `package.json`, lockfile or `.env` file changed.

## 3. The image

- `node:24.22.3-bookworm-slim`, same digest as `operation-service`; `openssl` only.
- `build`: `npm ci --include=dev`, `npm run build`, `npm prune --omit=dev`. `runtime`: `package.json`,
  `node_modules`, `dist`; `NODE_ENV=production`; `USER node`; `EXPOSE 3002`; `CMD ["node","dist/main"]`.
- `.dockerignore` excludes every `.env*` except `.env.example`. The real `money-service/` folder holds a
  `.env`; applying the rules to it sends only `.env.example`.
- `railway.toml`: only `builder = "DOCKERFILE"`. The `[[services]]` blocks are unchanged; no
  healthcheck in the file.

## 4. Findings

1. **Health route:** `GET /health` (outside `/v1`) answers 200 with
   `{"status":"healthy","services":{"database":{"status":"up"}},"uptime":n}`. It also answers 200 when
   `degraded`, and it reports the database only. The global rate limiter keeps its counter in Redis for
   every request, this one included; behaviour with Redis down was not tested. The CI job therefore also
   checks the key the queue writes in Redis.
2. **Needed to start:** `WISE_PROFILE_ID` and `WISE_API_TOKEN` (`WiseConfig.onModuleInit`); both names
   exist on the Railway service. The Stripe key is read at first use.
3. **Stop signal:** Node is the first process. `main.ts` enables the shutdown hooks with
   `useProcessExit`; `otel.ts` keeps its own listener, which does not exit. Locally (signal raised
   inside the process, Windows has none) the service exited 0 in 76 ms and logged the clean database
   disconnect. A real Linux signal is tested only by the CI job.
4. **Railway gives no time to drain by default.** `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` defaults to `0`
   ([variables reference](https://docs.railway.com/variables/reference)): `SIGKILL` follows `SIGTERM` at
   once. The service has no such variable and its settings, as read, show none, so in-flight webhook work
   is cut on a redeploy. This is independent of the Dockerfile. The other services were not checked for it.
5. **Non-root:** `/app` belongs to root; a search of `src/` found no file writes.
6. **Image content:** `jest` and `ts-jest` are pruned and the generated Prisma client survives. The
   `prisma` CLI stays (peer of `@prisma/client`), and `@nestjs/cli` is listed as a runtime dependency.
7. **Environment:** the Railway variable names include neither `NODE_ENV` (the image sets it) nor `PORT`
   (Railway provides it). The public domain has no target port set: check `/health` on it after deploy.
8. **Dashboard, read 2026-11-30, read-only:** builder `RAILPACK` (the file overrides it); source `main`,
   root `/money-service`; no watch pattern, healthcheck path or start command listed. Current deployment
   `4f9325d0-3ecd-4adb-afc9-fa85d8c2e037` `SUCCESS` (created 2026-11-29 10:59Z): the rollback target.
   The pushes of PR #550 to #552 created no deployment although the service has no watch pattern, so
   automatic deploys appear to be off; none of those pushes touched `money-service/`. **Confirm in the
   Dashboard before a merge.**
9. After a merge the inventory says `railway-dockerfile`, while production keeps the Nixpacks image until
   the manual deploy.

## 5. Local checks (worktree, Windows, Node 24.22.3, no Docker)

| Check                                                       | Exit | Result                       |
| ----------------------------------------------------------- | ---- | ---------------------------- |
| `node --test "scripts/security/*.test.mjs"`                 | 0    | 616 passed, 0 failed         |
| `node scripts/agents/check-operating-docs.mjs`              | 0    | 52 documents                 |
| the same with `--tracked-only` (on the committed tree)      | 0    | 52 documents                 |
| Prettier `--end-of-line auto --check`, changed text files   | 0    | formatted                    |
| `money-service`: `npm ci`, `npx tsc --noEmit`               | 0    |                              |
| `money-service`: `npm test`                                 | 0    | 82 suites, 1312 tests passed |
| `money-service`: `npm run build`                            | 0    | `dist/main.js`               |
| Replay of the image steps, then a smoke test (below)        | 0    | passed                       |
| Both workflows and the inventory parse; `bash -n` new steps | 0    |                              |

Replay: the context filtered by `.dockerignore` (two planted `.env` files did not arrive), `npm ci`,
build, prune, a runtime folder with the three copied items, `node dist/main` with `NODE_ENV=production`
against a throwaway PostgreSQL 18 and Redis 8.4, placeholder Wise values and no payment key: `/health`
200 `healthy`, queue key present, no error line, clean stop. Everything started was stopped.

Not verified here: the Docker build and image (CI only). Git hooks did not run (the worktree has no
`.husky/_`); the checks above were run by hand.

## 6. After Davin signs off

1. Push the branch; open the pull request with the `security-override` label. The label lands after the
   pull request opens, so `Check for override changes` may fail on that first run (as on PR #552); an
   empty commit reruns it.
2. All checks green, above all `money-service-image`, before any merge.
3. Before the merge: confirm automatic deploys are off for `money-service`. The merge touches no other
   Railway watch path; Vercel rebuilds the monolith.
4. Before the deploy: the gates in the runbook's first-deploy section (start and pre-deploy command empty,
   healthcheck path, draining seconds, note the rollback deployment). Deploy at low traffic; then runbook
   B.4.

If the gateway closeout should reach `main` without waiting for the sign-off, `33027269` is a docs-only
commit that can go in its own pull request.

## 7. Pull request #553

- Sign-off: Davin, 2026-11-30 (local): push the branch and open the pull request; the three commits stay
  together; no merge, no push to `main`, no deploy.
- Head `1900a3a04eb145515fa815175cb98e1670fcb07a`, base `7fbac9d0` (`origin/main` at the push), 17 files.
- Before the push: no excluded path in the diff; a search of the added lines for infrastructure addresses,
  credentialed URLs, payment keys and personal e-mail addresses found none.
- `security-override`: added one second after the pull request opened. `Check for override changes` passed
  on its first run (log: label found), so no empty commit was needed.
- Auto-fix is on for the pull request (enabled by the app).

Final result: all 38 checks passed (the last at 17:35:36Z), among them `money-service-image`,
`money-service` (82 suites, 1312 tests), `Check for override changes`, `Validate security policy files`,
`Trivy config and image scan` and `Secrets Detection`. Merged at 17:35:47Z as `3db3cea8`.

`money-service-image`
(<https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46289633847/job/141430049792>):

| Step                                    | Result                                                                             |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| Planted `.env` and `.env.local`         | not in the build stage; `.env.example` present                                     |
| `node --version`                        | `v24.22.3`, user not root, `jest` and `ts-jest` pruned, Prisma client present      |
| Schema into the throwaway PostgreSQL    | passed                                                                             |
| `GET /health`                           | `healthy`, database `up`                                                           |
| Queue key in Redis, `docker stop -t 30` | the step passed, which requires the key, exit code 0 and the clean disconnect line |

Not covered by CI: the Railway settings of section 4, and any call to a payment provider.

## 8. Production (2026-11-29, UTC)

Reported by Davin: `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30` and healthcheck path `/health` set on the
service; deployment `6e30b8d7` `SUCCESS` on `node:24.22.3-bookworm-slim`; `/health` 200 `healthy`; no Redis
or startup error. Read by the Executor about 17:50Z, read-only:

| What                   | Seen                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Deployment             | `6e30b8d7-a3d8-4b64-933c-9659b66781e3` `SUCCESS`, commit `3db3cea8`, 17:38:59Z to 17:40:50Z                                                    |
| Automatic deploy       | none from the merge at 17:35:47Z: the first deployment of this commit started at 17:38:49Z                                                     |
| Earlier deployment     | `d66dba9b-aa90-46ec-9cc4-316eaf3c9ee8`, same commit, started 10 s before and was replaced                                                      |
| Build log              | the pinned `FROM` line, digest as in the Dockerfile; `Healthcheck succeeded`                                                                   |
| Runtime log            | `Nest application successfully started` at 17:40:45Z; no warning or error entry; no `RedisService` or `ECONNREFUSED` line in a filtered search |
| Service settings       | healthcheck path `/health`; no start or pre-deploy command listed; builder shows `RAILPACK`                                                    |
| Variables (names only) | `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` present; its value was not read                                                                          |
| Public `/health`       | 17:49:43Z: 200, `healthy`, database `up`, uptime 539 s                                                                                         |
| Commit statuses        | `operation-service`, its worker, `railway-gateway`, `pgbouncer`: watched paths not modified                                                    |
| Rollback target        | `4f9325d0-3ecd-4adb-afc9-fa85d8c2e037`, the previous (Nixpacks) deployment                                                                     |

**Open:** runbook B.4, one or two real webhook deliveries (2xx, no 5xx, no retries piling up). The app has
not launched, so there may be none before launch; the first one is also the launch-day check for a 415 from
the Brotli guard. Not observed: that a redeploy drains within the 30 seconds.
