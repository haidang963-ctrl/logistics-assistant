-- Rollback of 20261218000005_brotex.sql
-- WARNING: removes Brotex container stages, packing/delivery times and ALL dispatch trips (unit_trips).
-- Export a backup first (pg_dump) if any real Brotex data exists. Other data is not touched.
-- audit_logs rows written for unit_trips / the new columns stay as history.

begin;

drop view if exists public.brotex_containers_v;

drop function if exists public.cancel_trip(uuid, integer, text);
drop function if exists public.replace_trip(uuid, integer, text, text, text, text, timestamptz, text);
drop function if exists public.add_trip(uuid, text, timestamptz, text, text, text, text, text);
drop function if exists public.set_unit_stage(uuid, integer, text, timestamptz, timestamptz);
drop function if exists public.anchor_days(timestamptz, timestamptz);

drop trigger if exists booking_units_keep_trips on public.booking_units;
drop function if exists public.booking_units_keep_trips();

-- dropping the table also drops its triggers and policies (the no-delete trigger does not fire on DROP)
drop table if exists public.unit_trips;
drop function if exists public.unit_trips_sync_unit();
drop function if exists public.unit_trips_no_delete();
drop function if exists public.unit_trips_guard();
drop function if exists public.unit_trips_before_insert();

drop trigger if exists booking_units_brotex_check on public.booking_units;
drop function if exists public.booking_units_brotex_check();

alter table public.booking_units
  drop constraint if exists booking_units_delivered_after_packed,
  drop constraint if exists booking_units_stage_delivered,
  drop constraint if exists booking_units_stage_packed,
  drop constraint if exists booking_units_stage_times_need_stage,
  drop column if exists delivered_at,
  drop column if exists packed_at,
  drop column if exists cont_stage;

drop function if exists public.is_brotex_booking(uuid);
alter table public.customers drop column if exists flow;

commit;
