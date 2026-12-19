-- Gói 1 follow-up (Dang 19/12/2026 08:36): "Khu vực đóng hàng" of the whole booking, next to "Điểm lấy hàng".
-- Adds ONE optional column; existing data unchanged. A xe/cont can still have its own value (booking_units.packing_area,
-- migration 0006); exports use the xe/cont value first, else the booking value.
-- Saved by the app right after save_booking / save_booking_v2 (plain UPDATE under the existing RLS + audit triggers).
-- Rollback: supabase/rollback/20261219000009_booking_packing_area_down.sql
begin;
alter table public.bookings
  add column if not exists packing_area text
  constraint bookings_packing_area_len check (packing_area is null or char_length(packing_area) <= 100);
comment on column public.bookings.packing_area is 'Khu vực đóng hàng của booking (gõ tự do, ≤ 100 ký tự)';
commit;
