-- Lùi 0023: mọi mã HD2612-008 trở lại BK-2612-0008 (kể cả shipment tạo sau 0022; số thứ tự dùng chung nên không trùng).
begin;
create or replace function pg_temp.bk(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(t, '\mHD(\d{4})-(\d{3})(?!\d)', 'BK-\1-0\2', 'g'), '\mHD(\d{4})-(\d{4,})(?!\d)', 'BK-\1-\2', 'g')
$$;
update public.bookings set booking_code = pg_temp.bk(booking_code) where booking_code <> pg_temp.bk(booking_code);
-- Tắt tạm phần kiểm người phụ trách (người đã rời tổ chức vẫn có việc cũ); lỗi giữa chừng thì tự trở lại như cũ
alter table public.reminders disable trigger reminders_before_write;
update public.reminders set title = pg_temp.bk(title), notes = pg_temp.bk(notes)
  where title <> pg_temp.bk(title) or notes <> pg_temp.bk(notes);
alter table public.reminders enable trigger reminders_before_write;
update public.notifications set title = pg_temp.bk(title), body = pg_temp.bk(body)
  where title <> pg_temp.bk(title) or body <> pg_temp.bk(body);
commit;
