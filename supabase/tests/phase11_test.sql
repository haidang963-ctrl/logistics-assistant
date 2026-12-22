-- Màn hình booking laptop (migration 0021). Throwaway database only.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000021a1', 'owner@lb.test');
select public.bootstrap_organization('[TEST] Org LB', 'owner@lb.test') as org \gset
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000021a1';
create temp view v_open as select r.source, r.due_at, r.unit_id, r.title, r.status from reminders r where r.status = 'open';

select (public.save_booking_v2(:'org', '{"transport_type":"Import","customer_name":"[TEST] LB1"}', '[{},{},{}]'))->>'id' as b1 \gset
select id as u1 from booking_units where booking_id = :'b1' and seq = 1 \gset
select id as u2 from booking_units where booking_id = :'b1' and seq = 2 \gset
select id as u3 from booking_units where booking_id = :'b1' and seq = 3 \gset

update booking_units set empty_return_at = '2026-12-28 10:00Z' where id = :'u1';
do $$ begin
  assert (select empty_return_at = '2026-12-28 10:00Z' from bookings where customer_name = '[TEST] LB1'), 'booking follows unit';
  assert (select count(*) = 1 from v_open where source = 'booking_empty_return'), 'one booking reminder';
  assert (select count(*) = 0 from v_open where source = 'unit_empty_return'), 'no unit reminder yet';
end $$;
update booking_units set empty_return_at = '2026-12-30 10:00Z' where id = :'u2';
do $$ begin
  assert (select empty_return_at = '2026-12-28 10:00Z' from bookings where customer_name = '[TEST] LB1'), 'earliest kept';
  assert (select due_at = '2026-12-30 10:00Z' and title like '%· Xe 2' from v_open where source = 'unit_empty_return'), 'later unit has its own reminder';
end $$;
update booking_units set empty_return_at = '2026-12-31 10:00Z' where id = :'u2';
do $$ begin assert (select count(*) = 1 and min(due_at) = '2026-12-31 10:00Z' from v_open where source = 'unit_empty_return'), 'unit reminder follows'; end $$;
update booking_units set empty_return_at = '2026-12-28 10:00Z' where id = :'u2';
do $$ begin assert (select count(*) = 0 from v_open where source = 'unit_empty_return'), 'same date: only the booking reminder'; end $$;
update booking_units set empty_return_at = '2026-12-31 10:00Z' where id = :'u2';
do $$ begin assert (select count(*) = 1 from v_open where source = 'unit_empty_return'), 'different again: reminder back'; end $$;
\echo ✓ 1. mốc chung = mốc sớm nhất; xe có mốc trễ hơn có nhắc việc riêng, đổi / trùng lại thì theo

-- done stays done
select public.set_reminder_status(id, version, 'done', null) is not null from reminders where source = 'unit_empty_return' and status = 'open' \g /dev/null
update booking_units set status = 'Dispatched' where id = :'u2';
do $$ begin assert (select count(*) = 0 from v_open where source = 'unit_empty_return'), 'completed reminder not recreated'; end $$;
update booking_units set status = 'Cancelled' where id = :'u1';
do $$ begin assert (select empty_return_at = '2026-12-31 10:00Z' from bookings where customer_name = '[TEST] LB1'), 'cancelled unit ignored'; end $$;
update booking_units set empty_return_at = null where id = :'u2';
do $$ begin
  assert (select empty_return_at is null from bookings where customer_name = '[TEST] LB1'), 'last date cleared -> booking cleared';
  assert (select count(*) = 0 from v_open where source = 'booking_empty_return'), 'booking reminder cancelled';
end $$;
\echo ✓ 2. nhắc việc đã xong không tạo lại; xe huỷ không tính; xoá mốc cuối thì mốc chung và nhắc việc xoá theo

-- phone: booking date pushed to the units that follow it
update bookings set order_expiry_at = '2026-12-26 10:00Z' where id = :'b1';
do $$ begin
  assert (select count(*) = 2 from booking_units u join bookings b on b.id = u.booking_id where b.customer_name = '[TEST] LB1' and u.order_expiry_at = '2026-12-26 10:00Z'), 'live units follow';
end $$;
update booking_units set order_expiry_at = '2026-12-29 10:00Z' where id = :'u3';
update bookings set order_expiry_at = '2026-12-27 10:00Z' where id = :'b1';
do $$ begin
  assert (select array_agg(u.order_expiry_at order by u.seq) = array[null, '2026-12-27 10:00Z', '2026-12-29 10:00Z']::timestamptz[]
          from booking_units u join bookings b on b.id = u.booking_id where b.customer_name = '[TEST] LB1'), 'own date kept';
  assert (select count(*) = 1 from v_open where source = 'booking_order_expiry' and due_at = '2026-12-27 10:00Z'), 'booking reminder';
  assert (select count(*) = 1 from v_open where source = 'unit_order_expiry' and due_at = '2026-12-29 10:00Z'), 'unit reminder';
end $$;
update bookings set order_expiry_at = '2027-01-05 10:00Z' where id = :'b1';
do $$ begin assert (select order_expiry_at = '2026-12-29 10:00Z' from bookings where customer_name = '[TEST] LB1'), 'booking = earliest again'; end $$;
select public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Export', 'customer_name', '[TEST] LB2', 'cutoff_at', '2026-12-25 05:00Z'), '[{},{}]') is not null \g /dev/null
do $$ begin
  assert (select count(*) = 2 from booking_units u join bookings b on b.id = u.booking_id where b.customer_name = '[TEST] LB2' and u.cutoff_at = '2026-12-25 05:00Z'), 'new booking from phone';
  assert (select count(*) = 1 from reminders r join bookings b on b.id = r.booking_id where b.customer_name = '[TEST] LB2'), 'one reminder only';
end $$;
update booking_units set order_expiry_at = '2027-01-09 10:00Z' where id = :'u3';
delete from booking_units where id = :'u3';
do $$ begin assert (select count(*) = 0 from v_open where source = 'unit_order_expiry'), 'deleted unit: reminder cancelled'; end $$;
\echo ✓ 3. đổi mốc trên điện thoại: xe theo mốc chung đổi theo, xe có mốc riêng giữ; booking mới chỉ 1 nhắc việc; xoá xe thì nhắc việc riêng huỷ

-- Loại hình Khác + loại phí mới
select (public.save_booking_v2(:'org', '{"transport_type":"Other","customer_name":"[TEST] LB3"}', '[{}]'))->>'id' as b3 \gset
update bookings set transport_type_other = 'Chuyển kho' where id = :'b3';
insert into port_fees (org_id, booking_id, paid_on, fee_kind, amount) values
  (:'org', :'b3', current_date, 'cont_deposit', 2000000), (:'org', :'b3', current_date, 'lift', 500000), (:'org', :'b3', current_date, 'extra', 100000);
do $$ begin
  assert (select deposit_state = 'holding' from port_fees where fee_kind = 'cont_deposit'), 'deposit state';
  assert (select count(*) = 2 from port_fees where fee_kind in ('lift', 'extra') and deposit_state is null), 'no state on fees';
  begin
    insert into port_fees (org_id, booking_id, paid_on, fee_kind) select org_id, id, current_date, 'xxx' from bookings where customer_name = '[TEST] LB3';
    assert false, 'unknown kind accepted';
  exception when check_violation then null; end;
end $$;
\echo ✓ 4. loại hình Khác, loại phí Nâng hạ / Cược cont / Phát sinh

-- Khôi phục từ sao lưu: không sinh nhắc việc / mốc thừa
select public.restore_backup(:'org', 'merge', jsonb_build_object('bookings', jsonb_build_array(jsonb_build_object('id', 'aaaaaaaa-0000-0000-0000-000000000021',
    'booking_code', 'BK-RESTORE-21', 'booking_date', '2026-12-20', 'transport_type', 'Import', 'customer_name', '[TEST] LB4', 'unit_count', 2, 'status', 'New', 'created_at', '2026-12-20T00:00:00Z')),
  'booking_units', jsonb_build_array(
    jsonb_build_object('id', 'aaaaaaaa-0000-0000-0001-000000000021', 'booking_id', 'aaaaaaaa-0000-0000-0000-000000000021', 'seq', 1, 'status', 'New', 'created_at', '2026-12-20T00:00:00Z', 'empty_return_at', '2026-12-28T10:00:00Z'),
    jsonb_build_object('id', 'aaaaaaaa-0000-0000-0002-000000000021', 'booking_id', 'aaaaaaaa-0000-0000-0000-000000000021', 'seq', 2, 'status', 'New', 'created_at', '2026-12-20T00:00:00Z', 'empty_return_at', '2026-12-30T10:00:00Z'))), false) is not null \g /dev/null
do $$ begin
  assert (select count(*) = 2 from booking_units where booking_id = 'aaaaaaaa-0000-0000-0000-000000000021' and not need_co), 'restored';
  assert (select count(*) = 0 from reminders where booking_id = 'aaaaaaaa-0000-0000-0000-000000000021'), 'no reminder created by restore';
end $$;
\echo ✓ 5. khôi phục file sao lưu cũ (không có cột mới) vẫn chạy, không sinh nhắc việc thừa

-- Rollback trên dữ liệu thật rồi chạy lại: mốc chung chép xuống xe, Brotex tick sẵn CO
select (public.save_booking_v2(:'org', '{"transport_type":"Domestic","customer_name":"[TEST] LB BRX"}', '[{},{"status":"Delivered"}]', '[{"kind":"customer","name":"[TEST] LB BRX"}]'))->>'id' as bx \gset
update customers set flow = 'brotex_cotton' where name = '[TEST] LB BRX';
drop view v_open;
reset role;
\o /dev/null
\i rollback/20261222000021_laptop_booking_board_down.sql
\o
do $$ begin
  assert (select transport_type = 'Domestic' and internal_notes like '%Chuyển kho%' from bookings where customer_name = '[TEST] LB3'), 'Other -> Domestic';
  assert (select count(*) = 1 from port_fees where fee_kind = 'repair_deposit' and notes = 'Cược cont' and deposit_state = 'holding'), 'fees mapped';
  assert to_regprocedure('public.sync_booking_deadlines(uuid,text[])') is null, 'functions gone';
end $$;
\o /dev/null
\i migrations/20261222000021_laptop_booking_board.sql
\o
do $$ begin
  assert (select bool_and(u.cutoff_at = b.cutoff_at) from booking_units u join bookings b on b.id = u.booking_id where b.customer_name = '[TEST] LB2'), 'dates copied to units';
  assert (select array_agg(u.need_co order by u.seq) = '{t,f}' from booking_units u join bookings b on b.id = u.booking_id where b.customer_name = '[TEST] LB BRX'), 'Brotex CO ticked when not delivered';
end $$;
\echo ✓ 6. rollback giữ dữ liệu, chạy lại 0021 chép mốc chung xuống xe, cont Brotex chưa giao tick sẵn Xin CO
rollback;
\echo ALL PHASE 11 DATABASE TESTS PASSED
