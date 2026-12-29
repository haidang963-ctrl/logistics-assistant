-- Lùi 0026: bỏ dấu sao (mất các dấu đã bấm). Shipment giữ nguyên.
begin;
drop trigger if exists bookings_touch on public.bookings;
create trigger bookings_touch before update on public.bookings for each row execute function public.touch_row();
alter table public.bookings drop column if exists starred;
notify pgrst, 'reload schema';
commit;
