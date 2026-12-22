-- Đồng bộ ngày đóng / giao (migration 0019). Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000019a1', 'owner@sd.test'),
  ('00000000-0000-0000-0000-0000000019a2', 'staff@sd.test'),
  ('00000000-0000-0000-0000-0000000019a4', 'viewer@sd.test');
select public.bootstrap_organization('[TEST] Org SD', 'owner@sd.test') as org \gset
insert into organization_members (org_id, user_id, role) values
  (:'org', '00000000-0000-0000-0000-0000000019a2', 'staff'),
  (:'org', '00000000-0000-0000-0000-0000000019a4', 'viewer');
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000019a2';

-- 1. Booking thường 2 xe: ngày đóng chung = ngày đóng sớm nhất của xe chưa huỷ
select (public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Domestic', 'customer_name', '[TEST] KH SD',
  'transport_at', '2026-12-20 08:00+07'),
  '[{"pickup_at":"2026-12-23 08:00+07","delivery_at":"2026-12-23 15:00+07"},{"pickup_at":"2026-12-24 08:00+07"}]'))->>'id' as b1 \gset
select id as u1 from booking_units where booking_id = :'b1' and seq = 1 \gset
select id as u2 from booking_units where booking_id = :'b1' and seq = 2 \gset
do $$ begin
  assert (select transport_at = '2026-12-23 08:00+07' from bookings where customer_name = '[TEST] KH SD'), 'save: booking = earliest unit';
end $$;
update booking_units set pickup_at = '2026-12-25 08:00+07' where id = :'u1';
do $$ begin
  assert (select transport_at = '2026-12-24 08:00+07' from bookings where customer_name = '[TEST] KH SD'), 'unit 1 moved later: booking = unit 2';
end $$;
update booking_units set status = 'Cancelled' where id = :'u2';
do $$ begin
  assert (select transport_at = '2026-12-25 08:00+07' from bookings where customer_name = '[TEST] KH SD'), 'cancelled unit ignored';
end $$;
select version as v_before from bookings where id = :'b1' \gset
update booking_units set notes = 'ghi chú' where id = :'u1';
select (select version from bookings where id = :'b1') = :v_before as same_version \gset
\if :same_version
\else
  \echo 'FAIL: booking version bumped although dates did not change' \\ \q
\endif
\echo ✓ 1. ngày đóng chung = ngày đóng sớm nhất của xe chưa huỷ; sửa chỗ khác không đụng booking

-- 2. Booking không có xe nào có ngày: giữ nguyên ngày của booking
select (public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Domestic', 'customer_name', '[TEST] KH SD2',
  'transport_at', '2026-12-20 08:00+07'), '[{}]'))->>'id' as b2 \gset
do $$ begin
  assert (select transport_at = '2026-12-20 08:00+07' from bookings where customer_name = '[TEST] KH SD2'), 'no unit date: booking kept';
end $$;
\echo ✓ 2. xe chưa có ngày thì giữ ngày của booking

-- 3. Brotex: lần điều xe <-> ngày của cont <-> booking
reset role;
insert into customers (org_id, name, flow) values (:'org', '[TEST] BROTEX SD', 'brotex_cotton');
set local role authenticated;
select (public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Domestic', 'customer_name', '[TEST] BROTEX SD'),
  '[{"container_no":"TESTSD00001","pickup_at":"2026-12-23 08:00+07"}]'))->>'id' as b3 \gset
select id as u3 from booking_units where booking_id = :'b3' \gset
select (public.add_trip(:'u3', 'pack', '2026-12-26 09:00+07', 'NVT', 'Tài xế A', '0901', '51C-1'))->>'id' as t_pack \gset
do $$ begin
  assert (select pickup_at = '2026-12-26 09:00+07' from booking_units where container_no = 'TESTSD00001'), 'new pack trip -> unit pickup';
  assert (select transport_at = '2026-12-26 09:00+07' from bookings where customer_name = '[TEST] BROTEX SD'), 'new pack trip -> booking';
end $$;
update booking_units set pickup_at = '2026-12-25 08:00+07' where id = :'u3';
do $$ begin
  assert (select trip_at = '2026-12-25 08:00+07' from unit_trips where unit_id = (select id from booking_units where container_no = 'TESTSD00001')
          and purpose = 'pack' and state = 'active'), 'unit pickup -> active pack trip';
  assert (select transport_at = '2026-12-25 08:00+07' from bookings where customer_name = '[TEST] BROTEX SD'), 'unit pickup -> booking';
end $$;
select version as tv from unit_trips where id = :'t_pack' \gset
select (public.replace_trip(:'t_pack', :tv, 'NVT', 'Tài xế B', '0902', '51C-2', '2026-12-27 07:00+07'))->>'id' as t_pack2 \gset
do $$ begin
  assert (select pickup_at = '2026-12-27 07:00+07' and driver_name = 'Tài xế B' from booking_units where container_no = 'TESTSD00001'), 'replace_trip date -> unit';
  assert (select trip_at = '2026-12-25 08:00+07' from unit_trips where state = 'replaced' and driver_name = 'Tài xế A'), 'replaced trip kept unchanged';
end $$;
select (public.add_trip(:'u3', 'deliver', '2026-12-28 13:00+07', 'NVT', 'Tài xế C', '0903', '51C-3'))->>'id' as t_del \gset
update booking_units set delivery_at = '2026-12-29 13:00+07' where id = :'u3';
do $$ begin
  assert (select trip_at = '2026-12-29 13:00+07' from unit_trips where purpose = 'deliver' and state = 'active'
          and unit_id = (select id from booking_units where container_no = 'TESTSD00001')), 'unit delivery -> deliver trip';
end $$;
\echo ✓ 3. Brotex: đổi ngày lần điều xe / đổi tài xế -> ngày cont + booking đổi theo; đổi ngày cont -> lần điều xe đổi theo; lần đã thay giữ nguyên

-- 4. Viewer vẫn không sửa được; xoá booking (xoá xe theo) vẫn được
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000019a4';
update booking_units set pickup_at = '2026-12-01 08:00+07' where id = :'u1';
do $$ begin
  assert (select pickup_at = '2026-12-25 08:00+07' from booking_units where booking_id = (select id from bookings where customer_name = '[TEST] KH SD') and seq = 1),
    'viewer cannot change unit';
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000019a1';
delete from bookings where id = :'b2';
do $$ begin assert not exists (select 1 from bookings where customer_name = '[TEST] KH SD2'), 'booking deleted'; end $$;
\echo ✓ 4. người chỉ xem vẫn không sửa được; xoá booking vẫn được

-- 4b. Nhắc việc lấy hạn từ giờ xe / booking dời theo; nhắc việc đã xong / nhập tay giữ nguyên
insert into reminders (org_id, booking_id, unit_id, kind, title, due_at, remind_at, source)
values (:'org', :'b3', :'u3', 'stuffing', '[TEST] nhắc đóng', '2026-12-27 07:00+07', '2026-12-27 05:00+07', 'unit_pickup'),
       (:'org', :'b3', null, 'other', '[TEST] nhắc booking', '2026-12-27 07:00+07', null, 'booking_transport'),
       (:'org', :'b3', :'u3', 'other', '[TEST] nhắc tay', '2026-12-27 07:00+07', null, 'manual');
update booking_units set pickup_at = '2026-12-28 07:00+07' where id = :'u3';
do $$ begin
  assert (select due_at = '2026-12-28 07:00+07' and remind_at = '2026-12-28 05:00+07' from reminders where title = '[TEST] nhắc đóng'), 'unit reminder follows, lead kept';
  assert (select due_at = '2026-12-28 07:00+07' from reminders where title = '[TEST] nhắc booking'), 'booking reminder follows';
  assert (select due_at = '2026-12-27 07:00+07' from reminders where title = '[TEST] nhắc tay'), 'manual reminder kept';
end $$;
\echo ✓ 4b. nhắc việc lấy hạn từ giờ xe / booking dời theo (giữ khoảng nhắc trước); nhắc nhập tay giữ nguyên

-- 4c. Đổi tên trong Danh mục -> booking / xe đổi theo, liên kết Brotex còn nguyên
update customers set name = '[TEST] BROTEX SD MỚI' where name = '[TEST] BROTEX SD';
do $$ begin
  assert (select customer_name = '[TEST] BROTEX SD MỚI' and public.is_brotex_booking(id) from bookings where customer_id =
          (select id from customers where name = '[TEST] BROTEX SD MỚI')), 'customer rename follows';
end $$;
\echo ✓ 4c. đổi tên khách trong Danh mục: booking đổi theo, vẫn là booking Brotex

-- 5. Dữ liệu cũ đang lệch: gỡ 0019, tạo lệch, chạy lại 0019 -> sửa khớp
reset role;
\o /dev/null
\i rollback/20261222000019_sync_booking_dates_down.sql
\o
do $$ begin
  assert to_regprocedure('public.booking_pack_at(uuid)') is null, 'rollback removed functions';
  assert not exists (select 1 from pg_trigger where tgname in ('booking_units_sync_dates', 'unit_trips_sync_dates')), 'rollback removed triggers';
end $$;
set session_replication_role = replica;   -- tạo dữ liệu lệch như cũ, không chạy trigger (giữ đúng updated_at)
update bookings set transport_at = '2026-12-23 08:00+07' where id = :'b1';            -- như BK-2612-0004: booking 23, xe 25
update booking_units set pickup_at = '2026-12-30 08:00+07', updated_at = now() + interval '1 hour' where id = :'u3';   -- xe sửa sau cùng
update unit_trips set trip_at = '2026-12-31 13:00+07', updated_at = now() + interval '2 hour' where id = :'t_del';      -- lần giao sửa sau cùng
update booking_units set driver_name = 'Tài xế sai' where id = :'u3';
update reminders set due_at = '2026-12-01 07:00+07', remind_at = '2026-12-01 06:00+07' where title = '[TEST] nhắc đóng';
update bookings set customer_name = '[TEST] KH SD tên cũ' where id = :'b1';
insert into customers (org_id, name) values (:'org', '[TEST] KH SD') on conflict do nothing;
update bookings set customer_id = (select id from customers where name = '[TEST] KH SD') where id = :'b1';
set session_replication_role = origin;
\o /dev/null
\i migrations/20261222000019_sync_booking_dates.sql
\o
do $$ begin
  assert (select transport_at = '2026-12-25 08:00+07' from bookings where customer_name = '[TEST] KH SD'), 'old mismatch fixed from units';
  assert (select pickup_at = '2026-12-30 08:00+07' from booking_units where container_no = 'TESTSD00001'), 'unit newer: unit kept';
  assert (select trip_at = '2026-12-30 08:00+07' from unit_trips where purpose = 'pack' and state = 'active'
          and unit_id = (select id from booking_units where container_no = 'TESTSD00001')), 'unit newer: trip follows';
  assert (select delivery_at = '2026-12-31 13:00+07' from booking_units where container_no = 'TESTSD00001'), 'trip newer: unit follows';
  assert (select transport_at = '2026-12-30 08:00+07' from bookings where customer_name = '[TEST] BROTEX SD MỚI'), 'brotex booking follows unit';
  assert (select driver_name = 'Tài xế C' from booking_units where container_no = 'TESTSD00001'), 'driver back to newest active trip';
  assert (select due_at = '2026-12-30 08:00+07' and remind_at = '2026-12-30 07:00+07' from reminders where title = '[TEST] nhắc đóng'), 'old reminder fixed';
  assert (select customer_name = '[TEST] KH SD' from bookings where id = (select booking_id from booking_units where pickup_at = '2026-12-25 08:00+07' limit 1)), 'name copy fixed';
  assert exists (select 1 from audit_logs where table_name = 'bookings' and record_id = (select id from bookings where customer_name = '[TEST] KH SD')
                 and action = 'UPDATE' and field = 'transport_at'), 'fix written to history';
end $$;
\echo ✓ 5. chạy 0019 trên dữ liệu đang lệch: booking theo xe, cont/lần điều xe theo bên sửa sau cùng, tài xế theo lần điều xe, nhắc việc theo giờ, tên theo Danh mục, có ghi lịch sử; rollback gỡ sạch, chạy lại được
rollback;
\echo ALL PHASE 9 DATABASE TESTS PASSED
