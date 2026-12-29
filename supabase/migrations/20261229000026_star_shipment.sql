-- 0026 (Dang 29/12/2026): dấu sao cho shipment quan trọng. Chung cho cả tổ chức; ai được sửa shipment thì đánh dấu được.
-- Chỉ thêm một cột, shipment cũ đều chưa có sao. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

alter table public.bookings add column if not exists starred boolean not null default false;
comment on column public.bookings.starred is 'Shipment quan trọng (dấu sao)';

-- Chỉ bấm sao thì không tăng version: người khác đang sửa dở shipment đó vẫn lưu được
drop trigger if exists bookings_touch on public.bookings;
create trigger bookings_touch before update on public.bookings for each row
  when (old.starred is not distinct from new.starred or (to_jsonb(old) - 'starred') is distinct from (to_jsonb(new) - 'starred'))
  execute function public.touch_row();

notify pgrst, 'reload schema';
commit;
