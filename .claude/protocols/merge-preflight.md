# Merge preflight (binding before ANY merge to `main`)

Merging to `main` deploys to production (Vercel, `money-service`, `operation-service` and its
worker, `railway-gateway`). This applies to every agent: Claude Code, Codex, Antigravity.
Design: `docs/superpowers/specs/2026-12-22-merge-gate-design.md`.

## Steps

1. `git fetch origin`, then from the PR branch: `node scripts/ci/deploy-requirements.mjs`.
   Locally it cannot read production, so every new migration shows as BLOCKED; the
   `merge-gate` check on the PR gives the real answer.
2. Read the diff for what the script cannot see: webhook events, cron registration, feature
   flags, third-party dashboards, data backfills, column-level grants, dynamic `process.env[x]`.
3. **Migration or grant in the PR:**
   - Open the PR as **Draft**, title `⛔ MIGRATE FIRST: <title>`.
   - Give Davin the commands for each migration **on its own**, run from the PR branch:
     `prisma db execute --file <migration.sql> --config prisma.production.config.ts`, then
     `prisma migrate resolve --applied <name> --config prisma.production.config.ts`.
     **Never a bare `migrate deploy`**: it also applies migrations that are held on purpose.
   - Say "do not merge" in chat and **stop**. Davin applies; agents never do.
   - A migration that drops, renames or tightens a column ships in two PRs: first the code that
     stops needing it, then the migration.
4. **New environment variable:** check **names only** (Railway `get-service-config`
   `variableNames`, never `list-variables`; Vercel `vercel env ls`). If it is missing, stop and
   name it; Davin enters the value. A flag left unset on purpose is stated as such.
   A runtime change in `money-service` also needs Davin's explicit sign-off before the merge
   (payments; runbook `docs/runbooks/railway-services-deploy.md` A.6).
5. Confirm each finding in the PR description, only after verifying it:

   ```markdown
   ## Deploy requirements

   - [x] env money-service WISE_PROFILE_ID: present on Railway, checked 2027-01-01
   - [x] env vercel SOME_FLAG: off by default, left unset on purpose
   - [x] destructive 20270101000000_name: code on main no longer reads the column
   - [x] grant TableName: money-service does not query it directly
   ```

6. Give Davin the verdict before merging: migrations, grants, variables, other manual steps,
   and `SAFE TO MERGE` or `DO NOT MERGE`.
7. Merge only when `merge-gate` is green. **Never** `gh pr merge --admin`, never edit or disable
   the branch ruleset, never push to `main` directly, never tick a line you have not verified.
   A PR that edits `.github/workflows/merge-gate.yml` changes its own gate: get Davin's explicit
   yes for it, whatever the check says.
8. After the merge, watch every deployment it started until it succeeds, then report.
9. In that report, give Davin the two-computer update steps: [two-machine-update](two-machine-update.md).
