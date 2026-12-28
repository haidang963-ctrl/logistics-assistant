-- Xoá xe đã huỷ (Dang 28/12, app-only, không migration): đúng các lệnh deleteCancelledUnit (src/lib/bookings.ts) gửi lên,
-- chạy với quyền chủ tổ chức. Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000015a1', 'owner@delunit.test');
select public.bootstrap_organization('[TEST] Org DEL XE', 'owner@delunit.test') as org \gset
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000015a1';
-- Shipment 3 xe, mốc cut-off (nhắc việc tự động từng xe), 1 nhắc việc tay gắn xe 3, giá mua xe 3; xe 1 đã giao
select (public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Export', 'customer_name', '[TEST] KH xoá xe',
  'transport_at', now() + interval '3 days', 'cutoff_at', now() + interval '5 days', 'unit_count', 3),
  '[{"vehicle_type":"40HC"},{"vehicle_type":"40HC"},{"vehicle_type":"20DC"}]'))->>'id' as b \gset
select id as u1 from booking_units where booking_id = :'b' and seq = 1 \gset
select id as u3 from booking_units where booking_id = :'b' and seq = 3 \gset
update booking_units set status = 'Delivered' where id = :'u1';
update booking_units set status = 'Cancelled' where id = :'u3';
insert into reminders (org_id, booking_id, unit_id, kind, title, due_at) values (:'org', :'b', :'u3', 'other', '[TEST] nhắc tay xe 3', now() + interval '2 days');
select version as v3 from booking_units where id = :'u3' \gset
-- Lệnh app gửi (thứ tự giống deleteCancelledUnit)
select count(*) as nother from booking_units where booking_id = :'b' and id <> :'u3' \gset
select count(*) as ntrip from unit_trips where unit_id = :'u3' \gset
select count(*) as nfee from port_fees where unit_id = :'u3' \gset
delete from booking_units where id = :'u3' and version = :'v3' returning id;
select version as bv from bookings where id = :'b' \gset
update bookings set unit_count = :'nother' where id = :'b' and version = :'bv' and unit_count > :'nother';
select set_config('t.b', :'b', true), set_config('t.u3', :'u3', true), set_config('t.n', :'nother', true), set_config('t.trip', :'ntrip', true), set_config('t.fee', :'nfee', true) \gset
do $$
declare v_b uuid := current_setting('t.b')::uuid; v_u uuid := current_setting('t.u3')::uuid;
begin
  assert current_setting('t.n')::int = 2 and current_setting('t.trip')::int = 0 and current_setting('t.fee')::int = 0, 'pre-checks';
  assert not exists (select 1 from booking_units where id = v_u), 'unit gone';
  assert (select count(*) from booking_units where booking_id = v_b) = 2, 'other units kept';
  assert (select unit_count from bookings where id = v_b) = 2, 'unit_count follows';
  assert exists (select 1 from reminders where title = '[TEST] nhắc tay xe 3' and booking_id = v_b and unit_id is null and status = 'open' and unit_removed like 'Xe 3%'),
    'manual reminder stays on the shipment, remembers Xe 3';
  assert not exists (select 1 from reminders where unit_id = v_u), 'no reminder linked to deleted unit';
  assert (select status from bookings where id = v_b) <> 'Cancelled', 'shipment status recomputed';
end $$;
-- Xe có lịch sử điều xe: trigger booking_units_keep_trips chặn xoá (lần điều xe chỉ có ở cont Brotex); app báo trước khi gửi lệnh.
reset role;
select 'ALL DELETE UNIT DATABASE TESTS PASSED';
rollback;
