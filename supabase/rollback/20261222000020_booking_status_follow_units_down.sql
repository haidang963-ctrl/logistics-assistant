-- Rollback of 20261222000020_booking_status_follow_units.sql
-- Gỡ phần tự cập nhật trạng thái booking ở database (app vẫn tự cập nhật khi mở booking như trước).
-- Trạng thái đã sửa lúc chạy 0020 giữ nguyên; muốn trả lại đúng như cũ thì khôi phục bản sao lưu pg_dump chụp trước khi chạy.
begin;
drop trigger if exists booking_units_sync_status on public.booking_units;
drop function if exists public.booking_units_sync_status();
drop function if exists public.sync_booking_status(uuid);
drop function if exists public.auto_booking_status(uuid);
drop function if exists public.booking_flow_rank(text);
commit;
