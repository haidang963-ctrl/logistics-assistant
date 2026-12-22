-- Kiểm dịch database test (migration 0017). Throwaway database only; rolled back at the end.
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000017a1', 'owner@kd.test'),
  ('00000000-0000-0000-0000-0000000017a2', 'staff@kd.test'),
  ('00000000-0000-0000-0000-0000000017a4', 'viewer@kd.test'),
  ('00000000-0000-0000-0000-0000000017b1', 'owner@kdb.test');
select public.bootstrap_organization('[TEST] Org KD', 'owner@kd.test') as org_a \gset
select public.bootstrap_organization('[TEST] Org KDB', 'owner@kdb.test') as org_b \gset
insert into organization_members (org_id, user_id, role) values
  (:'org_a', '00000000-0000-0000-0000-0000000017a2', 'staff'),
  (:'org_a', '00000000-0000-0000-0000-0000000017a4', 'viewer');
select set_config('t.org_a', :'org_a', true);
set local role authenticated;

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000017a2';
insert into quarantine_lots (org_id, customer_name, filed_on, lot_code, lot_count, fee_kd, fee_ops, fee_advance, notes)
values (:'org_a', ' [TEST] Beauty ', '2026-12-18', '  KD-2612-018 ', 8, 1200000, 800000, 400000, '  ') returning id as k1 \gset
insert into quarantine_lots (org_id, customer_name, filed_on, lot_count, fee_kd)
values (:'org_a', '[TEST] Beauty', '2026-12-21', 4, 600000);
do $$ begin
  assert (select customer_name = '[TEST] Beauty' and lot_code = 'KD-2612-018' and notes is null and total = 2400000
            and created_by = '00000000-0000-0000-0000-0000000017a2' from quarantine_lots where lot_count = 8), 'cleaned + total';
  assert (select total from quarantine_lots where lot_count = 4) = 600000, 'total with empty fees';
  assert (select sum(lot_count) from quarantine_lots) = 12, 'sum lots';
  begin
    insert into quarantine_lots (org_id, customer_name, filed_on, fee_kd) values (current_setting('t.org_a')::uuid, '[TEST] Beauty', '2026-12-01', -1);
    raise exception 'negative fee accepted';
  exception when check_violation then null;
  end;
  begin
    update quarantine_lots set total = 1;
    raise exception 'total writable';
  exception when generated_always then null;
  end;
end $$;
update quarantine_lots set fee_ops = 900000 where id = :'k1';
do $$ begin
  assert (select total = 2500000 and version = 2 from quarantine_lots where fee_ops = 900000), 'update total + version';
  -- 2 dòng thêm + 1 lần sửa (ghi từng ô đổi: phí DV OPS và tổng)
  assert (select count(*) from audit_logs where table_name = 'quarantine_lots' and action = 'INSERT') = 2, 'history insert';
  assert (select string_agg(field, ',' order by field) from audit_logs where table_name = 'quarantine_lots' and action = 'UPDATE') = 'fee_ops,total', 'history update';
end $$;
\echo ✓ 1. nhân viên thêm / sửa: chữ gọn, tổng phí tự tính, không âm, có version và lịch sử
do $$ begin
  assert (select bool_and(not done) from quarantine_lots), 'done default false';
end $$;
update quarantine_lots set done = true where id = :'k1';
do $$ begin
  assert (select done and version = 3 from quarantine_lots where id = (select id from quarantine_lots where fee_ops = 900000)), 'tick done';
  assert (select count(*) from audit_logs where table_name = 'quarantine_lots' and field = 'done') = 1, 'history done';
end $$;
update quarantine_lots set done = false where id = :'k1';
\echo ✓ 1b. cột Xong (done): mặc định chưa xong, tick / bỏ tick có version và lịch sử

set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000017a4';
do $$ declare n int; begin
  assert (select count(*) from quarantine_lots) = 2, 'viewer reads';
  begin
    insert into quarantine_lots (org_id, customer_name, filed_on) values (current_setting('t.org_a')::uuid, 'x', '2026-12-01');
    raise exception 'viewer inserted';
  exception when insufficient_privilege then null;
  end;
  update quarantine_lots set notes = 'x'; get diagnostics n = row_count; assert n = 0, 'viewer updated';
  delete from quarantine_lots; get diagnostics n = row_count; assert n = 0, 'viewer deleted';
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000017b1';
do $$ declare n int; begin
  assert (select count(*) from quarantine_lots) = 0, 'other org sees rows';
  begin
    insert into quarantine_lots (org_id, customer_name, filed_on) values (current_setting('t.org_a')::uuid, 'x', '2026-12-01');
    raise exception 'other org inserted';
  exception when insufficient_privilege then null;
  end;
  delete from quarantine_lots; get diagnostics n = row_count; assert n = 0, 'other org deleted';
end $$;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-0000000017a2';
delete from quarantine_lots where id = :'k1';
do $$ begin
  assert (select count(*) from quarantine_lots) = 1, 'staff deletes';
  assert (select count(*) from audit_logs where table_name = 'quarantine_lots' and action = 'DELETE') = 1, 'delete history';
end $$;
reset role;
do $$ begin
  assert not has_table_privilege('anon', 'public.quarantine_lots', 'select'), 'anon select';
  assert not has_table_privilege('anon', 'public.quarantine_lots', 'insert'), 'anon insert';
  assert not has_table_privilege('authenticated', 'public.quarantine_lots', 'truncate'), 'truncate grant';
  assert (select relrowsecurity from pg_class where oid = 'public.quarantine_lots'::regclass), 'rls';
end $$;
\echo ✓ 2. quyền: chỉ xem đọc được, không thêm / sửa / xoá; tổ chức khác không thấy gì; nhân viên xoá được, có lịch sử; anon không có quyền
rollback;

-- rollback -> re-apply on a database that already has rows
\o /dev/null
insert into quarantine_lots (org_id, customer_name, filed_on, lot_count) select id, '[TEST] RT', '2026-12-01', 1 from organizations limit 1;
\o
\i rollback/20261222000017_quarantine_lots_down.sql
do $$ begin
  assert to_regclass('public.quarantine_lots') is null, 'table gone';
  assert not exists (select 1 from pg_proc where proname = 'quarantine_lots_before_write'), 'function gone';
  assert (select count(*) from bookings) >= 0, 'other tables still there';
end $$;
\i migrations/20261222000017_quarantine_lots.sql
do $$ begin assert to_regclass('public.quarantine_lots') is not null, 're-applied'; end $$;
\echo ✓ 3. rollback xoá bảng sạch, chạy lại migration được
\echo ALL PHASE 7 DATABASE TESTS PASSED
