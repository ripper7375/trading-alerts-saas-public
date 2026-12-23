# Handoff: e-mail SDK upgrade, production dependency cleanup (2026-12-23)

**State:** branch `fix/security-email-deps`, rebased onto `origin/main` `b1df0272` and offered as a pull request (approved
by Davin). **Not merged, not deployed.** No migration, no new environment variable.

## Change

- `resend` `^2.1.0` -> `^6.50.0` (root and `operation-service`). The newest release older than the 72-hour cooldown was
  used.
- `@react-email/components` removed from the root: no file imported it, and npm marks it as no longer supported.
- Both senders now pass `replyTo` (was `reply_to`). The new SDK ignores `reply_to` without an error.
- The two `pnpm.auditConfig.ignoreGhsas` entries that waited for this upgrade are removed
  ([rule](../../.claude/rules/security-overrides.md)).
- No `overrides` / `pnpm.overrides` change.

## Behaviour

- The request posted to `https://api.resend.com/emails` has the same fields as before; the `resend-wire` tests (root and
  `operation-service`) passed on 2.1.0 before the upgrade, failed on 6.x with the old option name, and pass now.
- A network failure now comes back as an `error` result instead of a thrown exception. Callers still get
  `success: false`; the message text is the SDK's generic one.
- **Not verified:** no real e-mail was sent. After deploying, send one support-contact message and one password reset and
  check delivery and the reply-to address.

## Lockfiles

- `pnpm-lock.yaml`: 5 packages added, 56 removed, no version changed for any other package.
- `operation-service/package-lock.json`: only `resend` changed version; 4 added, 40 removed. `fs.realpath` and
  `inflight` became `devOptional` because their production parent left. An unrelated `devOptional` flag on `cross-spawn`
  that npm drops was restored by hand.

## Results (Node 24.22.3)

Root rows ran on `e4b31ada`; the `operation-service` rows were rerun after the rebase onto `b1df0272`, and the pre-push
hook reruns the root type check and tests there.

| Step                                   | Result                                             |
| -------------------------------------- | -------------------------------------------------- |
| `pnpm install --frozen-lockfile`       | exit 0                                             |
| `pnpm audit --prod --audit-level=high` | exit 0 (one accepted high)                         |
| root `type-check`, `lint`, `build`     | exit 0                                             |
| root `test:ci`                         | exit 0: 28,300 passed, 101 skipped                 |
| `operation-service` `npm ci`, `build`  | exit 0                                             |
| `operation-service` `jest`             | exit 0: 1,391 passed, 8 skipped (`--maxWorkers=2`) |
| `operation-service` `npm audit`        | exit 1: one high that the root already accepts     |

## Notes

- The PR needs the `security-override` label, because `pnpm.auditConfig` changed.
- This machine has `ignore-scripts=true`: build `packages/types` and run `prisma generate` by hand after an install.
