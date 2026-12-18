-- Rollback of 20261219000008_drivers.sql
-- WARNING: removes the driver list. Drivers already written on bookings / containers / trips stay (they are text).
-- History rows of the driver list (audit_logs, table_name = 'drivers') are kept.
begin;
drop table if exists public.drivers;
drop function if exists public.drivers_before_write();
commit;
