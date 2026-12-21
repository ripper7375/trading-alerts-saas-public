# PRO Countdown Push (Phase 3: P3-1 to P3-6) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a code is redeemed or a plan is withdrawn, tell the user's open `/usage` meter to re-read now, so it updates within seconds instead of at its next 30-second tick.

**Architecture:** operation-service's outbox consumer publishes a no-data signal on a new Redis channel for the two events that can change a code plan; its realtime gateway (already subscribed to Redis for alerts) relays it as the Socket.IO event `pro_time_changed` to the room `user:{id}`. In the monolith, a render-nothing bridge component, mounted only for a code-plan user, listens through the existing `useRealtimeSocket` and calls the countdown hook's new `wake()`, which re-syncs without breaking the 5-second gap. Polling stays as the safety net.

**Tech Stack:** NestJS 11 (operation-service), Socket.IO with the Redis adapter, ioredis, Jest 30 with ts-jest (operation-service); React 19.3, `socket.io-client`, Jest 29 with Testing Library 14 and fake timers (monolith).

**Spec:** `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-phase-3-push-design.md` — §1 (F-9 to F-15), §4 (the design), §7 (AD-25 to AD-31, OD-9, OD-10), and the main design §7 and AD-9, AD-14, AD-18.

**Prerequisite:** Phase 1 (Plans 1 to 3) is committed on `feat/pro-countdown-meter`. Plan 4 is not required: with it, the history row appears after a push because the hook's guarded `router.refresh()` runs when time is added; without it the chip alone appears.

## Global Constraints

- **Names (exact):** Redis channel `pro-time:changed`; message `{"userId":"<id>"}` and no other key; Socket.IO event `pro_time_changed` with **no arguments**; room `user:{id}`; env switch `PRO_COUNTDOWN_PUSH_ENABLED` (off only when exactly `'false'`, default on).
- **Which events signal:** `RESELLER_CODE_REDEEMED` and `TIER_DOWNGRADED` only; the user is `event.aggregateId`.
- **Consumer rule (⚠):** the signal is published right after the known-type check and before any payload check, claim or e-mail work; it is **not awaited**; a rejection or a synchronous throw is caught and logged (event id and error name only); nothing about it changes the returned status, the claim logic or the e-mail. **Every existing test of `OutboxConsumerService` passes without edit** (the spec's `FakeRedis` helper may gain a `publish` mock).
- **Gateway rule (⚠):** no change to the handshake, authentication, room names, the sweep or the `alerts:fired` path. The second channel is a **second `subscribe` call**, so the existing assertion `subscribe` called with `'alerts:fired'` still passes unedited.
- **Socket hook rule:** `useRealtimeSocket` gains one **optional** callback; existing callers and `__tests__/hooks/use-realtime-socket.test.ts` pass without edit.
- **Client isolation (F-14):** `useProCountdown` (and its tests) never import `useRealtimeSocket` or `useSession`. `ProPlanCountdown` reaches them only through `ProTimePushBridge`, which is rendered only when `push` is true; the component's test file mocks the bridge module (a file-level mock, so the socket and next-auth modules are never loaded there). The existing hook and component tests need no `SessionProvider`.
- **`wake()` values:** re-sync at once when at least 5 s (`RESYNC_MIN_GAP_MS`) have passed since the last call; otherwise **one** call at the end of the gap; any number of signals during a call or a gap make one extra call; ignored while the tab is hidden, after unmount, and while the last call failed (the backoff or a `Retry-After` is in charge); the 30-second chain restarts after every re-sync as today.
- **No new endpoint, no CORS or CSP change, no migration, no new environment variable in operation-service or money-service.** No real hostnames or addresses in any tracked file (non-negotiable 9).
- **Commands.** Monolith: `npx.cmd jest <path> --coverage=false` from `D:\SaaS`. operation-service: `npx.cmd jest <path>` and `npx.cmd tsc --noEmit` from `D:\SaaS\operation-service` (it has no ESLint config; Prettier runs from the repo root with `--check --end-of-line auto` on the changed files only; its Jest picks up `src/**/*.spec.ts`; there are no stale compiled `.js` files in its `src`).
- **Read the bundled Next.js guide before Task 5** (`CLAUDE.md`): find the Client Components page in `node_modules/next/dist/docs/` (use Glob) and heed any deprecation notice before writing the bridge.
- **Commit only when Davin has said so for this plan;** each task ends with a checkpoint.

## Decisions taken

The decisions are AD-25 to AD-31 of the Phase 3 design (§7.1). Davin's approval of this plan covers them. **⚠ NEEDS EXPLICIT SIGN-OFF** (not covered by the general approval): the edits to `operation-service/src/outbox/outbox-consumer.service.ts` (Task 3, the billing e-mail path) and `operation-service/src/realtime/realtime.gateway.ts` (Task 2). Open questions OD-9 (a same-browser `BroadcastChannel` complement) and OD-10 (the default of the switch) are answered by the recommendations in the design unless Davin says otherwise.

## Review Focus

1. A signal for an event whose e-mail payload is unusable still goes out, and a rejecting `publish`, a throwing `getClient()` and a `null` client change neither the status nor the e-mail (Task 3).
2. A redelivered event signals twice; the client turns that into one call (Tasks 3 and 4).
3. A signal for user A never reaches user B, and an unknown channel or a malformed message emits nothing (Task 2).
4. Five signals within a second make one extra call at the end of the 5-second gap, never five (Task 4).
5. A signal while the tab is hidden, after unmount, or while the last call failed makes no call (Task 4).
6. A PRO user who is not on a code plan: no bridge, no token request, no socket (Task 5).
7. The compulsory-translation scan with `hooks/use-realtime-socket.ts` in the page's import graph (its literals that equal dictionary keys, `ALERT`, `SYSTEM`, `HIGH`, are all-caps and exempt, checked while planning) (Task 5).

---

### Task 1: The signal helper (P3-1)

**Files:**

- Create: `operation-service/src/realtime/pro-time-signal.ts`
- Test: `operation-service/src/realtime/pro-time-signal.spec.ts`

**Interfaces:**

- Consumes: `PublisherLike` from `../alert-engine/notify-bridge.service` (`publish(channel, message): Promise<unknown>`).
- Produces:

```ts
export const PRO_TIME_CHANGED_CHANNEL = 'pro-time:changed';
export const PRO_TIME_CHANGED_EVENT = 'pro_time_changed';
export interface ProTimeChangedMessage {
  userId: string;
}
export function parseProTimeChanged(raw: string): ProTimeChangedMessage | null;
export function publishProTimeChanged(
  redis: PublisherLike,
  userId: string
): Promise<unknown>;
```

- [ ] **Step 1: Baselines.** From `D:\SaaS\operation-service` run the whole suite once in the background (`npx.cmd jest > <scratchpad>\op-baseline.log 2>&1`) and note the `Tests:` and `Test Suites:` totals and any failing suite; run `npx.cmd tsc --noEmit` (expected exit 0).
- [ ] **Step 2: Write the failing spec.** Tests: `names the channel and the event` (the two constants); `publishes exactly the user id on the channel`: a fake `{ publish: jest.fn().mockResolvedValue(1) }` receives `('pro-time:changed', '{"userId":"u1"}')`; `parseProTimeChanged accepts a good message and returns only the user id` (a raw string with an extra key returns `{ userId: 'u1' }`); `parseProTimeChanged drops malformed input`: invalid JSON, `'null'`, `'[]'`, `'{}'`, `{"userId":""}`, `{"userId":42}` all give `null`.
- [ ] **Step 3: Run to see it fail.** `npx.cmd jest src/realtime/pro-time-signal.spec.ts`. Expected: FAIL (module missing).
- [ ] **Step 4: Implement** the module (a `JSON.parse` guarded by `try`; a message is valid only when `userId` is a non-empty string).
- [ ] **Step 5: Run: PASS.** **Step 6: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; Prettier check on both files.

### Task 2: The gateway relays the signal (P3-2, ⚠)

**Files:**

- Modify: `operation-service/src/realtime/realtime.gateway.ts`
- Test: `operation-service/src/realtime/realtime.gateway.spec.ts` (extend), `operation-service/src/realtime/realtime.gateway.e2e.spec.ts` (extend)

**Interfaces:**

- Consumes: Task 1's constants and `parseProTimeChanged`.
- Produces: `RealtimeGateway.deliverProTimeChanged(userId: string): void` (emits `pro_time_changed` with no arguments to `user:{userId}`); a second subscription in `afterInit`; the `message` handler branching by channel.

- [ ] **Step 1: Write the failing unit tests** in `realtime.gateway.spec.ts` (inside `describe('RealtimeGateway')`, which already builds `gateway`, `fakeRedis` and `fakeServer`; the handler is the second argument of the `fakeRedis.on` call whose first argument is `'message'`):
  - `afterInit also subscribes to pro-time:changed`: `fakeRedis.subscribe` called with `'pro-time:changed'` (the existing test that it was called with `'alerts:fired'` stays untouched).
  - `emits pro_time_changed with no arguments to the user's room only`: calling the handler with `('pro-time:changed', '{"userId":"user-42"}')` makes `fakeServer.to` be called once with `'user:user-42'`, and the `emit` it returned is called with exactly `('pro_time_changed')`.
  - `ignores a malformed pro-time message and a message on another channel`: `('pro-time:changed', 'nope')` and `('other:channel', '{"userId":"user-42"}')` leave `fakeServer.to` uncalled.
  - `still delivers an alert from alerts:fired` is covered by the existing tests; run them unedited.
- [ ] **Step 2: Write the failing e2e test** in `realtime.gateway.e2e.spec.ts`, in the style of its existing alert test (real `socket.io-client`, minted token, the in-memory `FakeRedisBus`): `a client in the user's room receives pro_time_changed and another user's client does not`: two authenticated clients for two users; publish `{"userId":"<A>"}` on `pro-time:changed` through the bus; client A receives the event (no arguments) within 1 s; client B receives nothing within 300 ms.
- [ ] **Step 3: Run to see them fail.** `npx.cmd jest src/realtime/realtime.gateway.spec.ts src/realtime/realtime.gateway.e2e.spec.ts`. Expected: FAIL (the new tests only).
- [ ] **Step 4: Implement.** In `afterInit`, branch the `message` handler on the channel (the `alerts:fired` branch keeps its exact body), and add `await this.alertsSubscriber.subscribe(PRO_TIME_CHANGED_CHANNEL)` after the existing subscribe; log a warning for a malformed message, as the alert branch does; add `deliverProTimeChanged`.
- [ ] **Step 5: Run: PASS** (both files, the whole `src/realtime` folder). **Step 6: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; Prettier check.

### Task 3: The consumer signals (P3-3, ⚠)

**Files:**

- Modify: `operation-service/src/outbox/outbox-consumer.service.ts`
- Test: `operation-service/src/outbox/outbox-consumer.service.spec.ts` (extend)

**Interfaces:**

- Consumes: `publishProTimeChanged` (Task 1), the service's existing `RedisService`.
- Produces: a private `signalProTimeChanged(event)` called from `processEvent`; no change to the public signature or the result.

- [ ] **Step 1: Write the failing tests** in a new `describe('PRO time signal (Phase 3)')` of the consumer spec. Add `publish = jest.fn().mockResolvedValue(1)` to its `FakeRedis` helper (make it `mockRejectedValue`-able per test). Use the spec's own fixtures for a valid `RESELLER_CODE_REDEEMED` and `TIER_DOWNGRADED` event:
  - `signals the user's open meter when a code is redeemed`: `processEvent` returns `processed` and `publish` was called once with `('pro-time:changed', '{"userId":"<aggregateId>"}')`.
  - `signals when a plan is withdrawn`: the same for `TIER_DOWNGRADED`.
  - `signals even when the e-mail payload is unusable`: a `RESELLER_CODE_REDEEMED` with a bad payload returns `skipped` / `invalid-payload` **and** `publish` was called once.
  - `does not signal any other event type`: `TIER_UPGRADED`, `PAYMENT_SUCCEEDED` and `SUBSCRIPTION_CANCELLED` leave `publish` uncalled.
  - `signals before the e-mail is sent`: `publish.mock.invocationCallOrder[0]` is smaller than that of the mocked e-mail function.
  - `a failing publish changes nothing`: `publish` rejecting, and `getClient` throwing once, both leave the result `processed`, the e-mail sent once, the claim marked done, and one warning logged that contains the event id and no payload.
  - `signals again for a redelivered event` (the duplicate is harmless): the second delivery returns `skipped` / `duplicate` and `publish` has been called twice.
- [ ] **Step 2: Run to see them fail.** `npx.cmd jest src/outbox/outbox-consumer.service.spec.ts`. Expected: FAIL (the new tests only; every old test passes).
- [ ] **Step 3: Implement.** A constant set of the two event types; in `processEvent`, immediately after the known-type check, `if (SIGNAL_EVENT_TYPES.has(event.eventType)) this.signalProTimeChanged(event)`. The method wraps the call in `try`, does not await, attaches a `.catch` to the returned promise, and warns with `{ outboxEventId, error: <error name> }`.
- [ ] **Step 4: Run: PASS** (the whole `src/outbox` folder). **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; the whole operation-service suite equals the Step 1 baseline of Task 1 plus the new tests; Prettier check.

### Task 4: `wake()` in the countdown hook (P3-4)

**Files:**

- Modify: `components/usage/use-pro-countdown.ts`
- Test: `__tests__/components/usage/use-pro-countdown.test.tsx` (extend)

**Interfaces:**

- Consumes: the existing internals (`resync`, `lastFetchAt`, `fetching`, `hidden`, `disposed`, `failures`).
- Produces: `ProCountdownView` gains `wake: () => void`, **stable across renders** (a ref-backed callback); inert after unmount.

- [ ] **Step 1: Write the failing tests** (the existing harness; fake time; `result.current.wake()` is called inside `act`):
  - `wake re-syncs at once when the 5 s gap allows`: mount, advance 6 s (no call yet), `wake()`, advance 0: one call.
  - `wake inside the gap makes one call at the end of it`: mount, advance 1 s, `wake()`: no call; advance 3 999 ms: none; advance 1 ms: one call.
  - `a burst inside the gap makes one call, at the end of it`: five `wake()` calls at +1 s: no call until +5 s, then exactly one.
  - `a burst when the gap allows makes one call now and at most one follow-up`: five `wake()` calls at +6 s: one call at once and one more 5 s later, never five.
  - `a signal during a call causes one follow-up after the gap`: hold the first answer, `wake()` while it is in flight, release it: exactly one more call, 5 s after the first.
  - `wake is ignored while hidden`: hide, `wake()`, advance 60 s: no call and `jest.getTimerCount()` is 0.
  - `wake is ignored while the last call failed`: a 5xx at +30 s, then `wake()`: the next call is the 30 s backoff, not 5 s.
  - `wake does nothing after unmount and keeps one identity`: the function is the same object after a tick; after `unmount()` calling it makes no call.
- [ ] **Step 2: Run to see them fail.** `npx.cmd jest __tests__/components/usage/use-pro-countdown.test.tsx --coverage=false`. Expected: FAIL (the new tests only).
- [ ] **Step 3: Implement.** In the effect, add `onSignal` with the values of Global Constraints (`fetching` and `wakePending` handling; after a call ends, a pending signal runs `onSignal` again, which respects the gap), store it in a ref the stable `wake` calls, and reset the ref on cleanup. The 30-second chain is untouched.
- [ ] **Step 4: Run: PASS** (all of the hook's tests, old and new). **Step 5: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; `npx.cmd eslint components/usage __tests__/components/usage`; Prettier check.

### Task 5: The socket option, the bridge, the switch and the page (P3-5)

**Files:**

- Modify: `hooks/use-realtime-socket.ts`, `components/usage/pro-plan-countdown.tsx`, `lib/billing/pro-countdown/read.ts`, `app/usage/page.tsx`
- Create: `components/usage/pro-time-push-bridge.tsx` (`'use client'`)
- Test: `__tests__/hooks/use-realtime-socket.test.ts` (extend), `__tests__/components/usage/pro-time-push-bridge.test.tsx`, `__tests__/components/usage/pro-plan-countdown.test.tsx` (extend), `__tests__/lib/billing/pro-countdown/read.test.ts` (extend), `__tests__/app/usage-page.test.tsx` (extend)

**Interfaces:**

- Consumes: `view.wake` (Task 4), `useRealtimeSocket` options.
- Produces:

```ts
// hooks/use-realtime-socket.ts
interface UseRealtimeSocketOptions {
  /* existing */ onProTimeChanged?: () => void;
}
// components/usage/pro-time-push-bridge.tsx
export function ProTimePushBridge(props: { onSignal: () => void }): null;
// components/usage/pro-plan-countdown.tsx: props gain `push?: boolean` (default false)
// lib/billing/pro-countdown/read.ts
export function isProCountdownPushEnabled(): boolean; // false only when process.env['PRO_COUNTDOWN_PUSH_ENABLED'] === 'false'
```

- [ ] **Step 1: Write the failing tests.**
  - `use-realtime-socket.test.ts`: `calls onProTimeChanged when the server emits pro_time_changed` (`capturedHandlers['pro_time_changed']()` calls the option once) and `ignores the event when no callback is given` (no throw).
  - `pro-time-push-bridge.test.tsx`: mock `@/hooks/use-realtime-socket`; rendering `<ProTimePushBridge onSignal={fn} />` calls the hook once with an `onProTimeChanged` that calls `fn`, and the container is empty.
  - `pro-plan-countdown.test.tsx`: mock `@/components/usage/pro-time-push-bridge` with a stub that records `onSignal` and renders `data-testid="push-bridge-stub"`: `renders the push bridge only when push is on` (absent when `push` is omitted or false, present when true); `the bridge signal re-reads the plan` (with `push`, advance 6 s, call the recorded `onSignal` inside `act`, advance 0: `mockFetch` called once).
  - `read.test.ts`: `isProCountdownPushEnabled is false only for the exact value false` with the same table as the kill-switch test, on `PRO_COUNTDOWN_PUSH_ENABLED`.
  - `usage-page.test.tsx`: extend the `read` mock with `isProCountdownPushEnabled`; make the component stub show `data-push`; `passes push on by default` and `passes push off when the push switch is off`.
- [ ] **Step 2: Run to see them fail.** `npx.cmd jest __tests__/hooks/use-realtime-socket.test.ts __tests__/components/usage __tests__/lib/billing/pro-countdown/read.test.ts __tests__/app/usage-page.test.tsx --coverage=false`. Expected: FAIL (the new tests only).
- [ ] **Step 3: Implement** in this order: the optional callback in `useRealtimeSocket` (a ref, as the other callbacks, plus `socket.on('pro_time_changed', …)`); `isProCountdownPushEnabled` in `read.ts`; the bridge; the `push` prop and `{push && <ProTimePushBridge onSignal={view.wake} />}` in `ProPlanCountdown`; and in the page `push={isProCountdownPushEnabled()}`, with a line in the header comment naming the push switch.
- [ ] **Step 4: Run: PASS** (the same command). **Step 5: The translation scan.** `npx.cmd jest __tests__/lib/i18n --coverage=false`. Expected: PASS. If `compulsory-translation-coverage` names a literal from the socket hook or the bridge, change that literal in the new code; do not add translations for unrelated keys.
- [ ] **Step 6: Checkpoint (no commit):** `npx.cmd tsc --noEmit`; `npx.cmd eslint hooks components/usage lib/billing/pro-countdown app/usage __tests__/hooks __tests__/components/usage __tests__/app/usage-page.test.tsx`; Prettier check on every changed file.

### Task 6: Gates, documents and session close (P3-6)

**Files:**

- Modify: `.claude/state/current-state.md` (new entry at the top; rotate per the protocol), `davintrade-pro-plan-countdown-meter/plans/README.md` (tick Plan 5), `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-architecture-design.md` (check §7 and §14.4, already written)

**Interfaces:** none.

- [ ] **Step 1: operation-service gates.** From `D:\SaaS\operation-service`: the whole suite (`npx.cmd jest`, background) equals the Task 1 baseline plus the new tests with no new failure; `npx.cmd tsc --noEmit` exits 0.
- [ ] **Step 2: Monolith gates.** `npm run test:ci` (background): only `application-flow.test.ts` fails, as on the untouched tree, and the suites passed equal the Plan 4 total plus the new suites (the bridge and any new file); `npx.cmd tsc --noEmit` exits 0; `npx.cmd eslint` on every changed and new monolith file exits 0; Prettier `--check --end-of-line auto` on every changed file in both projects is clean; `npm run build` exits 0.
- [ ] **Step 3: Documents.** In the main design, §7 already points to the Phase 3 design and §14.4 already records D-4 to D-6 (written when the plans were made): check both still match what was built. Tick Plan 5 in the README. Session entry per `session-lifecycle.md`, slug `pro-countdown-push`, action-first. **Needs from Davin:** deploy operation-service first (then the monolith); check `OUTBOX_PUBLISHER_ENABLED=true` on the money-service Railway service (F-15); the manual check below. **Changed & verified:** the files and totals of both projects. **Unconfirmed:** nothing was run against a live Redis, a live gateway or a signed-in browser. Rotate if the file now holds 3 entries and run `node scripts/agents/check-operating-docs.mjs`.
- [ ] **Step 4: Manual check for Davin** (the Executor does not log in), with the seeded dev user of the e2e spec, after operation-service is deployed to the dev environment: (1) open `/usage` in tab A, redeem a code in tab B: the chip and (with Plan 4) the new history row appear in about 3 to 10 s; (2) set `PRO_COUNTDOWN_PUSH_ENABLED=false`, reload: the chip takes up to 30 s and no socket is opened (Network panel); (3) stop operation-service: polling takes over with no error shown; (4) a card, bank-transfer, partner, trial and FREE user: no token request, no socket; (5) let a code plan run out and the hourly check withdraw it: the page switches to the no-meter view within seconds of the job.
- [ ] **Step 5: Report to Davin** (the same three parts). Do not deploy. Commit only if Davin asked.
