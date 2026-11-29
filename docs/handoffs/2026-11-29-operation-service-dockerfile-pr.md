# `operation-service` Dockerfile pilot: pull request and CI (Stages 1-2)

| Field   | Value                                                                                               |
| ------- | --------------------------------------------------------------------------------------------------- |
| Task ID | 2026-11-29-operation-service-dockerfile-pr                                                          |
| Date    | 2026-11-29                                                                                          |
| From    | Claude Code (Executor)                                                                              |
| To      | Davin (owner), Antigravity (Advisor)                                                                |
| PR      | <https://github.com/ripper7375/trading-alerts-saas-public/pull/550> (merged 2026-11-29)             |
| Branch  | `chore/operation-service-dockerfile-node-24`                                                        |
| Commit  | `405da37ab02421ca9546e9e0254d73fffa86b8c7`, parent `f0bf6c70` (`origin/main` at the time)           |
| State   | **Closed.** Merged as `c86e8091`; `operation-service` and worker verified in production (section 9) |

This file was outside the 18 paths of PR #550. A separate docs-only pull request carries it, with the
runbook and state updates of the closeout (7 files, authorised by Davin on 2026-11-29).

## 1. Scope check

`git diff --name-only origin/main..HEAD` on the branch gave 18 paths, equal to the authorised list
(compared with `diff` against that list; GitHub also reports 18 changed files).

- `operation-service/`: `Dockerfile` (new), `.dockerignore` (new), `nixpacks.toml` (deleted),
  `railway.toml`, `railway.json`
- `security/security-inventory.yaml`
- `scripts/security/`: `security-pipeline-matchers.mjs`, `security-pipeline-policy.mjs`,
  `security-pipeline-run.mjs`, `security-pipeline-lib.mjs`, `security-inventory.test.mjs`,
  `security-pipeline.test.mjs`, `shift-left-targets.test.mjs`
- `.github/workflows/`: `security-containers-iac.yml`, `nestjs-services-ci.yml`
- `docs/runbooks/railway-services-deploy.md`, `.claude/architecture/infrastructure.md`,
  `.claude/state/waiting-on.md`

## 2. Entry criteria

`D:\SaaS`, branch `main`, `git fetch origin`, `HEAD` = `origin/main` = `f0bf6c70`, nothing staged,
70 status entries (18 from this task, 52 unrelated). `git status --porcelain` of the main checkout was
identical before and after the branch was created and staged. The advisor brief was not staged.

## 3. Local checks (in the worktree, on the tree that was committed)

| Command                                                        | Exit | Result                          |
| -------------------------------------------------------------- | ---- | ------------------------------- |
| `node --test "scripts/security/*.test.mjs"` (Node 24.22.3)     | 0    | 616 passed, 0 failed, 0 skipped |
| `node scripts/agents/check-operating-docs.mjs`                 | 0    | 52 documents passed             |
| `node scripts/agents/check-operating-docs.mjs --tracked-only`  | 0    | 52 documents passed             |
| `prettier --end-of-line auto --check` on the staged text files | 0    | all formatted                   |
| Scan of added lines for addresses, keys and e-mail patterns    | n/a  | only `127.0.0.1` in the CI job  |

## 4. CI results on the pull request

Read at 15:05 UTC (machine clock): 4 PENDING, 27 PASS, 1 SKIPPED.

| Check                               | Status  | Run                                                                                                      |
| :---------------------------------- | :------ | :------------------------------------------------------------------------------------------------------- |
| Analyze (javascript-typescript)     | PENDING | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276197169/job/141387880532>     |
| Linting & Formatting                | PENDING | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199610/job/141388021515>     |
| Run Tests                           | PENDING | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199610/job/141388021467>     |
| Unit & Component Tests (24.x)       | PENDING | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199689/job/141387882997>     |
| Analyze (actions)                   | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276197169/job/141387880256>     |
| Analyze (python)                    | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276197169/job/141387880549>     |
| api-tests                           | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199589/job/141387882559>     |
| Check for override changes          | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199515/job/141387882526>     |
| Check Project Readiness             | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199610/job/141387882680>     |
| Custom Semgrep rules                | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199604/job/141387882943>     |
| ESLint Security Check               | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199530/job/141387882734>     |
| Install Dependencies & Build        | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199610/job/141388021461>     |
| money-service                       | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199546/job/141387882890>     |
| Monitor Bundle Size                 | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199789/job/141387883047>     |
| NestJS Services npm Audit           | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199747/job/141387883113>     |
| npm Security Audit                  | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199747/job/141387883270>     |
| operation-service                   | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199546/job/141387882869>     |
| operation-service image             | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199546/job/141387882722>     |
| OSV-Scanner on the Python manifests | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199536/job/141387882804>     |
| Python Security Audit               | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199747/job/141387883217>     |
| railway-gateway                     | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199546/job/141387882839>     |
| Secrets Detection                   | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199530/job/141387882691>     |
| Security Check Summary              | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199530/job/141388268055>     |
| Security Headers Validation         | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199530/job/141387882716>     |
| Security Scan Summary               | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199747/job/141388235534>     |
| Trivy config and image scan         | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199591/job/141387882981>     |
| TypeScript Type Check               | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199530/job/141387882428>     |
| TypeScript Type Checking            | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199610/job/141388021430>     |
| Validate security policy files      | PASS    | <https://github.com/ripper7375/trading-alerts-saas-public/actions/runs/46276199722/job/141387883030>     |
| Vercel                              | PASS    | <https://vercel.com/ripper7375-2486s-projects/trading-alerts-saas-frontend/EfDToAXSbYXZnCZxKKFQqf9WtVgw> |
| Vercel Preview Comments             | PASS    | <https://vercel.com/github>                                                                              |
| CodeQL                              | SKIPPED | <https://github.com/ripper7375/trading-alerts-saas-public/runs/141388240937>                             |

Evidence from the log of `operation-service image` (first Linux build of this image):

- base image resolved by the pinned digest; `expected=v24.22.3 actual=v24.22.3`;
- `Nest application successfully started`, then `[alert-worker] running`;
- the job runs with `bash -e`, so its pass also covers the assertions that print nothing: non-root user,
  `/health` healthy, exit code 0 after `docker stop -t 30`, and the worker still running.

`Trivy config and image scan` is informative (it exits 0 with findings), so its pass does not mean the
image has no findings. The only warning in the image job log is GitHub's notice that the pinned
`checkout` and `setup-node` actions target Node 20; other jobs pin the same actions.

## 5. Deviations

1. **Worktree instead of switching the main checkout.** The branch lives in
   `.claude/worktrees/operation-service-dockerfile`, so `main` and the Syncthing-mirrored files of
   `D:\SaaS` did not move. `git worktree add` first failed on Windows path length and left only the new
   branch at `f0bf6c70`; it succeeded with `-c core.longpaths=true` (per command, no setting changed).
2. **Git hooks did not run.** The worktree has no `.husky/_`. The pre-commit checks were run by hand
   (section 3). The pre-push checks (monolith type-check and quick tests) were **not** run locally; the
   pull request CI covers them.
3. **Two lines changed before the commit.** `waiting-on.md` and `infrastructure.md` named the Node patch
   now running in production. The repository is public, so that statement was removed, and the
   `waiting-on.md` status was updated from "not committed" to "pull request opened".
4. **A cleanup command was refused** by a Claude Code safety check (it contained a relative `rm` of a
   temporary log). It was not run or retried; the log was written to the session scratchpad instead.
5. **CI was not followed to the end.** The Claude desktop app does not let the session poll CI. Checks were
   read a few times in the first minutes; the table in section 4 is the last reading. To finish Stage 2,
   turn on the app's Auto-fix for this PR (it wakes the session on a failure, not on success) or ask the
   Executor to read the checks again. Stage 2 stays **open** until the checks marked PENDING above have
   finished. No CI fix was needed up to that reading, and there is only the one commit.

## 6. Found, not acted on

- The ruleset on `main` blocks deletion and force-push only: **no status check is required**, so GitHub
  will allow a merge while a check is red.
- `.claude/architecture/infrastructure.md` and the runbook still say all three services redeploy on every
  push. On 2026-11-29 documentation commits were skipped for `operation-service` (watch paths) and made
  no `money-service` deployment. Cause for `money-service` unconfirmed.
- The push opened a Vercel **preview** deployment of the frontend (automatic for any branch). No
  production deploy and no Railway deploy was triggered by this session.
- GitHub reported open Dependabot alerts on the default branch at push time (unrelated, not examined).

## 7. Davin's gates before the merge (Stages 3-4)

A merge to `main` deploys production. Follow `docs/runbooks/railway-services-deploy.md`.

1. `operation-service image` is green on the pull request.
2. Railway dashboard, `operation-service`: no custom start or build command (read 2026-11-29: none set).
3. Decision D3: healthcheck path `/health` on `operation-service` only. Never in `railway.toml`.
4. Confirm which services deploy on this merge, `money-service` above all. Runbook section A gates apply
   (Node version override variables, production database state, outbox publisher).
5. Merge at a quiet hour. Then check the build log (Dockerfile, pinned base image), `/health` and one
   live sign-in.
6. Stage 6: deploy `operation-service-worker` separately; command stays `npm run start:worker`; its log
   shows `[alert-worker] running` (not "... in operation-service-worker service").

Rollback: redeploy the previous deployment in Railway, then `git revert` the merge.

## 8. Cleanup after the merge

Remove the temporary runbook section "First deploy of `operation-service` from its Dockerfile", remove the
worktree and the local branch, and realign both computers.

## 9. Closeout (Stages 3-6, 2026-11-29)

Davin merged PR #550 at 15:22Z (merge commit `c86e8091`) and set the `/health` healthcheck on
`operation-service`. All 36 checks of the pull request passed, which closes Stage 2.

Read-only checks by the Executor:

| What                                             | Evidence                                                                                                                                           |
| :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| `operation-service` deployment `757879a3`        | SUCCESS from `c86e8091`; build uses the pinned `node:24.22.3-bookworm-slim` digest; healthcheck succeeded; `Nest application successfully started` |
| `GET /health`                                    | 200, `"status":"healthy"`, database up                                                                                                             |
| `operation-service-worker` deployment `6fa87ed6` | SUCCESS from `c86e8091`; same image; `npm run start:worker`; `[alert-worker] running`; `account deletion worker enabled (every 300 seconds)`       |
| Worker service settings                          | GitHub `main`, root `/operation-service`, watch path `/operation-service/**`                                                                       |
| Other services                                   | `railway-gateway` and `pgbouncer` skipped; no `money-service` deployment (it deploys by hand, see infrastructure.md)                               |

Live sign-in on production: **passed**, reported by Davin on 2026-11-29 (not observed by the Executor).

Local cleanup: `main` fast-forwarded from `f0bf6c70` to `c86e8091`. The 18 pilot files were already identical
to `origin/main`, so only the index was updated (`git add` of those paths, then `git merge --ff-only`);
their modification times did not change and no unrelated file was written by the merge. The head-move hook
rewrote `INPUTS-from-computer-2.md`, as designed. The worktree (clean, no junctions) and the local branch
were removed.

Correction to section 6: `money-service` making no deployment is expected. infrastructure.md already recorded
that it deploys by hand.
