---
type: Handoff
status: active
updated_at: 2026-11-29
---

# Handoff: supply-chain hardening Wave 3 (Python pins, inventory, CI gates) / Wave 3a pull request

Date: 2026-11-29, Asia/Bangkok
From / to: Claude Code (Executor) to Davin (Owner) and Antigravity (Advisor)
Task / order: Wave 3 task pasted by Davin, with Davin's decisions of 2026-11-28..29. On 2026-11-29, after review, Davin
authorized a commit, a push of the feature branch and a pull request (Wave 3a). Merging and pushing to `main`
are **not** authorized. Previous wave: [Wave 2](2026-11-28-supply-chain-wave2-nestjs.md).
Phase/session: unchanged (ad-hoc)
Source: `D:\SaaS Project\trading-alerts-saas-public\.claude\worktrees\supply-chain-wave3`, branch
`claude/supply-chain-wave3-python-gates`, base `5dde9d779303cf521e8685216def3d65b8cc95fc`
Review snapshot (SHA-256 of the working files, CRLF checkout):

- `.github/workflows/README.md`: `37e9c2c360776410584bb64a30f8b7e4af7842658f92ae25b1b75bddc3b70412`
- `.github/workflows/dependencies-security.yml`: `3775c65b0e35c1bf9cde67f27624da5cf23d6b0048b18e4921fcaca3debfa140`
- `.github/workflows/security-sast-custom.yml`: `83f8a24096139d62ac37955b1c4fa5d72785e23f0275393a8adfe4d05f87f488`
- `mt5-service/requirements.txt`: `5610d3e9f971e708c57488871e9dfd40d7c767dcad96ef911a6fcb269445726d`
- `scripts/security/shift-left-workflows.test.mjs`: `0b4b681e110df92827122f80af283c70a4c2dc37622d0d87368261f0b2444f65`
- `security/security-inventory.yaml`: `5778e9930518da25ff3c673fec55db37d31615e594f7319ade5202e39186a791`

Status: completed (merged as `359a10d2`); see "After the merge" at the end. Earlier sections record the state
before the merge.

**PR label reminder:** this change edits `security/security-inventory.yaml`, so the pull request carries the
**`security-override`** label (`check-overrides.yml`).

## Needs from Davin

1. **Review the pull request and decide on the merge.** The Executor does not merge.
2. **Wave 3b (does not block this pull request):** send the two version lists.
   - `pip freeze` from the Stack C Windows VPS (`<MT5_VPS_IP>`), so its requirements can be pinned:

     ```powershell
     C:\Python311\python.exe -m pip freeze
     ```

   - `python --version` and `pip freeze` from the Thai MT5 VPS, before anyone reinstalls
     `mt5-service/requirements.txt` there (see "mt5-service pins" below).

Decided on 2026-11-29: `mt5-service` is exposure tier 3, the same as Stack C (both are live production VPS
services). Davin has deleted the Railway `flask-api` service (owner statement; not checked in Railway).

## Changed and verified

| Path                                             | Change                                                              |
| ------------------------------------------------ | ------------------------------------------------------------------- |
| `mt5-service/requirements.txt`                   | `pandas==2.3.3`, `numpy==2.4.6`, `pydantic==2.12.5`, with a comment |
| `.github/workflows/dependencies-security.yml`    | `python-security` job hardened (below); header paragraph            |
| `security/security-inventory.yaml`               | `mt5-service-legacy` and `flask-api` lifecycle; `updated_at`        |
| `.github/workflows/security-sast-custom.yml`     | `SEMGREP_BLOCKING: 'true'`; comments                                |
| `scripts/security/shift-left-workflows.test.mjs` | expects `SEMGREP_BLOCKING` `'true'`                                 |
| `.github/workflows/README.md`                    | says Semgrep is blocking                                            |

### mt5-service pins

- No `pip freeze` of the live VPS is recorded in the repository. The pins are **not** verified against it.
- The local `mt5-service/venv` (a dev venv, not the VPS) holds `pydantic` 2.12.5 and `pandas` 2.3.3 metadata,
  among other versions. The old `>=` ranges resolve today to `pandas` 3.1.1 and `pydantic` 2.14.4.
- `pandas` stays on 2.x. If the VPS runs 3.x, a reinstall would downgrade it. The OHLCV conversion in
  `indicator_reader.py` gave identical output on 2.3.3 and 3.1.1.
- **`numpy` 2.4.6 needs Python 3.11 or newer.** `deploy/windows-setup.ps1` accepts 3.9+, so a reinstall on a
  3.9 or 3.10 host would fail.
- OSV records for the three pinned versions on 2026-11-29: none.

### `python-security` job

- Before: unpinned `pip` upgrade, unconstrained `pip install -r` and unpinned scanners.
- Now: `pip-audit==2.10.1` and `bandit==1.9.4` from wheels only; the service's dependencies installed from
  wheels only into a `--target` folder that is never imported; `pip-audit --path` reads that folder.
- **Added beyond the task:** the old step ran `pip-audit --desc` with its table going to the public Actions
  log. The new step prints counts only.
- Transitive dependencies are still resolved at run time (not locked), but no build script of theirs runs.

### Inventory

The schema has no `active` or `retired` value, so `production` and `archived` were used.

- `mt5-service-legacy`: `production`; added `deployment_evidence` (the Windows service install script),
  `trust_boundaries: [market-data-origin]` and the VPS note in the name. The id is unchanged.
  `exposure_tier` raised from 4 to 3 (Davin, 2026-11-29).
- `flask-api`: `archived`, `exposure_tier: 4` (required by the schema test); the comment says it is deleted.
- `stack-c-mt5-vps`: unchanged, `pinning_required: true` stays (not pinned).

### Stack C

Not pinned (Wave 3b). The repository has only `pip install boto3 matplotlib pandas numpy` instructions and no VPS
version list. `boto3`, which the worker imports, is also missing from that `requirements.txt`; add it when
pinning.

## CI gates (read from the latest runs on `main`, counts only)

| Gate                | Run                             | Counts                                                   | Decision            |
| ------------------- | ------------------------------- | -------------------------------------------------------- | ------------------- |
| `SEMGREP_BLOCKING`  | 46137080145 (`0f472a14`, 11-28) | files 1589; error 0, warning 0, info 0; scan errors 0    | flipped to `'true'` |
| `OSV_BLOCKING`      | 45458359557 (`f5256850`, 11-24) | runtime critical 9, high 44, medium 38, low 1, unknown 1 | stays `'false'`     |
| `services-security` | 45265877603 (`f5256850`, 11-23) | same as the local run below                              | stays informative   |

No scanned file changed on `main` after those runs. Advisory databases may have.

**OSV remediation needed.** Runtime critical plus high per asset: `stack-c-mt5-vps` 40, `mt5-service-legacy`
8, `knowledge-service` 4, `stack-d-mcd-common` 1, `railway-gateway` 0.

- The Stack C figure comes through one dependency the scanner resolved from the unpinned ranges, not one of
  the three declared names. Recount after pinning.
- `mt5-service` also has direct pins that need upgrades: `pip-audit` on the resolved set (Windows, local)
  reports 52 packages, 9 with advisories, 38 advisories (all severities). That is its own dependency task.
- `knowledge-service` was not touched, built or deployed (hard gate in `waiting-on.md`).
- This change lowers unpinned requirement lines from 8 to 5.

**`services-security` readiness: not ready to block.** Local run of `services-audit-counts.mjs`, 2026-11-29:

| Service             | Vulnerable packages (critical / high / moderate) | Distinct advisories (high / moderate) |
| ------------------- | ------------------------------------------------ | ------------------------------------- |
| `money-service`     | 0 / 6 / 47                                       | 3 / 4                                 |
| `operation-service` | 0 / 6 / 47                                       | 3 / 4                                 |
| `railway-gateway`   | 0 / 0 / 6                                        | 0 / 3                                 |

All six high packages in each of the two services have only a major-version fix. Across the three services
there are 8 distinct advisories (3 high, 5 moderate); `waiting-on.md` item (e) records "6 service
major-upgrade advisories", which matches the high **package** count, not the advisory count. A gate at high
would fail today; a gate at critical only would pass, if Davin wants that instead.

## Commands

After the 2026-11-29 adjustments, `node --test 'scripts/security/*.test.mjs'` and `validate-vex.mjs` were run
again: 614 passed and the same one test failed; the inventory, parser and shift-left tests (49) all passed;
VEX PASS.

Cwd is the worktree root unless stated. Python 3.11.9, Node v24.22.3. The venvs were temporary, outside the
repository, and have been deleted.

| Command                                                              | Cwd           | Exit | Result                                              |
| -------------------------------------------------------------------- | ------------- | ---- | --------------------------------------------------- |
| `pip install --only-binary=:all: -r mt5-service/requirements.txt`    | temp venv     | 0    | `pip check`: no broken requirements                 |
| same, `--dry-run` for `manylinux`, Python 3.11                       | temp venv     | 0    | 52 distributions, 0 non-wheel                       |
| `python -m pytest tests -q -p no:cacheprovider`                      | `mt5-service` | 1    | 117 passed, 8 failed                                |
| same, with the old requirements (baseline venv)                      | `mt5-service` | 1    | 117 passed, the same 8 failed                       |
| `node --test 'scripts/security/*.test.mjs'`                          |               | 1    | 614 passed, 1 failed                                |
| `node --test behaviour-signals-probes.test.mjs` on a `HEAD` export   | temp copy     | 1    | the same test fails without this change             |
| `node scripts/security/validate-vex.mjs`                             |               | 0    | PASS                                                |
| `node scripts/security/shift-left-targets.mjs --out <temp>`          |               | 0    | 6 pip manifests, 5 unpinned lines, 0 issues         |
| new `pip-audit` step, extracted from the YAML and run with `bash -e` |               | 0    | counts line printed; missing report gives a warning |
| `prettier --end-of-line auto --check` on the YAML, README and `.mjs` |               | 0    | without the flag it flags only the CRLF checkout    |
| YAML parse (`js-yaml`) of both workflows and the inventory           |               | 0    |                                                     |
| `git diff --check`                                                   |               | 0    | `package.json` and lockfiles unchanged              |

- The 8 `mt5-service` failures: six `TestProIndicatorFunctions` tests import functions that no longer exist
  in `indicator_reader.py`; `test_resolve_batch` and `test_eightcap_forex_pairs` expect a `.i` symbol suffix.
  Pre-existing; no test or application code was changed. The task asked for passing tests: they do not all
  pass, with or without the pins.
- The one security test failure is `createBehaviourProbes: ... the token only to GitHub`
  (`behaviour-signals-probes.test.mjs:584`). It is outside this change. Whether CI sees it was not checked.

Skipped: Semgrep itself (Docker not used; the Node rule tests ran), OSV-Scanner locally (no binary
downloaded), any Linux run of the tests or of the new workflow, Bandit (step unchanged), the monolith type
check, lint, Jest and build (no application source or dependency changed).

## Review findings

No separate or independent review was run. One defect was found and fixed during the work: an unquoted
`:all:` made the workflow YAML invalid; the parse check above was run after the fix.

## Unconfirmed / found

- The first CI run of the pull request is the first Linux run of the new `python-security` steps.
- `SEMGREP_BLOCKING` now also applies to pull requests: an ERROR finding fails that job. Whether the check is
  required by the `main` ruleset was not checked.
- This worktree has no `.husky/_` folder, so Git ran no hook on commit or push. The pre-commit formatting
  check was run by hand with Prettier; the pre-push type check and quick tests were not run (no TypeScript or
  application code changed).
- With `mt5-service` now `production`, the posture and priority engines treat it as a live asset.
- Shared state (`current-state.md`, `waiting-on.md`) was not updated: the main checkout holds uncommitted
  edits to `waiting-on.md`. Pending items for it: Wave 3b (the two `pip freeze` lists) and the
  OSV remediation.
- Eight pre-existing `mt5-service` test failures were proposed as a separate task.
- `.claude/state/checkpoints/pre-compact-checkpoint.md` in the main checkout is open and belongs to other
  work (terminal chart); it was left as it is.
- Nothing was deployed; Railway, Vercel, both VPS hosts and every database were untouched.

## Next action and ownership

Davin and the Advisor review the pull request and its checks. The Executor stops after opening it, merges only
when told, and keeps ownership of these paths until acknowledged. Rollback after a merge is a revert of that
merge.

## After opening the pull request (2026-11-29)

[Pull request 549](https://github.com/ripper7375/trading-alerts-saas-public/pull/549), base `main`, label
`security-override`. Not merged. Auto-fix was enabled in the app after it opened; auto-merge is off.

First Linux CI reading, head `4999afb3`, about 11:45 UTC (12 checks passed, 1 failed, 1 skipped, 23 pending):

| Check                            | Result                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| `Custom Semgrep rules`           | pass, blocking mode: 1589 files, error 0, warning 0, scan errors 0; fixtures 13 of 13    |
| `Python Security Audit` (push)   | pass: 49 packages, 0 skipped, 9 with advisories, 38 advisories (informative); Bandit 0   |
| `Python Security Audit` (PR run) | pending                                                                                  |
| `Check for override changes`     | pass                                                                                     |
| `OSV-Scanner`                    | pending                                                                                  |
| `Validate security policy files` | **fail**: 615 tests, 614 pass; `behaviour-signals-probes.test.mjs:584`; VEX step not run |

**Cause of the failure.** The workflow runs `node --test 'scripts/security/*.test.mjs'`. This is a date bug on
`main`, not part of this change:

- `createBehaviourProbes` does not pass a clock to `createQueueProbe`, so the queue sample is stamped with the
  real time.
- The test evaluates at a fixed `2026-11-22T12:00:00Z`, so since that moment the sample counts as being from
  the future and is dropped. The last green run of the workflow on `main` was 2026-11-22T11:19Z.

**Fixed on the branch** under Auto-fix, after the app reported the failure. This adds two files to the pull
request beyond the seven first authorized:

- `scripts/security/behaviour-signals-probes.mjs`: `createBehaviourProbes` takes an optional `now` and passes it
  to `createQueueProbe`. Its two runtime callers pass none, so they still use the real time.
- `scripts/security/behaviour-signals-probes.test.mjs`: the failing test passes `now: () => NOW`.

Local checks after the fix: `node --test 'scripts/security/*.test.mjs'` 615 passed, 0 failed (exit 0);
`validate-vex.mjs` PASS (exit 0); Prettier check clean. The local results above that name one failing security
test describe the state before this fix.

Linux results read before the push, head `4999afb3`: both `Python Security Audit` runs, `Custom Semgrep rules`
and the OSV scan job passed; the only failure was `Validate security policy files`. CI for the fix commit is
read on the pull request.

## Final CI, head `90c4e7be`, 2026-11-29 11:59 UTC (not in the merged commit)

- All 48 reported checks passed; none failed or was pending. `mergeable` MERGEABLE, merge state CLEAN. Not
  merged. The pull request description was updated for the clock fix, as Davin asked.
- Security script tests on Linux: 615 passed, 0 failed; VEX PASS. `Custom Semgrep rules`: blocking, 1589 files,
  0 error findings.
- OSV (informational): runtime critical 9, high 44, the same as before the pins; unpinned requirement lines
  8 to 5. `mt5-service-legacy` runtime is critical 1, high 7, as before, so the pins did not change it.
- `main` moved to `1b156784` (pull request 548, terminal chart) after the checks started. It shares no file with
  this branch. The Semgrep run on that commit: 1595 files, 0 error findings. This branch's checks were not
  re-run on top of it.

## After the merge (2026-11-29, not committed)

Davin authorized the merge and the clean-up. Pull request 549 was merged at 12:02:54 UTC as
`359a10d22ce065d64bf85d85245963882707ca9a`. GitHub deleted the remote branch; the worktree and the local
branch were removed. The Source path above no longer exists.

Main checkout: `git pull --ff-only --no-autostash` moved it from `1b156784` to `359a10d2` (9 files, none of them
dirty or untracked locally). No stash was made and `git status` was identical before and after. Of 613 dirty or
untracked files hashed, 612 were identical; `INPUTS-from-computer-1.md` (two-computer sync folder) was
rewritten by the repository's `reference-transaction` hook with the new `HEAD`.

Post-merge checks on `359a10d2`, read about 12:14 UTC:

- 12 workflows: 11 succeeded. `Check Production Migration Status` failed, as expected: the only unapplied
  migration is `20261114000000_add_trendline_context_tables`, and it failed on the two earlier `main` commits.
- Vercel: deployment completed. Railway `operation-service`, `railway-gateway` and `pgbouncer`: no deployment
  needed (watched paths not modified). `money-service` reports no status and is deployed by hand; nothing under
  it changed.
- Not done: no live check of the Vercel site or any service; the Thai MT5 VPS and the Stack C VPS were not
  touched, so this session installed the new `mt5-service` pins nowhere.

Open: Wave 3b (both VPS version lists), the `mt5-service` dependency upgrade, the OSV remediation, and the
shared state files (`current-state.md`, `waiting-on.md`), which were not updated.
