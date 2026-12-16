-- money-service writes three tables its database role could not fully use: it creates
-- notifications (Prisma sends INSERT ... RETURNING, which needs SELECT), and the Stripe webhook
-- upserts invoices and trial grants. No UPDATE or DELETE on "Notification", no DELETE on
-- "Invoice" or "TrialGrant". No schema change.
-- Guarded: a database without the role (local, CI) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT SELECT ON TABLE "Notification" TO money_svc;
    GRANT INSERT, UPDATE ON TABLE "Invoice", "TrialGrant" TO money_svc;
  END IF;
END
$$;
