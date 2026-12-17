-- Rollback for 20261217000002_booking_save.sql (no data is touched)
drop function if exists public.save_booking(uuid, jsonb, jsonb, jsonb);
drop function if exists public.resolve_master(uuid, text, text);
