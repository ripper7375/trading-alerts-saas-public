# Wise payout reducer: a retry no longer loses the commission change (2026-12-22)

**Status:** fixed, tested and committed on branch `claude/amazing-clarke-05eb35` (from `5302c338`, worktree
`amazing-clarke-05eb35`). Nothing is pushed or deployed, and no database was touched. Found in the Reseller View Bonus v2 review (item 8, risk R8).

## The defect

When Wise reports that a transfer changed state, the reducer made its writes in separate commits:

1. the transfer, including `lastEventOccurredAt`
2. the disbursement
3. the commission and the affiliate balance
4. the event, marked as processed

If step 2 or 3 failed, step 1 was already saved. The BullMQ retry then compared the event with the saved
`lastEventOccurredAt`, treated it as old, marked it `stale-order` and stopped. The results were:

- **Payment sent:** the commission stayed `APPROVED` although Wise had sent the money.
- **Payment returned:** the commission stayed `PAID` although Wise had returned the money.

The hourly reconciliation cron calls the same reducer, once and without a retry. A failure there left the
event unprocessed. The cron also stops checking a transfer whose saved state is final, so it did not
recover these transfers.

A stuck commission is not paid twice by the normal payout run: every payable query requires
`disbursementTransaction: null`, and these commissions still have their disbursement row.

## The fix

`money-service/src/wise/services/wise-transfer-state.reducer.ts`: all four steps now commit in one
transaction. If any step fails, nothing is saved and the retry starts from the original state.

Unchanged:

- events that really are older are still skipped as `stale-order`
- the `balanceAppliedAt` / `balanceRevertedAt` guards
- the state mapper table
- the reducer as the only place that marks a Wise commission `PAID`

Two small effects:

- The "needs admin attention" log line is now written after the commit, so a failed attempt does not log it.
- Prisma's default transaction limit (5 seconds) now covers all the writes, not only the commission part. A
  timeout rolls everything back and is retried.

## Tests

The new tests are in `money-service/src/wise/__tests__/wise-state.reducer.spec.ts`. They use an in-memory
Prisma fake that rolls back, because the existing mock never does.

| Check                                                                       | Result                                                                      |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 12 new tests on the old reducer                                             | all 12 fail                                                                 |
| 12 new tests on the fixed reducer                                           | all 12 pass                                                                 |
| Wise specs, including the e2e and replay specs, and the reconciliation spec | 17 suites, 129 tests pass                                                   |
| Full `money-service` suite                                                  | 92 suites, 1,726 tests pass; `reseller.pg.spec.ts` skipped (needs Postgres) |
| `tsc --noEmit`, `nest build`                                                | pass                                                                        |
| ESLint and Prettier on both files                                           | pass                                                                        |

- The repo's ESLint config ignores `money-service/**`, so ESLint was run with `--no-ignore`.
- The checks ran in a scratch copy with a freshly generated Prisma client.
- The rollback was tested against the fake, not against a real Postgres.

## For Davin: find commissions that are already affected

The code cannot show whether this has already happened. This query is read-only and **has not been run**. Its
syntax and column names were checked without a database.

```sql
BEGIN TRANSACTION READ ONLY;

SELECT
  CASE
    WHEN wt."currentState" IN ('funds_refunded', 'charged_back', 'cancelled')
      THEN 'RETURNED_BUT_STILL_PAID'
    ELSE 'SENT_BUT_NOT_PAID'
  END                   AS problem,
  wt."wiseTransferId",
  wt."currentState"     AS transfer_state,
  wt."lastEventOccurredAt",
  wt."balanceAppliedAt",
  wt."balanceRevertedAt",
  dt."id"               AS disbursement_id,
  dt."status"           AS disbursement_status,
  c."id"                AS commission_id,
  c."status"            AS commission_status,
  c."commissionAmount",
  c."affiliateProfileId",
  ev."deliveryId",
  ev."occurredAt"       AS event_occurred_at,
  ev."processed"        AS event_processed,
  ev."skippedReason",
  ev."attemptCount",
  ev."errorMessage"
FROM "WiseTransfer" wt
LEFT JOIN "DisbursementTransaction" dt
  ON dt."id" = wt."disbursementTransactionId"
LEFT JOIN "Commission" c
  ON c."id" = dt."commissionId"
LEFT JOIN LATERAL (
  SELECT e."deliveryId", e."occurredAt", e."processed",
         e."skippedReason", e."attemptCount", e."errorMessage"
  FROM "WiseWebhookEvent" e
  WHERE e."eventType" = 'transfers#state-change'
    AND e."wiseResourceId" = wt."wiseTransferId"
    AND e."currentState" = CASE
      WHEN wt."currentState" IN ('funds_refunded', 'charged_back', 'cancelled')
        THEN wt."currentState"
      ELSE 'outgoing_payment_sent'
    END
  ORDER BY (e."skippedReason" = 'stale-order') DESC NULLS LAST,
           e."receivedAt" DESC
  LIMIT 1
) ev ON TRUE
WHERE
  -- Wise sent the money, but the commission was never settled.
  (
    wt."currentState" NOT IN ('funds_refunded', 'charged_back', 'cancelled')
    AND (
      wt."currentState" = 'outgoing_payment_sent'
      OR ev."deliveryId" IS NOT NULL
    )
    AND c."status" IS DISTINCT FROM 'PAID'
  )
  OR
  -- Wise returned the money, but the paid commission was never reverted.
  (
    wt."currentState" IN ('funds_refunded', 'charged_back', 'cancelled')
    AND wt."balanceAppliedAt" IS NOT NULL
    AND wt."balanceRevertedAt" IS NULL
  )
ORDER BY problem, wt."lastEventOccurredAt";

ROLLBACK;
```

How to read the result:

- **No rows:** no commission is affected.
- **`SENT_BUT_NOT_PAID`:** Wise reported the payment as sent, but the commission is not `PAID`. This includes
  the `stale-order` case, failures from the reconciliation cron, and transfers that have since changed state.
- **`RETURNED_BUT_STILL_PAID`:** Wise returned the money, but the balance was never moved back.
- **`event_processed = false`** on a recent event can simply mean it is still in the queue. Run the query again
  a few minutes later.

Check each row against the transfer in Wise before changing anything. Replaying the event will not repair a
row, because its `lastEventOccurredAt` is already saved and it would be skipped again. The repair is a separate
money change that needs your approval.

## Still open (not changed)

1. **A refund that fails all three attempts still needs a person.** The event now stays visible as
   `processed = false`, but the cron does not poll transfers already in `outgoing_payment_sent`, and nothing
   sends an alert. After the deploy, this read-only query lists such events:

   ```sql
   SELECT "deliveryId", "wiseResourceId", "currentState", "occurredAt",
          "attemptCount", "errorMessage", "receivedAt"
   FROM "WiseWebhookEvent"
   WHERE "eventType" = 'transfers#state-change'
     AND "processed" = false
     AND "receivedAt" < (now() AT TIME ZONE 'UTC') - INTERVAL '1 hour'
   ORDER BY "receivedAt";
   ```

2. **Two events for one transfer at the same moment.** The age check reads the transfer before the
   transaction starts, as it did before. If a webhook and the cron overlap, the older event can overwrite the
   newer transfer state. The balance guards still prevent a double payment or a double revert.
3. **The planned reseller payout reducer** should copy this version: one transaction per event, with the
   event marked inside it.

## Next step

Davin reviews the diff and decides on push, merge and deploy. Only `money-service` needs deploying. There is no
migration, new grant or environment variable. The files in `.claude/state/` were not updated.
