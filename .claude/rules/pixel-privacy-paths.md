---
paths:
  - 'app/**/*.ts'
  - 'app/**/*.tsx'
  - 'components/**/*.tsx'
  - 'lib/consent/**'
  - 'lib/tracking/**'
  - 'proxy.ts'
type: Concept/StandingRules
authority: binding
source: 'TA-T3 (2026-12-08) — Meta Pixel & referrer URL hygiene'
tags: [tracking, privacy, security, pixel, routes]
---

<!-- `paths:` makes Claude Code auto-load this rule whenever routes, UI components, the proxy, or consent/tracking files are edited. -->

# Pixel-free routes & sensitive URL parameters

Whenever you add a new page, redirect callback, or link that carries a token, secret, one-time code, signature, OTP, email address, or session/payment identifier in its **path** or **query string**:

1. **Path exclusion:** Add the route root (without country prefix) to `PIXEL_FREE_ROOTS` in `lib/consent/paths.ts` (currently `/admin`, `/verify-email`, `/reset-password`, `/forgot-password`, `/verify-2fa`, `/settings/account`, `/redeem`).
2. **Query parameter exclusion:** If it introduces a new sensitive query key not already matched by `SENSITIVE_PARAM` in `lib/consent/paths.ts`, add that key to `SENSITIVE_PARAM`.
3. **Why:** Even with marketing consent granted, `MetaPixelTracker` (`components/tracking/meta-pixel.tsx`) uses `isPixelSafeUrl(pathname, search)` AND `isSafeReferrer()` to suppress Meta Pixel loading/events on those URLs and on any full page navigation whose `document.referrer` came from them, preventing URL tokens from leaking to Meta.
4. **Tests:** Add/update coverage in `__tests__/lib/consent/pixel-safe-url.test.ts` and `__tests__/components/tracking/meta-pixel.test.tsx`.
