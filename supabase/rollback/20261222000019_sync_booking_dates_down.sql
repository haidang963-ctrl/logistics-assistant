-- Rollback of 20261222000019_sync_booking_dates.sql
-- Gỡ phần tự đồng bộ (ngày, nhắc việc, tên Danh mục). Dữ liệu đã được sửa khớp nhau lúc chạy 0019 GIỮ NGUYÊN (không có cách tự trả lại);
-- muốn quay về đúng dữ liệu cũ thì khôi phục bản sao lưu pg_dump chụp trước khi chạy 0019.
begin;
drop trigger if exists customers_rename_follow on public.customers;
drop trigger if exists suppliers_rename_follow on public.suppliers;
drop trigger if exists locations_rename_follow on public.locations;
drop trigger if exists vehicle_types_rename_follow on public.vehicle_types;
drop trigger if exists bookings_follow_time on public.bookings;
drop trigger if exists unit_trips_sync_dates on public.unit_trips;
drop trigger if exists booking_units_sync_dates on public.booking_units;
drop function if exists public.master_rename_follow();
drop function if exists public.bookings_follow_time();
drop function if exists public.unit_trips_sync_dates();
drop function if exists public.booking_units_sync_dates();
drop function if exists public.sync_booking_pack_at(uuid);
drop function if exists public.booking_pack_at(uuid);
drop function if exists public.reminders_follow_time(text, uuid, uuid, timestamptz);
commit;
