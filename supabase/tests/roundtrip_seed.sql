-- Seed for the migration round-trip test: Phase 1 data + two Phase 0-style reminders. Throwaway DB only.
\set ON_ERROR_STOP 1
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test');
select public.bootstrap_organization('[TEST] Org A', 'owner@a.test') as org \gset
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.save_booking(:'org', '{"transport_type":"Export","customer_name":"[TEST] Khách","status":"New"}',
  '[{"container_no":"TEST0000001","driver_name":"An"},{"container_no":"TEST0000002"}]', '[{"kind":"customer","name":"[TEST] Khách"}]') is not null;
select public.save_booking(:'org', '{"transport_type":"Domestic","customer_name":"[TEST] Khách 2"}') is not null;
update booking_units set status = 'Delivered' where container_no = 'TEST0000001';
insert into reminders (org_id, booking_id, title, due_at, done)
  select :'org', id, 'Cũ đã xong', now(), true from bookings where customer_name = '[TEST] Khách';
insert into reminders (org_id, title, due_at, done) values (:'org', 'Cũ chưa xong', null, false);
reset role;
