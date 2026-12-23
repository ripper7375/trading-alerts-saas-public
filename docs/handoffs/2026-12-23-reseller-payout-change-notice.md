# Handoff — reseller wording for the `PAYOUT_DETAILS_CHANGED` notice

**Date:** 2026-12-23 · **Branch:** `feat/reseller-payout-change-notice` (from `origin/main` `12b4dc6d`)
**Status:** implemented and verified locally; not merged, not deployed; no migration.
**Gate:** the branch changes `money-service`, so Davin's explicit sign-off is required before merge.

## What changed

- **Payload:** same event type, new optional `accountKind: 'AFFILIATE' | 'RESELLER'`. The reseller
  producer sends `'RESELLER'`; the affiliate producer is unchanged and omits it.
- **Consumer (`operation-service`):** missing `accountKind` means `'AFFILIATE'`. Any other value
  (including `null` or lower case) is skipped as `invalid-payload`: no e-mail, no alert, no retry.
- **E-mail:** a reseller gets "DavinTrade reseller account" wording and a link to
  `/reseller/dashboard`. Affiliate output is byte-identical to before in all 20 locales (compared with
  a capture taken before the edit).
- **In-app alert:** a reseller's message says "DavinTrade reseller account". Alert messages are stored
  and shown in English for every alert type, so this text is **not** localized. The type label on the
  activity page is already translated and names no account kind, so no app dictionary changed.

## Decisions to review

- The red "Secure My Account" button still goes to `/settings/security` for both kinds. The dashboard
  link sits below it: a person who did not make the change must secure the account first.
- The reseller sentence says "DavinTrade", while other e-mail texts and subjects say "Trading Alerts".

## Draft translations

Two new keys, `payoutDetails.resellerBody` and `payoutDetails.resellerDashboard`, in both copies of the
catalog (`lib/email/i18n/` and its mirror in `operation-service`). `en-GB` inherits `en-US`.
**Drafts, not reviewed by a native speaker (18):** es, de, pt, pt-BR, it, ja, ar, fr, ko, zh, zh-TW,
ur, hi, vi, id, th, tr, ms-MY.

## Rollout order

1. Deploy `operation-service` and `operation-service-worker`. A push to `main` does this by itself.
   It also rebuilds the monolith on Vercel, which does not send this e-mail.
2. Then Davin deploys `money-service` by hand.

The reverse order loses no e-mail: an older consumer ignores the new field and would word a reseller's
notice as an affiliate's. That needs `RESELLER_WISE_PAYOUT_ENABLED` on, which it is reported not to be
(production value not checked in this session). Keep it off until both are Active. A reseller event
already queued without `accountKind` would also be worded as an affiliate's.

Runbook A.8: the event type is unchanged and the field is optional, so the outbox publisher does not
need to be switched off.

## Verification (Windows, this worktree)

| Where             | Command                                                                | Exit | Result                       |
| ----------------- | ---------------------------------------------------------------------- | ---- | ---------------------------- |
| money-service     | `npx tsc --noEmit`                                                     | 0    |                              |
| money-service     | `npm run build`                                                        | 0    |                              |
| money-service     | `npx jest` (default workers), first run                                | 1    | one worker ran out of memory |
| money-service     | `npx jest --maxWorkers=2`                                              | 0    | 1785 passed, 53 skipped      |
| money-service     | `npx jest` (default workers), repeat run                               | 0    | 1785 passed, 53 skipped      |
| operation-service | `npx tsc --noEmit`                                                     | 0    |                              |
| operation-service | `npm run build`                                                        | 0    |                              |
| operation-service | `npx jest`                                                             | 0    | 1388 passed, 8 skipped       |
| root              | `jest __tests__/lib/i18n/compulsory-translation-coverage.test.ts`      | 0    | 20 passed                    |
| root              | `jest __tests__/lib/email __tests__/lib/i18n` + security-activity page | 0    | 1702 passed                  |
| root              | `npm run validate:types`                                               | 0    |                              |
| root              | `npm run validate:lint`                                                | 0    |                              |

The crash was in `reseller-wise-payout.spec.ts` ("Jest worker ran out of memory", no failed
assertion). That spec passes alone (21/21) and the default-worker repeat passed, so the crash did not
reproduce; its cause was not investigated. The full root `test:ci` was not run.
