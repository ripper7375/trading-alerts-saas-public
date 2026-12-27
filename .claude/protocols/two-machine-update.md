# catch-up: the two-computer update (binding when `main` has new commits)

Davin works on two computers. Syncthing mirrors the working files but never `.git`, so git on each
computer has to be moved separately. Give him the three steps so he does not forget. This applies to
every agent: Claude Code, Codex, Antigravity. Approved by Davin on 2026-12-26.

**Name (Davin, 2026-12-27):** these three steps are **catch-up**. When Davin says "ทำ catch-up", or an
agent tells him to "ทำ catch-up", both mean exactly this. **realign** is the other procedure, for the
cases where catch-up stops. Design, history and how to change the system:
`davintrade-git-catch-up/git-catch-up-manifest-work-completion.md` (untracked, main checkout only).

## When to tell him

- In the final report after any merge to `main`.
- In your first reply of a session, when `git fetch -q origin main` and then
  `git rev-list --count main..origin/main` print more than 0.

Davin runs the commands and pastes the results. Do not run them for him.

## The two computers

| Computer | Repo folder                                  |
| -------- | -------------------------------------------- |
| 1        | `D:\SaaS Project\trading-alerts-saas-public` |
| 2        | `D:\SaaS`                                    |

`.git/realign-computer-id` in the main checkout says which one you are on. Step 1 runs on the computer
he is using, step 3 on the other one. If the other computer has already pulled (its
`INPUTS-from-computer-N.md` or the head-guard warning shows the newer HEAD), skip to step 3 here.

## The three steps (give only the commands for his direction)

Before step 1, Syncthing shows **Up to Date** on both computers.

**Step 1.** Pull on one computer. The command prints `STEP 1 STOPPED` when the checkout is not on
`main` or the pull fails.

Computer 2:

```powershell
if ((git -C D:\SaaS branch --show-current) -ne 'main') { 'STEP 1 STOPPED: not on main. Do not continue.' } else { git -C D:\SaaS pull --ff-only; if ($LASTEXITCODE) { 'STEP 1 STOPPED: git pull failed, see the error above. Do not continue.' } }
```

Computer 1:

```powershell
if ((git -C 'D:\SaaS Project\trading-alerts-saas-public' branch --show-current) -ne 'main') { 'STEP 1 STOPPED: not on main. Do not continue.' } else { git -C 'D:\SaaS Project\trading-alerts-saas-public' pull --ff-only; if ($LASTEXITCODE) { 'STEP 1 STOPPED: git pull failed, see the error above. Do not continue.' } }
```

**Step 2.** Wait until Syncthing shows **Up to Date**.

**Step 3.** On the other computer, move git only. Never `git pull` there: Syncthing has already
delivered the files.

Computer 1:

```powershell
& 'D:\SaaS Project\trading-alerts-saas-public\davintrade-git-catch-up\catch-up-step3.ps1' -Repo 'D:\SaaS Project\trading-alerts-saas-public'
```

Computer 2:

```powershell
& 'D:\SaaS\davintrade-git-catch-up\catch-up-step3.ps1' -Repo 'D:\SaaS'
```

Expected: `DONE. ... now on: main @ <the same commit>`, with `modified` and `missing` equal to the
first computer's (0 when nothing is pending there). The last line, `Do not restore, clean or commit
yet`, is normal.

## Stop here

- `cannot lock ref`: run the same command once more.
- `STEP 1 STOPPED`: do not run steps 2 and 3. This is **not** a realign case by itself: read the error
  and `git status` on that computer first (wrong branch, local edits, diverged history, network).
- Step 3 says `STOPPED` or the script is missing, or the counts differ after Syncthing is Up to Date:
  use the realign manual,
  `davintrade-node-issue-and-git-sync-bw-2-machines/git-sync-between-2-machines-operations-manual-th.md`
  (untracked, so it exists only in the main checkout). If step 3 says `a git operation is in progress`,
  wait a moment and run it once more first.
- Never restore, reset or discard a file without Davin's yes.
