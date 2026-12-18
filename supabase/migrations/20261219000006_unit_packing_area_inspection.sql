-- =====================================================================
-- Gói 1 (Dang duyệt 19/12/2026 00:34): 2 optional fields per vehicle/container.
-- * packing_area: khu vực đóng hàng (free text, used for Brotex for now).
-- * inspection:   kiểm hoá (tick per container; details go in the remark).
-- Old rows: packing_area stays empty, inspection = false. Nothing else changes.
-- Rollback: supabase/rollback/20261219000006_unit_packing_area_inspection_down.sql
-- =====================================================================
begin;

alter table public.booking_units
  add column packing_area text,
  add column inspection boolean not null default false;

alter table public.booking_units
  add constraint booking_units_packing_area_len check (packing_area is null or char_length(packing_area) <= 100);

comment on column public.booking_units.packing_area is 'Khu vực đóng hàng (Brotex), gõ tự do';
comment on column public.booking_units.inspection is 'Kiểm hoá: true nếu container này bị kiểm hoá';

commit;
