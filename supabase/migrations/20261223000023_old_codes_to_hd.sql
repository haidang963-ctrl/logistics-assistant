-- 0023 (Dang 23/12/2026: "đổi toàn bộ mã BK thành HD hết"): mã cũ BK-2612-0008 thành HD2612-008, giữ đúng số.
-- Đổi ở 3 chỗ: mã shipment, tiêu đề + ghi chú nhắc việc, nội dung thông báo. Không đụng dữ liệu khác.
-- Lịch sử thay đổi của từng shipment có ghi mã cũ. Cần chạy 0022 trước. Chạy lại nhiều lần được.
begin;
set local lock_timeout = '10s';

do $$ begin
  if pg_get_functiondef('public.assign_booking_code'::regproc) not like '%''HD''%' then
    raise exception 'Chưa chạy 0022 (20261223000022_shipment_code.sql). Chạy file đó trước.';
  end if;
end $$;

create or replace function pg_temp.hd(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(t, '\mBK-(\d{4})-0(\d{3})(?!\d)', 'HD\1-\2', 'g'), '\mBK-(\d{4})-([1-9]\d{3,})(?!\d)', 'HD\1-\2', 'g')
$$;

-- Mã trùng thì ràng buộc unique báo lỗi và cả file không đổi gì
update public.bookings set booking_code = pg_temp.hd(booking_code) where booking_code <> pg_temp.hd(booking_code);
-- Tắt tạm phần kiểm người phụ trách (người đã rời tổ chức vẫn có việc cũ); lỗi giữa chừng thì tự trở lại như cũ
alter table public.reminders disable trigger reminders_before_write;
update public.reminders set title = pg_temp.hd(title), notes = pg_temp.hd(notes)
  where title <> pg_temp.hd(title) or notes <> pg_temp.hd(notes);
alter table public.reminders enable trigger reminders_before_write;
update public.notifications set title = pg_temp.hd(title), body = pg_temp.hd(body)
  where title <> pg_temp.hd(title) or body <> pg_temp.hd(body);

commit;
