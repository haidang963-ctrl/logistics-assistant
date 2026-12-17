-- =====================================================================
-- Phase 2A hardening (C10 + C3 of the DEV acceptance check). Grants only: no table, column, row or policy changes.
-- * TRUNCATE empties a whole table and ignores RLS. The app never uses it (PostgREST cannot send it); Supabase grants
--   it to "authenticated" by default. Revoked from anon, authenticated and PUBLIC on every table of schema public.
-- * Sequences: anonymous visitors have no business with id counters (the only one, audit_logs_id_seq, is used by the
--   security-definer history trigger, which runs as the table owner). Revoked from anon and PUBLIC.
-- * Same for objects created later by this role (default privileges), so new tables do not bring them back.
-- Business rights (SELECT / INSERT / UPDATE / DELETE as decided in Phase 1 and 2A) are NOT touched.
-- service_role and the table owner keep everything.
-- Rollback: supabase/rollback/20261218000004_revoke_truncate_anon_sequences_down.sql
-- =====================================================================
begin;

revoke truncate on all tables in schema public from anon, authenticated, public;
revoke all on all sequences in schema public from anon, public;

alter default privileges in schema public revoke truncate on tables from anon, authenticated, public;
alter default privileges in schema public revoke all on sequences from anon, public;

commit;
