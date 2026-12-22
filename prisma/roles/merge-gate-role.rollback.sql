-- Removes the role created by merge-gate-role.sql.
\set ON_ERROR_STOP on
DROP OWNED BY merge_gate_ro;
DROP ROLE merge_gate_ro;
