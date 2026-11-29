# `railway-gateway` Dockerfile: pull request and CI (Stage 7)

| Field   | Value                                                                                                                                                              |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Task ID | 2026-11-29-railway-gateway-dockerfile-pr                                                                                                                           |
| Date    | 2026-11-29                                                                                                                                                         |
| From    | Claude Code (Executor)                                                                                                                                             |
| To      | Davin (owner), Antigravity (Advisor)                                                                                                                               |
| PR      | <https://github.com/ripper7375/trading-alerts-saas-public/pull/552>                                                                                                |
| Branch  | `chore/railway-gateway-dockerfile-node-24`                                                                                                                         |
| Commit  | `9ae0820a16191537fbb3d818f05c945e7dd0880f` (the change), parent `0d24cd57` (`origin/main`); head `ac8ca49e4816c0f4823e7400a6e6b6ed067a10f1` (empty, see section 6) |
| State   | **Closed.** Merged 2026-11-29 16:49Z as `7fbac9d0`; verified in production (section 10). The closed-bar cycle watch stays open                                     |

This file was not part of PR #552. It travels with the Stage 8 branch, as the handoff of PR #550 travelled
with its closeout.

## 1. PR #551 cleanup

Merged as `0d24cd57`. Worktree and branch `closeout-docs` removed. `main` in `D:\SaaS` fast-forwarded
to `0d24cd57`; nothing staged; the 52 unrelated status entries stayed. The head-move hook rewrote
`INPUTS-from-computer-2.md`, as it does on every move of `HEAD`.

## 2. Scope (10 files)

- `railway-gateway/`: `Dockerfile` (new), `.dockerignore` (new), `nixpacks.toml` (deleted),
  `railway.toml` (`builder = "DOCKERFILE"`)
- `security/security-inventory.yaml`
- `scripts/security/`: `security-inventory.test.mjs`, `security-pipeline.test.mjs`,
  `shift-left-targets.test.mjs` (no matcher or library change was needed)
- `.github/workflows/`: `nestjs-services-ci.yml` (job `railway-gateway-image`),
  `security-containers-iac.yml`

## 3. Python choice

`python:3.11.18-slim-bookworm`, digest `sha256:ef56ae98435cc40d8a27020b0b32a9941515acd5840f0fba34858bb34dd362d1`,
in a build stage; Node stage `node:24.22.3-bookworm-slim`, same digest as `operation-service`.

- The Debian Bookworm package is 3.11.2, below `python_runtime_floors.v311_min_patch` (`3.11.10`).
  No script or test reads that key (only the Node floors are evaluated), so 3.11.2 would have passed
  CI while contradicting the declared floor.
- `venv --copies` copies only the interpreter binary. The final stage therefore also takes
  `/usr/local/bin/python3.11`, `libpython3.11.so.1.0` and `/usr/local/lib/python3.11`, then runs
  `ldconfig`.
- System libraries installed: `openssl libbz2-1.0 libffi8 liblzma5 libsqlite3-0 libuuid1 zlib1g`.
  The ones for `readline`, `curses` and `dbm.gnu` are not installed; the sensor kit imports none.

## 4. Other image decisions

- Runs as `node`. `/app` is owned by root. Runtime file writes found by search: only the replay
  script, into the temporary folder. `python -m mcd_common.budget --fetch` also writes, but it is a
  manual command and needs `tiktoken`, which is not a requirement.
- Development dependencies, `src/`, `scripts/` and `sensors/` stay in the image: the operator scripts
  run inside it through `ts-node` (`docs/runbooks/deploy-stack-d-step3.md`). No prune step.
- `CMD ["node","dist/main"]`. Nixpacks ran `npm run start`, which is the same command; Node now
  receives the stop signal itself.
- No healthcheck in `railway.toml` (there was none). The `[[services]]` blocks in that file are
  unchanged.
- JSON schemas the code imports are emitted into `dist/` by the build (checked locally).

## 5. Local checks (worktree, Windows, Node 24.22.3, no Docker)

| Check                                                         | Result                                                          |
| ------------------------------------------------------------- | --------------------------------------------------------------- |
| `node --test "scripts/security/*.test.mjs"`                   | 616 passed, 0 failed (first run: 2 expected-count fails, fixed) |
| `node scripts/agents/check-operating-docs.mjs`                | 52 documents passed                                             |
| `prettier --end-of-line auto --check` on changed text files   | passed (plain `--check` flags the CRLF checkout)                |
| `npm run check:sensor-kit`                                    | passed, 45 files equal to the engine                            |
| `npx tsc --noEmit`, `npm run build`                           | exit 0                                                          |
| `npm test` with `SENSOR_PYTHON` = Python 3.11.9 venv          | 2834 passed, 396 skipped, 5 failed                              |
| The 3 failing suites with the files they read converted to LF | passed (the originals were restored byte for byte)              |
| Smoke test, throwaway PostgreSQL 18 and Redis, worker on      | `GET /api/v1/health` 200 `healthy`; no error lines              |

The route is `/api/v1/health`; the task named `/health`.

## 6. CI results on PR #552

First run, on `9ae0820a`: `Check for override changes` failed. The pull request was opened at
16:30:03 UTC and labelled at 16:30:05; that workflow reads the labels from the event that started it
and does not run on label events, so a re-run would fail the same way. An empty commit
(`ac8ca49e`, no file changes, authorised by "fix any CI failures within scope") started all checks
again with the label in place.

Cancelled run of `railway-gateway-image` on `9ae0820a`: the log shows the whole Docker build
finishing (pip installed the seven pinned wheels, `npm run build`, `compileall`, image named). It was
cancelled before any step started the container.

On `ac8ca49e`, read at 16:42:22 UTC (37 checks): 35 passed, 1 neutral (`CodeQL`), none failed,
1 still running (`Analyze (javascript-typescript)`). Passed among them: `Check for override changes`,
`Validate security policy files`, `Secrets Detection`, `railway-gateway`, `railway-gateway-image`,
`Trivy config and image scan`, `operation-service image`.

`railway-gateway-image`
(<https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46284572837/job/141414252398>),
from its log:

| What                                    | Output                                                |
| --------------------------------------- | ----------------------------------------------------- |
| `node --version`                        | `v24.22.3`                                            |
| `python --version` (also `/opt/venv`)   | `Python 3.11.18`                                      |
| Python imports, `mcd_worker.cli --help` | passed                                                |
| Operator scripts through `ts-node`      | `operator scripts load ok`                            |
| `GET /api/v1/health`, sensor worker on  | `healthy` (Redis, queue, database `up`)               |
| `docker stop -t 30`                     | the step passed, which requires container exit code 0 |

The job also asserts a non-root user. The Advisor verified the same log (reported by Davin).

## 7. Choices (approved)

The Advisor approved the four choices reported to Davin (relayed by Davin on 2026-11-29):

1. Python 3.11.18 from the official image (section 3).
2. The service runs as `node`.
3. The health route is `/api/v1/health`.
4. `operation-service-worker`: `production`, `exposure_tier: 2`, trust boundaries
   `user-data, operations, internal-queue`, no public endpoint, with the `operation-service`
   Dockerfile as its image.

Test changes that follow from item 4: the "an unconfirmed asset exists" assertion became "the worker is
listed as production"; the runtime-floor test counts one more unverified Node asset.

The Dashboard gates below are separate; what the Dashboard showed after the merge is in section 10.

## 8. Gates for Davin

### Before merge (a merge to `main` deploys `railway-gateway`)

In the Railway Dashboard, service `railway-gateway`:

1. Settings, Deploy: **Custom Start Command** empty, **Pre-deploy Command** empty or known to work in
   the new image.
2. **Healthcheck Path**: was empty when read on 2026-11-29. Recommended: `/api/v1/health`, so a build
   that never answers does not replace the running one. The route returns HTTP 200 also when it
   reports `degraded`, so this does not catch a lost database or Redis.
3. Variables (values were not read): `SENSOR_PYTHON` unset, `python` or `/opt/venv/bin/python`;
   `SENSOR_ENGINE_DIR` = `/app/sensors`; nothing overrides `PATH`. No `NIXPACKS_*` or `RAILPACK_*`
   variable is needed.
4. Pick a quiet time (market closed): the gateway receives the MT5 uploads.

### After merge (Stage 4)

1. Deployment `SUCCESS`; build log shows the Dockerfile builder and both base images.
2. Runtime log: `Gateway running on port`, no errors; `/api/v1/health` reports `healthy`.
3. With the sensor worker on, the next closed-bar cycle completes without a Python, permission or
   module error.
4. Inside the container, `node --version` is `v24.22.3` and `python --version` matches section 6.

Rollback: redeploy the previous successful deployment in the Dashboard, or revert PR #552.

## 9. Follow-ups after verification

- Update the Nixpacks statements about the gateway in `docs/runbooks/railway-services-deploy.md`,
  `docs/runbooks/deploy-stack-d-step3.md`, `.github/workflows/README.md`,
  `.claude/architecture/infrastructure.md` and `.claude/state/` (`waiting-on.md`, session entry).
- `money-service` Dockerfile, and the end of `railway.toml`/`railway.json` support on 2027-01-01.

## 10. Production verification (2026-11-29)

Final CI before the merge: no check failed; `railway-gateway-image` passed with `v24.22.3`,
`Python 3.11.18`, `/api/v1/health` healthy and a clean stop (section 6).

Reported by Davin after the merge: deployment `bbad6192` `SUCCESS`, `/api/v1/health` 200 `healthy`,
`Gateway running on port 3000`. Read by the Executor on 2026-11-30 (local time), read-only:

| What               | Seen                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------- |
| Deployment         | `bbad6192-aab0-45ac-ba30-9709d5f29e64` `SUCCESS`, commit `7fbac9d0`, 16:49:03Z to 16:50:54Z  |
| Build log          | both pinned `FROM` images, digests as in the Dockerfile; the seven pinned wheels installed   |
| Build log          | `Healthcheck succeeded`                                                                      |
| Runtime log        | Node is PID 1; `SensorsModule` initialised; `Gateway running on port 3000`; no error line    |
| Dashboard settings | Healthcheck Path `/api/v1/health`; no start or pre-deploy command listed; builder `RAILPACK` |
| Variables          | nine names, as read before the merge (values not read)                                       |
| Commit statuses    | `operation-service`, `operation-service-worker`, `pgbouncer`: watched paths not modified     |
| `money-service`    | no status and no deployment for `7fbac9d0`                                                   |

A deployment of the earlier commit `0d24cd57` started at 16:47:19Z, before the merge, and `bbad6192`
replaced it.

**Open:** the market was closed at the deploy (a Sunday), so no closed-bar cycle has run on the new image.
Watch the first one after the market opens: no Python, permission or module error, and the sensors' rows
written.
