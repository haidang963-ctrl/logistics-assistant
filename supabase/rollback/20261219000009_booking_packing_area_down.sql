-- Rollback of 20261219000009_booking_packing_area.sql
-- WARNING: removes every booking-level "Khu vực đóng hàng". Per xe/cont values (booking_units.packing_area) are kept.
begin;
alter table public.bookings drop column if exists packing_area;
commit;
