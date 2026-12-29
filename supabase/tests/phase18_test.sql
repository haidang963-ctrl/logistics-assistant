-- 0026: dấu sao. Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000018a1', 'owner@star.test'), ('00000000-0000-0000-0000-0000000018a2', 'viewer@star.test');
select public.bootstrap_organization('[TEST] Org STAR', 'owner@star.test') as org \gset
insert into organization_members (org_id, user_id, role) values (:'org', '00000000-0000-0000-0000-0000000018a2', 'viewer');
select set_config('t.org', :'org', true) \gset
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000018a1';
do $$
declare v_org uuid := current_setting('t.org')::uuid; a bookings; b bookings;
begin
  insert into bookings (org_id, customer_name, booking_date, unit_count, status, transport_type) values (v_org, '[TEST] KH', '2026-12-29', 1, 'New', 'Domestic') returning * into a;
  assert not a.starred, 'mặc định chưa có sao';
  update bookings set starred = true where id = a.id returning * into b;
  assert b.starred and b.version = a.version, 'chỉ bấm sao: giữ version';
  assert (select count(*) from audit_logs where record_id = a.id and field = 'starred' and new_value = 'true') = 1, 'có ghi lịch sử';
  update bookings set customer_name = '[TEST] KH 2' where id = a.id returning * into b;
  assert b.starred and b.version = a.version + 1, 'sửa khác: tăng version, giữ sao';
  update bookings set customer_name = '[TEST] KH 3', starred = false where id = a.id returning * into b;
  assert b.version = a.version + 2, 'sửa cả hai: vẫn tăng version';
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000018a2';
do $$
declare n int;
begin
  update bookings set starred = true; get diagnostics n = row_count;
  assert n = 0, 'người chỉ xem không bấm sao được';
end $$;
reset role;
select 'ALL PHASE 18 DATABASE TESTS PASSED';
rollback;
