---
type: Concept/Infrastructure
status: active
updated_at: 2026-11-29
source: 'Standing facts recorded in CLAUDE.md session logs (Vultr notice 2026-09-11, Railway/Vercel findings 2026-08-31..09-09)'
tags: [deploy, vercel, railway, vps, vultr, r2, mt5]
related_docs:
  - ./database-traps.md
  - ../state/waiting-on.md
---

# Deployment topology and standing infrastructure facts

| Component                                                                                                                | Where it runs                                                                                                                                                        | Deploys by                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Next.js monolith (`davintrade.app`, apex 308 → `www`)                                                                    | Vercel                                                                                                                                                               | push to `main` — **but a push is not proof of a deploy**; check the live build                                                                                                                                                                                                                 |
| `money-service` (NestJS 11)                                                                                              | Railway, project `trading-alerts`                                                                                                                                    | GitHub source on `main`; deploy by hand (`Deploy Latest Commit`), last, with Davin's sign-off (runbook `docs/runbooks/railway-services-deploy.md` A.6 / B.4); last deploy `4f9325d0` on `5dde9d77` (2026-11-29, Davin)                                                                         |
| `operation-service` (NestJS 11)                                                                                          | Railway, project `trading-alerts`                                                                                                                                    | GitHub source on `main`; **Watch Paths active** (Davin, 2026-11-21): a `main` push that touches none of its paths shows `Skipped`                                                                                                                                                              |
| `operation-service-worker` (alert and account-deletion worker)                                                           | Railway, project `trading-alerts`                                                                                                                                    | GitHub source on `main` since 2026-11-29, Root Directory `/operation-service`, Watch Paths `/operation-service/**`; start command `npm run start:worker`; no domain, no healthcheck                                                                                                            |
| `railway-gateway` (NestJS 11, MT5 ingest + Bull queues)                                                                  | Railway, project `trading-alerts`                                                                                                                                    | GitHub source, Root Directory `railway-gateway`; **Watch Paths active** (Davin, 2026-11-21): a `main` push that touches none of its paths shows `Skipped`                                                                                                                                      |
| PgBouncer (`infra/pgbouncer`, transaction pooling; `alpine:3.24`, PgBouncer 1.25.2, `STOPSIGNAL SIGINT`)                 | Railway service `pgbouncer`, project `trading-alerts`; **private network only** (Domains: none, TCP proxies: none; checked 2026-11-21)                               | GitHub source `main`, Root Directory `/infra/pgbouncer`, **Watch Paths `/infra/pgbouncer/**`** (Davin, 2026-11-20): a `main`push that touches`infra/pgbouncer/`redeploys it; after a deploy, the 1-3b checks (private-network grant checks, rolled-back Prisma CRUD,`/health`, 15 min of logs) |
| Postgres (production)                                                                                                    | Railway `trading-alerts`                                                                                                                                             | see [database-traps](./database-traps.md)                                                                                                                                                                                                                                                      |
| MT5 terminals, Stack C collector / push worker / renderer (NSSM services `MT5Collector`, `MT5PushWorker`, `MT5Renderer`) | **Vultr** Windows Server 2022 VPS                                                                                                                                    | manual; runbook `docs/runbooks/mt5-terminal-promote.md`                                                                                                                                                                                                                                        |
| Chat stack (3 containers, `chat-api.davintrade.app`)                                                                     | Vultr Linux VPS, Docker Compose; **paused** (instance destroyed, snapshot `webchat-setup-backup` of 2026-09-10; the `chat-api` DNS A record is removed while paused) | runbook `docs/runbooks/contabo-chat-stack.md`; **on any snapshot restore, the mandatory 3-in-1 rebuild in `davintrade-webchat-stack/POST-SNAPSHOT-CHAT-VPS-REBUILD-RUNBOOK.md`** before traffic or a new snapshot                                                                              |
| Chart renders                                                                                                            | Cloudflare R2, **private** bucket `davintrade-renders`, ~60 s presigned URLs                                                                                         | `MT5Renderer` uploads                                                                                                                                                                                                                                                                          |

## Standing facts

- **The MT5 VPS is Vultr. "Contabo" is a legacy name** (Davin, 2026-09-11). Paths such as
  `backend-stack-c/1_EA-and-backfill-worker-on-contabo-vps/` mean "the production Windows VPS".
  **Do not rename the folder** — historical orders reference it. Vultr is billed hourly with a
  snapshot-and-destroy workflow, so `xauusd.db` is a replay buffer, and an unsynced outbox row is
  the one thing a destroy genuinely loses.
- **After restoring or rebuilding the chat VPS from a snapshot, run the pgAdmin check before anything else**
  (two commands, first subsection of §4 in [contabo-chat-stack](../../docs/runbooks/contabo-chat-stack.md)).
  `infra/contabo-chat-stack/docker-compose.yml` carries no pgAdmin, so a hit means a copy installed by hand:
  stop, delete nothing, tell Davin (Davin, 2026-11-08; pgAdmin 9.19 fixed 15 CVEs on 2026-10-29). The Executor
  does not enter login credentials, so Davin runs the commands and pastes the output.
- The Railway CLI here is authenticated as Davin and linked to `trading-alerts`. Root Directory
  and Watch Paths are web-UI only; the Railway UI **stages** changes until "Apply N changes →
  Deploy" is clicked. Re-probe after any CLI mutation — a CLI error can hide a failed change.
- A Railway service with a large `uptime` in its health response has not picked up a changed
  variable; redeploy it. Any redeploy can surface an unrelated latent build failure, so confirm a
  service can build before relying on a redeploy to carry a change.
- **Never enable public read on the R2 bucket** — object names are deterministic, so public read
  would make the PRO gate cosmetic. An unsigned GET on the S3 endpoint is refused even for a public
  bucket; public read lives on `pub-*.r2.dev` or a custom domain. Recheck with
  `scratch/verify-r2.ts` (gitignored; needs `CF_API_TOKEN` for a definitive answer).
- **Never point a read-only consumer (renderer, test harness) at a writer's database path**
  (`C:\Scripts\database\xauusd.db`) — a wrong-shaped table there silently stops the collector
  from promoting any cycle.
- `install_services.bat` must not be re-run wholesale on a live VPS: it re-sets service
  environments to placeholder credentials. Register one service at a time.
- **Putting build step 2 live** (migration, gateway, monolith with the flag off, VPS files, the symbol-specs
  exporter, verification, cutover) has one order: `docs/runbooks/deploy-stack-d-step2.md`. Nothing in it has
  been run against production yet.
- After an indicator rebuild, confirm a fresh `_Statistic.txt` contains `[EDT CHANNEL]` before
  trusting a green cycle — a stale `.ex5` fails silently (new fields just read as NULL).
- **The three NestJS services have CI** (`.github/workflows/nestjs-services-ci.yml`, Remediation Tier 0, 2026-10-16): one job each,
  Node 24 (Node 22 until 2026-10-31), `npm ci`, `tsc --noEmit`, tests and `nest build`; the gateway also runs its e2e specs, `check:sensor-kit`
  and installs Python 3.11 with `pyyaml==6.0.2 jsonschema==4.25.0` (its sensor specs skip silently without them). It runs on GitHub on every push (green for all three at `1f680cfb`).
  Three image jobs (`operation-service image`, `railway-gateway-image`, `money-service-image`) also build the Dockerfiles and start the containers.
  No `npm run lint` for the gateway: the script matches no files. Report: `docs/handoffs/2026-10-16-nestjs-tier0-tier2-execution.md`.
- **The bundle checks measure the shipped `.next`, not Turbopack's build cache** (2026-11-23):
  `.github/workflows/bundle-monitor.yml` and the `build-check` job of `.github/workflows/tests.yml` take
  `du -sm --exclude=.next/cache .next/`: good under 200 MB, acceptable under 250, warning under 275, critical
  up to 300, panic above 300 (the only status that fails). The thresholds sit in both files; keep them in
  step. `.next/cache` (288 to 306 MB) is printed, not gated, and moves by about 100 MB with a Next.js upgrade
  alone. A route handler or `middleware.ts` must not reach `lib/i18n/dictionaries`: each route group would get
  its own 7.8 MB copy (62 MB with source maps); the guard is
  `__tests__/lib/i18n/route-handlers-and-dictionaries.test.ts`. Story: the 2026-11-23 session entry in
  [current-state](../state/current-state.md), [PR #537](https://github.com/ripper7375/trading-alerts-saas-public/pull/537)
  and [PR #536](https://github.com/ripper7375/trading-alerts-saas-public/pull/536).
- **Deploying `money-service`, `operation-service` or `railway-gateway` (or drafting a deploy prompt or walkthrough for them): follow
  [docs/runbooks/railway-services-deploy.md](../../docs/runbooks/railway-services-deploy.md).** It marks which steps need Davin's dashboard
  (stop and ask, never assume) and gives the rollback. **A push to `main` deploys each Railway service whose watch path it touches (`money-service` deploys by hand, see the table), so a push can be a deploy and its gates apply before the push.**
- **Node runtime pins (2026-10-22, after the Node 22.23.4 / 24.22.1 security release; moved to Node 24 on 2026-10-31, `cf830f3a`):**
  `engines.node` is `24.x` in the three NestJS services and `>=24.0.0` in the monolith and `frontend/`; `packages/types` stays `>=22.0.0`.
  Every CI workflow runs Node 24 and `.nvmrc` says `24`. Vercel maps the monolith to the latest 24.x and rolls patch releases itself. All four
  Railway services build from Dockerfiles, so the image tags and digests set the patches, raised by hand at each security
  release: `operation-service` and `operation-service-worker` from `operation-service/Dockerfile` (live on 24.22.3 since
  2026-11-29, `c86e8091`), `railway-gateway` from `railway-gateway/Dockerfile` (Node 24.22.3 and Python 3.11.18,
  `7fbac9d0`) and `money-service` from `money-service/Dockerfile` (24.22.3, `3db3cea8`; healthcheck `/health`, draining
  seconds 30), all live since 2026-11-29.
  Railway stops reading `railway.toml` / `railway.json` on **2027-01-01**, and the dashboard builder still says Railpack.
  Which major Railway used before the Node 24 change was never confirmed. The chat stack's two Dockerfiles
  (`infra/contabo-chat-stack/apps/server`, `apps/bot-worker`) say `node:22-alpine` since 2026-10-22; the VPS picks them up only through the rebuild in
  `docs/runbooks/contabo-chat-stack.md`.
- **Node patch floor (2026-12-09): 22.24.0 / 24.24.0**, set by the Node.js security release of 2026-12-09 (24.24.0 fixes four
  High CVEs in `http2`, `tls` and `crypto`). The three service Dockerfiles pin 24.24.0; the bullet above still records what was
  last verified live (24.22.3) until the deploys are read back. `security/security-inventory.yaml` still holds the 2026-11-11
  floors: raise them in a `security-override` PR after the deploys. What the repository cannot pin (the chat VPS image, Vercel)
  still has to be read from a build log or `node -v`.
- **dLocal has no production account and is to be retired** (2026-11-23, Davin; first item of [waiting-on](../state/waiting-on.md)). It declined to open one for DavinTrade, so every dLocal
  rule below (the key, the webhook claim, the stacked expiry, the S4 deploy) describes code that can only run in the sandbox until the retirement order removes it. DavinTrade has not launched.
- **money-service refuses to guess its public URL or its dLocal key** (Remediation 6.5): Stripe checkout needs `NEXTAUTH_URL`, dLocal create-payment needs
  `DLOCAL_API_KEY` and `NEXTAUTH_URL`; without them they answer 503, and mock mode exists only under `NODE_ENV=test`.
- **The GitHub repository is PUBLIC.** Never put a credential, a connection string or an unfixed security finding in a tracked
  file. Security findings and their remediation orders live only in the gitignored `davintrade-pre-launch-security-check-lists/` folder
  (the pre-launch checklist and its execution plan); read them there.

- **Manage Subscription S2 deploy order: migration, then operation-service, then money-service, then the monolith** (2026-10-21). The migration
  `20261021000000_add_subscription_management_fields` first (database-traps.md). operation-service BEFORE money-service this time, the opposite of the
  price events: money-service's new `SUBSCRIPTION_RESUMED` outbox event reaching an operation-service that does not know it is answered `skipped`
  (`unrecognized-event-type`), and the publisher counts any 2xx as delivered, so the "your subscription will continue" e-mail is lost and never retried.
  The cancel-scheduled e-mail needs no new consumer code (it is `SUBSCRIPTION_CANCELLED` with `cancelAt`, as before).
- **Manage Subscription S3 deploy order: the same, migration (S2's), operation-service, money-service, the monolith** (2026-10-21). money-service's new
  `SUBSCRIPTION_UPGRADED` and `SUBSCRIPTION_DOWNGRADE_SCHEDULED` outbox events are `unrecognized-event-type` to an operation-service that does not know them: answered
  `skipped`, counted as delivered, lost. No migration and no new variable; a plan change needs `STRIPE_PRO_PRICE_ID` on both services (503 `PLAN_CHANGE_UNAVAILABLE` without it).
- **Manage Subscription S4 deploy: BOTH money-service and the monolith, no migration beyond S2's** (2026-10-21). dLocal calls whichever webhook its dashboard points at, so both
  dLocal webhooks and both `/payments/dlocal/create` guards changed and neither may be skipped; operation-service is unchanged.
- **A dLocal payment STACKS onto the days left, so the dLocal webhook must stay claim-guarded** (S4, 2026-10-21; [S4 report](../../docs/handoffs/2026-10-21-manage-subscription-s4.md) §2
  items 2 to 4). `expiresAt = max(now, current expiry) + duration`, taken only from a LIVE dLocal row (a Stripe row also stores `expiresAt`). The payment is claimed
  (`updateMany ... status: { not: 'COMPLETED' }`) inside the transaction in both stacks, so a replayed webhook adds nothing; remove that claim and every dLocal retry adds a period.
- **Stripe refuses `cancel_at_period_end` while a Subscription Schedule manages the subscription, and a schedule stays attached through its last phase** (verified in test mode,
  2026-10-21; [S3 report](../../docs/handoffs/2026-10-21-manage-subscription-s3.md) §3.2). After "switch to monthly at renewal" the schedule is still attached for the whole first
  monthly period, so anything that cancels or changes the subscription (cancel, upgrade) must release a live schedule first; the webhook releases it when phase 2 starts.
- **"Update card" needs `STRIPE_PORTAL_CONFIGURATION_ID` on BOTH the monolith and money-service** (Manage Subscription S1, 2026-10-21): `POST
/api/subscription/payment-method-session` answers 503 `PORTAL_NOT_CONFIGURED` without it or without `NEXTAUTH_URL`, and creates nothing. With
  `MIGRATE_WRITE_APIS_MONEY_STRIPE=true` (set in the local `.env.local`) the monolith route only forwards to money-service, so a local browser check also needs
  money-service running with the same variable. Use a test-mode ID with test keys, a live ID in production.
- **Two Stripe rule files are byte copies across the stacks** (a test fails on any difference): `lib/stripe/tier-rule.ts` and
  `lib/stripe/subscription-actions.ts` are mirrored in `money-service/src/stripe/`. Edit one, copy it over the other. `invoice-plan.ts` is also mirrored, by
  hand, with no test.
