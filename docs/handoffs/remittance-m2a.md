# Remittance Agent M2a: PHP / MXN / CLP, local rounding, live-rate quote

- **Date:** 2027-01-02
- **Branch:** `claude/remittance-m2a-fx` (worktree `.claude/worktrees/remittance-m2a`), base `a86c1dafa`
- **State:** code complete and verified locally. Committed on the branch and opened as a **draft PR**. Not merged.
- **Merge verdict:** **DO NOT MERGE** until the CurrencyBeacon check below passes.

## Merge gate (Davin): CurrencyBeacon must return all 19 codes

The rate table is all-or-nothing. If CurrencyBeacon omits one of `PHP`, `MXN`, `CLP`, the whole
primary response is rejected: display prices drop to Frankfurter (`source: 'fallback'`) and
**Thai bank-transfer quotes start returning `NO_LIVE_RATE`**. This is a live sales lane.

Run in PowerShell (the key stays in the terminal):

```powershell
$env:CURRENCYBEACON_API_KEY = Read-Host 'CurrencyBeacon API key'
```

```powershell
$c='GBP,EUR,JPY,INR,NGN,PKR,VND,IDR,THB,ZAR,TRY,AED,KRW,BRL,MYR,PHP,MXN,CLP'; $r=(Invoke-RestMethod -Uri "https://api.currencybeacon.com/v1/latest?base=USD&symbols=$c" -Headers @{Authorization="Bearer $env:CURRENCYBEACON_API_KEY"}).response; "date: $($r.date)"; "missing or non-positive: " + (($c -split ',' | Where-Object { -not ($r.rates.$_ -gt 0) }) -join ',')
```

Pass: the "missing or non-positive" line is empty and `date` is less than 8 hours old.

## What changed

| Area | Change |
|---|---|
| Rate contract (`lib/fx/rate-contract.ts`, `money-service/src/fx/usd-fallback-rates.ts`) | Added `PHP`, `MXN`, `CLP` (19 codes). Fallbacks 64.25 / 20.0 / 1023 (Frankfurter, 2027-01-01) |
| `lib/country-config.ts` | Added `ph` (`en-US`), `mx` (`es`), `cl` (`es`) |
| `lib/preferences/defaults.ts`, `operation-service/src/users/users.schemas.ts` | `PH`, `MX`, `CL` in the stored `countryCode` allowlist (mirrored, test-enforced) |
| `next.config.js` | `ph\|mx\|cl` in `COUNTRY_PREFIXES` |
| `lib/context/locale-context.tsx` | Deprecated `initialLocale` path now uses the pinned primary country. It picked the first country speaking the language, which would have priced `es` in MXN |
| `app/settings/language/page.tsx`, 20 dictionaries | Three currency options; six new names (18-language drafts, no native reader has seen them) |
| `lib/remittance/quote.ts` + `money-service/src/remittance/remittance-quote.ts` | New: `localAmountFor`, `quoteLocalAmount`; byte-identical SHARED block. No caller yet (M4a) |

## Decisions taken

1. **Strict quote = `source === 'live'` and `provider === 'currencybeacon'`.** Frankfurter and the
   fixed table are refused. Closes the open question in design §5.4.
2. **Precision:** whole units for `IDR`, `VND`, `CLP`, `JPY`, `KRW`; cents (rounded up) for the
   rest; unlisted codes throw.
3. **`THB` is quoted to the satang here**, while the existing Thai bank-transfer lane charges whole
   baht. Confirm or change in M4b.
4. **GeoIP unchanged:** visitors from PH, MX, CL still default to US English / USD unless they
   pick the country or use the `/ph`, `/mx`, `/cl` prefix.
5. `fxBufferPct` and the IDR unique code (design §3.3 Step 3) are not in this helper (M4).

The Frankfurter +1 day fix (PR #755) was not touched; its tests pass.

## Visible on merge, before the remittance program is switched on

- Philippines, Mexico and Chile appear in the country picker and get URL prefixes.
- Policy 08 says `SUPPORTED_COUNTRIES` holds countries with a payment channel or regional domain.
  These three have no local payment channel until M4. Merging accepts that gap.

## Deploy notes (for the PR body)

- Touches `money-service/src/fx/**` and `money-service/src/remittance/**` → money-service redeploys.
- Touches `operation-service/src/users/users.schemas.ts` → operation-service redeploys. Until it is
  Active, saving `PH`/`MX`/`CL` as a preference through it is refused.
- No migration, no new environment variable.
- Redis key stays `fx:usd_rates:v2`. During rollout an old reader accepts a 19-code record; a new
  reader treats a 16-code record as a miss and refetches (a few extra provider calls).
- After merge: "ทำ catch-up".

## Verification (2027-01-02, `TZ=UTC`)

| Check | Result |
|---|---|
| Full root Jest | 1080 suites passed, 7 skipped; 32,325 tests passed, 107 skipped |
| money-service Jest (`src/fx`, `src/remittance`, dLocal converter) | 80 passed |
| Root `tsc --noEmit` | clean |
| money-service `tsc --noEmit` | clean |
| `operation-service/src/users/users.schemas.ts` (single-file `tsc`) | clean |
| ESLint, Prettier (changed files) | clean (ESLint ignores the service folders and `next.config.js`) |
| Frankfurter live, all 18 quotes incl. PHP/MXN/CLP | returned |
| CurrencyBeacon live | **not checked (Davin)** |
| `npm run build`, bundle budget, browser check | not run (CI) |
