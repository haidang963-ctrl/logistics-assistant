-- Phí cảng & cược database test (migration 0018). Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000018a1', 'owner@pc.test'),
  ('00000000-0000-0000-0000-0000000018a2', 'staff@pc.test'),
  ('00000000-0000-0000-0000-0000000018a4', 'viewer@pc.test'),
  ('00000000-0000-0000-0000-0000000018b1', 'owner@pcb.test');
select public.bootstrap_organization('[TEST] Org PC', 'owner@pc.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org PCB', 'owner@pcb.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-0000000018a2', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-0000000018a4', 'viewer');
set local role authenticated;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000018b1';
select (public.save_booking_v2(:'org_b', jsonb_build_object('transport_type', 'Import', 'customer_name', '[TEST] KH B'), '[{}]'))->>'id' as bb \gset
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000018a2';
select (public.save_booking_v2(:'org_a', jsonb_build_object('transport_type', 'Import', 'customer_name', '[TEST] LIBIDA'),
  '[{"vehicle_type":"20DC"}]'))->>'id' as b1 \gset
select (public.save_booking_v2(:'org_a', jsonb_build_object('transport_type', 'Import', 'customer_name', '[TEST] KH 2'), '[{}]'))->>'id' as b2 \gset
select id as u1 from booking_units where booking_id = :'b1' \gset
select id as u2 from booking_units where booking_id = :'b2' \gset

insert into port_fees (org_id, booking_id, unit_id, paid_on, fee_kind, place, amount, invoice_no, notes)
values (:'org_a', :'b1', :'u1', '2026-12-23', 'import_delivery', ' Cát Lái ', 3650000, ' 0012345 ', '  ') returning id as f1 \gset
insert into port_fees (org_id, booking_id, unit_id, paid_on, fee_kind, amount, deposit_state, refunded_on)
values (:'org_a', :'b1', :'u1', '2026-12-23', 'repair_deposit', 2500000, null, '2026-12-30') returning id as f2 \gset
insert into port_fees (org_id, booking_id, paid_on, fee_kind, payer, amount, collected, deposit_state)
values (:'org_a', :'b1', '2026-12-23', 'other', 'customer', 500000, true, 'refunded') returning id as f3 \gset
do $$ begin
  assert (select place = 'Cát Lái' and invoice_no = '0012345' and notes is null and payer = 'us' and not collected and deposit_state is null
          from port_fees where amount = 3650000), 'cleaned + defaults';
  assert (select deposit_state = 'holding' and refunded_on is null from port_fees where fee_kind = 'repair_deposit'), 'deposit holding, no refund date';
  assert (select not collected and deposit_state is null from port_fees where payer = 'customer'), 'customer pays: not collected, no deposit state';
  begin
    insert into port_fees (org_id, booking_id, paid_on) select org_id, null, '2026-12-01' from port_fees limit 1;
    raise exception 'null booking accepted';
  exception when not_null_violation or check_violation then null; end;
  begin
    insert into port_fees (org_id, booking_id, paid_on, amount)
      select org_id, booking_id, '2026-12-01', -1 from port_fees limit 1;
    raise exception 'negative accepted';
  exception when check_violation then null; end;
  begin
    insert into port_fees (org_id, booking_id, paid_on, fee_kind) select org_id, booking_id, '2026-12-01', 'storage' from port_fees limit 1;
    raise exception 'bad kind accepted';
  exception when check_violation then null; end;
end $$;
-- cont của booking khác bị từ chối
do $$ begin
  begin
    insert into port_fees (org_id, booking_id, unit_id, paid_on)
      select f.org_id, f.booking_id, u.id, '2026-12-01' from port_fees f, booking_units u
      where u.booking_id <> f.booking_id and u.org_id = f.org_id limit 1;
    raise exception 'unit of other booking accepted';
  exception when check_violation then null; end;
end $$;
select set_config('t.b1', :'b1', true), set_config('t.org_b', :'org_b', true) \gset
update port_fees set deposit_state = 'refunded', refunded_on = '2026-12-30' where id = :'f2';
update port_fees set collected = true where id = :'f1';
update port_fees set fee_kind = 'repair_fee', booking_id = :'b2' where id = :'f3';
do $$ begin
  assert (select deposit_state = 'refunded' and refunded_on = '2026-12-30' and version = 2 from port_fees where fee_kind = 'repair_deposit'), 'refund';
  assert (select collected from port_fees where amount = 3650000), 'collected';
  assert (select fee_kind = 'repair_fee' and booking_id = current_setting('t.b1')::uuid from port_fees where payer = 'customer'), 'booking_id locked on update';
  assert (select count(*) from audit_logs where table_name = 'port_fees' and action = 'INSERT') = 3, 'history insert';
end $$;
\echo ✓ 1. nhân viên thêm / sửa: chữ gọn, mặc định Mình chi, cược Đang giữ → Đã hoàn, khách tự trả không có "đã thu", kiểm cont thuộc booking, có version và lịch sử

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000018a4';
do $$ declare n int; begin
  assert (select count(*) from port_fees) = 3, 'viewer reads';
  begin
    insert into port_fees (org_id, booking_id, paid_on) select org_id, booking_id, '2026-12-01' from port_fees limit 1;
    raise exception 'viewer inserted';
  exception when insufficient_privilege then null; end;
  update port_fees set amount = 1; get diagnostics n = row_count; assert n = 0, 'viewer updated';
  delete from port_fees; get diagnostics n = row_count; assert n = 0, 'viewer deleted';
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000018b1';
do $$ declare n int; begin
  assert (select count(*) from port_fees) = 0, 'other org sees nothing';
  delete from port_fees; get diagnostics n = row_count; assert n = 0, 'other org deleted';
end $$;
-- tổ chức B không gắn phí vào booking của tổ chức A, và không gắn booking A vào tổ chức B
do $$ begin
  begin
    insert into port_fees (org_id, booking_id, paid_on) values (current_setting('t.org_b')::uuid, current_setting('t.b1')::uuid, '2026-12-01');
    raise exception 'cross-org booking accepted';
  exception when check_violation or insufficient_privilege then null; end;
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000018a2';
delete from port_fees where id = :'f1';
do $$ begin
  assert (select count(*) from port_fees) = 2, 'staff deletes';
  assert (select count(*) from audit_logs where table_name = 'port_fees' and action = 'DELETE') = 1, 'delete history';
end $$;
reset role;
delete from bookings where id = :'b1';
do $$ begin
  assert (select count(*) from port_fees) = 0, 'booking delete cascades';
  assert not has_table_privilege('anon', 'public.port_fees', 'select'), 'anon select';
  assert not has_table_privilege('anon', 'public.port_fees', 'insert'), 'anon insert';
  assert not has_table_privilege('authenticated', 'public.port_fees', 'truncate'), 'truncate grant';
  assert (select relrowsecurity from pg_class where oid = 'public.port_fees'::regclass), 'rls';
end $$;
\echo ✓ 2. quyền: chỉ xem đọc được, không thêm / sửa / xoá; tổ chức khác không thấy, không gắn được booking; xoá booking xoá phí; anon không có quyền
rollback;

-- rollback -> re-apply on a database that already has rows
\o /dev/null
insert into port_fees (org_id, booking_id, paid_on) select org_id, id, '2026-12-01' from bookings limit 1;
\o
\i rollback/20261222000018_port_fees_down.sql
do $$ begin
  assert to_regclass('public.port_fees') is null, 'table gone';
  assert not exists (select 1 from pg_proc where proname = 'port_fees_before_write'), 'function gone';
  assert to_regclass('public.quarantine_lots') is not null, 'other tables still there';
end $$;
\i migrations/20261222000018_port_fees.sql
do $$ begin assert to_regclass('public.port_fees') is not null, 're-applied'; end $$;
\echo ✓ 3. rollback xoá bảng sạch, chạy lại migration được
\echo ALL PHASE 8 DATABASE TESTS PASSED
