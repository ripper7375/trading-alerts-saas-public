-- WS-12b: money-service refuses a revoked device, so its database role must read the device row
-- the token names. SELECT only; money-service never writes this table. No schema change.
-- Guarded: a database without the role (local, CI) is left alone.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'money_svc') THEN
    GRANT SELECT ON TABLE "user_sessions" TO money_svc;
  END IF;
END
$$;
