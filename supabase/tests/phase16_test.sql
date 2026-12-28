-- Xoá một xe đã huỷ (Dang 28/12, app-only, không migration): đúng lệnh deleteCancelledUnit (src/lib/boardSave.ts) gửi lên.
-- Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000016a1', 'owner@delu.test');
select public.bootstrap_organization('[TEST] Org DELU', 'owner@delu.test') as org \gset
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000016a1';
select (public.save_booking_v2(:'org', jsonb_build_object('transport_type', 'Export', 'customer_name', '[TEST] KH xoá xe', 'unit_count', 3),
  '[{"vehicle_type":"40HC","container_no":"AAAA1111111"},{"vehicle_type":"20DC","container_no":"BBBB2222222"},{"vehicle_type":"40HC","container_no":"CCCC3333333"}]'))->>'id' as b \gset
select id as u1 from booking_units where booking_id = :'b' and seq = 1 \gset
select id as u2 from booking_units where booking_id = :'b' and seq = 2 \gset
select id as u3 from booking_units where booking_id = :'b' and seq = 3 \gset
insert into reminders (org_id, booking_id, unit_id, kind, title, due_at) values (:'org', :'b', :'u2', 'other', '[TEST] nhắc tay xe 2', now() + interval '2 days');
update booking_units set cutoff_at = now() + interval '4 days' where id = :'u2';
insert into port_fees (org_id, booking_id, unit_id, paid_on, fee_kind, amount) values (:'org', :'b', :'u2', current_date, 'import_delivery', 100000);
update booking_units set status = 'Cancelled' where id = :'u2';
select public.save_booking_v2(:'org', to_jsonb(b) || '{"unit_count":2}', (select jsonb_agg(to_jsonb(u) order by u.seq) from booking_units u where u.booking_id = b.id and u.id <> :'u2')) is not null as saved
from bookings b where b.id = :'b';
select set_config('t.b', :'b', true), set_config('t.u2', :'u2', true) \gset
do $$
declare v_b uuid := current_setting('t.b')::uuid;
begin
  assert (select string_agg(seq || container_no, ',' order by seq) from booking_units where booking_id = v_b) = '1AAAA1111111,2CCCC3333333', 'còn 2 xe, đánh lại số';
  assert (select unit_count from bookings where id = v_b) = 2, 'số xe';
  assert (select status from bookings where id = v_b) <> 'Cancelled', 'shipment vẫn chạy';
  assert (select count(*) from port_fees where booking_id = v_b and unit_id is null and amount = 100000) = 1, 'phí cảng giữ lại ở shipment';
  assert (select status = 'open' and unit_id is null and unit_removed like 'Xe 2%' from reminders where title = '[TEST] nhắc tay xe 2'), 'nhắc việc tay còn, ghi tên xe cũ';
  assert not exists (select 1 from reminders where booking_id = v_b and status = 'open' and source = 'unit_cutoff'), 'nhắc tự động của xe đã huỷ';
end $$;
reset role;
select 'ALL DELETE UNIT DATABASE TESTS PASSED';
rollback;
