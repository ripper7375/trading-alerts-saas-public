# Runbook — Deploying the Railway services (money, operation, gateway)

**Applies to:** `money-service`, `operation-service` (with `operation-service-worker`) and `railway-gateway`
(Railway project `trading-alerts`, GitHub source on `main`). **Owner:** Davin (dashboard, approvals) / the
agent that is making the change (everything it can verify from the repository, GitHub and build logs).

Read this before any push to `main`, and before drafting a deploy prompt or walkthrough for any of these
services: a push to `main` can be a production deploy (next section). The monolith (Vercel) and the VPS
pipeline have their own runbooks; see [infrastructure.md](../../.claude/architecture/infrastructure.md).

## How deploys happen today (read first)

| Service                    | Built from                     | A push to `main` deploys it when                                          |
| -------------------------- | ------------------------------ | ------------------------------------------------------------------------- |
| `operation-service`        | `operation-service/Dockerfile` | it touches `/operation-service/**`; otherwise the deployment is `Skipped` |
| `operation-service-worker` | `operation-service/Dockerfile` | it touches `/operation-service/**`                                        |
| `railway-gateway`          | `railway-gateway/Dockerfile`   | it touches `/railway-gateway/**`; otherwise `Skipped`                     |
| `money-service`            | Dockerfile, once redeployed    | never by itself: Davin starts it (`Deploy Latest Commit`), last           |

So **a push to `main` is a production deploy** of every service whose watch path it touches and, through
Vercel, of the monolith. The gates below apply **before the push**. Railway does not wait for CI
(`checkSuites` off on the three services with watch paths, read 2026-11-29) and the ruleset on `main` requires
no status check, so checks are confirmed on the pull request, before the merge.

- **Observed on 2026-11-29** ([PR #550](https://github.com/ripper7375/trading-alerts-saas-public/pull/550),
  `c86e8091`): `operation-service` deployed, `railway-gateway` was `Skipped`, `money-service` got no
  deployment. The worker, connected to GitHub that day with the same watch path, was deployed from the same
  commit. [PR #552](https://github.com/ripper7375/trading-alerts-saas-public/pull/552) (`7fbac9d0`), the same day: `railway-gateway` deployed, `operation-service`, the worker
  and `pgbouncer` were `Skipped`, `money-service` got no deployment.
- **Re-check it, do not assume it.** The Railway dashboard is the authority. An agent can read what Railway
  did for a commit from GitHub:

  ```bash
  gh api repos/ripper7375/trading-alerts-saas-public/commits/<sha>/statuses --jq '.[] | "\(.created_at) \(.context) \(.state) \(.description)"'
  ```

  `success` means the build and the health check passed. It does not say which Node major runs.

- A legacy Railway project, `prisma-migration`, previously failed on every push (it was an abandoned April/May 2026
  copy of the root web app hitting Nixpacks Deno auto-detection, not a migration runner). Its service and GitHub
  source were removed on 2026-11-28 (`Services (0)` verified).

## Who does what

| Marker           | Meaning                                                                                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **AGENT**        | The agent can do and verify this from the repository, the git history, GitHub or a pasted build log.                                 |
| **DAVIN (gate)** | Needs the Railway dashboard or an approval. The agent cannot see it: **stop, ask, and wait for the answer.** Never assume it passed. |

An agent that cannot reach the Railway dashboard must not report a DAVIN step as done. It asks Davin to
paste what the dashboard shows.

## A. Before the push

1. **AGENT: the commits are the intended ones.** Railway builds from GitHub `main`. Check `git status` and
   `git log origin/main..main`. Push only when Davin asks; pushing is deploying.
2. **AGENT: the pins say the Node version you expect.** `engines.node` in each service's `package.json`
   is `24.x` (since 2026-10-31, commit `cf830f3a`). Under Nixpacks (`money-service`) the range maps to a
   **major only**, so the patch comes from the nixpkgs snapshot compiled into Nixpacks and the repository
   cannot force it. **The services that build from a Dockerfile are different** (`operation-service` with its
   worker, and `railway-gateway`): the `FROM` lines of that Dockerfile set the exact patch, for the gateway
   also the Python patch. Raise a tag and its digest together with the matching `base_image` in
   `security/security-inventory.yaml`.
3. **DAVIN (gate): no Railway variable overrides the Node version.** In the Variables of a service that
   builds with Nixpacks (`money-service`), look for `NIXPACKS_NODE_VERSION` or `RAILPACK_NODE_VERSION`. A
   value there beats `engines` and keeps the service on the old major. Delete it or set it to `24`. A
   Dockerfile build does not read them.
4. **DAVIN (gate): which services may deploy with this push.** Ask whether any service must be held back,
   `money-service` above all. Item 6 holds only while that service stays on manual deploys: confirm that in
   the dashboard. Do not push a change to `money-service` until he has answered.
5. **AGENT: the services build on the target Node.** `npm run build` in the service folder (`nest build`)
   and its tests pass on Node 24 locally. Verification commands: the
   [verification checklist](../../.claude/protocols/verification-checklist.md).
6. **DAVIN (gate): approval for `money-service`.** It handles payments (Stripe; dLocal is in the code but has no production account and is to be retired). A runtime change
   there needs Davin's explicit sign-off **before the push**; the general approval of a task does not cover it.
7. **DAVIN (gate): the production database matches the code.** If the push carries a Prisma migration, or
   code that reads a column or table added since production was last verified, Davin applies the migration
   to production first and confirms `prisma migrate status` is clean, using `prisma.production.config.ts`
   (see [database-traps](../../.claude/architecture/database-traps.md); the agent never applies production
   migrations). The read-only CI job _Check Production Migration Status_ (`.github/workflows/check-production-migrations.yml`,
   via `PRODUCTION_DIRECT_URL`) checks this on every `main` push: as of 2026-11-28 it confirms `41/42` applied and
   intentionally fails **only** (`24/25` checks green) on the unapplied Stack D migration
   `20261114000000_add_trendline_context_tables` (gated behind `TRENDLINE_CONTEXT_ENABLED` and Advisor defects
   `F1`–`F5`; see [waiting-on.md](../../.claude/state/waiting-on.md)).
8. **DAVIN (gate): the outbox publisher.** After a push the services run different versions until each one
   has deployed. `operation-service` skips, without retrying, an outbox event it cannot read (an event type it
   does not know, or `TIER_UPGRADED` / `PAYMENT_FAILED` with no `priceUsd`), so the matching e-mail is lost.
   If the push changes event types or payloads, ask whether `OUTBOX_PUBLISHER_ENABLED` is `true` on
   `money-service` and, if so, whether to switch it off until all three services are Active. Whether it is
   enabled in production was not checked (waiting-on, 2026-10-20).

### First deploy of the `money-service` Dockerfile (remove this section once verified)

The repository selects `money-service/Dockerfile`; the running image is still the Nixpacks one until Davin
deploys. Before he does, in the service's dashboard:

1. **DAVIN (gate):** Custom Start Command and Pre-deploy Command are empty (a value replaces or precedes the
   image's `node dist/main`).
2. **DAVIN (gate):** Healthcheck Path. None was set on 2026-11-30. `/health` is recommended, so a build that
   never answers does not replace the running one. It answers 200 also when it reports `degraded`, and it
   checks the database only, not Redis.
3. **DAVIN (decide):** Draining Seconds. Railway's default is `0`, so `SIGKILL` follows `SIGTERM` at once and the
   shutdown hooks (queue worker, database) get no time on a redeploy
   ([variables reference](https://docs.railway.com/variables/reference), read 2026-11-30). `30` is suggested.
4. **DAVIN:** note the current deployment before starting: Redeploy on it restores the Nixpacks image.

After it, **AGENT:** the build log shows the pinned `FROM` image; `/health` reports `healthy`; the log
shows the service listening and no `[RedisService] client error`; then gate B.4.

## B. After the push

Services whose watch paths changed build by themselves, in parallel; `money-service` waits for Davin. Where
order matters (a migration, a cross-service event), the order written for that change in
[infrastructure.md](../../.claude/architecture/infrastructure.md) wins, and it needs Davin to hold the later
services until the earlier one is Active. Vercel builds the monolith on every push to `main`, so batch small
commits into one push where you can.

For each service that deploys:

1. **AGENT (from the build log):** record the Node version. Dockerfile services: the `FROM` image and digest
   match the Dockerfile. Nixpacks services: read `node -v` or the setup line and confirm the major is 24.
2. **AGENT (from a pasted log, a URL or the commit statuses above):** the deployment reaches Active and the
   health check passes. `operation-service` has the healthcheck path `/health` in its dashboard settings, and
   `/health` answers 200 with the database `up`. Never put a healthcheck in
   `operation-service/railway.toml`: the worker shares that file and serves no HTTP. `railway-gateway` has
   `/api/v1/health` in its dashboard settings (read 2026-11-29); that route answers 200 also when it reports
   `degraded`, so read the body.
3. **`railway-gateway` only, AGENT (from the build and runtime logs):** the `python` stage creates
   `/opt/venv` and pip installs `python-requirements.txt` without compiling (`--only-binary`); if that
   step fails, the build fails and the previous deployment keeps running. With the market open, a closed-bar
   cycle then completes without a Python, permission or module error.
4. **`money-service` only, DAVIN:** push at low traffic. Afterwards watch the logs for one or two real
   webhook deliveries (2xx, no 5xx, no retries piling up) before calling it done. dLocal will never deliver (no production account, declined 2026-10-27), and while the app has not launched there may be no real delivery at all: say so in the report instead of waiting. The first real delivery after launch is also the launch-day check for a 415 from the Brotli guard (the Node.js item in waiting-on): report it, and Davin closes that half.

5. **`operation-service-worker`, AGENT (from its log):** the start command is `npm run start:worker` (set in
   the dashboard), and the log shows `[alert-worker] running` and `account deletion worker enabled`. The line
   "running in operation-service-worker service" instead means `dist/main` started, which skips the
   account-deletion scheduler.
6. **AGENT, before merging a change to `operation-service` or `railway-gateway`:** its image job
   (_operation-service image_, _railway-gateway-image_) passed on the pull request. It builds the Linux image
   and starts the service.

## C. If something goes wrong

- **Fastest:** in Railway, open the previous deployment of that service and use Redeploy. This restores
  the old image, including its old Node version, without a code change. DAVIN does this. The next push that
  touches the service's watch path puts the newer code back, so hold that service or revert first.
- **Code rollback:** `git revert <commit>` is a new commit and deploys like any other push. For example
  `git revert cf830f3a` puts `engines.node` back to `22.x` for the three services (and the monolith,
  frontend and CI pins with it).
- After a rollback, record the failing log lines in the session report so the next attempt starts from
  evidence.

## After the deploy

- Update the open item in [waiting-on.md](../../.claude/state/waiting-on.md) (Node 24 rollout): which
  services run which exact version, and what is still open. Move it to
  `history/resolved-waiting-on.md` only when all three services are verified.
- Do not write the narrative of the deploy into `CLAUDE.md` or `AGENTS.md`.
