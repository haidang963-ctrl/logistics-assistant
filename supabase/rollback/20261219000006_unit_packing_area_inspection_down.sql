-- Rollback of 20261219000006_unit_packing_area_inspection.sql
-- WARNING: removes the "Khu vực đóng hàng" and "Kiểm hoá" values of every container.
begin;
alter table public.booking_units drop constraint if exists booking_units_packing_area_len;
alter table public.booking_units drop column if exists inspection;
alter table public.booking_units drop column if exists packing_area;
commit;
