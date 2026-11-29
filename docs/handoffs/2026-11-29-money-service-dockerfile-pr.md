# `money-service` Dockerfile: draft and local verification (Stage 8, not pushed)

| Field   | Value                                                                                                                 |
| ------- | --------------------------------------------------------------------------------------------------------------------- |
| Task ID | 2026-11-29-money-service-dockerfile-draft                                                                             |
| Date    | 2026-11-30 (local time)                                                                                               |
| From    | Claude Code (Executor)                                                                                                |
| To      | Davin (owner), Antigravity (Advisor)                                                                                  |
| Branch  | `chore/money-service-dockerfile-node-24`, base `7fbac9d0`, worktree `.claude/worktrees/ms-df`                         |
| Commits | `33027269` gateway closeout docs; `40cf018e` `money-service` change; then the commit of this file and the state files |
| State   | **Stopped before the push. Needs Davin's sign-off** (payments service, rule 5, runbook A.6)                           |

Nothing was pushed, no pull request exists, nothing was deployed and no migration was run.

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
