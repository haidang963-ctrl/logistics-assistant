-- Mã shipment HD2612-001 (migration 0022). Throwaway database only.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000022a1', 'owner@hd.test');
select public.bootstrap_organization('[TEST] Org HD', 'owner@hd.test') as org \gset
select to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYMM') as p \gset
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000022a1';

-- Tháng này đã có 15 mã BK: mã kế là 016
insert into booking_counters (org_id, period, last_no) values (:'org', :'p', 15);
set local role authenticated;
select (public.save_booking_v2(:'org', '{"transport_type":"Import","customer_name":"[TEST] HD1"}', '[{}]'))->>'id' as b1 \gset
select booking_code = 'HD' || :'p' || '-016' as ok from bookings where id = :'b1' \gset
\if :ok
\else
do $$ begin raise exception 'ASSERT: mã kế tiếp phải là 016'; end $$;
\endif
\echo '✓ tháng này đếm tiếp: sau 0015 là HD…-016'

-- Mã đã có sẵn (khôi phục từ file sao lưu): bỏ qua, lấy số kế
insert into bookings (org_id, booking_code, booking_date, transport_type, customer_name) values (:'org', 'HD' || :'p' || '-017', current_date, 'Domestic', '[TEST] HD2');
select (public.save_booking_v2(:'org', '{"transport_type":"Domestic","customer_name":"[TEST] HD3"}', '[{}]'))->>'id' as b3 \gset
select booking_code = 'HD' || :'p' || '-018' as ok from bookings where id = :'b3' \gset
\if :ok
\else
do $$ begin raise exception 'ASSERT: mã trùng không được bỏ qua'; end $$;
\endif
\echo '✓ mã đã có trong dữ liệu khôi phục thì lấy số kế'

-- Quá 999 không bị cắt số
reset role;
update booking_counters set last_no = 999 where org_id = :'org';
set local role authenticated;
select (public.save_booking_v2(:'org', '{"transport_type":"Domestic","customer_name":"[TEST] HD4"}', '[{}]'))->>'id' as b4 \gset
select booking_code = 'HD' || :'p' || '-1000' as ok from bookings where id = :'b4' \gset
\if :ok
\else
do $$ begin raise exception 'ASSERT: mã 1000 bị cắt'; end $$;
\endif
\echo '✓ quá 999 thành 1000'
rollback;
\echo 'ALL PHASE 12 DATABASE TESTS PASSED'
