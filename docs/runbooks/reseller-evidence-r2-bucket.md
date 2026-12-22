# Runbook: Reseller screen-recording evidence bucket (View Bonus v2 M2)

**Owner:** Davin. **Status (2026-12-22):** not provisioned. The feature stays off until it is.

The recordings get their own private Cloudflare R2 bucket and their own token. The chart bucket's key lives on the MT5 VPS, so evidence never shares it: the app refuses to start the upload flow with the chart bucket or chart token, and there is no fallback.

## 1. Create the bucket and token

1. R2 → Create bucket (private, no public access, no custom domain). Use lower-case letters, digits and hyphens only (no dots): the CSP allows the exact virtual host and ignores other names.
2. R2 → Manage API tokens → Create token: **Object Read & Write**, scoped to **this bucket only**.

## 2. Set the bucket CORS policy

R2 → the bucket → Settings → CORS policy. Replace `<STAGING_ORIGIN>` with the staging site's origin (scheme and host only). `davintrade.app` redirects (308) to `www.davintrade.app`, so only the `www` origin is needed for production.

```json
[
  {
    "AllowedOrigins": ["https://www.davintrade.app", "<STAGING_ORIGIN>"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type", "If-None-Match"]
  }
]
```

CORS is a bucket setting: the app's object token cannot apply it.

## 3. Set the variables on the monolith (Vercel), then redeploy

| Variable                          | Value                                             |
| --------------------------------- | ------------------------------------------------- |
| `R2_RESELLER_BUCKET`              | the new bucket's name                             |
| `R2_RESELLER_ACCESS_KEY_ID`       | the new token's access key id                     |
| `R2_RESELLER_SECRET_ACCESS_KEY`   | the new token's secret                            |
| `R2_ACCOUNT_ID`                   | already set (the same account)                    |
| `RESELLER_VIDEO_EVIDENCE_ENABLED` | `true` (only after money-service with M2 is live) |
| `GEMINI_API_KEY`                  | a **paid-tier** key                               |
| `RESELLER_AI_REVIEW_ENABLED`      | `true` (only once the key is confirmed paid)      |

A **redeploy (new build)** is needed: the CSP for `/api/**` is computed at build time. Never set any `R2_RESELLER_*` or `GEMINI_API_KEY` value on money-service.

## 4. Check before turning on for real resellers

1. In a staging build, upload a short recording through the portal: the PUT must answer 200 and the claim must appear in `/admin/resellers/bonus-queue`.
2. A second PUT to the same signed URL must answer 412 (`If-None-Match: *`).
3. Open the recording from the queue and seek in it (the link lasts 10 minutes).
4. Confirm in Google AI Studio that the project is on the paid tier.

## Retention

The daily `/api/cron/reseller-retention` job deletes recordings 90 days after the claim's decision, clears the AI output with them, and deletes recordings that were never filed after 24 hours. Do not add an R2 lifecycle rule shorter than 90 days.
