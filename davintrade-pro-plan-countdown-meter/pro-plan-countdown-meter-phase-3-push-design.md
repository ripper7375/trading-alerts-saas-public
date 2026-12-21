# PRO Plan Countdown Meter — Phase 3 (push): Design

|                 |                                                                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Status**      | PROPOSED, awaiting Davin's approval (2026-12-21). A design, not an order: nothing has been built. It turns §7 of the main design (a sketch) into decisions. Build plan: `plans/` (Plan 5). |
| **Date**        | 2026-12-21                                                                                                                                                                                 |
| **Prepared by** | Claude Code, from the live code (file references throughout; where I could not verify something it says so)                                                                                |
| **Builds on**   | `pro-plan-countdown-meter-architecture-design.md` (Phase 1, built and committed; §7 sketch; AD-9, AD-14, AD-18)                                                                            |
| **Surface**     | `/usage`, users on a Reseller-code plan only (the meter's audience, D-1)                                                                                                                   |
| **Language**    | English (agent artifact). Chat with Davin follows the language policy.                                                                                                                     |

## 0. Summary

**What changes for the user.** Phase 1 notices a code redeemed in another tab or on another device within **30 seconds** (the meter re-reads the server). Phase 3 shortens that to **about 3 to 7 seconds**: when a code is redeemed, or a plan is withdrawn, the server sends the user's open `/usage` page a "re-read now" signal. The page then does exactly what it already does at its 30-second tick, so the chip "+30 days added from a Reseller code" appears, and with Phase 2 the new history row.

**What it is not.** It is not instant: the signal rides the existing outbox, which money-service polls every 5 seconds (F-11). It carries **no data**, so the policy (what counts as added time, what is shown) stays in one place, the snapshot API. Polling every 30 seconds **stays** as the safety net, so a lost signal costs nothing but the old delay.

**Honest value.** The case it serves is rare: `/usage` already open on one device while a code is redeemed on another. Most users redeem and then open `/usage`, which Phase 2's history already covers. Phase 3 is small and fenced, but it is the least valuable of the three phases. Davin asked for it (2026-12-21), and every part of it can be switched off.

## 1. Findings (verified in the code on 2026-12-21)

| ID   | Finding                                                                                                                                                                                                                                                                                                                                                      | Where                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| F-9  | `operation-service` has a Socket.IO gateway. A socket proves itself with the NextAuth token in the handshake, joins exactly one room, `user:{id}`, is checked again every minute, and receives `notification` and `alert_fired` re-emitted from the Redis channel `alerts:fired` (a dedicated subscriber connection).                                        | `operation-service/src/realtime/realtime.gateway.ts`                                                                             |
| F-10 | The browser connects with `useRealtimeSocket` (token and URL from `GET /api/realtime/token`). It is used by the chart (alert markers) and the notification list. **`/usage` opens no socket today.**                                                                                                                                                         | `hooks/use-realtime-socket.ts`, `app/api/realtime/token/route.ts`, `components/charts/drawing/useFiredAlertMarkers.ts`           |
| F-11 | Both writers that change a code plan already write an outbox row in their own transaction: `RESELLER_CODE_REDEEMED` (payload `expiresAt`, `durationDays`, `codeLast4`) and `TIER_DOWNGRADED` (the plan-check job). money-service polls PENDING rows **every 5 s** (`OUTBOX_POLL_INTERVAL_MS`) and POSTs each to operation-service's `OutboxConsumerService`. | `lib/reseller/redeem.ts`, `money-service/src/crons/subscription.service.ts`, `money-service/src/outbox/outbox-publisher.cron.ts` |
| F-12 | The consumer already holds a Redis client and sends the e-mail for each event, claiming the event id in Redis so a retry does not send twice. A signal needs no new dependency and no schema.                                                                                                                                                                | `operation-service/src/outbox/outbox-consumer.service.ts`                                                                        |
| F-13 | No CSP or provider change is needed: `connect-src` already allows the operation-service `wss:` origin on every page, and `SessionProvider` wraps the whole app.                                                                                                                                                                                              | `lib/security/csp.ts`, `next.config.js`, `app/providers.tsx`                                                                     |
| F-14 | `useSession()` throws outside a `SessionProvider` in tests. A countdown that called the socket hook directly would break every existing hook and component test, so the push part must be a **separate small component**.                                                                                                                                    | design consequence, AD-29                                                                                                        |
| F-15 | The publisher is **gated off unless `OUTBOX_PUBLISHER_ENABLED='true'`** in money-service. The "pass activated" e-mail already depends on it, so it should be on wherever the program is live, but I could not check the Railway value from here.                                                                                                             | `money-service/src/outbox/outbox-publisher.cron.ts`                                                                              |

## 2. Goals, non-goals, anti-goals

**Goals.** An open meter re-reads within seconds of a redemption or a withdrawal. A failure anywhere in the push path leaves e-mails, the outbox and billing exactly as they are, and the meter on its 30-second polling. Users who are not on a code plan open no socket and request no token (AD-18).

**Non-goals.** Sending any data over the socket. A toast or notification. Push for other plan types. Any change to the handshake, authentication, rooms, CORS or the sweep. A new endpoint.

**Anti-goals (a failure even if it works).** An e-mail sent twice, or not sent, because of the signal. A retry storm caused by the signal. A second source of truth for the end date in the browser.

## 3. Approaches considered

| Option                                                                                   | Latency               | Touches                                                                            | Verdict                                                                                                   |
| ---------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **A. The outbox consumer publishes a no-data signal; the gateway relays it** (§7 sketch) | about 3 to 7 s        | operation-service (consumer, gateway), the monolith client                         | **Recommended.** Reuses the channel the data already travels, covers both writers, changes no money code. |
| B. The monolith publishes to Redis straight from the redemption                          | under 1 s             | `lib/reseller/redeem.ts` (the redemption money flow), a new Redis client on Vercel | Rejected: it edits the money flow and does not cover the withdrawal, which happens in money-service.      |
| C. A `BroadcastChannel` message from `/redeem` to `/usage` in the same browser           | instant, same browser | the `/redeem` client and the meter hook, about 30 lines, no server                 | Not included. A cheap complement if Davin wants it (OD-9); it cannot help the second-device case.         |
| D. Server-Sent Events or long polling from the monolith                                  | seconds               | Vercel functions                                                                   | Rejected: serverless functions are a poor place to hold a connection open per user.                       |
| E. Poll every 10 s instead of 30 s                                                       | up to 10 s            | one constant                                                                       | Rejected: three times the load for a worse result than A, and it is not push.                             |

## 4. Design

### 4.1 Wire contract

| Part                | Value                                                                                                            |
| ------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Redis channel       | `pro-time:changed`, message `{"userId":"<id>"}` and nothing else (internal to the server side)                   |
| Socket.IO event     | `pro_time_changed`, **no arguments**, emitted to room `user:{id}` only                                           |
| Which outbox events | `RESELLER_CODE_REDEEMED` and `TIER_DOWNGRADED`, the only two that can change a Reseller-code plan (F-11)         |
| Switch              | `PRO_COUNTDOWN_PUSH_ENABLED` (server env, read by the page): off only when exactly `'false'`, default on (AD-30) |

### 4.2 Publisher (operation-service, `OutboxConsumerService.processEvent`)

For the two event types, right after the known-type check and **before** any payload check, claim or e-mail work, publish `{userId: event.aggregateId}` on `pro-time:changed`. It is **not awaited**, a rejection or a synchronous throw is caught and logged as a warning that carries the event id only, and nothing about the result changes the returned status. Three reasons for the position: the signal does not depend on the e-mail payload being valid (the end date moved either way), it does not wait for the e-mail provider, and a redelivered event repeats a harmless signal. The existing tests of the consumer pass without edit.

### 4.3 Gateway (operation-service, `RealtimeGateway`)

A second `subscribe` on the same dedicated connection, and the `message` handler branches on the channel. A `pro-time:changed` message is parsed (anything malformed or without a string `userId` is dropped with a warning) and emitted as `pro_time_changed` to `user:{userId}`. The `alerts:fired` path, the handshake and the sweep are untouched.

### 4.4 Client (monolith)

- `useRealtimeSocket` gains one optional callback, `onProTimeChanged`, wired to `socket.on('pro_time_changed', …)`. Existing callers and tests are unaffected.
- `useProCountdown` returns a stable `wake()`. It re-syncs now, but never closer than 5 s to the previous call: inside that gap it schedules one call at the end of it (a **trailing** call, not a dropped one). Signals that arrive while a call is in flight, or in a burst, produce at most one follow-up. Hidden tab: ignored (the existing resume re-sync covers it). The 30-second chain restarts after any re-sync, as today.
- `ProTimePushBridge` is a component that renders nothing and calls `useRealtimeSocket({ onProTimeChanged: onSignal })` (F-14). `ProPlanCountdown` renders it only when its new prop `push` is true; the page passes `push` from `PRO_COUNTDOWN_PUSH_ENABLED`. A user who is not on a code plan has no meter, so no bridge, no token request and no socket.

### 4.5 When something fails

| Failure                                     | What happens                                                                                                                                                         |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gateway down, or the user's socket not open | No signal is seen; the meter re-reads within 30 s as in Phase 1.                                                                                                     |
| Redis down when the consumer publishes      | A warning is logged; the e-mail and the event status are unchanged.                                                                                                  |
| The outbox publisher is off (F-15)          | No event reaches the consumer, so no signal; polling covers it, and the e-mail is equally absent.                                                                    |
| Token endpoint or handshake refused         | Logged by the existing hook; polling continues.                                                                                                                      |
| Several replicas of the gateway             | A client may get the signal more than once (each replica receives the message and the adapter fans out); the trailing, coalescing `wake()` turns them into one call. |
| The same event is delivered twice           | Two signals; harmless for the same reason.                                                                                                                           |

## 5. Security and privacy

- The message holds a user id inside the server side and **nothing** reaches the browser except the event name. No new endpoint, no CORS or CSP change.
- A socket can only be in its own `user:{id}` room, set from the verified token (F-9), so user A's signal never reaches user B. A test pins the room name.
- ⚠ **It touches the outbox consumer**, which is on the billing e-mail path. The change is additive and fenced (not awaited, caught, after no existing branch), and the existing tests prove the e-mails and statuses are unchanged. The non-negotiables send billing-adjacent changes to Davin: this document asks for that sign-off (§7).

## 6. Test plan

| Layer                             | What                                                                                                                                                                                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Signal helper (operation-service) | Channel and event names; the published message is exactly `{userId}`; parse accepts a good message and drops malformed JSON, a missing, empty or non-string `userId`.                                                                                                                             |
| Gateway                           | Both channels subscribed (the existing assertion on `alerts:fired` untouched); a message emits `pro_time_changed` with no arguments to `user:{id}` and to no other room; malformed and unknown-channel messages ignored; an authenticated client receives it end to end (the existing e2e style). |
| Consumer                          | Signals for the two event types and for no other; signals even when the e-mail payload is unusable; the signal goes out before the e-mail; a rejecting publish and a throwing `getClient()` change nothing; every existing test passes.                                                           |
| Socket hook (monolith)            | `pro_time_changed` calls `onProTimeChanged`; the option is optional; existing tests untouched.                                                                                                                                                                                                    |
| Countdown hook                    | `wake()`: immediate when the gap allows; trailing inside the gap; a burst makes one call; one follow-up after an in-flight call; ignored while hidden and after unmount.                                                                                                                          |
| Component and page                | The bridge is mounted only with `push`; the page passes `push` from the switch; the compulsory-translation scan still passes with the socket hook in the import graph (its literals that equal keys are all-caps).                                                                                |
| Manual                            | Two tabs, one signed in as a seeded dev user on a code plan with `/usage` open; redeem a code in the other; the chip and the history row appear within about 10 s; stop operation-service and see polling take over.                                                                              |

## 7. Decisions

### 7.1 Decisions I took (my calls; reverse any by saying so)

| ID        | Decision                                                                                                        | Why                                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **AD-25** | Option A: the outbox consumer publishes, the existing gateway relays. No new service, queue, table or endpoint. | F-9 to F-12; the smallest change that covers both writers.                                             |
| **AD-26** | The signal carries no data; the client always re-reads the API.                                                 | One policy in one place; a lost or duplicated signal cannot show a wrong figure (anti-goal).           |
| **AD-27** | Publish before any validation, claim or e-mail work; not awaited; failures only logged.                         | Fastest path, and nothing the signal does can fail or delay a billing e-mail.                          |
| **AD-28** | Only `RESELLER_CODE_REDEEMED` and `TIER_DOWNGRADED` signal.                                                     | They are the only outbox events that change a code plan; every other event would be noise.             |
| **AD-29** | The socket lives in a render-nothing `ProTimePushBridge`, mounted only when `push` is on.                       | F-14; users with no meter open no socket (AD-18).                                                      |
| **AD-30** | `PRO_COUNTDOWN_PUSH_ENABLED`, default on, read by the page; off only when exactly `'false'`.                    | The kill switch pattern of AD-13; safe on because polling is the fallback.                             |
| **AD-31** | `wake()` uses a trailing call inside the 5-second gap and coalesces bursts; the 30-second chain is unchanged.   | A signal must never be dropped for arriving early, and a burst must never exceed the route's throttle. |

### 7.2 For Davin

| ID                | Question                                                                                                                                    | My recommendation                                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **OD-9**          | Add the `BroadcastChannel` complement (option C) so a redemption in another tab of the same browser shows at once?                          | **No for now.** It edits the `/redeem` client for a case the 5-second push already covers in seconds; it is about 30 lines if you want it later.                     |
| **OD-10**         | Default for `PRO_COUNTDOWN_PUSH_ENABLED` when unset: on or off?                                                                             | **On.** The meter itself is dark until you open Phase 1, and a failed push only falls back to polling.                                                               |
| **⚠ Sign-off**   | The change to `OutboxConsumerService` (billing e-mail path) and to `RealtimeGateway` (realtime, no auth change), both in operation-service. | Please say yes or no to these two files explicitly when you approve; Plan 5 does not start on them without it. Deploy operation-service first; either order is safe. |
| **Verify (F-15)** | Is `OUTBOX_PUBLISHER_ENABLED=true` on the money-service Railway service?                                                                    | I could not read it from here. If it is off, Phase 3 does nothing and the redemption e-mail is not being sent either.                                                |

## 8. Rollout and rollback

- **Order:** deploy operation-service (it only starts emitting), then the monolith (it starts listening). Either order is safe: with no emitter the client polls, with no listener the emitted event is ignored.
- **Kill switches:** `PRO_COUNTDOWN_PUSH_ENABLED=false` (no socket from the page, no code change). `PRO_COUNTDOWN_ENABLED=false` still hides the whole meter.
- **Rollback:** revert the operation-service change (nothing else reads the channel) or set the switch. No data to unwind, no migration.
- **No new environment variable** in operation-service or money-service.

## 9. Risks

| Risk                                                  | Impact                              | Mitigation                                                                                                    |
| ----------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| The consumer change disturbs the e-mail path          | A missed or doubled receipt         | Not awaited, caught, placed before every branch yet after none of them; the whole existing spec is the proof. |
| A lost signal (Redis pub/sub does not store messages) | The old 30-second delay             | Polling stays.                                                                                                |
| Bursts of signals                                     | More reads than the throttle allows | `wake()` coalesces and keeps the 5-second gap; the route allows 30 per minute.                                |
| One socket per open `/usage` of a code-plan user      | A little load on the gateway        | Only the meter's audience connects; the gateway already serves the chart and notification pages.              |
| `OUTBOX_PUBLISHER_ENABLED` off in production          | Push never fires                    | Verify before relying on it (F-15); polling covers the gap.                                                   |

## 10. Work units

| Unit | Content                                                                                               | Where                |
| ---- | ----------------------------------------------------------------------------------------------------- | -------------------- |
| P3-1 | `pro-time-signal.ts`: channel, event name, publish, parse                                             | operation-service    |
| P3-2 | Gateway subscription, `deliverProTimeChanged`, handler branch                                         | operation-service ⚠ |
| P3-3 | Consumer signals for the two event types                                                              | operation-service ⚠ |
| P3-4 | `wake()` in `useProCountdown`                                                                         | monolith             |
| P3-5 | `onProTimeChanged` in `useRealtimeSocket`, `ProTimePushBridge`, the `push` prop, the switch, the page | monolith             |
| P3-6 | Gates, the manual two-tab check, session entry                                                        | both                 |
