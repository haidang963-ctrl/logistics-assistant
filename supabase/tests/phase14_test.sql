-- Xoá shipment đã huỷ (Dang 25/12, app-only, không migration): đúng các lệnh deleteCancelledBooking (src/lib/bookings.ts) gửi lên,
-- chạy với quyền chủ tổ chức. Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000014a1', 'owner@del.test');
select public.bootstrap_organization('[TEST] Org DEL', 'owner@del.test') as org \gset
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000014a1';
-- Booking có 2 xe, mốc cut-off (tạo nhắc việc tự động), ngày đóng, 1 nhắc việc tay gắn xe, 1 khoản phí cảng
select (public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Export', 'customer_name', '[TEST] KH xoá',
  'transport_at', now() + interval '3 days', 'cutoff_at', now() + interval '5 days'),
  '[{"vehicle_type":"40HC"},{"vehicle_type":"40HC"}]'))->>'id' as b \gset
select booking_code as code from bookings where id = :'b' \gset
select id as u1 from booking_units where booking_id = :'b' order by seq limit 1 \gset
insert into reminders (org_id, booking_id, unit_id, kind, title, due_at) values (:'org', :'b', :'u1', 'other', '[TEST] nhắc tay', now() + interval '2 days');
insert into port_fees (org_id, booking_id, unit_id, paid_on, fee_kind, amount) values (:'org', :'b', :'u1', current_date, 'import_delivery', 100000);
update bookings set status = 'Cancelled' where id = :'b';
select count(*) as nrem from reminders where booking_id = :'b' \gset
-- Lệnh app gửi (thứ tự giống deleteCancelledBooking)
select count(*) as ntrip from unit_trips where booking_id = :'b' \gset
update reminders set status = 'cancelled', cancel_reason = 'Shipment ' || :'code' || ' đã xoá' where booking_id = :'b' and status = 'open';
update reminders set booking_id = null, unit_id = null where booking_id = :'b';
delete from bookings where id = :'b' returning id;
select set_config('t.b', :'b', true), set_config('t.nrem', :'nrem', true), set_config('t.ntrip', :'ntrip', true) \gset
do $$
declare v_b uuid := current_setting('t.b')::uuid;
begin
  assert current_setting('t.ntrip')::int = 0, 'no trips';
  assert current_setting('t.nrem')::int >= 2, 'had auto + manual reminders: ' || current_setting('t.nrem');
  assert not exists (select 1 from bookings where id = v_b), 'booking gone';
  assert not exists (select 1 from booking_units where booking_id = v_b), 'units gone';
  assert not exists (select 1 from port_fees where booking_id = v_b), 'fees gone';
  assert not exists (select 1 from reminders where booking_id = v_b), 'no reminder still linked';
  assert not exists (select 1 from reminders where title = '[TEST] nhắc tay' and (status <> 'cancelled' or unit_id is not null)), 'manual reminder cancelled, unlinked';
  assert not exists (select 1 from reminders where org_id = (select org_id from reminders where title = '[TEST] nhắc tay') and status = 'open'), 'no open reminder left';
end $$;
reset role;
select 'ALL DELETE SHIPMENT DATABASE TESTS PASSED';
rollback;
