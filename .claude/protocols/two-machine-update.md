# Two-computer update reminder (binding when `main` has new commits)

Davin works on two computers. Syncthing mirrors the working files but never `.git`, so git on each
computer has to be moved separately. Give him the three steps so he does not forget. This applies to
every agent: Claude Code, Codex, Antigravity. Approved by Davin on 2026-12-26.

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

**Step 1.** Pull on one computer.

Computer 2:

```powershell
git -C D:\SaaS pull --ff-only
```

Computer 1:

```powershell
git -C 'D:\SaaS Project\trading-alerts-saas-public' pull --ff-only
```

**Step 2.** Wait until Syncthing shows **Up to Date**.

**Step 3.** On the other computer, move git only. Never `git pull` there: Syncthing has already
delivered the files.

Computer 1:

```powershell
& 'D:\SaaS Project\trading-alerts-saas-public\sync-folder\step1-point-to-main.ps1' -Repo 'D:\SaaS Project\trading-alerts-saas-public'
```

Computer 2:

```powershell
& 'D:\SaaS\sync-folder\step1-point-to-main.ps1' -Repo 'D:\SaaS'
```

Expected: `DONE. ... now on: main @ <the same commit>`, with `modified` and `missing` equal to the
first computer's (0 when nothing is pending there). The last line, `Do not restore, clean or commit
yet`, is normal.

## Stop here

- `cannot lock ref`: run the same command once more.
- Pull refuses (local edits or diverged history), the checkout is not on `main`, the script says
  `STOPPED` or is missing, or the counts differ after Syncthing is Up to Date: stop and use the realign
  manual, `davintrade-node-issue-and-git-sync-bw-2-machines/git-sync-between-2-machines-operations-manual-th.md`
  (untracked, so it exists only in the main checkout).
- Never restore, reset or discard a file without Davin's yes.
