# Merge gate: deploy requirements before a PR reaches `main`

Date: 2026-12-22 · Status: LIVE since 2026-12-22 (PRs #629, #632). The ruleset on `main` requires a pull request and
`merge-gate`, with no bypass actor; verified with a red PR (blocked) and a green one.

## Intent

Merging to `main` now deploys everything (Vercel, `money-service`, `operation-service`, its worker,
`railway-gateway`). Davin usually asks an agent to open **and merge** the PR. The agent must not be
able to merge a change that needs a production migration, grant, environment variable or other manual
step that has not been done.

## Goals

1. A merge with an unapplied migration is blocked by GitHub, not only by an agent rule.
2. New environment variables and missing grants cannot be skipped silently.
3. Before every merge, Davin gets one short verdict: `SAFE TO MERGE` or `DO NOT MERGE` with the steps.

Non-goals: applying migrations automatically; holding platform tokens (Railway, Vercel) in CI.
Anti-goal: a check that is red all the time and gets ignored.

## Approaches

| Approach                             | Trade-off                                         | Result              |
| ------------------------------------ | ------------------------------------------------- | ------------------- |
| A. Agent rule only                   | Fast; nothing stops a forgetful agent             | Rejected            |
| B. Rule + required GitHub check      | Blocks every agent and human; small CI upkeep     | **Picked by Davin** |
| C. B + Claude Code `PreToolUse` hook | Covers Claude Code only; adds little once B is on | Left out            |
| D. Apply migrations at deploy time   | No manual step; this repo already rejected it     | Rejected            |

## Parts

### 1. One detection script: `scripts/ci/deploy-requirements.mjs`

Used by both CI and agents. Compares a PR head with `origin/main` and reports:

| Finding                  | How it is detected                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------- |
| New migration            | New directory under `prisma/migrations/`                                                |
| Edited old migration     | Changed `migration.sql` that already exists on `main` (always fails)                    |
| Destructive SQL          | `DROP`, `RENAME`, `SET NOT NULL` in a new migration (needs a two-step release)          |
| Missing grant            | New table that is in `money-service`'s schema with no `GRANT ... TO money_svc`          |
| New environment variable | Name read by a changed file (or in `.env.example`), not read on `main` by that platform |

The script compares with `main`'s code, not with `.env.example`: the example files are incomplete
today. Each variable is mapped to the platform that needs it by the directory that reads it.

Not detected: dynamic `process.env[name]`, column-level grant gaps, data backfills, Stripe webhook
events, cron registration, feature flags, third-party dashboards. Part 3 covers these by review.

### 2. Required check: `.github/workflows/merge-gate.yml`

- Trigger `pull_request`. The first version used `pull_request_target`, which GitHub blocks on
  public repositories by default (the run ends in `startup_failure`). Allowing it needs a
  repository-wide policy, so the gate changed instead. Cost: the workflow file is read from the PR,
  so a PR that edits it can change its own gate; such a PR needs Davin's explicit yes. The script is
  still checked out from `main`. Types: `opened`, `synchronize`, `reopened`, `edited`,
  `ready_for_review`.
- No path filter: a required check must report on every PR.
- Checks out `main` only (never the PR). PR files are read as data and never executed. No dependency install.
- **Migrations:** `psql` reads `_prisma_migrations` on production. Every migration added by the PR
  must be recorded as applied. Migration names are validated before they reach SQL. Only the PR's
  migrations are checked, so the held `20261114000000_add_trendline_context_tables` does not turn it
  red. Database unreachable or PR from a fork: fail.
- **Grants, destructive SQL, variables:** CI cannot read Railway or Vercel, so each finding must have a
  ticked line in the PR description:

```markdown
## Deploy requirements

- [x] env money-service WISE_PROFILE_ID: verified present 2026-12-22
- [x] destructive 20270101000000_x: code on main no longer reads the column
```

- Ruleset "main": require this check, **with no bypass actor**. An admin bypass would let an agent
  using Davin's account merge a red PR. Effect: direct pushes to `main` stop, including
  documentation; everything goes through a PR. In an emergency Davin disables the rule himself.
- Secret: a new read-only database role that can only `SELECT` from `_prisma_migrations`
  (Davin creates it). Fallback: the existing `PRODUCTION_DIRECT_URL`. (Fallback removed 2026-12-29:
  a repository secret is readable by any pushed workflow, so no admin URL is stored in GitHub.)

### 3. Agent protocol: `.claude/protocols/merge-preflight.md`

Referenced from `.claude/rules/non-negotiables.md` (auto-loaded) and `AGENTS.md` (Codex, Antigravity).
Required before any merge:

1. Run the script, then read the diff for the "not detected" items.
2. **Migration:** open the PR as Draft, title `⛔ MIGRATE FIRST: …`, give Davin the commands for each
   migration alone (`prisma db execute`, then `prisma migrate resolve --applied`; never a bare
   `migrate deploy`), and stop.
3. **Variables:** check names only (Railway `get-service-config`, not `list-variables`; `vercel env ls`).
   If one is missing, stop and name it; Davin enters the value.
4. Tell Davin the verdict block (migration, grant, variables, other steps, verdict).
5. Merge only when the check is green. Never `--admin`, never edit the ruleset, never tick a line
   without having verified it.
6. After the merge, watch every deployment reach success and report.

## Known limits

- An agent with Davin's GitHub login can still edit the ruleset or tick a box falsely. The gate stops
  mistakes, not deliberate bypass.
- "Applied" means recorded in `_prisma_migrations`, not that the tables were inspected.
- Only the migration check is verified against production; variables rest on the agent's check.

## Rollout

1. Merge the script, workflow and protocol (the gate starts running once it is on `main`).
2. Davin adds the read-only role and secret.
3. Test with two throwaway PRs: one with a dummy migration (must be red), one docs-only (green).
4. Turn on the required check in the ruleset (with Davin's yes).

Left to the builder: script internals, message wording, tests for the script.
