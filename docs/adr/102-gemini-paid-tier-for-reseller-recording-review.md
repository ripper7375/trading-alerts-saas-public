# ADR-102: Google Gemini (paid tier) for the Reseller screen-recording pre-screen

- **Status:** Settled (Davin, 2026-12-22, View Bonus v2 addendum v2.0 approval). Built on 2026-12-22 (milestone M2), **switched off** by default.
- **Date:** 2026-12-22
- **Section:** 5 · Prompt & AI reply (second provider route; the trader-facing reply path is not affected)
- **Amends:** [ADR-055](055-models-at-launch.md) and [ADR-077](077-prompt-privacy.md) for one narrow use. Both still hold for every text call.

## Context

The Reseller View Bonus (v3.3 contracts) takes a single screen recording of a post's analytics as evidence. A person approves every payment, but reviewing each recording by hand does not scale. A multimodal model can read the views, the audience countries and obvious tampering signs from the video and sort claims into a queue.

The existing gateway (`lib/reply/gateway/openrouter.ts`) is text only and is documented as the one place that holds a key and calls a model. Video needs a file upload and frame sampling control, which that route does not give.

## Decision

1. **Google Gemini API, paid tier only**, with the **Files API** for the upload and the **Interactions API** for inference. Paid-tier content is not used to train Google's models.
2. **Used only for** the Reseller's binary screen-recording analysis (`lib/reseller/ai-video-review.ts` through the adapter `lib/reseller/gemini-video-adapter.ts`). Any other use needs a new decision.
3. **Nothing is retained on purpose:** every request sets `store: false` (no stored interaction), and the uploaded file is deleted in a `finally` block right after inference (the Files API would otherwise keep it 48 hours).
4. **The model never decides money.** It returns observations. The triage lane, the target-country share and every amount are computed in TypeScript, and a person approves with a Step-Up code.
5. **Text inside the video is untrusted data** (prompt-injection defence): it can only change the observations, never an instruction, and a model that reports instruction-like text sends the claim to `RED`.
6. **Secrets stay in the monolith.** `GEMINI_API_KEY` and the `R2_RESELLER_*` keys are never set on `money-service`, which holds no grant on the AI review table.

## Switches

`RESELLER_AI_REVIEW_ENABLED=true` and `GEMINI_API_KEY` must both be set. While off, claims go to `AMBER` for manual review, so no payout depends on the provider.

## Consequences

- A new processor of personal data (the recording shows handles, captions and audience figures): covered by the v3.3 consent text and the portal notice, and part of the open PDPA review (R17).
- AI output lives in `ResellerBonusAiReview` (monolith only) and is cleared with the 90-day evidence purge.
- Cost is roughly USD 0.01 to 0.04 per claim at 2027 prices (review item 6, an estimate, not measured).
- Accuracy is unmeasured until recordings from real phones are tested (R13).

## Alternative not chosen

Routing through OpenRouter: no Files API, no frame-rate control, and a second processor between us and Google.
