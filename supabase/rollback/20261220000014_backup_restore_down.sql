-- Rollback of 20261220000014_backup_restore.sql: removes the restore functions only. No data is touched.
begin;
drop function if exists public.restore_backup(uuid, text, jsonb, boolean);
drop function if exists public.restore_backup_run(uuid, text, jsonb, boolean);
drop function if exists public.restore_upsert_row(text, uuid, jsonb, text);
commit;
