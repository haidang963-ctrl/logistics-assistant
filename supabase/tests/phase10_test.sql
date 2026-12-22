-- Trạng thái booking tự cập nhật theo xe (migration 0020). Throwaway database only.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000020a1', 'owner@st.test');
select public.bootstrap_organization('[TEST] Org ST', 'owner@st.test') as org \gset
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000020a1';

select (public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Domestic', 'customer_name', '[TEST] ST1'), '[{},{}]'))->>'id' as b1 \gset
select id as u1 from booking_units where booking_id = :'b1' and seq = 1 \gset
select id as u2 from booking_units where booking_id = :'b1' and seq = 2 \gset
do $$ begin assert (select status = 'New' from bookings where customer_name = '[TEST] ST1'), 'new stays new'; end $$;
update booking_units set status = 'Delivered' where id = :'u1';
do $$ begin assert (select status = 'New' from bookings where customer_name = '[TEST] ST1'), 'one of two delivered: unchanged'; end $$;
update booking_units set status = 'Completed' where id = :'u2';
do $$ begin assert (select status = 'Delivered' from bookings where customer_name = '[TEST] ST1'), 'all delivered -> Delivered'; end $$;
update bookings set status = 'Completed' where id = :'b1';
update booking_units set status = 'Delivered' where id = :'u2';
do $$ begin assert (select status = 'Completed' from bookings where customer_name = '[TEST] ST1'), 'Completed kept'; end $$;
update booking_units set status = 'In Transit' where id = :'u2';
do $$ begin assert (select status = 'In Transit' from bookings where customer_name = '[TEST] ST1'), 'back to slowest unit'; end $$;
update booking_units set status = 'Cancelled' where id = :'u2';
do $$ begin assert (select status = 'Delivered' from bookings where customer_name = '[TEST] ST1'), 'cancelled unit ignored'; end $$;
update booking_units set status = 'Cancelled' where id = :'u1';
do $$ begin assert (select status = 'Cancelled' from bookings where customer_name = '[TEST] ST1'), 'all cancelled -> Cancelled'; end $$;
update booking_units set status = 'Dispatched' where id = :'u1';
do $$ begin assert (select status = 'Cancelled' from bookings where customer_name = '[TEST] ST1'), 'cancelled booking kept'; end $$;
\echo ✓ 1. đủ quy tắc: giao hết -> Đã giao, Hoàn tất giữ, còn xe chưa giao -> xe chậm nhất, huỷ hết -> Huỷ, booking huỷ giữ nguyên

select (public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Domestic', 'customer_name', '[TEST] ST2'),
  '[{"status":"Delivered"}]')) as r \gset
do $$ begin assert (select status = 'Delivered' from bookings where customer_name = '[TEST] ST2'), 'save path'; end $$;
select (:'r'::jsonb)->>'status' = 'Delivered' as save_returns_new \gset
\if :save_returns_new
\else
  \echo 'FAIL: save_booking returned stale status' \\ \q
\endif
delete from booking_units where booking_id = (select id from bookings where customer_name = '[TEST] ST2');
do $$ begin assert (select status = 'Delivered' from bookings where customer_name = '[TEST] ST2'), 'no units left: kept'; end $$;
\echo ✓ 2. lưu booking trả về trạng thái mới; xoá hết xe thì giữ nguyên

-- 3. dữ liệu cũ đang lệch: gỡ 0020, tạo lệch, chạy lại -> sửa
reset role;
\o /dev/null
\i rollback/20261222000020_booking_status_follow_units_down.sql
\o
do $$ begin assert to_regprocedure('public.auto_booking_status(uuid)') is null, 'rollback removed'; end $$;
insert into bookings (org_id, booking_code, booking_date, transport_type, customer_name, status)
values (:'org', 'BK-TEST-0020', current_date, 'Domestic', '[TEST] ST3', 'Dispatched') returning id as b3 \gset
insert into booking_units (org_id, booking_id, seq, status) values (:'org', :'b3', 1, 'Delivered');
\o /dev/null
\i migrations/20261222000020_booking_status_follow_units.sql
\o
do $$ begin
  assert (select status = 'Delivered' from bookings where customer_name = '[TEST] ST3'), 'old mismatch fixed';
  assert exists (select 1 from audit_logs where table_name = 'bookings' and field = 'status'
                 and record_id = (select id from bookings where customer_name = '[TEST] ST3')), 'fix in history';
end $$;
\echo ✓ 3. chạy 0020 trên dữ liệu đang lệch: sửa đúng, có ghi lịch sử; rollback gỡ sạch, chạy lại được
rollback;
\echo ALL PHASE 10 DATABASE TESTS PASSED
